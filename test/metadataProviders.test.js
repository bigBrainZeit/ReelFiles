import test from 'node:test'
import assert from 'node:assert/strict'
import { tmdbProvider, tvdbProvider } from '../src/metadataProviders.js'

test('TMDB bearer search stays lightweight and enriches the selected movie by native ID', async () => {
  const calls = []
  const movie = { id: 438631, title: 'Duna', original_title: 'Dune', release_date: '2021-09-15' }
  const provider = tmdbProvider(
    { language: 'cs', tmdbToken: 'token', tmdbKey: 'unused' },
    async (url, { headers }) => {
      const { pathname, searchParams } = new URL(url)
      calls.push({ url, headers, searchParams })
      if (pathname === '/3/authentication') return { success: true }
      if (pathname === '/3/search/movie') return { results: [movie, { id: 5, title: 'Other' }] }
      if (pathname === '/3/movie/438631')
        return {
          ...movie,
          external_ids: { imdb_id: 'tt1160419' },
          runtime: 155,
          poster_path: '/poster.jpg',
          vote_average: 7.93,
          genres: [{ name: 'Sci-fi' }],
          credits: { cast: [{ name: 'Actor' }], crew: [{ name: 'Director', job: 'Director' }] },
          videos: {
            results: [
              { site: 'YouTube', type: 'Trailer', key: '../unsafe' },
              { site: 'YouTube', type: 'Trailer', key: '123456789ab' },
            ],
          },
          alternative_titles: { titles: [{ title: 'Dune: Part One' }] },
          translations: {
            translations: [{ iso_639_1: 'en', data: { title: 'Dune', overview: 'Fallback' } }],
          },
        }
    },
  )
  await provider.check()
  const results = await provider.search('movie', 'Dune & more')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].searchParams.get('query'), 'Dune & more')
  assert.equal(results[0].tmdbId, '438631')
  assert.equal(results[0].id, undefined)
  const film = await provider.title('movie', results[0])
  assert.equal(calls.length, 3)
  for (const { url, headers } of calls) {
    assert.equal(new URL(url).origin, 'https://api.themoviedb.org')
    assert.doesNotMatch(url, /token|api_key|unused/)
    assert.equal(headers.Authorization, 'Bearer token')
  }
  assert.equal(calls[2].searchParams.get('language'), 'cs')
  assert.match(calls[2].searchParams.get('append_to_response'), /external_ids/)
  assert.equal(film.id, 'tt1160419')
  assert.equal(film.year, '2021')
  assert.equal(film.runtime, '155 min')
  assert.equal(film.rating, '7.9')
  assert.equal(film.ratingSource, 'TMDB')
  assert.deepEqual(film.aliases, ['Dune', 'Dune: Part One'])
  assert.deepEqual(film.genres, ['Sci-fi'])
  assert.deepEqual(film.cast, ['Actor'])
  assert.equal(film.director, 'Director')
  assert.equal(film.description, 'Fallback')
  assert.equal(film.trailer, '123456789ab')
  assert.equal(film.poster, 'https://image.tmdb.org/t/p/w342/poster.jpg')
})

test('TMDB v3 key lookup picks the series by IMDb ID and preserves specials', async () => {
  const calls = []
  const provider = tmdbProvider({ tmdbKey: 'key' }, async (url) => {
    const { pathname } = new URL(url)
    calls.push(new URL(url))
    if (pathname === '/3/find/tt1234567') return { movie_results: [{ id: 3 }], tv_results: [{ id: 4 }] }
    if (pathname === '/3/tv/4')
      return {
        id: 4,
        name: 'Series',
        external_ids: { imdb_id: 'tt1234567', tvdb_id: 5 },
        episode_run_time: [42],
        seasons: [{ season_number: 1 }, { season_number: 0 }],
      }
    if (pathname === '/3/tv/4/season/0')
      return {
        episodes: [
          { episode_number: 1, season_number: 0, name: 'Special', runtime: 52, still_path: '/still.jpg' },
          { episode_number: 2, season_number: 1 },
          { episode_number: 2, season_number: 0, show_id: 9 },
        ],
      }
  })
  const title = await provider.title('series', { id: 'tt1234567' })
  assert.equal(title.tvdbId, '5')
  assert.equal(title.runtimeMinutes, 42)
  assert.deepEqual(title.seasons, [0, 1])
  const episodes = await provider.episodes(title, 0)
  assert.equal(episodes.length, 1)
  assert.equal(episodes[0].runtimeMinutes, 52)
  assert.equal(episodes[0].thumbnail, 'https://image.tmdb.org/t/p/w300/still.jpg')
  assert.equal(calls[0].searchParams.get('external_source'), 'imdb_id')
  assert.ok(calls.every((url) => url.searchParams.get('api_key') === 'key'))
  assert.equal(await provider.title('series', { id: 'tt9999999', tmdbId: '4' }), null)
})

test('TheTVDB translates search and extended records, scopes identities, and never treats popularity as a rating', async () => {
  const calls = []
  const provider = tvdbProvider(
    { tvdbKey: 'private', tvdbPin: 'pin', language: 'sk' },
    async (url, options) => {
      const { pathname } = new URL(url)
      calls.push({ url, options })
      if (pathname === '/v4/login') return { data: { token: 'session' } }
      if (pathname === '/v4/search')
        return {
          data: [
            {
              type: 'series',
              tvdb_id: '3',
              name: 'Series',
              year: '2018',
              translations: { slk: 'Seriál' },
              remote_ids: [{ id: 'tt1234567', sourceName: 'IMDB' }],
            },
            { type: 'movie', tvdb_id: '4', name: 'Movie' },
          ],
        }
      if (pathname === '/v4/search/remoteid/tt1234567')
        return { data: [{ movie: { id: 4 } }, { series: { id: 3 } }] }
      if (pathname === '/v4/series/3/extended')
        return {
          data: {
            id: 3,
            name: 'Series',
            firstAired: '2018-01-03',
            score: 42000,
            averageRuntime: 45,
            defaultSeasonType: 1,
            remoteIds: [
              { id: 'tt1234567', sourceName: 'IMDB' },
              { id: '12', sourceName: 'TheMovieDB.com' },
            ],
            translations: {
              nameTranslations: [{ language: 'slk', name: 'Seriál' }],
              overviewTranslations: [{ language: 'slk', overview: 'Popis' }],
            },
            aliases: [{ name: 'Another title' }],
            seasons: [
              { number: 0, type: { id: 1 } },
              { number: 1, type: { id: 1 } },
              { number: 5, type: { id: 2 } },
            ],
            characters: [{ peopleType: 'Actor', personName: 'Actor' }],
            trailers: [
              { url: 'https://example.org/?v=123456789ab' },
              { url: 'https://youtu.be/abcd1234XYZ' },
            ],
            image: 'https://untrusted.invalid/image.jpg',
          },
        }
    },
  )
  await provider.check()
  const results = await provider.search('series', 'Series')
  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'Seriál')
  assert.equal(results[0].id, 'tt1234567')
  const series = await provider.title('series', { id: 'tt1234567' })
  assert.equal(series.name, 'Seriál')
  assert.equal(series.description, 'Popis')
  assert.deepEqual(series.aliases, ['Series', 'Another title'])
  assert.deepEqual(series.seasons, [0, 1])
  assert.deepEqual(series.cast, ['Actor'])
  assert.equal(series.tmdbId, '12')
  assert.equal(series.trailer, 'abcd1234XYZ')
  assert.equal(series.rating, undefined)
  assert.equal(series.poster, '')
  assert.equal(calls.length, 4)
  assert.equal(calls[0].options.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].options.body), { apikey: 'private', pin: 'pin' })
  for (const { url, options } of calls.slice(1)) {
    assert.equal(new URL(url).origin, 'https://api4.thetvdb.com')
    assert.doesNotMatch(url, /pin|private|session/)
    assert.equal(options.headers.Authorization, 'Bearer session')
  }
  assert.equal(await provider.title('series', { tvdbId: '3', id: 'tt9999999' }), null)
})

test('TheTVDB shares login across concurrent queries, filters episodes, and bounds pagination to its API', async () => {
  const calls = []
  const provider = tvdbProvider({ tvdbKey: 'key' }, async (url, options) => {
    calls.push({ url, options })
    const { pathname, searchParams } = new URL(url)
    if (pathname === '/v4/login') return { data: { token: 'session' } }
    if (pathname === '/v4/movies/2/extended')
      return {
        data: {
          id: 2,
          first_release: { date: '2022-01-01' },
          remoteIds: [{ id: 'tt1234567' }],
          name: 'Movie',
        },
      }
    if (pathname === '/v4/series/3/episodes/default')
      return {
        links: { next: 'https://untrusted.invalid' },
        data: {
          episodes: [
            { number: Number(searchParams.get('page')) + 1, seasonNumber: 0, name: 'Special' },
            { number: 1, seasonNumber: 1, name: 'Wrong season' },
          ],
        },
      }
  })
  const [film, episodes] = await Promise.all([
    provider.title('movie', { tvdbId: '2' }),
    provider.episodes({ tvdbId: '3' }, 0),
  ])
  assert.equal(film.year, '2022')
  assert.equal(calls.length, 6)
  assert.deepEqual(JSON.parse(calls[0].options.body), { apikey: 'key' })
  assert.ok(calls.every(({ url }) => new URL(url).origin === 'https://api4.thetvdb.com'))
  assert.deepEqual(
    episodes.map((e) => e.episode),
    [1, 2, 3, 4],
  )
  assert.ok(episodes.every((e) => e.name === 'Special'))
})

test('Provider clients reject unsafe paths, unlinked movies, and failures without echoing credentials', async () => {
  for (const factory of [tmdbProvider, tvdbProvider]) {
    const config = { tmdbKey: 'secret', tvdbKey: 'secret' }
    let calls = 0
    const provider = factory(config, async (url, options) => {
      calls++
      if (options.method === 'POST') return { data: { token: 'secret' } }
      return { id: 5, data: { id: 5 } }
    })
    assert.equal(await provider.title('movie', { id: 'tt123456/../' }), null)
    assert.equal(await provider.title('movie', { id: 'tt123456/../', tmdbId: '5', tvdbId: '5' }), null)
    assert.equal(await provider.title('movie', { tmdbId: '../1', tvdbId: '1?api_key=' }), null)
    assert.deepEqual(await provider.episodes({ id: 'tt123456' }, -1), [])
    assert.deepEqual(await provider.search('bad/type', 'query'), [])
    assert.equal(calls, 0)
    assert.equal(await provider.title('movie', { tmdbId: '5', tvdbId: '5' }), null)
    await assert.rejects(
      factory(config, async () => {
        throw Error('secret')
      }).check(),
      (error) => !error.message.includes('secret'),
    )
    await assert.rejects(
      factory(config, async () => ({ success: false, data: {}, message: 'secret' })).check(),
      (error) => !error.message.includes('secret'),
    )
  }
})

test('TheTVDB merges available episode translations without losing untranslated entries', async () => {
  const provider = tvdbProvider({ language: 'cs', tvdbKey: 'key' }, async (url) => {
    const { pathname } = new URL(url)
    if (pathname === '/v4/login') return { data: { token: 'session' } }
    if (pathname === '/v4/series/3/episodes/default')
      return {
        data: {
          episodes: [
            { seasonNumber: 2, number: 1, name: 'Original', nameTranslations: ['eng', 'ces'], runtime: 51 },
            { seasonNumber: 2, number: 2, name: 'Other' },
          ],
        },
      }
    if (pathname === '/v4/series/3/episodes/default/ces')
      return {
        data: {
          series: {
            episodes: [
              { seasonNumber: 1, number: 1, name: 'Wrong season' },
              { seasonNumber: 2, number: 1, name: 'Název', overview: 'Popis' },
            ],
          },
        },
      }
  })
  const episodes = await provider.episodes({ tvdbId: '3' }, 2)
  assert.deepEqual(
    episodes.map((e) => e.name),
    ['Název', 'Other'],
  )
  assert.equal(episodes[0].description, 'Popis')
  assert.equal(episodes[0].runtimeMinutes, 51)
})
