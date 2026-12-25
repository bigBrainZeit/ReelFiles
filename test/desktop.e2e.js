import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  copyFileSync,
  writeFileSync,
  existsSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import pkg from '../package.json' with { type: 'json' }

test(
  'packaged desktop boots, navigates and exposes the updater in an isolated profile',
  { skip: process.platform !== 'darwin' },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'reelfiles-desktop-'))
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const executablePath = resolve('release/ReelFiles-darwin-arm64/ReelFiles.app/Contents/MacOS/ReelFiles')
    const desktop = await _electron.launch({
      executablePath,
      args: [
        '--user-data-dir=' + join(home, 'data'),
        '--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ],
      env: { ...process.env, HOME: home, USERPROFILE: home, PORT: '0' },
      timeout: 60000,
    })
    try {
      const page = await desktop.firstWindow()
      page.setDefaultTimeout(6000)
      await page.getByRole('heading', { name: 'Find files' }).waitFor()
      assert.equal(await page.locator('.poster, .backdrop, .workspace').count(), 0)
      await page.getByRole('button', { name: /App updates|Update available/ }).click()
      await page.getByText('Installed version · ReelFiles ' + pkg.version).waitFor()
      const status = await page.evaluate(() => window.reelUpdates.status())
      assert.equal(status.supported, true)
      assert.equal(await page.getByLabel('GitHub token').count(), 0)
      assert.equal(await page.getByLabel('Check for updates on startup').isChecked(), true)
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Casts', exact: true }).click()
      await page.getByRole('heading', { name: 'DMM Cast' }).waitFor()
      assert.equal(
        await page.getByRole('link', { name: 'Set up DMM Cast' }).getAttribute('href'),
        'https://debridmediamanager.com/stremio',
      )
      await page.getByRole('button', { name: 'Browse', exact: true }).click()
      await page.route('**/api/title', (r) =>
        r.fulfill({
          json: {
            name: 'Dune',
            id: 'tt1160419',
            type: 'movie',
            provider: 'Cinemeta',
            description: 'Desktop metadata fixture',
          },
        }),
      )
      await page.route('**/api/titles', (r) =>
        r.fulfill({
          json: [
            { name: 'Dune', id: 'tt1160419', type: 'movie' },
            { name: 'Dune Part Two', id: 'tt15239678', type: 'movie' },
          ],
        }),
      )
      const field = page.getByRole('textbox', { name: 'Search', exact: true })
      await field.fill('Dune')
      await field.press('Enter')
      await page.locator('.results .pick').first().click()
      await page.getByRole('heading', { name: 'Dune', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Title details' }).click()
      await page.getByText('Desktop metadata fixture').waitFor()
      await page.keyboard.press('Escape')
      await page.keyboard.press('Meta+[')
      await page.getByText('Dune Part Two').waitFor()
      await page.getByRole('button', { name: 'Forward' }).click()
      await page.getByRole('heading', { name: 'Dune', exact: true }).waitFor()
      for (const width of [1440, 1411, 1380, 1361, 1281, 1251, 1121, 1120, 1081, 980, 951, 768, 480]) {
        await desktop.evaluate(
          ({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 760),
          width,
        )
        await page.waitForFunction((w) => window.innerWidth === w, width)
        assert((await field.boundingBox()).width >= 120, 'Search field squeezed at ' + width)
        if (width === 1361) {
          const scrollbar = await page.addStyleTag({
            content: 'html { overflow-y: scroll } ::-webkit-scrollbar { width: 17px }',
          })
          assert((await field.boundingBox()).width >= 120, 'Search field squeezed by the scrollbar')
          await scrollbar.evaluate((style) => style.remove())
        }
        assert(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
          'Overflow at ' + width,
        )
      }
    } finally {
      await desktop.close()
    }
  },
)

for (const mode of ['portable launcher', 'extracted Windows app']) {
  test(`${mode} confirms the packaged version`, { skip: process.platform !== 'win32' }, async (t) => {
    const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'reelfiles-portable-')))
    t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))
    const roaming = join(home, 'AppData', 'Roaming')
    const local = join(home, 'AppData', 'Local')
    mkdirSync(roaming, { recursive: true })
    mkdirSync(local, { recursive: true })
    const stage = mkdtempSync(join(home, '.reelfiles-update-'))
    const target = join(home, 'ReelFiles.exe')
    const marker = join(stage, 'ready')
    copyFileSync(resolve('release/ReelFiles-Portable-x64.exe'), target)
    writeFileSync(join(stage, 'Previous.exe'), 'backup')
    let executable = target
    if (mode === 'extracted Windows app') {
      execFileSync('7z', ['x', target, '-o' + home])
      executable = join(home, '$PLUGINSDIR', 'ReelFiles', 'ReelFiles.exe')
    }
    const launcher = spawn(executable, [], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...process.env,
        PORT: '0',
        USERPROFILE: home,
        TEMP: home,
        TMP: home,
        APPDATA: roaming,
        LOCALAPPDATA: local,
        ELECTRON_ENABLE_LOGGING: 'true',
        ELECTRON_ENABLE_STACK_DUMPING: 'true',
        RF_STAGE: stage,
        RF_VERSION: pkg.version,
        RF_TARGET: target,
        ...(executable !== target && { REELFILES_PORTABLE: target }),
      },
    })
    try {
      for (let i = 0; i < 360 && launcher.exitCode === null && !existsSync(marker); i++) await delay(250)
      if (!existsSync(marker)) {
        const status =
          launcher.exitCode === null ? 'timed out after 90s' : 'exited with code ' + launcher.exitCode
        assert.fail(`${mode} ${status} before confirming version ${pkg.version}`)
      }
      assert.equal(readFileSync(marker, 'utf8'), pkg.version)
    } finally {
      if (launcher.exitCode === null && launcher.pid)
        execFileSync('taskkill', ['/PID', String(launcher.pid), '/T', '/F'])
    }
  })
}
