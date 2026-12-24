import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { downloadUpdate, latest, selectUpdate } from '../src/releases.js'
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

test('a private repo without releases is distinct from an inaccessible repo', async () => {
  const missing = () => new Response(null, { status: 404 })
  await assert.rejects(latest('token', '0.1.0', mac, missing), /GitHub access/)
  const paths = []
  const result = await latest('token', '0.1.0', mac, (url, opts) => {
    paths.push(new URL(url).pathname)
    assert.equal(opts.headers.Authorization, 'Bearer token')
    return paths.length === 1 ? missing() : Response.json([])
  })
  assert.equal(result.status, 'unreleased')
  assert.deepEqual(paths, [
    '/repos/bigBrainZeit/ReelFiles/releases/latest',
    '/repos/bigBrainZeit/ReelFiles/releases',
  ])
  assert.deepEqual(await latest('token', '0.1.0', mac, () => Response.json(release)), {
    status: 'available',
    update,
  })
})

test('download uses a fixed asset endpoint and strips credentials at the GitHub redirect', async (t) => {
  const file = join(temporary(t), 'download')
  const target = 'https://release-assets.githubusercontent.com/package'
  await downloadUpdate('token', update, file, (url, options) => {
    if (String(url) === target) {
      assert.equal(options.headers, undefined)
      assert.equal(options.redirect, 'error')
      return new Response(bytes)
    }
    assert.equal(url, 'https://api.github.com/repos/bigBrainZeit/ReelFiles/releases/assets/12')
    assert.equal(options.headers.Authorization, 'Bearer token')
    assert.equal(options.redirect, 'manual')
    return Response.redirect(target, 302)
  })
  assert.deepEqual(readFileSync(file), bytes)
  await assert.rejects(
    downloadUpdate('token', update, file, () => Response.redirect('https://example.com/asset', 302)),
    /Unexpected/,
  )
  await assert.rejects(
    downloadUpdate('token', update, file, () => new Response(bytes)),
    { code: 'EEXIST' },
  )
})

test('truncated, oversized or corrupted downloads fail verification', async (t) => {
  const dir = temporary(t)
  for (const data of [bytes.subarray(1), Buffer.alloc(bytes.length + 1), Buffer.alloc(bytes.length)]) {
    await assert.rejects(
      downloadUpdate('token', update, join(dir, String(data.length)), () => new Response(data)),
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
  const create = () =>
    createUpdater({
      app: {
        isPackaged: true,
        getVersion: () => '0.1.0',
        getPath: () => dir,
        quit: () => events.push('quit'),
      },
      platform: mac,
      executable: join(dir, 'ReelFiles.app', 'Contents', 'MacOS', 'ReelFiles'),
      server: { testingTorrent: () => mock.live },
      safeStorage: {
        isAsyncEncryptionAvailable: async () => !mock.unavailable,
        encryptStringAsync: async () => Buffer.from('encrypted'),
        decryptStringAsync: async (data) => {
          assert.equal(data.toString(), 'encrypted')
          return { result: 'private-value' }
        },
      },
      dialog: {
        showMessageBox: async (_window, options) => {
          assert.equal(options.defaultId, 0)
          events.push('confirm')
          return { response: mock.confirm }
        },
      },
      check: async (token) => {
        assert.equal(token, 'private-value')
        events.push('check')
        return { status: 'available', update: mock.update }
      },
      prepare: async () => {
        events.push('prepare')
        if (mock.startLive) mock.live = true
        return () => events.push('cancel')
      },
    })
  return Object.assign(mock, { create, ...create() })
}

test('one-time checks stay in memory, encrypted opt-in survives reopen, forget clears the offer', async (t) => {
  const f = fixture(t)
  assert.match((await f.handle('install')).error, /Check for updates/)
  const info = await f.handle('check', 'private-value', false)
  assert.equal(info.available, update.version)
  assert.doesNotMatch(JSON.stringify(info), /private-value/)
  assert.deepEqual(readdirSync(f.dir), [])
  f.unavailable = true
  assert.match((await f.handle('check', 'private-value', true)).error, /unavailable/)
  assert.deepEqual(readdirSync(f.dir), [])
  f.unavailable = false
  assert.equal((await f.handle('check', 'private-value', true)).saved, true)
  const reopened = f.create()
  assert.equal((await reopened.handle('check')).available, update.version)
  assert.equal((await reopened.handle('forget')).saved, false)
  assert.deepEqual(readdirSync(f.dir), [])
  assert.match((await reopened.handle('install')).error, /Check for updates/)
})

test('confirmation and a matching second check precede any installation', async (t) => {
  const f = fixture(t)
  await f.handle('check', 'private-value')
  await f.handle('install')
  assert.deepEqual(f.events, ['check', 'confirm'])
  f.confirm = 1
  f.update = { ...update, id: 42 }
  assert.match((await f.handle('install')).error, /changed/)
  assert.deepEqual(f.events, ['check', 'confirm', 'confirm', 'check'])
  assert.match((await f.handle('install')).error, /Check for updates/)
  f.update = update
  await f.handle('check', 'private-value')
  const installing = f.handle('install')
  assert.match((await f.handle('install')).error, /already in progress/)
  await installing
  assert.deepEqual(f.events.slice(-4), ['confirm', 'check', 'prepare', 'quit'])
  assert.equal(f.installing(), false)
})

test('a live torrent test blocks installation even when it starts during preparation', async (t) => {
  const f = fixture(t)
  f.live = true
  f.confirm = 1
  await f.handle('check', 'private-value')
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
