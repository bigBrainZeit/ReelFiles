import { existsSync } from 'node:fs'
import { readFile, writeFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Problem } from './http.js'
import { latest, packages } from './releases.js'
import { installTarget, prepareUpdate } from './install.js'

export function createUpdater({
  app,
  window,
  dialog,
  safeStorage,
  server,
  platform,
  executable = process.execPath,
  portable = process.env.REELFILES_PORTABLE,
  check = latest,
  prepare = prepareUpdate,
}) {
  const path = join(app.getPath('userData'), 'github-update-token.bin')
  const installed = app.getVersion()
  const supported = app.isPackaged && !!packages[platform] && (platform !== 'win32-x64' || !!portable)
  let pending,
    busy = false,
    installing = false

  const state = () => ({
    installed,
    saved: existsSync(path),
    supported,
    available: pending?.update.version,
    size: pending?.update.size,
  })

  async function checkRelease(input, remember) {
    pending = null
    let token = input?.trim()
    if (!token) {
      if (!existsSync(path)) throw new Problem('Enter a GitHub token to check this private repository.')
      try {
        token = (await safeStorage.decryptStringAsync(await readFile(path))).result
      } catch {
        throw new Problem('Cannot open the saved token. Forget it and enter a new one.')
      }
    }
    const result = await check(token, installed, platform)
    if (input?.trim() && remember) {
      if (!(await safeStorage.isAsyncEncryptionAvailable()))
        throw new Problem('Encrypted storage is unavailable. Uncheck Remember to check once.')
      const encrypted = await safeStorage.encryptStringAsync(token)
      await writeFile(path + '.tmp', encrypted, { mode: 0o600 })
      await rename(path + '.tmp', path)
    }
    if (result.update) pending = { token, update: result.update }
    return { ...state(), status: result.status }
  }

  async function install() {
    if (!pending) throw new Problem('Check for updates first.')
    if (server.testingTorrent()) throw new Problem('Wait for the Real-Debrid live test to finish.')
    const { token, update } = pending
    const target = installTarget(platform, executable, portable)
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Install ReelFiles ' + update.version + ' and restart?',
      detail:
        'This replaces the current app. Finish downloads and playback first. Active casts and unsaved connections end when the app restarts.',
      buttons: ['Cancel', 'Install and restart'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response !== 1) return state()
    installing = true
    try {
      const current = await check(token, installed, platform)
      if (
        current.update?.id !== update.id ||
        current.update?.size !== update.size ||
        current.update?.digest !== update.digest ||
        current.update?.version !== update.version
      ) {
        pending = null
        throw new Problem('The latest release changed. Check for updates again.')
      }
      const cancel = await prepare(token, update, platform, target)
      if (server.testingTorrent()) {
        await cancel()
        throw new Problem('A Real-Debrid live test started. Finish it before updating.')
      }
      installing = false
      app.quit()
      return state()
    } finally {
      installing = false
    }
  }

  async function handle(action, input, remember) {
    if (action === 'status') return state()
    if (busy) return { ...state(), error: 'An update operation is already in progress.' }
    busy = true
    try {
      if (action === 'forget') {
        pending = null
        await rm(path, { force: true })
        return state()
      }
      if (!supported)
        throw new Problem('Updates require the packaged Apple silicon or portable Windows x64 app.')
      if (action === 'check') return await checkRelease(input, remember)
      if (action === 'install') return await install()
      throw new Problem('Unknown update request.')
    } catch (e) {
      return {
        ...state(),
        error:
          e instanceof Problem
            ? e.message
            : 'Could not check for updates. Check your connection and local storage.',
      }
    } finally {
      busy = false
    }
  }
  return { handle, installing: () => installing }
}
