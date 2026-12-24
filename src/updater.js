import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Problem } from './http.js'
import { latest, packages } from './releases.js'
import { installTarget, prepareUpdate } from './install.js'

export function createUpdater({
  app,
  window,
  dialog,
  server,
  platform,
  executable = process.execPath,
  portable = process.env.REELFILES_PORTABLE,
  check = latest,
  prepare = prepareUpdate,
}) {
  const legacyPath = join(app.getPath('userData'), 'github-update-token.bin')
  const installed = app.getVersion()
  const supported = app.isPackaged && !!packages[platform] && (platform !== 'win32-x64' || !!portable)
  let pending,
    busy = false,
    installing = false

  const state = () => ({
    installed,
    legacyToken: existsSync(legacyPath) || existsSync(legacyPath + '.tmp'),
    supported,
    available: pending?.version,
    size: pending?.size,
  })

  async function checkRelease() {
    pending = null
    const result = await check(installed, platform)
    pending = result.update
    return { ...state(), status: result.status }
  }

  async function install() {
    if (!pending) throw new Problem('Check for updates first.')
    if (server.testingTorrent()) throw new Problem('Wait for the Real-Debrid live test to finish.')
    const update = pending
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
      const current = await check(installed, platform)
      if (
        current.update?.id !== update.id ||
        current.update?.size !== update.size ||
        current.update?.digest !== update.digest ||
        current.update?.version !== update.version
      ) {
        pending = null
        throw new Problem('The latest release changed. Check for updates again.')
      }
      const cancel = await prepare(update, platform, target)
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

  async function handle(action) {
    if (action === 'status') return state()
    if (busy) return { ...state(), error: 'An update operation is already in progress.' }
    busy = true
    try {
      if (action === 'forget') {
        await rm(legacyPath, { force: true })
        await rm(legacyPath + '.tmp', { force: true })
        return state()
      }
      if (action === 'dismiss') {
        pending = null
        return state()
      }
      if (!supported)
        throw new Problem('Updates require the packaged Apple silicon or portable Windows x64 app.')
      if (action === 'check') return await checkRelease()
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
