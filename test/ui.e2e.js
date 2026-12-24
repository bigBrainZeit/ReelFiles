import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createApp } from '../src/server.js'

const movie = readFileSync(new URL('./fixtures/slovak.mkv', import.meta.url))
const dune = { id: 'tt1160419', name: 'Dune', year: 2021, type: 'movie' }
const series = { id: 'tt0903747', name: 'Breaking Bad', type: 'series' }
const hash = 'a'.repeat(40)
async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return 'http://127.0.0.1:' + server.address().port
}

async function start(t) {
  const calls = []
  let failLibrary = false,
    selected = false
  const origin = await listen(
    t,
    createServer((req, res) => {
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
          streams: [0, 1, 2].map((fileIdx) => ({
            filename: fileIdx === 2 ? 'Unavailable.mkv' : 'Pack.1080p.mkv',
            fileIdx,
            infoHash: hash,
            url:
              origin +
              (fileIdx === 2 ? '/bad' : fileIdx === 1 && req.url.includes('tt15239678') ? '/slow' : '/media'),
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
          files: [
            { id: 1, path: 'First.S01E01.mkv', selected },
            { id: 2, path: 'Second.S01E02.mkv', selected },
          ],
          links: selected ? ['one', 'two'] : [],
        })
      if (path === '/torrents/selectFiles/job-new') {
        selected = true
        res.writeHead(204)
        return res.end()
      }
      if (path === '/unrestrict/link') return send({ download: 'https://example.invalid/video' })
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
            { id: 'last', filename: 'A hidden result', status: 'downloaded', progress: 100, bytes: 200 },
          ])
        res.writeHead(503)
        return res.end()
      }
      res.writeHead(404)
      res.end()
    }),
  )
  const app = await listen(t, createApp({ rdBase: origin }))
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1380, height: 850 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  page.setDefaultTimeout(8000)
  await page.route('https://**', (r) => r.abort())
  await page.route('**/api/titles', (r) =>
    r.fulfill({
      json:
        r.request().postDataJSON().type === 'series'
          ? [series]
          : [dune, { ...dune, name: 'Dune Part Two', id: 'tt15239678' }],
    }),
  )
  await page.route('**/api/episodes', (r) =>
    r.fulfill({
      json: [
        { season: 1, episode: 1, name: 'Pilot' },
        { season: 1, episode: 2, name: 'Next' },
      ],
    }),
  )
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const field = page.getByRole('textbox', { name: 'Search', exact: true })
  await page.goto(app)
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
    search,
    fail: () => {
      failLibrary = true
    },
  }
}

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
  await click('Sources')
  await click('Downloading · 1')
  await click('Cancel download')
  await page.getByText('Download cancelled.').waitFor()
  assert.equal(calls.filter((s) => s === '/slow').length, 1)
  assert(calls.includes('cancelled'))
})
