import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { settings } from './settings.js'
import { createTitleService } from './titleService.js'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connectSource, search, getTorrent, magnetFor, videoKey, catalog, catalogTitle } from './sources.js'
import { presets } from './presets.js'
import { describe } from './metadata.js'
import { contents } from './fileInfo.js'
import { Debrid, torrentFiles, transfer, fileVideo } from './debrid.js'
import { checkCache, connectChecker, infoHash, publicPreview, readTorrent } from './torrents.js'
import { captions } from './captions.js'
import { downloads } from './downloads.js'
import { inspectionCache } from './inspections.js'
import { inspect, serveMedia } from './media.js'
import { endpoint, Problem, reason } from './http.js'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}
const key = () => randomBytes(24).toString('hex')
const torrentId = /^[a-zA-Z0-9_-]+$/

async function input(req, limit = 64000) {
  if (
    req.method !== 'POST' ||
    req.headers['x-reelfiles'] !== '1' ||
    req.headers['content-type'] !== 'application/json'
  )
    throw new Problem('Use the local app.', 403)
  let size = 0,
    chunks = []
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw new Problem('Request too large.', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new Problem('Invalid input.')
  }
}

export function createApp({
  configPath,
  castOrigin = '',
  rdBase,
  launchPlayer,
  storage,
  metadataRequest,
} = {}) {
  if (
    castOrigin &&
    (endpoint(castOrigin).protocol !== 'https:' || endpoint(castOrigin).origin !== castOrigin)
  )
    throw new Problem('CAST_ORIGIN must be an HTTPS origin without a trailing slash.')
  let preferences, config, sources
  const metadata = createTitleService(configPath, metadataRequest)
  const ready = settings(configPath, storage).then((data) => {
    preferences = data
    config = data.config
    metadata.configure(config.metadata)
    sources = config.sources
  })
  let changing = false
  async function change(patch, remember = preferences.remember) {
    if (changing) throw new Problem('A settings change is in progress. Try again.')
    changing = true
    try {
      const next = { ...config, ...patch }
      if (remember || preferences.remember) await preferences.save(next, remember)
      config = next
      sources = next.sources
    } finally {
      changing = false
    }
  }
  const inspections = inspectionCache(configPath)
  const entries = new Map(),
    casts = new Map(),
    transfers = new Map()
  const health = new Map()
  const streams = new Map()
  const download = downloads(get, resolve)
  let library, recentGrab
  function invalidate(id) {
    library = null
    if (id) transfers.delete(id)
    else transfers.clear()
    for (const [key, item] of entries) {
      if (!id || item.transferId === id) {
        if (item.sourceId === 'rd') entries.delete(key)
        else delete item.transferId
      }
    }
    for (const [video, item] of casts)
      if (item.sourceId === 'rd' && (!id || item.transferId === id)) casts.delete(video)
  }
  const rd = () => new Debrid(config.token, rdBase)
  function keep(item) {
    if (!item.expires) inspections.restore(item)
    entries.set(item.data.id, item)
    item.expires = Date.now() + 4 * 3600000
    return item.data
  }
  function get(id) {
    const item = entries.get(id)
    if (!item || item.expires < Date.now()) throw new Problem('This result expired. Refresh the list.', 404)
    return item
  }
  function forget(sourceId) {
    for (const [id, item] of entries) if (item.sourceId === sourceId) entries.delete(id)
    for (const [id, item] of casts) if (item.sourceId === sourceId) casts.delete(id)
    if (recentGrab?.item.sourceId === sourceId) recentGrab = null
  }
  async function resolve(item) {
    if (item.link && (!item.url || item.unlocked < Date.now() - 30 * 60000)) {
      item.url = await rd().unlock(item.link)
      item.unlocked = Date.now()
    }
    if (!item.url) throw new Problem('Select a ready file in Real-Debrid first.')
    return item
  }
  function castBase() {
    return (castOrigin || 'http://127.0.0.1:' + server.address().port) + '/cast/' + config.castKey
  }
  function state() {
    return {
      quickAdd: presets.map(({ address, ...preset }) => ({
        ...preset,
        sourceId: sources.find((s) => s.address === address)?.id,
      })),
      sources: sources.map(({ id, kind, label, enabled, streamTypes, catalogs }) => ({
        id,
        kind,
        label,
        enabled,
        streamTypes,
        health: health.get(id),
        catalogs: catalogs?.map(({ type, name, paging, genres, genreRequired }) => ({
          type,
          name,
          paging,
          genres,
          genreRequired,
        })),
      })),
      connected: !!config.token,
      metadata: metadata.state(),
      checker: !!config.checker,
      desktop: !!launchPlayer,
      remember: preferences.remember,
      settingsWarning: preferences.warning,
      settingsLocked: preferences.locked,
      protectedSettings: !!storage,
      manifest: castBase() + '/manifest.json',
      casts: Array.from(casts, ([video, item]) => ({ video, file: item.data.file })),
    }
  }

  async function torrentInput(item) {
    if (recentGrab?.item === item) return recentGrab.file
    const file = await getTorrent(
      item,
      sources.find((s) => s.id === item.sourceId),
    )
    if (item.data.hash && Buffer.isBuffer(file)) await readTorrent(file, item.data.hash)
    return file
  }

  let operation
  async function api(route, body) {
    const changesTransfer = [
      'account',
      'add',
      'additional',
      'select',
      'delete',
      'live-test',
      'save-link',
    ].includes(route)
    if (operation === 'live-test' && ['matches', 'torrent', 'library'].includes(route))
      throw new Problem('A live test is running. Refresh after cleanup.')
    if (!changesTransfer) return handle(route, body)
    if (operation) throw new Problem('Wait for the current Real-Debrid operation to finish.')
    operation = route
    try {
      return await handle(route, body)
    } finally {
      operation = null
    }
  }
  async function handle(route, body) {
    const source = sources.find((s) => s.id === body.id)
    const query = String(body.query || '')
      .trim()
      .slice(0, 300)
    const video = body.video || ''
    if (video && !videoKey.test(video)) throw new Problem('Use a valid movie or episode ID.')
    switch (route) {
      case 'state':
        return state()
      case 'remember': {
        await change({}, !!body.enabled)
        return state()
      }
      case 'source': {
        const added = await connectSource(body)
        if (sources.some((s) => s.address === added.address))
          throw new Problem('That source is already connected.')
        await change({ sources: [...sources, added] })
        health.set(added.id, { ok: true, at: Date.now() })
        return state()
      }
      case 'test-source': {
        if (!source) throw new Problem('Source missing.')
        try {
          const checked = await connectSource(source)
          if (checked.kind !== source.kind || (source.catalogs?.length && !checked.catalogs?.length))
            throw new Problem('This source changed its supported content. Reconnect it.')
          health.set(source.id, { ok: true, at: Date.now() })
        } catch (e) {
          health.set(source.id, { ok: false, error: reason(e), at: Date.now() })
        }
        return state()
      }
      case 'toggle':
      case 'remove':
        if (!source) throw new Problem('Source missing.')
        await change({
          sources:
            route === 'remove'
              ? sources.filter((s) => s !== source)
              : sources.map((s) => (s === source ? { ...s, enabled: !s.enabled } : s)),
        })
        if (route === 'remove') {
          health.delete(source.id)
          forget(source.id)
        }
        return state()
      case 'checker':
        await change({ checker: body.remove ? null : await connectChecker(body) })
        return state()
      case 'account': {
        const token = String(body.token || '').trim()
        if (token) await new Debrid(token, rdBase).check()
        await change({ token })
        invalidate()
        return state()
      }
      case 'metadata-settings':
        await metadata.save(body, change)
        return state()
      case 'metadata-cache':
        return metadata.stats(body.clear === true)
      case 'title':
        return metadata.title(body)
      case 'titles':
        if (!query) throw new Problem('Enter a search term.')
        return metadata.search(body.type, query)
      case 'episodes':
        return metadata.episodes(body.id, body.season)
      case 'catalog':
        return catalog(source, body.index, body.skip, body.genre, metadata.state())
      case 'catalog-title':
        return catalogTitle(source, body.type, body.titleId, metadata)
      case 'search': {
        if (!source?.enabled || !query) throw new Problem('Choose an active source and query.')
        const results = await search(source, video, query)
        if (!sources.includes(source)) return []
        for (const [id, item] of entries) if (item.expires < Date.now()) entries.delete(id)
        return results.map(keep)
      }
      case 'matches': {
        if (body.refresh || !library || library.expires < Date.now()) {
          library = { expires: Date.now() + 120000, request: rd().matches() }
        }
        const current = library
        try {
          const result = await current.request
          if (current !== library) throw new Problem('The library changed. Refresh the list.')
          return result
        } catch (e) {
          if (library === current) library = null
          throw e
        }
      }
      case 'cache': {
        if (!Array.isArray(body.ids) || !body.ids.length) throw new Problem('Choose results to check.')
        const hashes = [...new Set(body.ids.map((id) => get(id).data.hash).filter(Boolean))]
        return checkCache(config.checker, hashes)
      }
      case 'folder':
        return get(body.id).files || []
      case 'preview': {
        const item = get(body.id)
        if (!item.files?.length && body.public === true) {
          item.files = (await publicPreview(item.data.hash)).files
        } else if (!item.files?.length && item.grab && !item.grabbed) {
          const file = await getTorrent(
            { ...item, magnet: null },
            sources.find((s) => s.id === item.sourceId),
          )
          if (Buffer.isBuffer(file)) {
            const parsed = await readTorrent(file, item.data.hash)
            item.data.hash = parsed.hash
            item.files = parsed.files
            recentGrab = { item, file }
          } else {
            const hash = infoHash(file)
            if (!hash || (item.data.hash && item.data.hash !== hash))
              throw new Problem('The returned magnet did not match this result.')
            if (!item.magnet || !/[?&]tr=/i.test(item.magnet)) item.magnet = file
            item.data.hash = hash
          }
          item.grabbed = true
        }
        inspections.restore(item)
        item.data.canGrab = false
        item.data.hasFiles = !!item.files?.length
        item.data.contents = contents(item.files)
        return { row: item.data, files: item.files || [] }
      }
      case 'live-test': {
        const item = get(body.id)
        if (
          !config.token ||
          !item.data.addable ||
          !item.data.hash ||
          item.sourceId === 'rd' ||
          body.confirm !== true ||
          body.hash !== item.data.hash ||
          body.ids !== undefined
        )
          throw new Problem('Confirm one search result with a known torrent hash and a connected account.')
        library = null
        return rd().testTorrent(item.data.hash)
      }
      case 'additional': {
        const original = get(body.id)
        const row = original.data
        if (original.sourceId !== 'rd' || !row.hash || row.selected || body.confirm !== true)
          throw new Problem('Confirm an unselected file in a completed transfer.')
        const account = rd()
        const current = await account.info(row.transferId)
        if (
          current.id !== row.transferId ||
          infoHash(current.hash) !== row.hash ||
          current.status !== 'downloaded' ||
          !current.files.some((f) => f.id === row.fileId && f.path === row.file && !f.selected)
        )
          throw new Problem('The original transfer changed. Refresh its files.')
        const item = body.source ? get(body.source) : null
        if (item && item.data.hash !== row.hash) throw new Problem('This result does not match the transfer.')
        const file = item ? await torrentInput(item) : 'magnet:?xt=urn:btih:' + row.hash
        const { id } = await account.add(file)
        library = null
        if (!id || id === current.id)
          throw new Problem(
            'Real-Debrid did not create a separate transfer. The original was kept. Try a different source.',
          )
        const context = transfers.get(current.id) || item?.data.video
        if (context) transfers.set(id, context)
        return { id }
      }
      case 'save-link': {
        const item = get(body.id)
        const host = item.data.linkHost
        if (!config.token || body.confirm !== true || !host)
          throw new Problem('Connect Real-Debrid and confirm sharing a direct link.')
        await rd().saveLink(item.url)
        return { saved: true }
      }
      case 'add': {
        const item = get(body.id)
        if (!config.token) throw new Problem('Connect Real-Debrid first.')
        const manual = typeof body.magnet === 'string' && magnetFor(body.magnet)
        if (
          body.magnet !== undefined &&
          (!manual || !infoHash(manual) || body.confirm !== true || item.data.addable || item.data.transferId)
        )
          throw new Problem('Confirm a valid magnet link or torrent hash for a result without a torrent.')
        const manualHash = manual ? infoHash(manual) : undefined
        if (item.transferId && item.manualHash === manualHash) return { id: item.transferId }
        if (item.adding) throw new Problem('Already adding this file.')
        const account = rd()
        item.adding = true
        try {
          const file = manual || (await torrentInput(item))
          if (account.token !== config.token) throw new Problem('Account changed. Try again.')
          const { id } = await account.add(file)
          if (account.token !== config.token)
            throw new Problem('Account changed. Check the original account for this transfer.')
          library = null
          item.transferId = id
          item.manualHash = manualHash
          if (!manual && item.data.video) transfers.set(id, item.data.video)
          return { id }
        } finally {
          item.adding = false
        }
      }
      case 'delete': {
        if (typeof body.id !== 'string' || !torrentId.test(body.id) || body.confirm !== true)
          throw new Problem('Confirm the transfer to remove.')
        await rd().remove(body.id)
        invalidate(body.id)
        return state()
      }
      case 'library':
        if (body.all === true) return (await rd().all()).map(transfer)
        return ((await rd().list(Math.max(1, parseInt(body.page) || 1))) || []).map(transfer)
      case 'torrent': {
        if (!torrentId.test(body.id)) throw new Problem('Invalid torrent ID.')
        const info = await rd().info(body.id)
        const files = torrentFiles(info).map(({ fileId, file, bytes, selected, link }) => {
          const data = {
            ...describe({ filename: file, size: bytes }, 'Real-Debrid'),
            fileId,
            transferId: info.id,
            hash: infoHash(info.hash),
            selected,
            playable: !!link,
            id: randomUUID(),
            video: fileVideo(
              transfers.get(body.id) || (body.hash && infoHash(info.hash) === body.hash ? video : ''),
              file,
              info.files.length,
            ),
          }
          return keep({ data, sourceId: 'rd', transferId: info.id, link })
        })
        return { ...transfer(info), files }
      }
      case 'select': {
        if (!torrentId.test(body.id)) throw new Problem('Invalid torrent ID.')
        let expected
        if (body.entries !== undefined) {
          if (body.confirm !== true || !Array.isArray(body.entries) || !body.hash)
            throw new Problem('Confirm the selected folder files.')
          expected = body.entries.map((id) => get(id).data)
          if (expected.some((row) => row.transferId !== body.id || row.hash !== body.hash))
            throw new Problem('The selected files belong to a different transfer.')
        }
        await rd().select(body.id, expected ? expected.map((f) => f.fileId) : body.ids, expected)
        library = null
        return {}
      }
      case 'inspections':
        return inspections.stats(body.clear === true)
      case 'inspect': {
        const item = get(body.id)
        if (body.reuse === true && (item.data.evidence === 'inspected' || inspections.restore(item)))
          return item.data
        const saveInspection = inspections.writer(item)
        await resolve(item)
        const result = await inspect(item.url, item.origin)
        saveInspection(result)
        delete item.data.savedInspection
        Object.assign(item.data, result, { exactBytes: result.bytes })
        return item.data
      }
      case 'download':
        return download.create(body.ids, body.zip === true)
      case 'download-status':
        return download.status(body.id, body.cancel === true)
      case 'archive':
        return download.create(body.ids, true)
      case 'player': {
        if (!launchPlayer || !['vlc', 'mpv'].includes(body.player))
          throw new Problem('Choose VLC or mpv in the desktop app.')
        const item = await resolve(get(body.id))
        keep(item)
        await launchPlayer(
          body.player,
          'http://127.0.0.1:' + server.address().port + '/media/' + item.data.id,
        )
        return {}
      }
      case 'play': {
        const item = await resolve(get(body.id))
        keep(item)
        const { hash, fileIdx, transferId, fileId, file, sourceRef, video } = item.data
        const positionKey = createHash('sha256')
          .update(JSON.stringify([hash, fileIdx, transferId, fileId, file, sourceRef, video]))
          .digest('hex')
        return { url: '/media/' + item.data.id, positionKey }
      }
      case 'cast': {
        if (!video) throw new Problem('Link this file to an IMDb title or episode.')
        const item = await resolve(get(body.id))
        casts.set(video, { ...item, castId: key() })
        return state()
      }
      case 'uncast':
        casts.delete(video)
        return state()
      case 'rotate':
        await change({ castKey: key() })
        casts.clear()
        return state()
      default:
        throw new Problem('Unknown action.', 404)
    }
  }

  const server = createServer(async (req, res) => {
    const json = (data) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' https://images.metahub.space https://episodes.metahub.space https://live.metahub.space https://image.tmdb.org https://artworks.thetvdb.com data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    )
    try {
      await ready
      const port = server.address().port
      const local = ['127.0.0.1:' + port, 'localhost:' + port]
      const requestUrl = new URL(req.url, 'http://127.0.0.1')
      const path = decodeURIComponent(requestUrl.pathname)
      const prefix = '/cast/' + config.castKey + '/'
      if (path.startsWith(prefix)) {
        if (
          !local.includes(req.headers.host) &&
          (!castOrigin || req.headers.host !== new URL(castOrigin).host)
        )
          throw new Problem('Invalid host.', 403)
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type')
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        if (req.method === 'OPTIONS') {
          res.writeHead(204)
          return res.end()
        }
        if (!['GET', 'HEAD'].includes(req.method)) throw new Problem('Invalid method.', 405)
        const route = path.slice(prefix.length)
        if (route === 'manifest.json')
          return json({
            id: 'local.reelfiles.cast',
            name: 'ReelFiles Cast',
            version: '1.0.0',
            description: 'Files you chose in ReelFiles',
            resources: ['stream'],
            types: ['movie', 'series'],
            idPrefixes: ['tt'],
            catalogs: [],
          })
        if (route.startsWith('stream/') && route.endsWith('.json')) {
          const item = casts.get(route.slice(7, -5))
          return json({
            streams: item
              ? [
                  {
                    name: 'ReelFiles Cast',
                    title: item.data.file,
                    url: castBase() + '/file/' + item.castId,
                    behaviorHints: { filename: item.data.file, notWebReady: true },
                  },
                ]
              : [],
            cacheMaxAge: 0,
          })
        }
        const item = [...casts.values()].find((c) => route === 'file/' + c.castId)
        if (!item) throw new Problem('Cast unavailable.', 404)
        return await serveMedia(req, res, await resolve(item), false)
      }
      const publicPage = req.method === 'GET' && path === '/'
      const crossSite =
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
        req.headers['sec-fetch-site'] === 'cross-site'
      if (!local.includes(req.headers.host) || (!publicPage && crossSite))
        throw new Problem('Local access only.', 403)
      if (path.startsWith('/api/'))
        return json(
          await api(
            path.slice(5),
            await input(
              req,
              ['/api/archive', '/api/select', '/api/download'].includes(path) ? 1024 * 1024 : undefined,
            ),
          ),
        )
      if (!['GET', 'HEAD'].includes(req.method)) throw new Problem('Invalid method.', 405)
      if (path.startsWith('/download/') && req.method === 'GET')
        return await download.send(req, res, path.slice(10))
      const subtitle = /^\/media\/([\w-]+)\/captions$/.exec(path)
      if (subtitle && req.method === 'GET') {
        const id = get(subtitle[1]).data.id + requestUrl.search
        const watch = captions(res)
        streams.set(id, watch)
        res.on('close', () => {
          if (streams.get(id) === watch) streams.delete(id)
        })
        return
      }
      const media = /^\/media\/([\w-]+)(\/download)?$/.exec(path)
      if (media)
        return await serveMedia(
          req,
          res,
          get(media[1]),
          !!media[2],
          !media[2] ? streams.get(media[1] + requestUrl.search) : null,
        )
      const file = path === '/' ? '/index.html' : path
      if (!/^\/(?:index\.html|assets\/[a-zA-Z0-9._-]+)$/.test(file) || !existsSync(join(dist, file)))
        throw new Problem('Not found.', 404)
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
      res.end(readFileSync(join(dist, file)))
    } catch (error) {
      if (res.headersSent) return res.destroy()
      res.statusCode = error.status || 502
      json({ error: reason(error) })
    }
  })
  server.once('close', inspections.close)
  server.once('close', metadata.close)
  server.testingTorrent = () => operation === 'live-test'
  return server
}

export async function startServer({
  port = Number(process.env.PORT || 4377),
  configPath = join(homedir(), '.reelfiles', 'settings.json'),
  castOrigin = process.env.CAST_ORIGIN,
  launchPlayer,
  storage,
} = {}) {
  const server = createApp({ configPath, castOrigin, launchPlayer, storage })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return { server, url: 'http://127.0.0.1:' + server.address().port }
}

if (import.meta.main) {
  const { url } = await startServer()
  console.log('ReelFiles is running at ' + url)
}
