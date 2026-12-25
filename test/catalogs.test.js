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
