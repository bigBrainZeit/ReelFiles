import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, existsSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import { createApp, startServer } from '../src/server.js'
import { listen, localApi } from './http.js'
import { publicIP } from '../src/http.js'
import { torrentFiles } from '../src/debrid.js'

const profileRoot = mkdtempSync(join(tmpdir(), 'reelfiles-profiles-'))
after(() => rmSync(profileRoot, { recursive: true, force: true, maxRetries: 5 }))

function profile() {
  const dir = mkdtempSync(join(profileRoot, 'profile-'))
  return { configPath: join(dir, 'settings.json'), dbPath: join(dir, 'inspections.sqlite') }
}

const movie = readFileSync(new URL('./fixtures/slovak.mkv', import.meta.url))
const hash = '1234'.repeat(10)

test('desktop and browser startup wait for their own loopback listener and reject a busy port', async (t) => {
  const options = { port: 0, configPath: null }
  const { server, url } = await startServer(options)
  t.after(() => server.close())
  const { address, port } = server.address()
  assert.equal(address, '127.0.0.1')
  assert.equal(url, 'http://127.0.0.1:' + port)
  await assert.rejects(startServer({ ...options, port }), { code: 'EADDRINUSE' })
  const api = localApi(url)
  assert.equal((await api('state')).connected, false)
})

async function capture(req, calls) {
  const { url: path, headers, method } = req
  calls.push({ path, headers, method, body: await text(req) })
}

function holdRequest() {
  const started = Promise.withResolvers()
  const done = Promise.withResolvers()
  return {
    started: started.promise,
    wait(...args) {
      started.resolve(args)
      return done.promise
    },
    finish: done.resolve,
  }
}

async function setup(t, settings = {}) {
  const calls = []
  let selected = false
  const origin = await listen(
    t,
    createServer(async (req, res) => {
      await capture(req, calls)
      const json = (data) => res.end(JSON.stringify(data))
      const torrent = {
        id: 'RD1',
        filename: 'Files',
        hash,
        status: selected ? 'downloaded' : 'waiting_files_selection',
        files: [
          { path: 'text.nfo', id: 1, selected: 0 },
          { path: settings.transferName?.() || 'video.mkv', id: 24, selected: Number(selected) },
        ],
        links: selected ? ['https://example.invalid/selected'] : [],
      }
      switch (req.url) {
        case '/discover/manifest.json':
          return json({
            name: 'Discovery',
            resources: ['catalog', 'meta'],
            catalogs: [
              { type: 'StarWars', id: 'timeline', name: 'Timeline' },
              {
                type: 'movie',
                id: 'films',
                name: 'Year',
                extra: [
                  { name: 'genre', isRequired: true, options: ['1999', 'Action & Drama'] },
                  { name: 'skip' },
                ],
              },
              {
                type: 'series',
                id: 'shows',
                name: 'Languages',
                extra: [{ name: 'genre', options: ['Czech'] }],
              },
              { type: 'movie', id: 'search', extra: [{ name: 'search', isRequired: true }] },
            ],
          })
        case '/discover/catalog/StarWars/timeline.json':
          return json({
            metas: [
              { type: 'movie', id: 'tt0076759', name: 'Movie' },
              { type: 'series', id: 'tt8111088', name: 'Series' },
              { type: 'music', id: 'tt1234567' },
            ],
          })
        case '/discover/catalog/movie/films/genre=Action%20%26%20Drama.json':
        case '/discover/catalog/movie/films/genre=Action%20%26%20Drama&skip=1.json':
          return json({
            metas: [
              { id: 'tmdb:603', name: 'The Matrix', poster: 'https://image.tmdb.org/t/p/w342/poster.jpg' },
            ],
          })
        case '/discover/catalog/series/shows.json':
          return json({
            metas: [
              { id: 'tmdb:1396', name: 'Breaking Bad', poster: 'https://example.invalid/private' },
              { id: 'tmdb:123', imdb_id: 'tt0903747', name: 'Already linked' },
              { id: 'tvdb:81189', name: 'TVDB series' },
            ],
          })
        case '/discover/meta/movie/tmdb:603.json':
          return json({ meta: { id: 'tmdb:603', imdb_id: 'tt0133093', type: 'movie' } })
        case '/discover/meta/series/tmdb:1396.json':
          return json({ meta: { id: 'tmdb:1396', type: 'series' } })
        case '/catalogs/manifest.json':
          return json({
            name: 'Test catalogs',
            resources: ['catalog'],
            catalogs: [
              { name: 'Popular', id: 'popular', type: 'movie', extra: [{ name: 'skip' }] },
              { name: 'By genre', id: 'genre', type: 'movie', extra: [{ name: 'genre', isRequired: true }] },
              { name: 'Music', id: 'tracks', type: 'music' },
            ],
          })
        case '/both/manifest.json':
          return json({
            name: 'Both',
            resources: ['catalog', 'stream'],
            types: ['movie'],
            catalogs: [{ id: 'popular', type: 'movie' }],
          })
        case '/catalogs/catalog/movie/popular.json':
        case '/catalogs/catalog/movie/popular/skip=2.json':
        case '/both/catalog/movie/popular.json':
          return json({
            metas: [
              { id: 'tt1254207', name: 'Big Buck Bunny' },
              { id: 'invalid', name: 'Other' },
            ],
          })
        case '/both/stream/movie/tt1254207.json':
          return json({ streams: [{ name: 'Example', infoHash: hash }] })
        case '/direct/manifest.json':
          return json({ name: 'Torrentio', resources: [{ name: 'stream', types: ['movie', 'series'] }] })
        case '/direct/stream/series/tt0903747:1:2.json':
          return json({
            streams: [{ name: 'Torrentio', title: 'Example.mkv\n👤 3 💾 1 GB ⚙️ EXT', infoHash: hash }],
          })
        case '/private/manifest.json':
          return json({ name: 'Tester', resources: [{ name: 'stream' }] })
        case '/private/stream/movie/tt0123456.json':
          return json({
            streams: [
              { url: 'https://cdn.host.example/video?ticket=private', filename: 'direct.mp4' },
              { url: 'https://nothost.example/movie', filename: 'unsupported.mp4' },
              { url: 'https://host.example/video', infoHash: hash },
            ],
          })
        case '/hosts/domains':
          return json(['host.example'])
        case '/private/stream/series/tt0903747:1:2.json':
          return json({
            streams: [
              {
                url: origin + '/secret/movie',
                behaviorHints: { filename: 'test.mkv' },
                infoHash: hash,
                fileIdx: 0,
              },
              { url: origin + '/refuse-range' },
              { url: 'http://127.0.0.1:9999/private' },
            ],
          })
        case '/private/stream/movie/tt0000020.json':
          return json({
            streams: Array.from({ length: 1650 }, (_, i) => ({
              filename: i + '.mkv',
              url: origin + '/secret/movie',
            })),
          })
        case '/private/stream/movie/tt0000010.json': {
          const url = origin + '/secret/movie'
          const named = { url, filename: 'movie.mkv', size: movie.length }
          return json({
            streams: [
              { ...named, infoHash: hash, fileIdx: 0 },
              { ...named, infoHash: hash, fileIdx: 1 },
              { ...named, infoHash: hash, fileIdx: 0, size: movie.length + 1 },
              { ...named, infoHash: hash, service: 'rd', cached: false },
              { ...named, infoHash: hash, filename: 'another.mkv' },
              { ...named, infoHash: 'a'.repeat(40) },
              { url, filename: 'direct.mkv' },
              { url: origin + '/other', filename: 'direct.mkv' },
              { ...named, filename: 'signed.mkv', behaviorHints: { videoHash: 'aecdef1234567890' } },
              {
                ...named,
                filename: 'signed.mkv',
                url: origin + '/renewed',
                behaviorHints: { videoHash: 'aecdef1234567890' },
              },
              {
                ...named,
                filename: 'signed.mkv',
                url: origin + '/renewed',
                behaviorHints: { videoHash: 'aecdef1234567891' },
              },
            ],
          })
        }
        case '/private/stream/movie/tt0120737.json':
          res.statusCode = 503
          return res.end('secret')
        case '/api/v1/system/status':
          return json({ version: 'test' })
        case '/api/v1/search?query=pack&type=search':
          return json([{ title: 'Sample pack', protocol: 'torrent', downloadUrl: origin + '/file.torrent' }])
        case '/file.torrent':
          return res.end(
            'd4:infod5:filesld6:lengthi8e4:pathl5:a.mkveed6:lengthi2e4:pathl5:b.srteee4:name4:Pack12:piece lengthi16384e6:pieces20:12345678901234567890ee',
          )
        case '/api/v1/search?query=test+audio&type=search':
          return json([
            {
              title: 'Track.flac',
              indexer: 'My indexer',
              downloadUrl: origin + '/prowlarr-key',
              protocol: 'torrent',
            },
          ])
        case '/prowlarr-key':
          res.writeHead(302, { Location: 'magnet:?xt=urn:btih:' + hash })
          return res.end()
        case '/v0/store/user':
          return json({ data: { id: 'tester' } })
        case '/v0/store/torz/check?hash=' + hash:
          return json({
            data: {
              items: [
                { hash, status: 'cached', files: [{ path: 'Pack/a.mkv', size: 10, link: 'secret-link' }] },
                { hash: 'b'.repeat(40), status: 'cached' },
              ],
            },
          })
        case '/torrents/delete/RD1':
          res.writeHead(204)
          return res.end()
        case '/torrents/addTorrent':
        case '/torrents/addMagnet':
          await settings.onAdd?.()
          return json({ id: 'RD1' })
        case '/user':
          return json({ id: 1 })
        case '/torrents/info/RD1':
          return json(torrent)
        case '/torrents?limit=100&page=1':
          return json([torrent])
        case '/torrents/selectFiles/RD1':
          selected = true
          res.writeHead(204)
          return res.end()
        case '/unrestrict/link':
          return json({ download: 'https://example.invalid/result' })
        case '/secret/movie': {
          const match = req.headers.range?.match(/bytes=(\d+)-(\d+)/)
          if (match) {
            const start = +match[1],
              end = Math.min(+match[2], movie.length - 1)
            res.writeHead(206, {
              'Content-Range': 'bytes ' + start + '-' + end + '/' + movie.length,
              'content-type': 'video/x-matroska',
            })
            return res.end(movie.subarray(start, end + 1))
          }
          return res.end(movie)
        }
        case '/refuse-range':
          return res.end(movie)
        default:
          res.writeHead(404)
          res.end()
      }
    }),
  )
  const server = createApp({ rdBase: origin, ...settings })
  const app = await listen(t, server)
  const call = localApi(app)
  async function stream() {
    const state = await call('source', { address: origin + '/private/manifest.json' })
    const rows = await call('search', {
      id: state.sources[0].id,
      video: 'series/tt0903747:1:2',
      query: 'test',
    })
    return { rows, state }
  }
  async function addon(name) {
    const { sources } = await call('source', { address: origin + '/' + name + '/manifest.json' })
    return sources.at(-1)
  }
  return { app, origin, call, calls, stream, server, addon }
}

test('direct indexers search independently and only send a torrent to Real-Debrid on add', async (t) => {
  const { call, origin, calls } = await setup(t)
  await call('account', { token: 'test-token' })
  await call('source', { address: origin + '/private/manifest.json', label: 'Aggregator' })
  const direct = { kind: 'addon', address: origin + '/direct/manifest.json' }
  const { sources } = await call('source', direct)
  assert.deepEqual(
    sources.map((s) => s.label),
    ['Aggregator', 'Torrentio'],
  )
  const query = { id: sources[1].id, video: 'series/tt0903747:1:2', query: 'Example' }
  const [row] = await call('search', query)
  assert.equal(row.source, 'Torrentio')
  assert.equal(row.indexer, 'EXT')
  assert.equal(row.playable, false)
  assert.equal(row.addable, true)
  assert.equal(calls.at(-1).path, '/direct/stream/series/tt0903747:1:2.json')
  assert.equal(calls.at(-1).headers.authorization, undefined)
  assert.equal(
    calls.some((c) => c.path.startsWith('/private/stream/') || c.path.startsWith('/torrents/')),
    false,
  )
  await call('add', { id: row.id })
  assert.equal(calls.at(-1).path, '/torrents/addMagnet')
  assert.equal(new URLSearchParams(calls.at(-1).body).get('magnet'), 'magnet:?xt=urn:btih:' + hash)
  await call('source', direct, 400)
  await call('toggle', { id: query.id })
  await call('search', query, 400)
  const other = await call('search', { ...query, id: sources[0].id })
  assert.equal(other[0].source, 'Aggregator')
})

test('stream discovery is read-only and manual inspection parses real Matroska subtitle tags', async (t) => {
  const { stream, call, calls, app } = await setup(t)
  const { rows, state } = await stream()
  assert.equal(calls.length, 2)
  assert.equal(rows[0].evidence, 'unknown')
  assert.doesNotMatch(JSON.stringify({ rows, state }), /secret|private|infoHash/)
  const row = await call('inspect', rows[0])
  assert.equal(row.evidence, 'inspected')
  assert.equal(row.dimensions, '320 × 240')
  assert.equal(row.bitDepth, 8)
  assert.equal(row.container, 'Matroska')
  assert.equal(row.duration, 2)
  assert.equal(row.fps, 8)
  assert(row.bitrate > 0)
  assert.equal(row.subs[0].default, true)
  assert.deepEqual(
    row.subs.map((t) => [t.lang, t.forced]),
    [['sk', false]],
  )
  assert.equal(row.bytes, movie.length)
  assert.equal(row.exactBytes, movie.length)
  assert.equal(calls.filter((c) => c.path === '/secret/movie').length, 1)
  assert.match((await call('inspect', rows[1], 400)).error, /byte ranges/)
  await call('inspect', rows[2], 400)
  const { url } = await call('download', { ids: [row.id] })
  const download = await fetch(app + url)
  assert.match(download.headers.get('content-disposition'), /^attachment/)
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), movie)
  const error = await call(
    'search',
    { id: state.sources[0].id, query: 'test', video: 'movie/tt0120737' },
    502,
  )
  assert.doesNotMatch(error.error, /secret/)
})

test('successful inspections survive a restart and skip media requests without remembering connections', async (t) => {
  const { configPath, dbPath } = profile()
  const first = await setup(t, { configPath })
  const { rows } = await first.stream()
  const measured = await first.call('inspect', { id: rows[0].id })
  await first.call('inspect', { id: rows[1].id }, 400)
  assert.equal(existsSync(configPath), false)
  assert.equal(existsSync(dbPath), true)
  if (process.platform !== 'win32') assert.equal(statSync(dbPath).mode & 0o777, 0o600)
  const data = readFileSync(dbPath)
  for (const text of ['secret/movie', 'test.mkv', hash, first.origin, 'series/tt0903747'])
    assert(!data.includes(text))
  const second = await setup(t, { configPath })
  const { rows: again, state } = await second.stream()
  assert.notEqual(again[0].id, rows[0].id)
  assert.equal(again[0].evidence, 'inspected')
  assert(again[0].savedInspection > 0)
  assert.deepEqual(again[0].subs, measured.subs)
  assert.equal(again[0].duration, measured.duration)
  assert.equal(again[0].exactBytes, movie.length)
  assert.equal(again[1].evidence, 'unknown')
  assert.equal((await second.call('inspections')).count, 1)
  await second.call('inspect', { id: again[0].id, reuse: true })
  assert.equal(second.calls.length, 2)
  const fresh = await second.call('inspect', { id: again[0].id })
  assert.equal(second.calls.at(-1).path, '/secret/movie')
  assert(!fresh.savedInspection)
  assert.equal((await second.call('inspections')).count, 1)
  assert.equal((await second.call('inspections', { clear: true })).count, 0)
  const cleared = await second.call('search', {
    id: state.sources[0].id,
    video: 'series/tt0903747:1:2',
    query: 'test',
  })
  assert.equal(cleared[0].evidence, 'unknown')
})

test('inspection reuse respects pack indices, byte conflicts and direct file identities', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { call, addon, calls } = await setup(t)
  const { id } = await addon('private')
  const search = () => call('search', { id, video: 'movie/tt0000010', query: 'test' })
  const initial = await search()
  for (const i of [0, 3, 6, 8]) await call('inspect', { id: initial[i].id })
  const rows = await search()
  assert.deepEqual(
    rows.map((r) => !!r.savedInspection),
    [true, false, false, true, false, false, true, false, true, true, false],
  )
  assert.equal(rows[3].playable, true)
  assert.equal(rows[3].rdCached, false)
  assert.equal(rows[3].subs[0].lang, 'sk')
  assert.equal(calls.filter((c) => c.path === '/secret/movie').length, 4)
  t.mock.timers.tick(7 * 24 * 60 * 60 * 1000)
  const later = await search()
  assert.equal(later[6].evidence, 'unknown')
  for (const index of [0, 3, 8, 9]) assert.equal(later[index].evidence, 'inspected')
})

test('an unreadable inspection store leaves searches and manual inspection usable', async (t) => {
  const { configPath, dbPath } = profile()
  writeFileSync(dbPath, 'invalid database')
  const { stream, call } = await setup(t, { configPath })
  const { rows } = await stream()
  assert.equal((await call('inspect', rows[0])).evidence, 'inspected')
  assert.equal((await call('inspections')).available, false)
})

test('DMM Cast uses the selected RD file ID and token header after explicit confirmation', async (t) => {
  const dmm = holdRequest()
  const { call, calls, stream, server } = await setup(t, { dmmRequest: dmm.wait })
  const { rows } = await stream()
  await call('account', { token: 'rd-token' })
  const video = 'movie/tt1254207'
  await call('cast', { id: rows[0].id, video, confirm: true }, 400)
  const transfer = await call('add', rows[0])
  const file = async () => (await call('torrent', transfer)).files[1]
  await call('cast', { id: (await file()).id, video, confirm: true }, 400)
  await call('select', { ...transfer, ids: [24] })
  const { id } = await file()
  await call('cast', { id, video }, 400)
  await call('cast', { id, video: [video], confirm: true }, 400)
  await call('cast', { id, video: 'invalid', confirm: true }, 400)
  const result = call('cast', { id, video, confirm: true, hash: 'b'.repeat(40), fileId: 1 })
  const [url, options] = await dmm.started
  try {
    assert.equal(
      String(url),
      'https://debridmediamanager.com/api/stremio/cast/tt1254207?hash=' + hash + '&fileId=24&mediaType=movie',
    )
    assert.equal(options.headers.Authorization, 'Bearer rd-token')
    assert.equal(options.redirect, 'error')
    assert.equal(server.pendingOperation(), 'DMM Cast request')
    assert.equal(calls.at(-1).path, '/torrents/info/RD1')
    await call('cast', { id, video, confirm: true }, 400)
    await call('account', { token: '' }, 400)
    await call('delete', { ...transfer, confirm: true }, 400)
  } finally {
    dmm.finish(
      Response.json({
        status: 'success',
        redirectUrl: 'stremio:///detail/movie/tt1254207/tt1254207',
        message: 'rd-token',
      }),
    )
  }
  assert.deepEqual(await result, { video })
  assert.equal(server.pendingOperation(), '')
  assert(!calls.some((c) => c.path === '/unrestrict/link'))
  await call('account', { token: '' })
  await call('cast', { id, video, confirm: true }, 404)
})

test('DMM refusals and unconfirmed results do not leak credentials, follow URLs or retry', async (t) => {
  const failures = [
    [() => Response.json({ errorMessage: 'rd-token' }, { status: 451 }), /refused/i],
    [() => Response.json({ errorMessage: 'rd-token' }, { status: 422 }), /episode/i],
    [() => Response.json({ errorMessage: 'rd-token' }, { status: 401 }), /credentials|access/i],
    [() => Response.json({ status: 'error', message: 'rd-token' }), /confirm/i],
    [() => Response.json({ status: 'success', redirectUrl: 'https://example.invalid/rd-token' }), /confirm/i],
    [
      () =>
        Response.json({ status: 'success', redirectUrl: 'stremio:///detail/series/tt0903747/tt0903747:1:3' }),
      /episode|destination/i,
    ],
    [() => new Response('<html>rd-token'), /confirm/i],
    [
      () => {
        throw new Error('rd-token')
      },
      /confirm/i,
    ],
    [() => Response.json({}, { status: 429 }), /later/i],
  ]
  let attempts = 0
  const { call } = await setup(t, { dmmRequest: async () => failures[attempts++][0]() })
  await call('account', { token: 'rd-token' })
  await call('select', { id: 'RD1', ids: [24] })
  const { files } = await call('torrent', { id: 'RD1' })
  const request = { id: files[1].id, video: 'movie/tt1254207', confirm: true }
  for (const [, expected] of failures) {
    const { error } = await call('cast', request, 502)
    assert.match(error, expected)
    assert.doesNotMatch(error, /rd-token|example.invalid/)
  }
  assert.equal(attempts, failures.length)
})

test('casting rejects changes to a selected transfer before contacting DMM', async (t) => {
  let sent = false
  let moved = false
  const { call } = await setup(t, {
    dmmRequest: () => {
      sent = true
    },
    transferName: () => (moved ? 'other.mkv' : 'movie.mkv'),
  })
  await call('account', { token: 'test-token' })
  await call('select', { id: 'RD1', ids: [24] })
  const { files } = await call('torrent', { id: 'RD1' })
  moved = true
  const { error } = await call('cast', { id: files[1].id, video: 'movie/tt1254207', confirm: true }, 400)
  assert.match(error, /changed/)
  assert.equal(sent, false)
})

test('local add-on endpoints are gone and loopback media still supports seeking', async (t) => {
  const { app, stream, call } = await setup(t)
  const { rows, state } = await stream()
  assert(!('manifest' in state || 'casts' in state))
  const removed = await fetch(app + '/cast/' + 'a'.repeat(48) + '/manifest.json')
  assert.equal(removed.status, 404)
  assert.equal(removed.headers.get('access-control-allow-origin'), null)
  await call('rotate', {}, 404)
  await call('uncast', {}, 404)
  const { url } = await call('play', rows[0])
  const result = await fetch(app + url, { headers: { Range: 'bytes=2-8' } })
  assert.equal(result.status, 206)
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), movie.subarray(2, 9))
})

test('Prowlarr general queries, Real-Debrid add, explicit file selection and unlock', async (t) => {
  const add = holdRequest()
  const { call, calls, origin } = await setup(t, { onAdd: add.wait })
  const {
    sources: [{ id }],
  } = await call('source', { kind: 'prowlarr', address: origin, key: 'prowlarr-key' })
  const [row] = await call('search', { query: 'test audio', id })
  assert.equal(row.file, 'Track.flac')
  assert.equal(row.playable, false)
  assert.equal(row.addable, true)
  assert.doesNotMatch(JSON.stringify(row), /prowlarr-key/)
  await call('account', { token: 'private-token' })
  const pending = call('add', row)
  await add.started
  try {
    await call('add', row, 400)
    await call('account', { token: '' }, 400)
    await call('delete', { id: 'RD1', confirm: true }, 400)
  } finally {
    add.finish()
  }
  const transfer = await pending
  assert.deepEqual(await call('add', row), transfer)
  const adds = calls.filter((c) => c.path.endsWith('addMagnet'))
  assert.equal(adds.length, 1)
  assert.equal(new URLSearchParams(adds[0].body).get('magnet'), 'magnet:?xt=urn:btih:' + hash)
  assert.equal(adds[0].headers.authorization, 'Bearer private-token')
  assert.equal(calls[1].headers['x-api-key'], 'prowlarr-key')
  assert.equal(calls[1].headers.authorization, undefined)
  assert.equal((await call('library'))[0].id, transfer.id)
  await call('select', { ...transfer, ids: [0] }, 400)
  await call('select', { ...transfer, ids: [24] })
  assert.equal(calls.at(-1).body, 'files=24')
  const { files } = await call('torrent', transfer)
  assert.deepEqual(
    files.map((f) => f.playable),
    [false, true],
  )
  assert.doesNotMatch(JSON.stringify(files), /example\.invalid/)
  await call('play', files[1])
  assert.equal(new URLSearchParams(calls.at(-1).body).get('link'), 'https://example.invalid/selected')
  assert.equal(
    torrentFiles({
      files: [{ selected: 1 }, { selected: 1 }],
      links: ['only one'],
      status: 'downloaded',
    }).some((f) => f.link),
    false,
  )
})

test('folder selection validates the original transfer, hash and returned file handles before sending IDs', async (t) => {
  assert.deepEqual(torrentFiles({ status: 'magnet_conversion' }), [])
  const { call, calls } = await setup(t)
  await call('account', { token: 'test-token' })
  const { files } = await call('torrent', { id: 'RD1' })
  const pick = { id: 'RD1', hash, entries: [files[1].id], confirm: true }
  await call('select', { ...pick, hash: 'f'.repeat(40) }, 400)
  await call('select', { ...pick, id: 'other' }, 400)
  await call('select', { ...pick, confirm: false }, 400)
  await call('select', { ...pick, entries: [files[1].id, files[1].id] }, 400)
  assert(!calls.some((c) => c.path.includes('selectFiles')))
  await call('select', pick)
  assert.equal(calls.at(-1).body, 'files=24')
})

test('restrict local API and save only current connection settings', async (t) => {
  const { configPath } = profile()
  const { app, call, stream } = await setup(t, { configPath })
  await stream()
  assert.equal(existsSync(configPath), false)
  await call('remember', { enabled: true })
  assert.equal('castKey' in JSON.parse(readFileSync(configPath, 'utf8')), false)
  if (process.platform !== 'win32') assert.equal(statSync(configPath).mode & 0o777, 0o600)
  const other = await setup(t, { configPath })
  assert.equal((await other.call('state')).sources.length, 1)
  await call('remember', { enabled: false })
  assert.equal(existsSync(configPath), false)
  assert.equal((await fetch(app + '/api/state')).status, 403)
  const cross = await fetch(app + '/api/state', {
    method: 'POST',
    headers: { origin: 'https://other.invalid', 'content-type': 'application/json', 'x-reelfiles': '1' },
    body: '{}',
  })
  assert.equal(cross.status, 403)
  for (const ip of ['::ffff:127.0.0.1', '::1', '169.254.169.254', '127.0.0.1', '192.168.0.1'])
    assert.equal(publicIP(ip), false)
})

test('saved Prowlarr credentials work after restart and incomplete add-on settings stay locked', async (t) => {
  const { configPath } = profile()
  const { origin, call, calls } = await setup(t, { configPath })
  await call('source', { address: origin + '/private/manifest.json' })
  const { sources } = await call('source', { kind: 'prowlarr', address: origin, key: 'prowlarr-key' })
  await call('remember', { enabled: true })
  const restarted = await setup(t, { configPath })
  const [result] = await restarted.call('search', { id: sources[1].id, query: 'test audio' })
  assert.equal(result.file, 'Track.flac')
  assert.equal(calls.at(-1).headers['x-api-key'], 'prowlarr-key')

  const saved = JSON.parse(readFileSync(configPath, 'utf8'))
  delete saved.sources[0].streamTypes
  const incomplete = JSON.stringify(saved)
  writeFileSync(configPath, incomplete)
  const invalid = await setup(t, { configPath })
  assert((await invalid.call('state')).settingsLocked)
  await invalid.call('remember', { enabled: true }, 400)
  assert.equal(readFileSync(configPath, 'utf8'), incomplete)
})

test('catalog-only add-ons browse supported lists and never handle file searches', async (t) => {
  const { call, addon, calls } = await setup(t)
  const source = await addon('catalogs')
  assert.equal(source.kind, 'catalog')
  assert.deepEqual(source.catalogs, [{ name: 'Popular', type: 'movie', paging: true }])
  const request = { id: source.id, index: 0 }
  const { items, nextSkip } = await call('catalog', request)
  assert.equal(nextSkip, 2)
  assert.deepEqual(
    items.map((item) => [item.id, item.type, item.name]),
    [['tt1254207', 'movie', 'Big Buck Bunny']],
  )
  assert.equal(calls.at(-1).path, '/catalogs/catalog/movie/popular.json')
  await call('catalog', { ...request, skip: nextSkip })
  assert.equal(calls.at(-1).path, '/catalogs/catalog/movie/popular/skip=2.json')
  const count = calls.length
  await call('catalog', { ...request, index: 2 }, 400)
  await call('catalog', { ...request, skip: -1 }, 400)
  await call('search', { id: source.id, video: 'movie/tt1254207', query: 'test' }, 400)
  await call('toggle', request)
  await call('catalog', request, 400)
  assert.equal(calls.length, count)
})

test('mixed lists retain each title type and provider filters survive pagination', async (t) => {
  const { call, addon, calls } = await setup(t)
  const source = await addon('discover')
  const { id, catalogs } = source
  assert.equal(catalogs.length, 3)
  assert.equal(catalogs[0].type, 'mixed')
  assert.deepEqual(catalogs[1].genres, ['1999', 'Action & Drama'])
  assert.equal(catalogs[1].genreRequired, true)
  const timeline = await call('catalog', { id, index: 0 })
  assert.deepEqual(
    timeline.items.map((m) => m.type),
    ['movie', 'series'],
  )
  const count = calls.length
  await call('catalog', { id, index: 1 }, 400)
  await call('catalog', { id, index: 1, genre: '1999&skip=100' }, 400)
  assert.equal(calls.length, count)
  const request = { id, index: 1, genre: 'Action & Drama' }
  const {
    items: [movie],
    nextSkip,
  } = await call('catalog', request)
  assert.equal(movie.poster, 'https://image.tmdb.org/t/p/w342/poster.jpg')
  assert.equal(nextSkip, 1)
  await call('catalog', { ...request, skip: nextSkip })
  assert.equal(calls.at(-1).path, '/discover/catalog/movie/films/genre=Action%20%26%20Drama&skip=1.json')
})

test('TMDB titles resolve through their own catalog on selection before IMDb searches', async (t) => {
  const { call, addon, calls } = await setup(t)
  const { id } = await addon('discover')
  const { items } = await call('catalog', { id, index: 2 })
  assert.equal(calls.length, 2)
  assert.equal(items[0].id, 'tmdb:1396')
  assert.equal(items[0].poster, undefined)
  assert.equal(items[1].id, 'tt0903747')
  const movie = { id, type: 'movie', titleId: 'tmdb:603' }
  assert.equal((await call('catalog-title', movie)).id, 'tt0133093')
  await call('catalog-title', { id, type: 'series', titleId: items[0].id }, 400)
  const count = calls.length
  await call('catalog-title', { ...movie, titleId: 'tmdb:603/anything' }, 400)
  await call('catalog-title', { ...movie, type: '../stream' }, 400)
  await call('toggle', { id })
  await call('catalog-title', movie, 400)
  assert.equal(calls.length, count)
})

test('configured metadata providers resolve unlinked catalog cards only when selected', async (t) => {
  const requests = []
  const { call, addon } = await setup(t, {
    metadataRequest: async (address) => {
      const { pathname } = new URL(address)
      requests.push(pathname)
      if (pathname === '/3/authentication') return { success: true }
      if (pathname === '/v4/login') return { data: { token: 'token' } }
      if (pathname === '/3/tv/1396')
        return { id: 1396, name: 'Breaking Bad', external_ids: { imdb_id: 'tt0903747' } }
      if (pathname === '/v4/series/81189/extended')
        return { data: { id: 81189, name: 'Breaking Bad', remoteIds: [{ id: 'tt0903747' }] } }
      throw Error('Unexpected request')
    },
  })
  const { id } = await addon('discover')
  await call('metadata-settings', { tmdbKey: 'fixture', tvdbKey: 'fixture' })
  const { items } = await call('catalog', { id, index: 2 })
  assert.deepEqual(
    items.map((item) => item.id),
    ['tmdb:1396', 'tt0903747', 'tvdb:81189'],
  )
  assert.deepEqual(requests, ['/3/authentication', '/v4/login'])
  for (const titleId of ['tmdb:1396', 'tvdb:81189']) {
    assert.deepEqual(await call('catalog-title', { id, type: 'series', titleId }), { id: 'tt0903747' })
  }
  assert.deepEqual(requests.slice(2), ['/3/tv/1396', '/v4/series/81189/extended'])
})

test('mixed add-ons provide both catalogs and files, restricted to supported types', async (t) => {
  const { call, addon, calls } = await setup(t)
  const source = await addon('both')
  assert.equal(source.kind, 'addon')
  assert.deepEqual(source.streamTypes, ['movie'])
  assert.equal(source.catalogs.length, 1)
  const {
    items: [movie],
    nextSkip,
  } = await call('catalog', { id: source.id, index: 0 })
  assert.equal(nextSkip, null)
  const [result] = await call('search', { id: source.id, video: 'movie/' + movie.id, query: movie.name })
  assert.equal(result.addable, true)
  const count = calls.length
  await call('search', { id: source.id, video: 'series/tt0903747:1:2', query: 'test' }, 400)
  assert.equal(calls.length, count)
})

test('Quick Add offers distinct stream and catalog presets without contacting any provider', async (t) => {
  const { call, calls } = await setup(t)
  const { quickAdd, sources } = await call('state')
  assert.equal(sources.length, 0)
  assert.equal(new Set(quickAdd.map((p) => p.name)).size, quickAdd.length)
  assert.ok(quickAdd.every((p) => !('address' in p)))
  assert.equal(quickAdd.find((p) => p.name === 'TorrentClaw').group, 'Both')
  for (const name of [
    'Comet',
    'MediaFusion',
    'SK/CZ Torrents',
    'CZ Dabing & Streaming',
    'The Movie Database (TMDB)',
    'Criterion Collection',
    'Torrentio',
    'TorrentsDB',
    'Peerflix',
    'Streaming Catalogs',
    'IMDb Popular',
    'Public Domain Movies',
  ])
    assert.ok(quickAdd.some((p) => p.name === name))
  await call('source', { preset: 'not-a-provider' }, 400)
  assert.equal(calls.length, 0)
})

test('direct links require confirmation and a supported host, with a manual magnet fallback', async (t) => {
  const { call, calls, stream } = await setup(t)
  const { state, rows } = await stream()
  const [direct, other, hybrid] = await call('search', {
    id: state.sources[0].id,
    video: 'movie/tt0123456',
    query: 'test',
  })
  assert.equal(direct.linkHost, 'cdn.host.example')
  assert.doesNotMatch(JSON.stringify(direct), /ticket=private/)
  assert.equal(hybrid.linkHost, undefined)
  await call('save-link', { id: direct.id, confirm: true }, 400)
  await call('account', { token: 'private-token' })
  await call('save-link', { id: direct.id }, 400)
  await call('save-link', { id: rows[1].id, confirm: true }, 400)
  await call('save-link', { id: other.id, confirm: true }, 400)
  await call('save-link', { id: hybrid.id, confirm: true }, 400)
  assert(!calls.some((c) => c.path === '/unrestrict/link'))
  assert.deepEqual(
    await call('save-link', { id: direct.id, confirm: true, url: 'https://nothost.example' }),
    { saved: true },
  )
  const unlocks = calls.filter((c) => c.path === '/unrestrict/link')
  assert.equal(unlocks.length, 1)
  assert.equal(
    new URLSearchParams(unlocks[0].body).get('link'),
    'https://cdn.host.example/video?ticket=private',
  )
  await call('add', { id: other.id, magnet: hash }, 400)
  await call('add', { id: other.id, magnet: 'https://host.example/movie', confirm: true }, 400)
  await call('add', { id: hybrid.id, magnet: 'f'.repeat(40), confirm: true }, 400)
  assert(!calls.some((c) => c.path === '/torrents/addMagnet'))
  assert.deepEqual(await call('add', { id: other.id, magnet: hash, confirm: true }), { id: 'RD1' })
  assert.equal(new URLSearchParams(calls.at(-1).body).get('magnet'), 'magnet:?xt=urn:btih:' + hash)
  await call('add', { id: other.id, magnet: hash, confirm: true })
  assert.equal(calls.filter((c) => c.path === '/torrents/addMagnet').length, 1)
  await call('add', { id: other.id, magnet: 'f'.repeat(40), confirm: true })
  assert.equal(calls.filter((c) => c.path === '/torrents/addMagnet').length, 2)
})

test('preview a complete Prowlarr torrent or magnet before adding, then reuse the grab', async (t) => {
  const { call, calls, origin } = await setup(t)
  const {
    sources: [{ id }],
  } = await call('source', { kind: 'prowlarr', address: origin, key: 'prowlarr-key' })
  const [pack] = await call('search', { id, query: 'pack' })
  const before = calls.length
  assert.deepEqual(await call('folder', { id: pack.id }), [])
  assert.equal(calls.length, before)
  const preview = await call('preview', { id: pack.id })
  assert.deepEqual(await call('folder', { id: pack.id }), preview.files)
  assert.deepEqual(preview.row.contents, { count: 2, videos: 1, bytes: 10 })
  assert.deepEqual(
    preview.files.map((f) => [f.file.replaceAll('\\', '/'), f.bytes]),
    [
      ['Pack/a.mkv', 8],
      ['Pack/b.srt', 2],
    ],
  )
  assert.match(preview.row.hash, /^[a-f0-9]{40}$/)
  assert.doesNotMatch(JSON.stringify(preview), /prowlarr-key|file.torrent/)
  const [audio] = await call('search', { id, query: 'test audio' })
  const magnet = await call('preview', { id: audio.id })
  assert.equal(magnet.row.hash, hash)
  assert.equal(magnet.row.canGrab, false)
  assert.deepEqual(magnet.files, [])
  assert(!calls.some((c) => c.path.startsWith('/torrents/')))
  await call('account', { token: 'private-token' })
  await call('add', pack)
  assert.equal(calls.at(-1).method, 'PUT')
  assert.equal(calls.at(-1).path, '/torrents/addTorrent')
  assert.equal(calls.filter((c) => c.path === '/file.torrent').length, 1)
})

test('library and StremThru checks stay read-only and use separate credentials', async (t) => {
  const { call, origin, stream, calls } = await setup(t)
  const {
    rows: [file],
  } = await stream()
  await call('account', { token: 'rd-private' })
  const state = await call('checker', { address: origin, username: 'user', password: 'proxy-secret' })
  assert.equal(state.checker, true)
  assert.doesNotMatch(JSON.stringify(state), /proxy-secret|rd-private/)
  for (let i = 0; i < 2; i++) assert.equal((await call('matches'))[file.hash].id, 'RD1')
  assert.equal(calls.filter((c) => c.path.startsWith('/torrents?')).length, 1)
  await call('matches', { refresh: true })
  const cache = await call('cache', { ids: [file.id, file.id] })
  assert.deepEqual(cache, { [hash]: { cached: true, files: [{ file: 'Pack/a.mkv', bytes: 10 }] } })
  for (const c of calls.filter((c) => c.path.startsWith('/v0/'))) {
    assert.equal(c.headers['x-stremthru-store-name'], 'realdebrid')
    assert.equal(
      c.headers['x-stremthru-authorization'],
      'Basic ' + Buffer.from('user:proxy-secret').toString('base64'),
    )
    assert.equal(c.headers.authorization, undefined)
  }
  assert(calls.every((c) => c.method === 'GET'))
  await call('checker', { remove: true })
  await call('cache', { ids: [file.id] }, 400)
  await call('account', { token: '' })
  await call('matches', {}, 400)
})

test('delete requires confirmation and invalidates only files of the deleted transfer', async (t) => {
  const { call, stream, calls, app } = await setup(t)
  const {
    rows: [row],
  } = await stream()
  await call('account', { token: 'rd-token' })
  const transfer = await call('add', row)
  await call('select', { ...transfer, ids: [24] })
  const { files } = await call('torrent', transfer)
  const { url } = await call('play', files[1])
  await call('delete', transfer, 400)
  await call('delete', { id: '../RD1', confirm: true }, 400)
  await call('delete', { id: 'missing', confirm: true }, 502)
  await call('delete', { ...transfer, confirm: true })
  assert.equal(calls.at(-1).method, 'DELETE')
  assert.equal(calls.at(-1).path, '/torrents/delete/RD1')
  assert.equal(calls.at(-1).headers.authorization, 'Bearer rd-token')
  await call('play', row)
  assert.equal((await fetch(app + url)).status, 404)
  await call('play', files[1], 404)
  await call('add', row)
  assert.equal(calls.filter((c) => c.path.endsWith('/addMagnet')).length, 2)
})

test('desktop players receive only a local stream address and an allowed player name', async (t) => {
  const launches = []
  const { call, stream, app } = await setup(t, { launchPlayer: (...args) => launches.push(args) })
  const {
    rows: [{ id }],
    state,
  } = await stream()
  assert.equal(state.desktop, true)
  await call('player', { id, player: 'other' }, 400)
  for (const player of ['vlc', 'mpv']) await call('player', { player, id, url: 'https://example.invalid' })
  assert.deepEqual(launches, [
    ['vlc', app + '/media/' + id],
    ['mpv', app + '/media/' + id],
  ])
  const res = await fetch(launches[0][1], { headers: { Range: 'bytes=0-5' } })
  assert.equal(res.status, 206)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), movie.subarray(0, 6))
})

test('ZIP streams both original media files in selection order and consumes its ticket', async (t) => {
  const { app, stream, call } = await setup(t)
  const { rows } = await stream()
  const ids = rows.slice(0, 2).map((r) => r.id)
  await call('download', { zip: true, ids: [] }, 400)
  await call('download', { zip: true, ids: [ids[0], ids[0]] }, 400)
  const { url, id } = await call('download', { ids, zip: true })
  const result = await fetch(app + url)
  assert.equal(result.headers.get('content-type'), 'application/zip')
  const archive = Buffer.from(await result.arrayBuffer())
  assert.equal(archive.readUInt32LE(0), 0x04034b50)
  assert.equal(archive.readUInt16LE(archive.length - 12), 2)
  const pos = archive.indexOf(movie)
  assert(pos > 0 && archive.indexOf(movie, pos + movie.length) > pos)
  assert(archive.includes('001 - test.mkv'))
  const status = await call('download-status', { id })
  assert.equal(status.state, 'sent')
  assert.equal(status.sent, archive.length)
  assert.equal((await fetch(app + url)).status, 404)
})

async function liveFixture(t, options = {}) {
  const calls = []
  let selected = false
  let pages = 0
  const files = [{ id: 1, path: '/Episode.mkv', bytes: 123 }]
  const rdBase = await listen(
    t,
    createServer(async (req, res) => {
      await capture(req, calls)
      const json = (data) => res.end(JSON.stringify(data))
      const path = req.url.split('?')[0]
      if (path === '/user') return json({ id: 'local' })
      if (path === '/torrents') {
        pages++
        return json(options.library?.(pages) || [])
      }
      if (path === '/torrents/addMagnet') {
        res.statusCode = options.created ?? 201
        return json({ id: 'TEMP' })
      }
      if (path === '/torrents/info/TEMP') {
        await options.onInfo?.()
        if (options.failRead) {
          res.statusCode = 503
          return res.end()
        }
        return json({
          id: 'TEMP',
          hash: options.hash || hash,
          files,
          links: ['private-link'],
          progress: selected ? (options.progress ?? 100) : 0,
          status: selected ? options.status || 'downloaded' : 'waiting_files_selection',
        })
      }
      if (path === '/torrents/selectFiles/TEMP') {
        selected = true
        res.statusCode = options.select ?? 204
        return res.end()
      }
      if (path === '/torrents/delete/TEMP') {
        res.statusCode = options.cleanup ?? 204
        return res.end()
      }
      res.statusCode = 404
      res.end()
    }),
  )
  const { call, stream } = await setup(t, { rdBase })
  const {
    rows: [file],
  } = await stream()
  await call('account', { token: 'simulation' })
  return { call, calls, request: { id: file.id, hash, confirm: true } }
}

test('the library reads every transfer page without a client paging flag', async (t) => {
  const transfers = Array.from({ length: 101 }, (_, i) => ({
    id: 'T' + i,
    filename: 'File ' + i,
    status: 'downloaded',
  }))
  const { call, calls } = await liveFixture(t, {
    library: (page) => transfers.slice((page - 1) * 100, page * 100),
  })
  const rows = await call('library')
  assert.deepEqual(
    rows.map((row) => row.id),
    transfers.map((t) => t.id),
  )
  assert.deepEqual(
    calls.filter((c) => c.path.startsWith('/torrents?')).map((c) => c.path),
    ['/torrents?limit=100&page=1', '/torrents?limit=100&page=2'],
  )
})

test('live tests require a confirmed single result and bypass stale library matches', async (t) => {
  const original = { id: 'KEEP', hash, status: 'downloaded' }
  const { call, calls, request } = await liveFixture(t, { library: (page) => (page === 1 ? [] : [original]) })
  await call('live-test', { ...request, confirm: false }, 400)
  await call('live-test', { ...request, hash: 'a'.repeat(40) }, 400)
  await call('live-test', { ...request, ids: [request.id] }, 400)
  assert.equal(calls.length, 1)
  assert.deepEqual(await call('matches'), {})
  const data = await call('live-test', request)
  assert.equal(data.existing.id, 'KEEP')
  assert(calls.every((c) => c.method === 'GET'))
})

test('temporary transfer uses its own ID, blocks overlapping operations and cleans up', async (t) => {
  const info = holdRequest()
  const { call, calls, request } = await liveFixture(t, { onInfo: info.wait })
  const result = call('live-test', request)
  await info.started
  try {
    await call('live-test', request, 400)
    await call('add', request, 400)
    await call('account', { token: '' }, 400)
    await call('delete', { id: 'TEMP', confirm: true }, 400)
  } finally {
    info.finish()
  }
  const data = await result
  assert.equal(data.ready, true)
  assert.deepEqual(data.files, [{ file: '/Episode.mkv', bytes: 123 }])
  assert.doesNotMatch(JSON.stringify(data), /private-link|simulation/)
  const writes = calls.filter((c) => c.method !== 'GET')
  assert.deepEqual(
    writes.map((c) => [c.method, c.path]),
    [
      ['POST', '/torrents/addMagnet'],
      ['POST', '/torrents/selectFiles/TEMP'],
      ['DELETE', '/torrents/delete/TEMP'],
    ],
  )
  assert.equal(new URLSearchParams(writes[0].body).get('magnet'), 'magnet:?xt=urn:btih:' + hash)
  assert.equal(writes[1].body, 'files=all')
  await call('library')
})

test('a live test never selects or deletes an unverified, reused or unconfirmed transfer', async (t) => {
  for (const options of [
    { created: 200 },
    { library: () => [{ id: 'TEMP', hash: 'a'.repeat(40), status: 'downloaded' }] },
    { hash: 'b'.repeat(40) },
    { failRead: true },
  ]) {
    const { call, calls, request } = await liveFixture(t, options)
    const result = await call('live-test', request, 400)
    assert.match(result.error, /library|removed/i)
    assert(!calls.some((c) => c.method === 'DELETE' || c.path.includes('selectFiles')))
  }
})

test('only completed live tests count as ready and a failed cleanup identifies the transfer', async (t) => {
  for (const options of [
    { status: 'downloading', progress: 1 },
    { status: 'queued' },
    { progress: 99 },
    { select: 429 },
    { cleanup: 503 },
  ]) {
    const { call, calls, request } = await liveFixture(t, options)
    const data = await call('live-test', request, options.select || options.cleanup ? 400 : 200)
    if (options.cleanup) assert.match(data.error, /check transfer TEMP/i)
    else if (options.select) assert.match(data.error, /removed.*429/i)
    else assert.equal(data.ready, false)
    assert.equal(calls.at(-1).method, 'DELETE')
    assert.equal(calls.at(-1).path, '/torrents/delete/TEMP')
  }
})

test('desktop protects browser-saved settings and failed encryption never commits a toggle', async (t) => {
  const { configPath } = profile()
  const first = await setup(t, { configPath })
  await first.stream()
  await first.call('account', { token: 'old-key' })
  await first.call('remember', { enabled: true })
  const vault = new Map()
  let available = true
  const storage = {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (value) => {
      const key = String(vault.size)
      vault.set(key, value)
      return Buffer.from(key)
    },
    decryptStringAsync: async (value) => ({ result: vault.get(value.toString()) }),
  }
  const { call } = await setup(t, { configPath, storage })
  const state = await call('state')
  assert(state.protectedSettings && state.connected && state.remember)
  const copy = readFileSync(configPath, 'utf8')
  assert.doesNotMatch(copy, /old-key|private|manifest/)
  available = false
  await call('toggle', { id: state.sources[0].id }, 400)
  assert((await call('state')).sources[0].enabled)
  assert.equal(readFileSync(configPath, 'utf8'), copy)
  const restart = await setup(t, { configPath, storage })
  assert((await restart.call('state')).connected)
  const web = await setup(t, { configPath })
  assert((await web.call('state')).settingsLocked)
  await web.call('remember', { enabled: true }, 400)
  assert.equal(readFileSync(configPath, 'utf8'), copy)
})

test('malformed settings are preserved while a temporary session stays usable', async (t) => {
  const { configPath } = profile()
  writeFileSync(configPath, '{invalid')
  const { call, stream } = await setup(t, { configPath })
  assert((await call('state')).settingsWarning)
  assert((await stream()).rows.length)
  await call('remember', { enabled: true }, 400)
  assert.equal(readFileSync(configPath, 'utf8'), '{invalid')
})

test('a separate transfer requires a confirmed missing file and never removes or selects the original', async (t) => {
  const { call, stream, calls } = await setup(t)
  const {
    rows: [row],
  } = await stream()
  await call('account', { token: 'user' })
  const transfer = await call('add', row)
  await call('select', { ...transfer, ids: [24] })
  const { files } = await call('torrent', transfer)
  calls.length = 0
  await call('additional', { id: files[0].id }, 400)
  await call('additional', { id: files[1].id, confirm: true }, 400)
  assert.equal(calls.length, 0)
  const result = await call('additional', { id: files[0].id, confirm: true }, 400)
  assert.match(result.error, /original was kept/)
  assert.deepEqual(
    calls.map((c) => c.path),
    ['/torrents/info/RD1', '/torrents/addMagnet'],
  )
})

test('download tickets count original bytes, stop on cancel and accept a large ZIP selection', async (t) => {
  const { app, call, stream } = await setup(t)
  const {
    rows: [row],
    state,
  } = await stream()
  const ticket = await call('download', { ids: [row.id] })
  assert.deepEqual(Buffer.from(await (await fetch(app + ticket.url)).arrayBuffer()), movie)
  const progress = await call('download-status', { id: ticket.id })
  assert.equal(progress.state, 'sent')
  assert.equal(progress.sent, movie.length)
  const rows = await call('search', { id: state.sources[0].id, video: 'movie/tt0000020', query: 'large' })
  const ids = rows.map((row) => row.id)
  assert(Buffer.byteLength(JSON.stringify({ ids, zip: true })) > 64000)
  const large = await call('download', { ids, zip: true })
  const stopped = await call('download-status', { id: large.id, cancel: true })
  assert.equal(stopped.state, 'cancelled')
  assert.equal((await fetch(app + large.url)).status, 404)
})
