import { createHttpServer } from './httpServer.js'
import { createTransfers } from './transfers.js'
import { once } from 'node:events'
import { createHash, randomBytes } from 'node:crypto'
import { settings } from './settings.js'
import { createTitleService } from './titleService.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { connectSource, search, getTorrent, videoKey, catalog, catalogTitle } from './sources.js'
import { presets } from './presets.js'
import { contents } from './fileInfo.js'
import { Debrid } from './debrid.js'
import { checkCache, connectChecker, infoHash, publicPreview, readTorrent } from './torrents.js'
import { downloads } from './downloads.js'
import { inspectionCache } from './inspections.js'
import { inspect } from './media.js'
import { endpoint, Problem, reason } from './http.js'

const key = () => randomBytes(24).toString('hex')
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
    casts = new Map()
  const health = new Map()
  const download = downloads(get, resolve)
  let recentGrab
  function invalidate(id) {
    transfers.reset(id)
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
  const transfers = createTransfers({ rd, get, keep, torrentInput })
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
      manifest: server.castBase() + '/manifest.json',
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
      case 'matches':
        return transfers.matches(body)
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
      case 'live-test':
        return transfers.liveTest(body)
      case 'additional':
        return transfers.addSeparate(body)
      case 'save-link':
        return transfers.saveLink(body)
      case 'add':
        return transfers.add(body)
      case 'delete':
        await transfers.remove(body)
        invalidate(body.id)
        return state()
      case 'library':
        return transfers.library()
      case 'torrent':
        return transfers.torrent(body, video)
      case 'select':
        return transfers.select(body)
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

  const server = createHttpServer({
    ready,
    api,
    get,
    resolve,
    casts,
    castOrigin,
    castKey: () => config.castKey,
    download,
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
