import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron'
import { join } from 'node:path'
import { pendingStart } from './install.js'
import { createUpdater } from './updater.js'
import { launchPlayer } from './players.js'
import { startServer } from './server.js'

let acknowledge
const mac = process.platform === 'darwin'
const externalSites = new Set([
  'https://www.imdb.com',
  'https://www.themoviedb.org',
  'https://thetvdb.com',
  'https://creativecommons.org',
  'https://www.youtube.com',
  'https://real-debrid.com',
  'https://debridmediamanager.com',
  'https://torrentio.strem.fun',
])

async function openReelFiles() {
  acknowledge = pendingStart(app)
  const { server, url } = await startServer({ launchPlayer, storage: safeStorage })
  app.on('will-quit', () => {
    server.close()
    server.closeAllConnections()
  })

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' }] : []),
      { role: 'fileMenu' },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  )
  const window = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 480,
    minHeight: 480,
    show: false,
    backgroundColor: '#0c1016',
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      sandbox: true,
      enableBlinkFeatures: 'AudioVideoTracks',
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const contents = window.webContents
  function travel(direction) {
    const history = contents.navigationHistory
    if (direction === 'back' && history.canGoBack()) history.goBack()
    if (direction === 'forward' && history.canGoForward()) history.goForward()
  }
  window.on('app-command', (_event, command) => {
    if (command === 'browser-backward') travel('back')
    if (command === 'browser-forward') travel('forward')
  })
  if (mac)
    window.on('swipe', (_event, direction) => {
      if (direction === 'left') travel('back')
      if (direction === 'right') travel('forward')
    })
  const updater = createUpdater({
    app,
    window,
    dialog,
    server,
    platform: process.platform + '-' + process.arch,
  })
  const preventClose = (event) => {
    if (updater.installing() || server.pendingOperation()) {
      event.preventDefault()
      dialog.showMessageBox({
        type: 'info',
        message: updater.installing()
          ? 'Wait for the update to finish.'
          : 'Wait for the ' + server.pendingOperation() + ' to finish before quitting ReelFiles.',
      })
    }
  }
  app.on('before-quit', preventClose)
  ipcMain.handle('reelfiles:update', async (event, action) => {
    if (
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame.url !== url + '/'
    )
      throw new Error('Updates are available from the ReelFiles desktop window only.')
    if (action === 'ready') {
      if (acknowledge) {
        const ready = acknowledge
        acknowledge = null
        try {
          await ready()
        } catch {
          app.exit(1)
        }
      }
      return
    }
    return updater.handle(action)
  })
  contents.setWindowOpenHandler(({ url: target }) => {
    const link = URL.parse(target)
    if (link?.protocol === 'https:' && externalSites.has(link.origin)) {
      shell.openExternal(target).catch(() => dialog.showErrorBox('ReelFiles', 'Could not open your browser.'))
    }
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, target) => {
    if (URL.parse(target)?.origin !== url) event.preventDefault()
  })
  contents.session.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write')
  })
  if (!mac) window.on('close', preventClose)
  if (mac) {
    const hide = (event) => {
      event.preventDefault()
      window.hide()
    }
    window.on('close', hide)
    app.on('before-quit', () => {
      if (!updater.installing() && !server.pendingOperation()) window.off('close', hide)
    })
  }
  const show = () => {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
  app.on('second-instance', show)
  app.on('activate', show)
  await window.loadURL(url)
  show()
}

if (app.requestSingleInstanceLock()) {
  app.on('window-all-closed', () => app.quit())
  app
    .whenReady()
    .then(openReelFiles)
    .catch((error) => {
      if (acknowledge) return app.exit(1)
      const detail =
        error.code === 'EADDRINUSE'
          ? `Local port ${error.port} is in use. Close the other ReelFiles server or app using that port and try again.`
          : error.message
      dialog.showErrorBox('ReelFiles could not start', detail)
      app.quit()
    })
} else {
  app.quit()
}
