import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { downloadUpdate, latest, packages, selectUpdate } from '../src/releases.js'
import { installTarget, pendingStart } from '../src/install.js'
import { createUpdater } from '../src/updater.js'

const mac = 'darwin-arm64'
const bytes = Buffer.from('release content')
const asset = {
  id: 12,
  state: 'uploaded',
  name: 'ReelFiles-macOS-arm64.zip',
  size: bytes.length,
  digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
}
const windows = { ...asset, id: 13, name: 'ReelFiles-Portable-x64.exe' }
const release = { tag_name: 'v0.10.0', assets: [asset, windows] }
const update = selectUpdate(release, '0.9.9', mac)

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reelfiles-update-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('the release workflow publishes the filenames produced by packaging and expected by the updater', () => {
  const source = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  const workflow = source('.github/workflows/release.yml')
  const macName = packages[mac]
  const winName = packages['win32-x64']
  const builds = [...workflow.matchAll(/- runner: (macos|windows)-\S+\s+asset: (\S+)/g)]
  assert.deepEqual(Object.fromEntries(builds.map(([, os, name]) => [os, name])), {
    macos: macName,
    windows: winName,
  })
  assert.equal(workflow.match(/ditto [^\r\n]+ release\/(\S+)/)?.[1], macName)
  assert.equal(source('scripts/portable.nsi').match(/OutFile "\.\.\/release\/([^"]+)"/)?.[1], winName)
  assert.ok(source('scripts/package.js').includes("signWindows('release/" + winName + "')"))
  assert.deepEqual(
    workflow
      .match(/files=\(([^)]+)\)/)?.[1]
      .split(/\s+/)
      .sort(),
    [macName, winName].sort(),
  )
})

test('only newer stable versions with one matching uploaded package are offered', () => {
  assert.equal(update.version, '0.10.0')
  assert.equal(update.id, asset.id)
  assert.equal(selectUpdate(release, '0.9.9', 'win32-x64').id, windows.id)
  for (const current of ['0.10.0', '0.10.1', '1.0.0']) assert.equal(selectUpdate(release, current, mac), null)
  for (const flags of [{ draft: true }, { prerelease: true }])
    assert.equal(selectUpdate({ ...release, ...flags }, '0.1.0', mac), null)
  for (const tag_name of ['v0.11.0-beta', 'v01.0.0', '1.0.0', 'v2.65536.0'])
    assert.throws(() => selectUpdate({ ...release, tag_name }, '0.1.0', mac), /stable/)
  for (const assets of [
    [windows],
    [asset, asset],
    [{ ...asset, state: 'open' }],
    [{ ...asset, digest: null }],
    [{ ...asset, size: 0 }],
  ])
    assert.throws(() => selectUpdate({ ...release, assets }, '0.1.0', mac), /unique|size/)
})

test('a public repo without releases is distinct from an inaccessible repo', async () => {
  const missing = () => new Response(null, { status: 404 })
  await assert.rejects(latest('0.1.0', mac, missing), /public releases/)
  const paths = []
  const result = await latest('0.1.0', mac, (url, opts) => {
    paths.push(new URL(url).pathname)
    assert.equal(new Headers(opts.headers).has('Authorization'), false)
    return paths.length === 1 ? missing() : Response.json([])
  })
  assert.equal(result.status, 'unreleased')
  assert.deepEqual(paths, [
    '/repos/bigBrainZeit/ReelFiles/releases/latest',
    '/repos/bigBrainZeit/ReelFiles/releases',
  ])
  assert.deepEqual(await latest('0.1.0', mac, () => Response.json(release)), {
    status: 'available',
    update,
  })
})

test('the first installed release can check, then fetch the next stable build on each platform', async (t) => {
  for (const [platform, expected] of [
    [mac, asset],
    ['win32-x64', windows],
  ]) {
    const dir = temporary(t)
    let published = { ...release, tag_name: 'v0.1.0' }
    const request = async (url, options) => {
      assert.equal(new Headers(options.headers).has('Authorization'), false)
      assert.equal(new URL(url).origin, 'https://api.github.com')
      if (url.endsWith('/releases/latest')) return Response.json(published)
      assert.equal(url, 'https://api.github.com/repos/bigBrainZeit/ReelFiles/releases/assets/' + expected.id)
      return new Response(bytes)
    }
    const check = () => latest('0.1.0', platform, request)
    assert.deepEqual(await check(), { status: 'current' })
    published = { ...release, prerelease: true }
    assert.deepEqual(await check(), { status: 'current' })
    published = release
    const result = await check()
    assert.equal(result.status, 'available')
    assert.equal(result.update.name, expected.name)
    const path = join(dir, result.update.name)
    await downloadUpdate(result.update, path, request)
    assert.deepEqual(readFileSync(path), bytes)
  }
})

test('anonymous downloads use the fixed GitHub endpoint and only follow trusted redirects', async (t) => {
  const file = join(temporary(t), 'download')
  const target = 'https://release-assets.githubusercontent.com/package'
  await downloadUpdate(update, file, (url, options) => {
    if (String(url) === target) {
      assert.equal(options.headers, undefined)
      assert.equal(options.redirect, 'error')
      return new Response(bytes)
    }
    assert.equal(url, 'https://api.github.com/repos/bigBrainZeit/ReelFiles/releases/assets/12')
    assert.equal(new Headers(options.headers).has('Authorization'), false)
    assert.equal(options.headers.Accept, 'application/octet-stream')
    assert.equal(options.redirect, 'manual')
    return Response.redirect(target, 302)
  })
  assert.deepEqual(readFileSync(file), bytes)
  await assert.rejects(
    downloadUpdate(update, file, () => Response.redirect('https://example.com/asset', 302)),
    /Unexpected/,
  )
  await assert.rejects(
    downloadUpdate(update, file, () => new Response(bytes)),
    { code: 'EEXIST' },
  )
})

test('truncated, oversized or corrupted downloads fail verification', async (t) => {
  const dir = temporary(t)
  for (const data of [bytes.subarray(1), Buffer.alloc(bytes.length + 1), Buffer.alloc(bytes.length)]) {
    await assert.rejects(
      downloadUpdate(update, join(dir, String(data.length)), () => new Response(data)),
      /verification|exceeded/,
    )
  }
})

test('only the app bundle or outer portable executable can be replaced', (t) => {
  const dir = temporary(t)
  const bundle = join(dir, 'ReelFiles.app')
  assert.equal(installTarget(mac, join(bundle, 'Contents', 'MacOS', 'ReelFiles')), bundle)
  assert.throws(() => installTarget(mac, join(dir, 'ReelFiles')))
  const launcher = join(dir, 'My copy.exe')
  const inner = join(dir, 'temp', 'ReelFiles.exe')
  assert.equal(installTarget('win32-x64', inner, launcher), launcher)
  for (const path of [undefined, inner, 'relative.exe', bundle])
    assert.throws(() => installTarget('win32-x64', inner, path))
})

function fixture(t) {
  const dir = temporary(t)
  const events = []
  const mock = { dir, events, live: false, confirm: 0, update }
  const updater = createUpdater({
    app: {
      isPackaged: true,
      getVersion: () => '0.1.0',
      quit: () => events.push('quit'),
    },
    platform: mac,
    executable: join(dir, 'ReelFiles.app', 'Contents', 'MacOS', 'ReelFiles'),
    server: { pendingOperation: () => mock.operation || (mock.live && 'Real-Debrid live test') },
    dialog: {
      showMessageBox: async (_window, options) => {
        assert.equal(options.defaultId, 0)
        events.push('confirm')
        return { response: mock.confirm }
      },
    },
    check: async (installed, platform) => {
      assert.equal(installed, '0.1.0')
      assert.equal(platform, mac)
      events.push('check')
      return { status: 'available', update: mock.update }
    },
    prepare: async (asset, platform) => {
      assert.deepEqual(asset, update)
      assert.equal(platform, mac)
      events.push('prepare')
      if (mock.startLive) mock.live = true
      return () => events.push('cancel')
    },
  })
  return Object.assign(mock, updater)
}

test('anonymous checks need no profile storage and dismissal clears the pending release', async (t) => {
  const f = fixture(t)
  assert.match((await f.handle('install')).error, /Check for updates/)
  assert.equal((await f.handle('check')).available, update.version)
  assert.deepEqual(readdirSync(f.dir), [])
  assert.equal((await f.handle('dismiss')).available, undefined)
  assert.match((await f.handle('install')).error, /Check for updates/)
  assert.equal((await f.handle('check')).available, update.version)
})

test('anonymous update checks distinguish rate limiting from no published release', async () => {
  for (const status of [403, 429])
    await assert.rejects(
      latest('0.1.0', mac, () => new Response(null, { status })),
      /try again later/i,
    )
})

test('confirmation and a matching second check precede any installation', async (t) => {
  const f = fixture(t)
  await f.handle('check')
  await f.handle('install')
  assert.deepEqual(f.events, ['check', 'confirm'])
  f.confirm = 1
  f.update = { ...update, id: 42 }
  assert.match((await f.handle('install')).error, /changed/)
  assert.deepEqual(f.events, ['check', 'confirm', 'confirm', 'check'])
  assert.match((await f.handle('install')).error, /Check for updates/)
  f.update = update
  await f.handle('check')
  const installing = f.handle('install')
  assert.match((await f.handle('install')).error, /already in progress/)
  await installing
  assert.deepEqual(f.events.slice(-4), ['confirm', 'check', 'prepare', 'quit'])
  assert.equal(f.installing(), false)
})

test('a pending DMM cast prevents an update from closing the app', async (t) => {
  const f = fixture(t)
  f.operation = 'DMM Cast request'
  await f.handle('check')
  assert.match((await f.handle('install')).error, /DMM Cast/)
  assert.deepEqual(f.events, ['check'])
})

test('a live torrent test blocks installation even when it starts during preparation', async (t) => {
  const f = fixture(t)
  f.live = true
  f.confirm = 1
  await f.handle('check')
  assert.match((await f.handle('install')).error, /live test/)
  assert.deepEqual(f.events, ['check'])
  f.live = false
  f.startLive = true
  assert.match((await f.handle('install')).error, /live test/)
  assert.deepEqual(f.events.slice(-2), ['prepare', 'cancel'])
  assert.equal(f.installing(), false)
})

test('only the running update target can acknowledge startup and the backup remains intact', async (t) => {
  const home = temporary(t)
  const stage = mkdtempSync(join(home, '.reelfiles-update-'))
  const app = { isPackaged: true, getVersion: () => '1.2.0' }
  const target = join(home, 'ReelFiles.app')
  const exe = join(target, 'Contents', 'MacOS', 'ReelFiles')
  const env = { RF_STAGE: stage, RF_VERSION: '1.2.0', RF_TARGET: target }
  assert.equal(pendingStart(app, mac, exe, { ...env, RF_VERSION: '1.1.0' }), undefined)
  assert.equal(pendingStart(app, mac, exe, { ...env, RF_STAGE: home }), undefined)
  assert.equal(pendingStart(app, mac, exe, { ...env, RF_TARGET: join(home, 'Different.app') }), undefined)
  mkdirSync(join(stage, 'Previous.app'))
  const ready = pendingStart(app, mac, exe, env)
  assert.deepEqual(readdirSync(stage), ['Previous.app'])
  await ready()
  assert.equal(readFileSync(join(stage, 'ready'), 'utf8'), app.getVersion())
  assert.deepEqual(readdirSync(stage).sort(), ['Previous.app', 'ready'])
})
