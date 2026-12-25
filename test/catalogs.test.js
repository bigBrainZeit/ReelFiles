import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from 'undici'
import { catalog, connectSource } from '../src/sources.js'

function service(t, origin, path, catalogs) {
  const previous = getGlobalDispatcher()
  const agent = new MockAgent()
  agent.disableNetConnect()
  setGlobalDispatcher(agent)
  t.after(async () => {
    setGlobalDispatcher(previous)
    await agent.close()
  })
  const host = agent.get(origin)
  host.intercept({ path }).reply(200, { resources: ['catalog'], catalogs })
  return host
}

test('Marvel Quick Add browses mixed titles in the static MCU timeline', async (t) => {
  const host = service(t, 'https://kellogs12.github.io', '/marvel-dc-stremio/marvel/manifest.json', [
    { type: 'Marvel', id: 'marvel-mcu' },
  ])
  host.intercept({ path: '/marvel-dc-stremio/marvel/catalog/Marvel/marvel-mcu.json' }).reply(200, {
    metas: [
      { type: 'movie', id: 'tt0371746' },
      { type: 'series', id: 'tt9140560' },
    ],
  })
  const source = await connectSource({ preset: 'Marvel' })
  const page = await catalog(source, 0)
  assert.deepEqual(
    page.items.map(({ type }) => type),
    ['movie', 'series'],
  )
})

test('Star Wars Quick Add reads movie and series records and never evaluates scripts', async (t) => {
  const root = /^\/tapframe\/addon-star-wars\/[a-f0-9]{40}\/src\/manifest\.json$/
  const host = service(t, 'https://raw.githubusercontent.com', root, [
    { type: 'StarWars', id: 'sw-movies-series-release' },
  ])
  const path = /\/Data\/moviesSeriesReleaseData\.js$/
  const records = [
    {
      type: 'movie',
      title: 'Star Wars',
      imdbId: 'tt0076759',
      releaseYear: '1977',
      genres: [{ name: 'Adventure' }],
    },
    { type: 'series', title: 'Andor', imdbId: 'tt9253284' },
  ]
  host.intercept({ path }).reply(200, 'module.exports = ' + JSON.stringify(records) + ';\n')
  const source = await connectSource({ preset: 'Star Wars Universe' })
  const { items, nextSkip } = await catalog(source, 0)
  assert.deepEqual(
    items.map(({ id, type, name }) => [id, type, name]),
    [
      ['tt0076759', 'movie', 'Star Wars'],
      ['tt9253284', 'series', 'Andor'],
    ],
  )
  assert.equal(items[0].year, '1977')
  assert.deepEqual(items[0].genres, ['Adventure'])
  assert.equal(nextSkip, null)
  host.intercept({ path }).reply(200, 'module.exports = []; globalThis.unexpected = true;')
  await assert.rejects(catalog(source, 0))
  assert.equal(globalThis.unexpected, undefined)
})

test('Criterion ends on a short page and keeps the selected genre for full pages', async (t) => {
  const host = service(t, 'https://kendall-lang.github.io', '/criterion-stremio/manifest.json', [
    {
      type: 'movie',
      id: 'criterion-popular',
      extra: [{ name: 'skip' }, { name: 'genre', options: ['Action', 'Drama'] }],
    },
  ])
  const path = '/criterion-stremio/catalog/movie/criterion-popular/genre='
  const titles = Array.from({ length: 100 }, (_, i) => ({ id: 'tt' + (1000000 + i) }))
  host.intercept({ path: path + 'Action.json' }).reply(200, { metas: titles.slice(0, 39) })
  host.intercept({ path: path + 'Drama.json' }).reply(200, { metas: titles })
  host.intercept({ path: path + 'Drama&skip=100.json' }).reply(200, { metas: titles.slice(0, 37) })
  const source = await connectSource({ preset: 'Criterion Collection' })
  assert.equal((await catalog(source, 0, 0, 'Action')).nextSkip, null)
  const { nextSkip } = await catalog(source, 0, 0, 'Drama')
  assert.equal(nextSkip, 100)
  assert.equal((await catalog(source, 0, nextSkip, 'Drama')).nextSkip, null)
})

test('Rotten Tomatoes falls back visibly only for an empty unfiltered movie list', async (t) => {
  const host = service(t, 'https://7a82163c306e-rottentomatoes.baby-beamup.club', '/manifest.json', [
    { type: 'movie', id: 'rtfresh_movie', extra: [{ name: 'genre', options: ['Action', 'Comedy'] }] },
    { type: 'series', id: 'rtfresh_series', extra: [{ name: 'genre', options: ['Action'] }] },
  ])
  const path = '/catalog/movie/rtfresh_movie'
  const movie = { id: 'tt1234567' }
  host.intercept({ path: path + '.json' }).reply(200, { metas: [] })
  host.intercept({ path: path + '/genre=Action.json' }).reply(200, { metas: [movie] })
  host.intercept({ path: path + '/genre=Comedy.json' }).reply(200, { metas: [] })
  host.intercept({ path: path + '.json' }).reply(200, { metas: [movie] })
  host.intercept({ path: '/catalog/series/rtfresh_series.json' }).reply(200, { metas: [] })
  const source = await connectSource({ preset: 'Rotten Tomatoes' })
  const result = await catalog(source, 0)
  assert.equal(result.genre, 'Action')
  assert.equal(result.items[0].id, movie.id)
  assert.equal((await catalog(source, 0, 0, 'Comedy')).items.length, 0)
  assert.equal((await catalog(source, 0)).genre, undefined)
  assert.equal((await catalog(source, 1)).items.length, 0)
})
