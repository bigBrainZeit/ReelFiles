import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../src/server.js'

const movie = { type: 'movie', id: 'tt1160419' }
const series = { type: 'series', id: 'tt0903747' }
const hit = { ...movie, name: 'Dune', year: 2021 }
const tmdb = { id: 438631, title: 'Duna', original_title: 'Dune', external_ids: { imdb_id: movie.id } }
const storage = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (value) => Buffer.from(value),
  decryptStringAsync: async (bytes) => ({ result: bytes.toString() }),
}
async function start(t, metadataRequest, configPath) {
  const app = createApp({ metadataRequest, configPath, storage })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port + '/api/'
  const close = () => new Promise((resolve) => app.close(resolve))
  t.after(() => app.listening && close())
  async function api(route, body = {}, status = 200) {
    const res = await fetch(base + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-reelfiles': '1' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, status, JSON.stringify(data))
    return data
  }
  return { api, close }
}

test('Cinemeta normalizes title, specials and episode details in one shared request', async (t) => {
  let calls = 0
  const { api } = await start(t, async (address) => {
    calls++
    assert.equal(address, 'https://v3-cinemeta.strem.io/meta/series/tt0903747.json')
    return {
      meta: {
        ...series,
        name: 'Breaking Bad',
        moviedb_id: 1396,
        tvdb_id: 81189,
        releaseInfo: '2008–2013',
        runtime: '49 min',
        videos: [
          { season: 1, number: 1, name: 'Pilot' },
          {
            season: 0,
            episode: 2,
            name: 'Special',
            overview: 'Behind the scenes',
            released: '2010-03-19T00:00:00Z',
            thumbnail: 'https://episodes.metahub.space/special.jpg',
            runtime: 11,
          },
        ],
      },
    }
  })
  assert.equal((await api('state')).metadata.provider, 'Cinemeta')
  const [detail, episodes] = await Promise.all([
    api('title', { ...series, season: 0, episode: 2 }),
    api('episodes', { id: series.id, season: 0 }),
  ])
  assert.equal(detail.runtimeMinutes, 49)
  assert.equal(detail.tvdbId, '81189')
  assert.equal(detail.tmdbId, '1396')
  assert.deepEqual(detail.seasons, [0, 1])
  assert.equal(detail.episodes, undefined)
  assert.equal(episodes.length, 1)
  assert.deepEqual(detail.episodeInfo, episodes[0])
  assert.equal(episodes[0].released, '2010-03-19')
  assert.equal(episodes[0].description, 'Behind the scenes')
  assert.equal(episodes[0].runtimeMinutes, 11)
  assert.equal((await api('episodes', { id: series.id }))[0].name, 'Pilot')
  await api('episodes', { id: series.id, season: -1 }, 400)
  await api('title', { ...series, id: '../movie' }, 400)
  await api('titles', { query: 'Dune', type: 'general' }, 400)
  assert.equal(calls, 1)
})

test('verified settings follow Remember, failed updates are atomic and API responses never echo credentials', async (t) => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'reelfiles-keys-'))
  const path = join(dir.path, 'settings.json')
  const keys = { tmdbToken: 'fixture-token', tvdbKey: 'fixture-tvdb', tvdbPin: 'fixture-pin' }
  const request = async (address, options) => {
    if (address.endsWith('/login')) {
      assert.deepEqual(JSON.parse(options.body), { apikey: keys.tvdbKey, pin: keys.tvdbPin })
      return { data: { token: 'fixture-login' } }
    }
    if (address.includes('bad-key')) throw Error('bad-key must not appear')
    if (address.includes('new-key')) assert.equal(options.headers.Authorization, undefined)
    else assert.equal(options.headers.Authorization, 'Bearer ' + keys.tmdbToken)
    return { success: true }
  }
  const { api, close } = await start(t, request, path)
  await api('metadata-settings', { tmdbKey: 'key', tmdbToken: 'token' }, 400)
  await api('metadata-settings', { tvdbPin: 'orphan' }, 400)
  await api('metadata-settings', { order: ['cinemeta', 'tvdb', 'tvdb'] }, 400)
  await api('metadata-settings', { language: 'en&x=y' }, 400)
  const state = await api('metadata-settings', {
    ...keys,
    language: 'sk',
    order: ['tvdb', 'tmdb', 'cinemeta'],
  })
  assert.equal(state.metadata.provider, 'TVDB')
  assert.equal(state.metadata.tmdb, 'token')
  assert.equal(state.metadata.pin, true)
  assert.doesNotMatch(JSON.stringify(state), /fixture-/)
  assert.equal(existsSync(path), false)
  const error = await api('metadata-settings', { tmdbKey: 'bad-key' }, 502)
  assert.doesNotMatch(error.error, /bad-key/)
  assert.deepEqual((await api('state')).metadata, state.metadata)
  await api('remember', { enabled: true })
  assert.ok(JSON.parse(readFileSync(path)).encrypted)
  await close()
  const restarted = await start(t, request, path)
  const saved = (await restarted.api('state')).metadata
  assert.deepEqual(saved, { ...state.metadata, revision: 0 })
  const changed = await restarted.api('metadata-settings', { tmdbKey: 'new-key', removeTvdb: true })
  assert.equal(changed.metadata.provider, 'TMDB')
  assert.equal(changed.metadata.tmdb, 'key')
  assert.equal(changed.metadata.pin, false)
  const removed = await restarted.api('metadata-settings', { removeTmdb: true })
  assert.equal(removed.metadata.provider, 'Cinemeta')
  await restarted.api('remember', { enabled: false })
  assert.equal(existsSync(path), false)
  await restarted.close()
})

test('selected titles share native and IMDb keys across restarts, expire after one day and respect provider, language and clear', async (t) => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'reelfiles-titles-'))
  const path = join(dir.path, 'settings.json')
  const cache = join(dir.path, 'titles.sqlite')
  const calls = []
  const request = async (address) => {
    const url = new URL(address)
    if (url.pathname.endsWith('/authentication')) return { success: true }
    calls.push(url.pathname)
    if (url.pathname.includes('/search/')) return { results: [tmdb] }
    if (url.pathname.includes('/find/')) return { movie_results: [tmdb] }
    if (url.pathname.startsWith('/meta/')) return { meta: hit }
    if (url.pathname.endsWith('/438631'))
      return { ...tmdb, title: url.searchParams.get('language') === 'sk' ? 'Duna' : 'Dune' }
    throw Error('unexpected path')
  }
  let app = await start(t, request, path)
  await app.api('metadata-settings', { tmdbKey: 'fixture-secret', language: 'sk' })
  const result = await app.api('titles', { type: 'movie', query: 'private-query' })
  assert.equal(result[0].tmdbId, '438631')
  assert.equal((await app.api('metadata-cache')).count, 0)
  assert.equal((await app.api('title', { type: 'movie', tmdbId: '438631' })).id, movie.id)
  await app.close()
  app = await start(t, request, path)
  await app.api('metadata-settings', { tmdbKey: 'fixture-secret', language: 'sk' })
  assert.equal((await app.api('title', movie)).name, 'Duna')
  assert.equal((await app.api('titles', { type: 'movie', query: 'tmdb:438631' }))[0].name, 'Duna')
  assert.deepEqual(calls, ['/3/search/movie', '/3/movie/438631'])
  await app.api('metadata-settings', { language: 'en' })
  assert.equal((await app.api('title', movie)).name, 'Dune')
  await app.api('metadata-settings', { order: ['cinemeta', 'tvdb', 'tmdb'] })
  assert.equal((await app.api('title', movie)).provider, 'Cinemeta')
  assert.equal((await app.api('metadata-cache')).count, 3)
  assert.doesNotMatch(readFileSync(cache).toString(), /fixture-secret|private-query/)
  const db = new DatabaseSync(cache)
  db.exec('UPDATE titles SET saved=0')
  db.close()
  await app.api('title', movie)
  assert.equal(calls.filter((p) => p.startsWith('/meta/')).length, 2)
  assert.equal((await app.api('metadata-cache')).count, 1)
  assert.equal((await app.api('metadata-cache', { clear: true })).count, 0)
  await app.close()
})

test('unavailable providers and wrong IDs fall through without replacing the selected IMDb identity', async (t) => {
  const { api } = await start(t, async (address) => {
    const path = new URL(address).pathname
    if (path.endsWith('/authentication')) return { success: true }
    if (path.includes('/search/')) throw Error('offline')
    if (path.startsWith('/catalog/')) return { metas: [hit] }
    if (path.includes('/find/')) return { movie_results: [tmdb] }
    if (path.endsWith('/438631')) return { ...tmdb, external_ids: { imdb_id: 'tt9999999' } }
    return { meta: hit }
  })
  await api('metadata-settings', { tmdbToken: 'injected' })
  const [card] = await api('titles', { query: 'Dune', type: 'movie' })
  assert.equal(card.provider, 'Cinemeta')
  assert.match(card.metadataWarning, /TMDB unavailable/)
  assert.equal((await api('title', movie)).provider, 'Cinemeta')
  const [direct] = await api('titles', { query: 'https://www.imdb.com/title/tt9999998/', type: 'movie' })
  assert.equal(direct.id, 'tt9999998')
  assert.equal(direct.name, 'tt9999998')
})

test('clearing metadata during a provider fallback stops late title and season cache writes', async (t) => {
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  const { api } = await start(t, async (address) => {
    if (address.includes('authentication')) return { success: true }
    if (address.includes('/find/')) {
      started.resolve()
      return pending.promise
    }
    return { meta: { ...series, name: 'Test', videos: [{ season: 1, episode: 1, name: 'Pilot' }] } }
  })
  await api('metadata-settings', { tmdbKey: 'fake' })
  const old = api('title', { ...series, season: 1, episode: 1 })
  await started.promise
  await api('metadata-cache', { clear: true })
  pending.resolve({ tv_results: [] })
  assert.equal((await old).episodeInfo.name, 'Pilot')
  assert.equal((await api('metadata-cache')).count, 0)
})

test('a manually selected episode missing from the first season listing falls back independently', async (t) => {
  const { api } = await start(t, async (address) => {
    const path = new URL(address).pathname
    if (path.endsWith('/authentication')) return { success: true }
    if (path.includes('/find/')) return { tv_results: [{ id: 1396 }] }
    if (path.endsWith('/tv/1396'))
      return { name: 'Breaking Bad', id: 1396, external_ids: { imdb_id: series.id } }
    if (path.endsWith('/season/1')) return { episodes: [{ episode_number: 1, name: 'Pilot' }] }
    return { meta: { ...series, name: 'Breaking Bad', videos: [{ season: 1, episode: 2, name: 'Next' }] } }
  })
  await api('metadata-settings', { tmdbKey: 'fixture' })
  const result = await api('title', { ...series, season: 1, episode: 2 })
  assert.equal(result.provider, 'TMDB')
  assert.equal(result.episodeInfo.name, 'Next')
  assert.equal(result.episodeInfo.provider, 'Cinemeta')
  assert.equal((await api('episodes', { ...series, season: 1 }))[0].name, 'Pilot')
})
