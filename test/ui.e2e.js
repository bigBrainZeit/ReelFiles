import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempDisposableSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { createDemo } from '../scripts/create-demo.js'
import { createApp } from '../src/server.js'

const movie = readFileSync(new URL('./fixtures/slovak.mkv', import.meta.url))
const dune = { id: 'tt1160419', name: 'Dune', year: 2021, type: 'movie' }
const series = { id: 'tt0903747', name: 'Breaking Bad', type: 'series' }
const hash = 'a'.repeat(40)
async function fixture(address) {
  const path = new URL(address).pathname
  const sequel = { ...dune, name: 'Dune Part Two', id: 'tt15239678', year: 2024 }
  if (path.startsWith('/catalog/')) return { metas: path.includes('/series/') ? [series] : [dune, sequel] }
  if (path.includes(series.id))
    return {
      meta: {
        ...series,
        tvdb_id: 81189,
        videos: [
          { season: 0, episode: 1, name: 'Special' },
          {
            season: 1,
            episode: 1,
            name: 'Pilot',
            description: 'The first episode',
            released: '2008-01-21',
            thumbnail: 'https://live.metahub.space/pilot.jpg',
          },
          { season: 1, episode: 2, name: 'Next' },
          { season: 2, episode: 1, name: 'New season' },
        ],
      },
    }
  if (path.includes(dune.id))
    return {
      meta: {
        ...dune,
        released: '2021-10-22',
        runtime: '155 min',
        director: ['Denis Villeneuve'],
        moviedb_id: 438631,
        cast: ['Zendaya'],
        description: 'A journey to Arrakis.',
        trailers: [{ source: 'w0HgHet0sxg', type: 'Trailer' }],
      },
    }
  if (path.includes(sequel.id)) return { meta: sequel }
  return {}
}
async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return 'http://127.0.0.1:' + server.address().port
}

async function start(t, { files, provider, streams, transferFiles, existing } = {}) {
  const calls = []
  const selections = []
  const transfer = transferFiles || [
    { id: 1, path: 'First.S01E01.mkv' },
    { id: 2, path: 'Second.S01E02.mkv' },
  ]
  let failLibrary = false,
    selected
  const origin = await listen(
    t,
    createServer(async (req, res) => {
      const send = (data) => res.end(JSON.stringify(data))
      calls.push(req.url)
      const path = req.url.split('?')[0]
      if (path === '/other/manifest.json')
        return send({
          name: 'Other',
          resources: ['catalog'],
          catalogs: [
            { name: 'New', type: 'movie', id: 'new' },
            { name: 'Popular', type: 'movie', id: 'popular' },
          ],
        })
      if (path.startsWith('/other/catalog/'))
        return send({ metas: [{ ...dune, name: path.includes('popular') ? 'Popular film' : 'New film' }] })
      if (path === '/manifest.json')
        return send({
          name: 'Studio',
          resources: ['catalog', 'stream'],
          catalogs: [
            {
              name: 'Films',
              type: 'movie',
              id: 'films',
              extra: [{ name: 'skip' }, { name: 'genre', options: ['Drama', 'Comedy'] }],
            },
          ],
        })
      if (path.startsWith('/catalog/movie/'))
        return send({
          metas: path.includes('skip')
            ? [dune]
            : Array.from({ length: 36 }, (_, i) => ({ ...dune, id: 'tt20000' + i, name: 'Film ' + i })),
        })
      if (path.startsWith('/stream/'))
        return send({
          streams:
            (typeof streams === 'function' ? streams(origin) : streams) ||
            [0, 1, 2].map((fileIdx) => ({
              filename: files?.[fileIdx] || (fileIdx === 2 ? 'Unavailable.mkv' : 'Pack.1080p.mkv'),
              ...(files && { size: 9300000000 }),
              fileIdx,
              infoHash: hash,
              url:
                origin +
                (fileIdx === 2
                  ? '/bad'
                  : fileIdx === 1 && req.url.includes('tt15239678')
                    ? '/slow'
                    : '/media'),
            })),
        })
      if (path === '/slow') {
        res.writeHead(200, { 'Content-Type': 'video/x-matroska' })
        res.write(movie)
        const timer = setInterval(() => res.write(movie), 100)
        res.on('close', () => {
          clearInterval(timer)
          calls.push('cancelled')
        })
        return
      }
      if (path === '/torrents/info/last')
        return send({
          id: 'last',
          hash,
          filename: 'Season',
          status: 'downloaded',
          files: [
            { id: 1, path: 'First.S01E01.mkv', selected: 1 },
            { id: 2, path: 'Second.S01E02.mkv', selected: 0 },
          ],
          links: ['one'],
        })
      if (path === '/subtitle') return res.end('Folder subtitle fixture')
      if (path === '/media') {
        const match = req.headers.range?.match(/^bytes=(\d+)-(\d*)/)
        if (!match) return res.end(movie)
        const start = +match[1],
          end = Math.min(movie.length - 1, Number(match[2] || movie.length))
        res.writeHead(206, {
          'Content-Range': 'bytes ' + start + '-' + end + '/' + movie.length,
          'content-type': 'video/x-matroska',
          'content-length': end - start + 1,
        })
        return res.end(movie.subarray(start, end + 1))
      }
      if (path === '/torrents/addMagnet') return send({ id: 'job-new' })
      if (path === '/torrents/info/job-new')
        return send({
          id: 'job-new',
          hash,
          filename: 'Season',
          status: selected ? 'downloaded' : 'waiting_files_selection',
          files: transfer.map((f) => ({ ...f, selected: selected?.includes(f.id) ? 1 : 0 })),
          links: selected?.map(String) || [],
        })
      if (path === '/torrents/selectFiles/job-new') {
        let body = ''
        for await (const part of req) body += part
        selected = new URLSearchParams(body).get('files').split(',').map(Number)
        selections.push(selected)
        res.writeHead(204)
        return res.end()
      }
      if (path === '/unrestrict/link') {
        if (transferFiles) {
          let body = ''
          for await (const part of req) body += part
          calls.push('unlock ' + new URLSearchParams(body).get('link'))
          return send({ download: origin + '/media' })
        }
        const link = { download: 'https://example.invalid/video' }
        return send(streams ? [link] : link)
      }
      if (path === '/hosts/domains') return send(['host.example'])
      if (path === '/user') return send({})
      if (path === '/torrents') {
        if (req.url.endsWith('page=1'))
          return send(
            Array.from({ length: 100 }, (_, i) => ({
              id: 'job' + i,
              filename: 'File ' + i,
              status: 'downloaded',
              progress: 100,
              bytes: 100 - i,
            })),
          )
        if (!failLibrary)
          return send([
            {
              id: 'last',
              hash: existing ? hash : undefined,
              filename: 'A hidden result',
              status: 'downloaded',
              progress: 100,
              bytes: 200,
            },
          ])
        res.writeHead(503)
        return res.end()
      }
      res.writeHead(404)
      res.end()
    }),
  )
  async function dmmRequest(url) {
    calls.push(url.pathname + url.search)
    const target =
      url.searchParams.get('mediaType') === 'tv'
        ? 'series/tt0903747/tt0903747:1:2'
        : 'movie/tt15239678/tt15239678'
    return Response.json({ status: 'success', redirectUrl: 'stremio:///detail/' + target })
  }
  const app = await listen(t, createApp({ rdBase: origin, metadataRequest: provider || fixture, dmmRequest }))
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1380, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  page.setDefaultTimeout(8000)
  await page.route('https://**', (r) => r.abort())
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const field = page.getByRole('textbox', { name: 'Search', exact: true })
  await page.goto(app)
  await page.getByRole('heading', { name: 'Find files', exact: true }).waitFor()
  await click('Sources')
  await page.getByLabel('Manifest URL').fill(origin + '/manifest.json')
  await click('Add source')
  await button('Test connection').waitFor()
  await click('Test connection')
  await page.getByText('Connection verified', { exact: false }).first().waitFor()
  await click('Browse')
  async function search() {
    await field.fill('Dune')
    await field.press('Enter')
    await page.locator('.results .pick').first().click()
    await page.getByRole('heading', { name: 'Dune', exact: true }).waitFor()
    await page.locator('.filename').first().waitFor()
  }
  return {
    page,
    origin,
    button,
    click,
    field,
    calls,
    selections,
    search,
    fail: () => {
      failLibrary = true
    },
  }
}

test('a desktop release checks GitHub without credentials on first launch and leaves installation to the user', async (t) => {
  const app = await listen(t, createApp())
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 480, height: 620 } })
  page.setDefaultTimeout(5000)
  await page.route('https://**', (r) => r.abort())
  await page.addInitScript(() => {
    const calls = (window.updateCalls = [])
    const info = { supported: true, installed: '0.1.0' }
    window.reelUpdates = {
      status: () => info,
      ready: () => {},
      check: (...args) => {
        calls.push(args.length ? 'unexpected credentials' : 'check')
        return { ...info, status: 'available', available: '0.1.1', size: 1024 }
      },
      install: () => {
        calls.push('install')
        return info
      },
    }
  })
  await page.goto(app)
  await page.getByRole('button', { name: /Update available.*0\.1\.1/ }).click()
  assert.deepEqual(await page.evaluate(() => window.updateCalls), ['check'])
  assert.equal(await page.getByLabel('GitHub token').count(), 0)
  await page.getByRole('button', { name: 'Install and restart' }).click()
  assert.deepEqual(await page.evaluate(() => window.updateCalls), ['check', 'install'])
  await page.getByRole('button', { name: 'Check for updates' }).click()
  assert.deepEqual(await page.evaluate(() => window.updateCalls), ['check', 'install', 'check'])
  await page.getByLabel('Check for updates on startup').uncheck()
  await page.reload()
  await page.getByRole('button', { name: 'App updates' }).click()
  assert.equal(await page.getByLabel('Check for updates on startup').isChecked(), false)
  assert.deepEqual(await page.evaluate(() => window.updateCalls), [])
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click()
  await page.getByRole('button', { name: 'Install and restart' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.updateCalls), ['check'])
})

test('the offline comparison is interactive and stays out of the production app', async (t) => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'reelfiles-demo-'))
  const file = join(dir.path, 'ReelFiles.html')
  const title = 'Local & private </div><b>comparison</b>'
  writeFileSync(file, await createDemo(title))
  const app = await listen(t, createApp())
  assert.equal((await fetch(app + '/demo-local/ReelFiles.html')).status, 404)
  for (const asset of readdirSync('dist', { recursive: true })) {
    if (/\.(js|html)$/.test(asset))
      assert.doesNotMatch(
        readFileSync(join('dist', asset), 'utf8'),
        /Offline demo|Demo source|Sample results|Fellowship of the Ring/,
      )
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  page.setDefaultTimeout(8000)
  const unexpected = []
  page.on('pageerror', (err) => unexpected.push(err.message))
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) unexpected.push(req.url())
  })
  await page.goto(pathToFileURL(file).href)
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  const files = page.locator('.filename')
  assert.equal(await files.count(), 12)
  assert.match(await files.first().innerText(), /2160p/)
  const sort = page.getByLabel('Sort files')
  const header = page.getByRole('columnheader', { name: 'Size' })
  assert.equal(await sort.inputValue(), 'quality-')
  await sort.selectOption('bytes+')
  assert.equal(await header.getAttribute('aria-sort'), 'ascending')
  assert.match(await files.first().innerText(), /720p/)
  await header.getByRole('button').click()
  assert.equal(await sort.inputValue(), 'bytes-')
  assert.equal(await header.getAttribute('aria-sort'), 'descending')
  assert.match(await files.first().innerText(), /2160p/)
  await page.getByPlaceholder('Filter files…').fill('Remux')
  assert.equal(await files.count(), 3)
  await files.first().click()
  await page.getByRole('heading', { name: 'File details' }).waitFor()
  assert.equal(await page.getByRole('dialog').getByRole('button').count(), 1)
  await page.keyboard.press('Escape')
  assert.deepEqual(unexpected, [])
})

test('Home stays empty with a connected source and keeps search, catalogs and saved items accessible', async (t) => {
  const { page, click, field, calls } = await start(t)
  const requests = []
  page.on('request', (req) => {
    if (/\/api\/(titles|search)$|images\.metahub\.space/.test(req.url())) requests.push(req.url())
  })
  await page.reload()
  await page.getByRole('heading', { name: 'Find files' }).waitFor()
  assert.equal(await field.inputValue(), '')
  assert.equal(await page.locator('.poster, .backdrop, .workspace').count(), 0)
  await page.keyboard.press('/')
  assert(await field.evaluate((input) => input === document.activeElement))
  await page.keyboard.press('Escape')
  await click('Favorites & history')
  await page.getByText('No recent searches.').waitFor()
  await click('Close')
  assert.deepEqual(requests, [])
  await click('Browse catalogs')
  await page.locator('nav [aria-current]').filter({ hasText: 'Catalogs' }).waitFor()
  await click('ReelFiles')
  await click('Manage sources')
  await page.getByLabel('Manifest URL').waitFor()
  assert(!calls.some((path) => path.startsWith('/stream/')))
})

async function aligned(left, right) {
  const [a, b] = await Promise.all([left.boundingBox(), right.boundingBox()])
  assert(Math.abs(a.y + a.height / 2 - b.y - b.height / 2) <= 1, 'Expected vertically centered controls')
  assert(b.x > a.x + a.width, 'Expected a gap between controls')
}

test('Library, history and source controls stay aligned and wrap when space runs out', async (t) => {
  const { page, click, button } = await start(t)
  await click('Library')
  const saved = button('Favorites & history')
  const connect = page.getByRole('main').getByRole('button', { name: 'Connect Real-Debrid' })
  await aligned(saved, connect)
  await click('Favorites & history')
  await aligned(page.getByRole('dialog').getByRole('checkbox'), button('Clear history'))
  await click('Close')
  await page.setViewportSize({ width: 375, height: 800 })
  const first = await saved.boundingBox()
  const second = await connect.boundingBox()
  assert.equal(first.x, second.x)
  assert(second.y > first.y + first.height)
  await connect.click()
  await page.setViewportSize({ width: 481, height: 800 })
  await aligned(page.locator('.preset-tools .quick svg'), page.getByLabel('Filter extensions'))
  const source = page.locator('.entry').filter({ hasText: 'Studio' })
  const name = source.getByText('Studio', { exact: true })
  assert.equal(await name.evaluate((el) => el.getClientRects().length), 1)
  await aligned(source.getByLabel('Enabled'), button('Remove Studio'))
})

test('search suggestions and file controls fit desktop and compact views', async (t) => {
  const { page, field, click, search, button } = await start(t)
  await click('Casts')
  assert.equal(
    await page.getByRole('link', { name: 'Set up DMM Cast' }).getAttribute('href'),
    'https://debridmediamanager.com/stremio',
  )
  assert.equal(
    await page.getByRole('link', { name: 'Manage casts' }).getAttribute('href'),
    'https://debridmediamanager.com/stremio/manage',
  )
  await page.setViewportSize({ width: 1121, height: 800 })
  await field.fill('Dune')
  await field.press('Enter')
  await page.locator('.results .pick').first().waitFor()
  const menu = await page.locator('.results').boundingBox()
  assert(menu.x >= 0 && menu.x + menu.width <= 1121)
  await page.keyboard.press('Escape')
  await search()
  const row = page.locator('tbody tr').first()
  for (const width of [1380, 980, 481, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await aligned(page.locator('.toolbar .quick svg'), page.getByPlaceholder('Filter files…'))
    await aligned(page.getByLabel('Sort files'), button('Refresh files'))
    await aligned(row.locator('.pick-file'), row.locator('.actions'))
    const actions = await row.locator('.actions').boundingBox()
    const inspect = await row.getByRole('button', { name: 'Inspect tracks' }).boundingBox()
    assert(inspect.x >= actions.x, 'Inspect button outside the action area at ' + width)
    const checkbox = await row.getByRole('checkbox').boundingBox()
    assert.equal(checkbox.width, checkbox.height)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
})

test('Dune, comparison state, title history, episode changes and Home', async (t) => {
  const { page, click, field, calls, search } = await start(t)
  await search()
  const choice = page.getByLabel('Select Pack.1080p.mkv').first()
  await choice.check()
  await page.getByLabel('Sort files').selectOption('file+')
  await page.getByPlaceholder('Filter files…').fill('pack')
  await click('Sources')
  await click('Browse')
  assert(await choice.isChecked())
  assert.equal(await page.getByLabel('Sort files').inputValue(), 'file+')
  await page.goBack()
  await page.keyboard.press('Alt+ArrowLeft')
  await choice.waitFor()
  await click('Back')
  await page.getByText('Dune Part Two').waitFor()
  assert.equal(await field.inputValue(), 'Dune')
  await click('Forward')
  assert(await choice.isChecked())
  assert.equal(calls.filter((s) => s.startsWith('/stream/')).length, 1)
  await click('Refresh files')
  await choice.waitFor()
  assert(await choice.isChecked())
  assert.equal(await page.getByPlaceholder('Filter files…').inputValue(), 'pack')
  assert.equal(await page.getByLabel('Sort files').inputValue(), 'file+')
  await page.getByLabel('Search type').selectOption('series')
  await field.fill('Breaking')
  await field.press('Enter')
  await page.getByText('Breaking Bad', { exact: true }).first().click()
  await click('1. Pilot')
  await click('Change episode')
  await click('2. Next')
  await page.getByText(/Series · S01 E02/).waitFor()
  await click('ReelFiles')
  await page.getByRole('heading', { name: 'Find files' }).waitFor()
  assert.equal(await field.inputValue(), '')
  assert.equal(await page.locator('.workspace').count(), 0)
  await click('Back')
  await page.getByText(/Series · S01 E02/).waitFor()
  await click('Forward')
  await page.getByRole('heading', { name: 'Find files' }).waitFor()
})

test('catalog retains additional pages and scrolling on return', async (t) => {
  const { page, click, calls } = await start(t)
  await click('Catalogs')
  await click('Load more')
  const card = page.locator('.title-card').last()
  await page.getByText('Dune', { exact: true }).waitFor()
  await card.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => scrollY)
  assert(y > 100)
  await card.click()
  await page.locator('.filename').first().waitFor()
  await click('Back')
  await card.waitFor()
  assert.equal(await page.locator('.title-card').count(), 37)
  assert.equal(await page.evaluate(() => scrollY), y)
  assert.equal(calls.filter((s) => s.startsWith('/catalog/')).length, 2)
})

test('catalog history restores each visit’s source, list, filter and loaded pages', async (t) => {
  const { page, click, origin, calls } = await start(t)
  await click('Sources')
  await page.getByLabel('Manifest URL').fill(origin + '/other/manifest.json')
  await click('Add source')
  await page.getByText('Other', { exact: true }).waitFor()
  await click('Catalogs')
  const source = page.getByLabel('Catalog source')
  const filter = page.getByLabel('Catalog filter')
  await filter.selectOption('Drama')
  await click('Load more')
  const card = page.getByText('Dune', { exact: true })
  await card.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => scrollY)
  await card.click()
  await page.locator('.filename').first().waitFor()
  await click('Catalogs')
  await source.selectOption({ label: 'Other' })
  await page.getByLabel('Catalog list').selectOption('1')
  await page.getByText('Popular film').waitFor()
  const requests = () => calls.filter((path) => path.includes('/catalog/')).length
  const count = requests()
  await click('Back')
  await page.locator('.filename').first().waitFor()
  await click('Back')
  await source.waitFor()
  assert.equal(await source.locator('option:checked').innerText(), 'Studio')
  assert.equal(await filter.inputValue(), 'Drama')
  assert.equal(await page.locator('.title-card').count(), 37)
  assert.equal(await page.evaluate(() => scrollY), y)
  await click('Forward')
  await page.locator('.filename').first().waitFor()
  await click('Forward')
  await page.getByText('Popular film').waitFor()
  assert.equal(requests(), count)
})

test('Back during playback returns to the comparison or the exact file details', async (t) => {
  const { page, button, click, search, calls } = await start(t)
  await search()
  const filter = page.getByPlaceholder('Filter files…')
  await filter.fill('pack')
  const video = page.locator('video')
  await button('Watch').first().click()
  await video.waitFor()
  await page.keyboard.press('Alt+ArrowLeft')
  await video.waitFor({ state: 'detached' })
  assert.equal(await filter.inputValue(), 'pack')
  await page.locator('.filename').nth(1).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Watch', exact: true }).click()
  await video.waitFor()
  await page.goBack()
  await video.waitFor({ state: 'detached' })
  assert.equal(await page.locator('dialog').count(), 1)
  assert.equal(await page.getByText('Torrent file index').locator('+ dd').innerText(), '1')
  await click('Close')
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.equal(await filter.inputValue(), 'pack')
  await click('Back')
  await page.getByText('Dune Part Two').waitFor()
  assert.equal(calls.filter((s) => s.startsWith('/stream/')).length, 1)
})

test('clear history still removes playback positions after removing the last search', async (t) => {
  const { page, button, click, search } = await start(t)
  await search()
  await page.evaluate(() => localStorage.setItem('reelfiles.positions', JSON.stringify({ previous: 19 })))
  await click('Favorites & history')
  await click('Remove from history')
  await page.getByText('No recent searches.').waitFor()
  assert(await button('Clear history').isEnabled())
  page.once('dialog', (dialog) => dialog.dismiss())
  await click('Clear history')
  const positions = () => page.evaluate(() => localStorage.getItem('reelfiles.positions'))
  assert.equal(JSON.parse(await positions()).previous, 19)
  page.once('dialog', (dialog) => dialog.accept())
  await click('Clear history')
  assert.equal(await positions(), null)
  assert(await button('Clear history').isDisabled())
})

test('favorite resolves the second identically named result and keeps a zero-count filter visible', async (t) => {
  const { page, click, search } = await start(t)
  await search()
  const file = page.locator('.filename').filter({ hasText: 'Pack.1080p.mkv' })
  await file.nth(1).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Favorite', exact: true }).click()
  await click('Close')
  await click('Favorites & history')
  await click('Pack.1080p.mkv')
  await page.getByText('Torrent file index').waitFor()
  assert.equal(
    await page.locator('dt').filter({ hasText: 'Torrent file index' }).locator('+ dd').textContent(),
    '1',
  )
  await click('Close')
  await page.getByLabel('1080p Full HD', { exact: false }).check()
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Inspect tracks', exact: true }).first().click()
    await page.waitForFunction((count) => document.querySelectorAll('tbody tr').length === count, 1 - i)
  }
  assert(await page.getByLabel('1080p Full HD', { exact: false }).isChecked())
  await click('Reset filters')
  await page.getByText('240p').first().waitFor()
})

test('language filters use the returned tracks and highlight each selection even beyond two badges', async (t) => {
  const { page, click, search } = await start(t, {
    streams: (origin) => [
      {
        filename: 'Multilingual.mkv',
        url: origin + '/media',
        subtitleTracks: ['de', 'fr', 'ja', 'es', 'fr'],
        audioTracks: ['ja', 'de', 'it'],
      },
      { filename: 'Unknown.mkv', url: origin + '/bad' },
    ],
  })
  await search()
  const subtitles = page.getByLabel('Embedded subtitle language')
  const audio = page.getByLabel('Audio language')
  const row = page.locator('tbody tr').filter({ hasText: 'Multilingual.mkv' })
  const badges = row.locator('[data-label="Subtitles"] .langs span')
  assert.deepEqual(await subtitles.locator('option').allTextContents(), [
    'All languages',
    'French',
    'German',
    'Japanese',
    'Spanish',
  ])
  assert.deepEqual(await audio.locator('option').allTextContents(), ['All', 'German', 'Italian', 'Japanese'])
  assert.deepEqual(await badges.allTextContents(), ['DE', 'FR'])
  assert.equal(await row.locator('.langs .selected').count(), 0)
  await subtitles.selectOption('es')
  assert.deepEqual(await badges.allTextContents(), ['ES', 'DE'])
  assert.equal(await row.locator('.langs .selected').textContent(), 'ES')
  const colors = await badges.evaluateAll((items) => items.map((item) => getComputedStyle(item).color))
  assert.notEqual(colors[0], colors[1])
  assert.equal(await page.locator('tbody tr').count(), 2)
  await audio.selectOption('it')
  assert.deepEqual(await row.locator('.langs .selected').allTextContents(), ['IT', 'ES'])
  assert.equal(await page.locator('tbody tr').count(), 1)
  await click('French')
  assert.deepEqual(await row.locator('.langs .selected').allTextContents(), ['IT', 'FR'])
  await click('Reset')
  assert.deepEqual(await badges.allTextContents(), ['DE', 'FR'])
  assert.equal(await row.locator('.langs .selected').count(), 0)
})

test('a language filter stays removable if inspection replaces the reported language', async (t) => {
  const { page, button, click, search } = await start(t, {
    streams: (origin) => [{ filename: 'Reported.mkv', url: origin + '/media', subtitleTracks: ['ja'] }],
  })
  await search()
  await click('Japanese')
  await click('Inspect tracks')
  await page.getByText('No files match your filters').waitFor()
  assert.equal(await button('Japanese').getAttribute('aria-pressed'), 'true')
  await click('Japanese')
  await page.locator('.filename').waitFor()
  assert.equal(await button('Japanese').count(), 0)
  assert.equal(await page.locator('.langs .selected').count(), 0)
})

test('Watch remains in reach through inspection and plays the same file immediately afterwards', async (t) => {
  const { page, search } = await start(t)
  await search()
  await page.setViewportSize({ width: 480, height: 520 })
  await page.locator('.filename').first().click()
  const details = page.getByRole('dialog')
  const watch = details.getByRole('button', { name: 'Watch', exact: true })
  const release = Promise.withResolvers()
  await page.route('**/api/inspect', async (route) => {
    await release.promise
    await route.continue()
  })
  const plays = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/play')) plays.push(request.postDataJSON().id)
  })
  const original = await watch.elementHandle()
  const pending = page.waitForRequest('**/api/inspect')
  await details.getByRole('button', { name: 'Inspect tracks' }).click()
  const { id } = (await pending).postDataJSON()
  const busy = await original.evaluate((button) => button.isConnected && button.matches(':disabled'))
  release.resolve()
  await details.getByText('Inspected with MediaInfo.').waitFor()
  assert(busy, 'Keep Watch mounted and disabled during inspection')
  assert(
    await original.evaluate((button) => {
      const box = button.getBoundingClientRect()
      return (
        button.isConnected &&
        !button.matches(':disabled') &&
        button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      )
    }),
    'Watch moved out of the visible dialog after inspection',
  )
  await watch.click()
  await page.waitForFunction(() => document.querySelector('video')?.textTracks[0]?.cues?.length)
  assert.deepEqual(plays, [id])
  await page.keyboard.press('Escape')
  await watch.waitFor()
})

test('actual MKV text is selectable and failed media cannot save an error document', async (t) => {
  const { page, click, search } = await start(t)
  await search()
  await page.getByRole('button', { name: 'Watch', exact: true }).first().click()
  await page.locator('video').waitFor()
  await page.waitForFunction(() => document.querySelector('video').textTracks[0]?.cues?.length)
  await page.getByRole('combobox', { name: 'Subtitles' }).selectOption({ label: 'Slovak' })
  assert.deepEqual(
    await page.locator('video').evaluate((v) => [v.textTracks[0].mode, v.textTracks[0].cues[0].text]),
    ['showing', 'Ahoj'],
  )
  const download = page.waitForEvent('download')
  await click('Download')
  const saved = await download
  assert.deepEqual(readFileSync(await saved.path()), movie)
  await click('Close download')
  await click('Close')
  await page.getByRole('button', { name: 'Watch', exact: true }).first().click()
  await page.locator('video').waitFor()
  await page.waitForFunction(() => document.querySelector('video').textTracks[0]?.cues?.length)
  assert.equal(await page.locator('video').evaluate((v) => v.textTracks[0].cues[0].text), 'Ahoj')
  await click('Close')
  await page.locator('.filename').filter({ hasText: 'Unavailable' }).click()
  const unexpected = []
  page.on('download', (d) => unexpected.push(d.suggestedFilename()))
  await click('Download')
  await page.getByText(/media link is unavailable/).waitFor()
  await page.getByRole('button', { name: 'Retry download' }).click()
  await page.getByText(/media link is unavailable/).waitFor()
  assert.deepEqual(unexpected, [])
})

test('library search and sort span pages and a failed refresh hides stale transfers', async (t) => {
  const { page, click, fail } = await start(t)
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Library')
  await page.getByText(/101 transfers/).waitFor()
  const query = page.getByPlaceholder('Search all transfers…')
  await aligned(query, page.getByLabel('Sort library'))
  await page.setViewportSize({ width: 375, height: 800 })
  await aligned(page.getByRole('button', { name: 'Previous' }), page.getByRole('button', { name: 'Next' }))
  await query.fill('hidden')
  await page.getByText('A hidden result').waitFor()
  await query.fill('')
  await page.getByLabel('Sort library').selectOption('bytes')
  assert.equal(await page.locator('.entry b').first().innerText(), 'A hidden result')
  await click('Next')
  fail()
  await click('Refresh library')
  await page.getByText(/HTTP 503/).waitFor()
  assert.equal(await page.locator('.entry').count(), 0)
})

test('returning to Library refreshes external changes and preserves search, sort and scroll', async (t) => {
  const { page, click } = await start(t)
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  let progress = 10
  await page.route('**/api/library', (r) =>
    r.fulfill({
      json: Array.from({ length: 60 }, (_, i) => ({
        id: 'job' + i,
        name: 'New file ' + i,
        status: 'downloading',
        progress: i ? 0 : progress,
      })),
    }),
  )
  await click('Library')
  const query = page.getByPlaceholder('Search all transfers…')
  await query.fill('New')
  await page.getByLabel('Sort library').selectOption('progress')
  await page.getByText(/downloading · 10%/).waitFor()
  await click('Sources')
  progress = 75
  await click('Back')
  await page.getByText(/downloading · 75%/).waitFor()
  assert.equal(await query.inputValue(), 'New')
  assert.equal(await page.getByLabel('Sort library').inputValue(), 'progress')
  await click('Browse')
  progress = 90
  await click('Library')
  await page.getByText(/downloading · 90%/).waitFor()
  await page.evaluate(() => window.scrollTo(0, 1200))
  assert.equal(await page.evaluate(() => scrollY), 1200)
  await page.goBack()
  await page.getByRole('heading', { name: 'Find files' }).waitFor()
  progress = 95
  await page.goForward()
  await page.getByText(/downloading · 95%/).waitFor()
  assert.equal(await page.evaluate(() => scrollY), 1200)
})

test('multi-file and collection filters keep the parent torrent available beside Watch', async (t) => {
  const { page, search, click, button, calls, selections } = await start(t, {
    transferFiles: [
      { id: 2, path: 'Dune.2021.mkv', bytes: 100 },
      { id: 4, path: 'Dune.Part.Two.2024.mkv', bytes: 200 },
      { id: 7, path: 'subtitles.srt', bytes: 10 },
    ],
    streams: [
      {
        filename: 'Dune.2021.mkv',
        title: 'Dune Collection\nDune.2021.mkv',
        url: 'https://example.invalid/stream',
        infoHash: hash,
        fileIdx: 0,
        files: [
          { path: 'Dune.2021.mkv', size: 8 * 2 ** 30 },
          { path: 'Dune.Part.Two.2024.mkv', size: 12 * 2 ** 30 },
          { path: 'subtitles.srt', size: 10 },
        ],
      },
      { filename: 'Other.mkv', infoHash: 'b'.repeat(40), fileIdx: 1 },
      { filename: 'Dune.2021.2160p.mkv', infoHash: 'c'.repeat(40) },
    ],
  })
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Browse')
  await search()
  await click('Multi-file')
  assert.equal(await page.locator('tbody tr').count(), 2)
  await click('Multiple videos')
  assert.equal(await page.locator('tbody tr').count(), 1)
  await page.getByText('8.00 of 20.00 GiB', { exact: true }).waitFor()
  await click('Open folder · 2 videos')
  await page.getByRole('heading', { name: 'Torrent folder' }).waitFor()
  await page.locator('.pack-files > div').nth(2).waitFor()
  await page.getByText('subtitles.srt', { exact: true }).waitFor()
  await page.getByText('Dune.Part.Two.2024.mkv', { exact: true }).waitFor()
  await page.getByPlaceholder('Filter torrent contents…').fill('missing')
  await page.getByText('No files match this filter.').waitFor()
  await click('Close')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await button('Multiple videos').getAttribute('aria-pressed'), 'true')
  await click('Multiple videos')
  assert.equal(await page.locator('tbody tr').count(), 3)
  await click('Open folder · Multi-file')
  await button('Preview via iTorrents').waitFor()
  assert(!calls.some((path) => path.startsWith('/torrents/add')))
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await click('Collections')
  assert.equal(await page.locator('tbody tr').count(), 1)
  await button('Watch').waitFor()
  await click('Refresh files')
  await page.locator('tbody tr').first().waitFor()
  assert.equal(await button('Collections').getAttribute('aria-pressed'), 'true')
  await page.locator('tbody').getByRole('button', { name: 'Add to Real-Debrid' }).click()
  await click('Show torrent contents')
  await page.getByPlaceholder('Filter torrent contents…').fill('part.two')
  assert.equal(await page.locator('.pack-files > div').count(), 1)
  const add = page.getByRole('dialog').getByRole('button', { name: 'Add to Real-Debrid' })
  page.once('dialog', (d) => d.dismiss())
  await add.click()
  assert(!calls.some((path) => path.startsWith('/torrents/add')))
  page.once('dialog', (d) => d.accept())
  await add.click()
  await click('Select all files')
  await button('Start transfer (3)').waitFor()
  await click('Clear selection')
  assert(await button('Start transfer (0)').isDisabled())
  await click('Select videos')
  assert(!calls.some((path) => path.includes('selectFiles')))
  await click('Start transfer (2)')
  await page.getByLabel('Select all available files (2)').check()
  await page.getByRole('button', { name: /Download ZIP \(2\)/ }).waitFor()
  assert.deepEqual(selections, [[2, 4]])
  assert.equal(calls.filter((path) => path.includes('selectFiles')).length, 1)
})

async function openPack(t, options = {}) {
  const transferFiles = [
    { id: 21, path: '/Box/Two.mkv', bytes: 200 },
    { id: 35, path: '/Box/Subs/Two.srt', bytes: 10 },
    { id: 6, path: '/Box/One.mkv', bytes: 100 },
  ]
  const files = [
    { path: 'One.mkv', size: 100 },
    { path: 'Two.mkv', size: 200 },
    { path: 'Subs/Two.srt', size: 10 },
  ]
  const test = await start(t, {
    transferFiles: options.transferFiles || transferFiles,
    streams: (origin) => [
      { filename: 'One.mkv', files, infoHash: hash, fileIdx: 0, url: origin + '/media' },
      ...(options.both ? [{ filename: 'Two.mkv', fileIdx: 1, infoHash: hash, url: origin + '/media' }] : []),
      ...(options.subtitle
        ? [{ filename: 'Subs/Two.srt', fileIdx: 2, infoHash: hash, url: origin + '/subtitle' }]
        : []),
    ],
  })
  const { page, click, search } = test
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Browse')
  await search()
  await test.button('Open folder · 2 videos').first().click()
  await page.locator('.pack-files > div').nth(2).waitFor()
  const folder = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Torrent folder' }) })
  const choose = (file) => folder.getByRole('checkbox', { name: 'Select ' + file, exact: true }).check()
  const action = (name) => folder.getByRole('button', { name, exact: true })
  return { ...test, folder, choose, action }
}

test('Select all downloads the whole listed folder including hidden videos and subtitles', async (t) => {
  const { page, action, calls, folder } = await openPack(t, { both: true, subtitle: true })
  await page.setViewportSize({ width: 375, height: 720 })
  const filter = folder.getByLabel('Filter torrent contents')
  await filter.fill('one')
  await action('Select visible').click()
  assert.equal(await folder.locator('input:checked').count(), 1)
  assert.equal(await action('Select all').count(), 1)
  await action('Select all').click()
  await folder.getByText('3 selected · 2 hidden').waitFor()
  assert.equal(await action('Cast').count(), 0)
  assert(await action('Select all').isDisabled())
  assert(await folder.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await action('Clear selection').click()
  await filter.fill('no results')
  await action('Select all').click()
  await folder.getByText('3 selected · 3 hidden').waitFor()
  await filter.fill('')
  assert.equal(await folder.locator('input:checked').count(), 3)
  await filter.fill('one')
  const zip = page.waitForEvent('download')
  page.once('dialog', (d) => d.accept())
  await action('Download ZIP (3)').click()
  const bytes = readFileSync(await (await zip).path())
  for (const name of ['001 - One.mkv', '002 - Two.mkv', '003 - Two.srt', 'Folder subtitle fixture'])
    assert(bytes.includes(name))
  assert(!calls.includes('/torrents/addMagnet'))
})

test('Select all requests every listed file from Real-Debrid and offers ZIP for the ready folder', async (t) => {
  const { page, folder, action, selections } = await openPack(t)
  await folder.getByLabel('Filter torrent contents').fill('subs')
  assert.equal(await action('Select all').count(), 1)
  await action('Select all').click()
  page.once('dialog', (d) => d.accept())
  await action('Add to Real-Debrid (3)').click()
  await page.getByLabel('Select all files (3)').check()
  await page.getByRole('button', { name: /Download ZIP \(3\)/ }).waitFor()
  assert.deepEqual(selections, [[6, 21, 35]])
})

test('folder checkboxes add only the selected files across filtering and allow a ready file download', async (t) => {
  const { page, choose, action, calls, selections } = await openPack(t)
  await choose('Subs/Two.srt')
  assert.equal(await action('Watch').count(), 0)
  await page.getByPlaceholder('Filter torrent contents…').fill('one')
  await choose('One.mkv')
  await page.getByText(/2 selected.*1 hidden/).waitFor()
  page.once('dialog', (d) => d.dismiss())
  await action('Add to Real-Debrid (2)').click()
  assert(!calls.includes('/torrents/addMagnet'))
  page.once('dialog', (d) => d.accept())
  await action('Add to Real-Debrid (2)').click()
  await page.getByLabel('Select all available files (2)').waitFor()
  assert.deepEqual(
    selections.map((x) => x.sort((a, b) => a - b)),
    [[6, 35]],
  )
  assert(!calls.includes('/unrestrict/link'))
  await page.getByLabel('Select /Box/One.mkv', { exact: true }).check()
  const download = page.waitForRequest('**/api/download')
  await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click()
  assert.equal((await download).postDataJSON().zip, false)
  await page.waitForResponse('**/api/download-status')
  assert(calls.includes('unlock 6'))
})

test('folder Watch uses the matching direct stream only for its own file and waits for RD for a sibling', async (t) => {
  const { page, choose, action, calls, selections, folder } = await openPack(t)
  await choose('One.mkv')
  const first = page.waitForRequest('**/api/play')
  await action('Watch').click()
  const direct = (await first).postDataJSON().id
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 1)
  await page.keyboard.press('Escape')
  assert(!calls.includes('/torrents/addMagnet'))
  await folder.getByLabel('Select One.mkv').uncheck()
  await choose('Two.mkv')
  page.once('dialog', (d) => d.accept())
  const second = page.waitForRequest('**/api/play')
  await action('Watch').click()
  assert.notEqual((await second).postDataJSON().id, direct)
  await page.locator('video').waitFor({ state: 'attached' })
  assert.deepEqual(selections, [[21]])
  assert(calls.includes('unlock 21'))
  assert.equal(calls.filter((s) => s === '/torrents/addMagnet').length, 1)
})

test('folder Cast confirms the correct film after selection and never assumes the original movie ID', async (t) => {
  const { page, choose, action, calls, selections, click } = await openPack(t, { both: true })
  await choose('Two.mkv')
  page.once('dialog', (d) => d.accept())
  await action('Cast').click()
  const dest = page.getByLabel('Stremio video ID')
  await dest.waitFor()
  assert.equal(await dest.inputValue(), '')
  await page.getByText(/sends your Real-Debrid token/).waitFor()
  await dest.fill('movie/tt15239678')
  assert(!calls.some((p) => p.startsWith('/api/stremio/')))
  assert(!calls.includes('/unrestrict/link'))
  await click('Cast via DMM')
  await page.getByText('movie/tt15239678', { exact: true }).waitFor()
  assert.deepEqual(selections, [[21]])
  assert(!calls.includes('/unrestrict/link'))
  assert.deepEqual(
    calls.filter((p) => p.startsWith('/api/stremio/')),
    ['/api/stremio/cast/tt15239678?hash=' + hash + '&fileId=21&mediaType=movie'],
  )
  await click('Done')
  await page.getByLabel('Stremio video ID').waitFor({ state: 'detached' })
})

test('folder Download and ZIP save the chosen direct media without adding a transfer', async (t) => {
  const { page, choose, action, calls, folder } = await openPack(t, { both: true })
  await page.setViewportSize({ width: 375, height: 720 })
  await choose('One.mkv')
  const single = page.waitForEvent('download')
  await action('Download').click()
  assert(readFileSync(await (await single).path()).equals(movie))
  await page.getByRole('button', { name: 'Close download' }).click()
  await choose('Two.mkv')
  assert.equal(await action('Watch').count(), 0)
  assert(await folder.evaluate((el) => el.scrollWidth <= el.clientWidth))
  const zip = page.waitForEvent('download')
  page.once('dialog', (d) => d.accept())
  await action('Download ZIP (2)').click()
  const bytes = readFileSync(await (await zip).path())
  assert(bytes.includes('One.mkv') && bytes.includes('Two.mkv') && !bytes.includes('Two.srt'))
  assert(!calls.includes('/torrents/addMagnet'))
})

test('folder pending download checks readiness without resubmitting after a slow transfer', async (t) => {
  const { page, choose, action, calls, selections } = await openPack(t)
  let reads = 0
  await page.route('**/api/torrent', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    reads++
    if (reads === 1) return route.fulfill({ json: { ...data, status: 'magnet_conversion', files: [] } })
    if (reads === 3)
      return route.fulfill({
        json: { ...data, status: 'downloading', files: data.files.map((f) => ({ ...f, playable: false })) },
      })
    await route.fulfill({ response })
  })
  await choose('Two.mkv')
  page.once('dialog', (d) => d.accept())
  await action('Download').click()
  await page.getByText(/magnet conversion/).waitFor()
  assert.equal(selections.length, 0)
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await page.getByText(/downloading ·/i).waitFor()
  assert(!calls.includes('/unrestrict/link'))
  const download = await page.waitForRequest('**/api/download')
  assert.equal(download.postDataJSON().ids.length, 1)
  await page.waitForResponse('**/api/download-status')
  assert.deepEqual(selections, [[21]])
  assert(calls.includes('unlock 21'))
  assert.equal(reads, 4)
})

test('folder actions also work on a transfer already waiting for file selection', async (t) => {
  const { page, action, calls, selections } = await openPack(t)
  page.once('dialog', (d) => d.accept())
  await action('Add to Real-Debrid').click()
  await page.getByLabel(/Two.mkv/).check()
  const cast = page.getByRole('dialog').getByRole('button', { name: 'Cast', exact: true })
  assert.equal(await cast.count(), 1)
  page.once('dialog', (d) => d.dismiss())
  await cast.click()
  assert.deepEqual(selections, [])
  page.once('dialog', (d) => d.accept())
  await cast.click()
  await page.getByLabel('Stremio video ID').waitFor()
  assert.deepEqual(selections, [[21]])
  assert.equal(calls.filter((s) => s === '/torrents/addMagnet').length, 1)
})

test('folder Download stops before selecting anything for ambiguous paths', async (t) => {
  const { page, choose, action, calls, selections } = await openPack(t, {
    transferFiles: [
      { id: 12, path: 'A/Two.mkv', bytes: 200 },
      { id: 18, path: 'B/Two.mkv', bytes: 200 },
    ],
  })
  await choose('Two.mkv')
  page.once('dialog', (d) => d.accept())
  await action('Download').click()
  await page.getByText(/Could not uniquely match/).waitFor()
  assert.deepEqual(selections, [])
  assert(!calls.includes('/unrestrict/link'))
  assert.equal(await page.locator('dialog input:checked').count(), 0)
})

test('Complete isolates series runs and direct links offer confirmed host and magnet options', async (t) => {
  const { page, click, field, calls } = await start(t, {
    streams: [
      {
        filename: 'Breaking.Bad.S01E01.mkv',
        behaviorHints: { folderName: 'Breaking Bad Complete Series' },
        url: 'https://host.example/play',
      },
      {
        filename: 'Breaking.Bad.S01E01.mkv',
        behaviorHints: { folderName: 'Breaking Bad S01 Complete' },
        infoHash: hash,
      },
    ],
  })
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Browse')
  await page.getByLabel('Search type').selectOption('series')
  await field.fill('Breaking')
  await field.press('Enter')
  await page.getByText('Breaking Bad', { exact: true }).first().click()
  await click('1. Pilot')
  await page.locator('.filename').first().waitFor()
  await click('Season packs')
  assert.equal(await page.locator('tbody tr').count(), 1)
  await page.locator('.pack-label').filter({ hasText: 'Season pack' }).waitFor()
  await click('Complete')
  assert.equal(await page.locator('tbody tr').count(), 1)
  await click('Add to Real-Debrid')
  await page.getByRole('heading', { name: 'File details' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Cast', exact: true }).count(), 0)
  await page.getByRole('dialog').getByRole('button', { name: 'Add to Real-Debrid' }).click()
  await page.getByLabel('Magnet link or info hash').waitFor()
  page.once('dialog', (d) => d.dismiss())
  await click('Save link to RD downloads')
  assert(!calls.includes('/unrestrict/link'))
  page.once('dialog', (d) => d.accept())
  await click('Save link to RD downloads')
  await page.getByText('Saved to Real-Debrid downloads.').waitFor()
  assert.equal(calls.filter((path) => path === '/unrestrict/link').length, 1)
  assert(!calls.some((path) => path.includes('addMagnet')))
  await page.getByLabel('Magnet link or info hash').fill(hash)
  page.once('dialog', (d) => d.accept())
  await click('Add torrent')
  await page.getByRole('button', { name: 'Select all files' }).waitFor()
  assert.equal(calls.filter((path) => path === '/torrents/addMagnet').length, 1)
})

test('Cast reuses a matching library file, waits for confirmation and keeps DMM errors in the picker', async (t) => {
  const { page, click, search, calls, button } = await start(t, {
    existing: true,
    streams: [{ filename: 'First.S01E01.mkv', infoHash: hash, fileIdx: 9, url: 'https://host.example/play' }],
  })
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Browse')
  await search()
  await page.locator('.filename').first().click()
  await click('Cast')
  const input = page.getByLabel('Stremio video ID')
  await input.waitFor()
  await page.keyboard.press('Escape')
  await input.waitFor({ state: 'detached' })
  assert(!calls.some((p) => p.startsWith('/api/stremio/')))
  await page.locator('.pack-entry button').filter({ hasText: 'First.S01E01' }).click()
  await click('Cast')
  await input.fill('series/tt0903747:1:1')
  await page.setViewportSize({ width: 320, height: 680 })
  const modal = page.getByRole('dialog').filter({ has: input })
  assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await input.press('Enter')
  assert(!calls.some((p) => p.startsWith('/api/stremio/')))
  await click('Cast via DMM')
  await modal.getByText(/did not confirm the requested destination/).waitFor()
  assert.equal(await input.inputValue(), 'series/tt0903747:1:1')
  assert.equal(await button('Done').count(), 0)
  assert.deepEqual(
    calls.filter((p) => p.startsWith('/api/stremio/')),
    ['/api/stremio/cast/tt0903747?hash=' + hash + '&fileId=1&mediaType=tv'],
  )
  assert(!calls.some((p) => /addMagnet|selectFiles|unrestrict/.test(p)))
})

test('season-pack cast is confirmed against the chosen episode', async (t) => {
  const { page, click, field, calls } = await start(t)
  page.on('dialog', (d) => d.accept())
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Browse')
  await page.getByLabel('Search type').selectOption('series')
  await field.fill('Breaking')
  await field.press('Enter')
  await page.getByText('Breaking Bad', { exact: true }).first().click()
  await click('1. Pilot')
  await page.locator('.filename').first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add to Real-Debrid' }).click()
  await page.getByLabel(/First.S01E01/).check()
  await page.getByLabel(/Second.S01E02/).check()
  await click('Start transfer (2)')
  await page.locator('.pack-entry button').filter({ hasText: 'Second.S01E02' }).click()
  await click('Cast')
  assert.equal(await page.getByLabel('Stremio video ID').inputValue(), 'series/tt0903747:1:2')
  await page.getByLabel('Stremio video ID').fill('series/tt0903747:1:1')
  await click('Cast via DMM')
  await page.getByText(/Choose the episode that matches/).waitFor()
  assert(!calls.some((p) => p.startsWith('/api/stremio/')))
  await page.getByLabel('Stremio video ID').fill('series/tt0903747:1:2')
  await click('Cast via DMM')
  await page.getByText('series/tt0903747:1:2', { exact: true }).waitFor()
  assert.deepEqual(
    calls.filter((p) => p.startsWith('/api/stremio/')),
    ['/api/stremio/cast/tt0903747?hash=' + hash + '&fileId=2&mediaType=tv'],
  )
  assert.equal(calls.filter((p) => p === '/torrents/addMagnet').length, 1)
})

test('background download can be cancelled across navigation without starting a second request', async (t) => {
  const { page, click, field, calls } = await start(t)
  await field.fill('Dune')
  await field.press('Enter')
  await page.getByText('Dune Part Two').click()
  await page.locator('.filename').nth(1).click()
  await click('Download')
  await page.getByText(/KiB sent/).waitFor()
  await click('Continue in background')
  await click('Close')
  await page.setViewportSize({ width: 480, height: 800 })
  await page.getByRole('button', { name: 'Inspect tracks', exact: true }).first().click()
  const message = page.getByRole('status').filter({ hasText: 'Tracks inspected' })
  await message.waitFor()
  const toast = await message.boundingBox()
  const download = await page.getByRole('button', { name: 'Downloading · 1' }).boundingBox()
  assert(download.y + download.height < toast.y || toast.y + toast.height < download.y)
  await click('Dismiss')
  await click('Sources')
  await click('Downloading · 1')
  await click('Cancel download')
  await page.getByText('Download cancelled.').waitFor()
  assert.equal(calls.filter((s) => s === '/slow').length, 1)
  assert(calls.includes('cancelled'))
})

test('partial transfer offers a separate confirmed add and keeps the original', async (t) => {
  const { page, click, calls } = await start(t)
  await click('Sources')
  await page.getByLabel('Real-Debrid API token').fill('mock')
  await click('Connect')
  await page.getByText('Connected', { exact: true }).waitFor()
  await click('Library')
  await page.getByPlaceholder('Search all transfers…').fill('hidden')
  await page.getByText('A hidden result').click()
  await page.getByRole('button', { name: /First\.S01E01/ }).click()
  await page.getByRole('heading', { name: 'File details' }).waitFor()
  await click('Favorite')
  await page.keyboard.press('Escape')
  page.once('dialog', (d) => d.dismiss())
  await click('Add separately')
  assert(!calls.includes('/torrents/addMagnet'))
  page.once('dialog', (d) => d.accept())
  await click('Add separately')
  await page.getByText('Matching file shown first.').waitFor()
  assert((await page.locator('dialog .entry').first().innerText()).includes('Second.S01E02'))
  assert.equal(calls.filter((s) => s === '/torrents/addMagnet').length, 1)
  assert(!calls.some((s) => s.includes('delete') || s.includes('selectFiles')))
})

test('retry a failed source without replaying the title search', async (t) => {
  const { page, click, field } = await start(t)
  let lookups = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/titles')) lookups++
  })
  await page.route('**/api/search', (r) => r.fulfill({ status: 502, json: { error: 'Source offline' } }), {
    times: 1,
  })
  await field.fill('Dune')
  await field.press('Enter')
  await page.locator('.results .pick').first().click()
  await click('Retry Studio')
  await page.locator('.filename').first().waitFor()
  assert.equal(lookups, 1)
})

test('title details, release filters, rates, episode summaries and local cache share a comparison', async (t) => {
  const { page, search, click, field } = await start(t, {
    files: ['Dune.2021.2160p.mkv', 'Dune.1984.1080p.mkv', 'Unknown.mkv'],
  })
  await search()
  await page.getByText('8 Mbps estimated').waitFor()
  const labels = page.locator('.release-match')
  assert.deepEqual(await labels.allTextContents(), ['Matched', 'Mismatch', 'Unknown'])
  await click('Title details')
  const dialog = page.getByRole('dialog')
  await dialog.getByText('A journey to Arrakis.').waitFor()
  await dialog.getByText('Denis Villeneuve').waitFor()
  await dialog.getByText('Zendaya').waitFor()
  assert.equal(
    await dialog.getByText('TMDB 438631').getAttribute('href'),
    'https://www.themoviedb.org/movie/438631',
  )
  assert.equal(
    await dialog.getByText('Watch trailer').getAttribute('href'),
    'https://www.youtube.com/watch?v=w0HgHet0sxg',
  )
  await click('Close')
  await page.getByText('Release filters').click()
  const filter = (name) => page.getByLabel(name, { exact: true })
  await filter('Match confidence').selectOption('Mismatch')
  assert.deepEqual(await labels.allTextContents(), ['Mismatch'])
  await filter('Match confidence').selectOption('')
  await filter('Release title').selectOption('dune')
  await filter('Release year').selectOption('2021')
  await filter('Released from').fill('2021-10-22')
  await filter('Released through').fill('2021-10-22')
  await filter('Min Mbps').fill('8')
  await filter('Max Mbps').fill('8')
  assert.deepEqual(await labels.allTextContents(), ['Matched'])
  await filter('Include missing metadata').check()
  assert.deepEqual(await labels.allTextContents(), ['Matched', 'Unknown'])
  await click('Reset')
  assert.equal(await labels.count(), 3)
  await page.getByLabel('Search type').selectOption('series')
  await field.fill('Breaking')
  await field.press('Enter')
  await page.locator('.pick').first().click()
  await filter('Choose season').selectOption('0')
  await dialog.getByText('1. Special').waitFor()
  await page.route('https://live.metahub.space/pilot.jpg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>',
    }),
  )
  await click('Next season')
  await dialog.getByText('The first episode').waitFor()
  await page.waitForFunction(() => document.querySelector('.episode-summary img')?.naturalWidth === 160)
  await click('1. Pilot')
  await click('Title details')
  await dialog.getByText('S1 E1 · Pilot').waitFor()
  await dialog.getByText(/2008-01-21/).waitFor()
  await click('Close')
  await click('Sources')
  await page.locator('.metadata-settings summary').click()
  await page.getByText('2 cached entries').waitFor()
  page.once('dialog', (d) => d.accept())
  await click('Clear metadata cache')
  await page.getByText('0 cached entries').waitFor()
})

test('metadata controls validate keys, resolve TVDB results using their native IDs, and apply language and provider changes', async (t) => {
  const requests = []
  const { page, click, field } = await start(t, {
    files: ['Dune.2021.mkv', 'Duna.2021.mkv', 'Placeholder.mkv'],
    provider: async (address, options) => {
      const url = new URL(address)
      requests.push(url.pathname)
      if (url.pathname === '/v4/login') return { data: { token: 'login-token' } }
      if (url.pathname === '/v4/search')
        return {
          data: [
            {
              type: 'movie',
              tvdb_id: '42',
              name: 'Dune',
              remote_ids: [{ sourceName: 'TMDB', id: '438631' }],
            },
          ],
        }
      if (url.pathname === '/v4/movies/42/extended')
        return {
          data: {
            id: 42,
            name: 'Dune',
            year: 2021,
            remoteIds: [{ id: dune.id, sourceName: 'IMDB' }],
            translations: { nameTranslations: [{ language: 'slk', name: 'Duna' }] },
          },
        }
      if (url.pathname === '/3/authentication')
        return { success: options.headers.Authorization === 'Bearer accepted' }
      if (url.pathname === '/3/find/' + dune.id) return { movie_results: [{ id: 438631 }] }
      if (url.pathname === '/3/movie/438631')
        return { id: 438631, title: 'Dune', external_ids: { imdb_id: dune.id }, overview: 'TMDB overview' }
      return fixture(address)
    },
  })
  await click('Sources')
  const panel = page.locator('.metadata-settings')
  const summary = panel.locator('summary')
  await summary.click()
  for (const width of [1380, 481, 320]) {
    await page.setViewportSize({ width, height: 800 })
    assert(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Metadata settings overflow at ' + width,
    )
  }
  await page.setViewportSize({ width: 1380, height: 850 })
  await panel.getByLabel('Metadata language').selectOption('sk')
  await panel.getByLabel('Preferred provider').selectOption('tvdb')
  await panel.getByLabel('TVDB API Key').fill('tvdb-fixture')
  await panel.getByLabel('TVDB subscriber PIN').fill('subscriber')
  await click('Save metadata settings')
  await panel.getByText('Settings applied').waitFor()
  assert.match(await summary.textContent(), /TVDB · Slovak/)
  assert.equal(await panel.getByLabel('TVDB API Key').inputValue(), '')
  await click('Browse')
  await field.fill('Dune')
  await field.press('Enter')
  await page
    .locator('.results .pick')
    .getByText(/TVDB 42/)
    .click()
  await page.getByRole('heading', { name: 'Duna', exact: true }).waitFor()
  await page.locator('.release-match').first().waitFor()
  assert.deepEqual(await page.locator('.release-match').allTextContents(), ['Matched', 'Matched', 'Unknown'])
  assert.deepEqual(requests, ['/v4/login', '/v4/search', '/v4/movies/42/extended'])
  await click('Sources')
  await summary.click()
  await panel.getByLabel('Disconnect TVDB').check()
  await panel.getByLabel('TMDB Read Access Token').fill('wrong')
  await click('Save metadata settings')
  await page.getByText(/TMDB credentials could not be verified/).waitFor()
  await click('Close')
  assert.match(await summary.textContent(), /TVDB · Slovak/)
  await panel.getByLabel('TMDB Read Access Token').fill('accepted')
  await click('Save metadata settings')
  await panel.getByText('Settings applied').waitFor()
  assert.match(await summary.textContent(), /TMDB · Slovak/)
  await click('Browse')
  await click('Title details')
  await page.getByText('TMDB overview').waitFor()
})
