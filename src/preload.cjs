const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('reelUpdates', {
  ready: () => ipcRenderer.invoke('reelfiles:update', 'ready'),
  status: () => ipcRenderer.invoke('reelfiles:update', 'status'),
  check: () => ipcRenderer.invoke('reelfiles:update', 'check'),
  dismiss: () => ipcRenderer.invoke('reelfiles:update', 'dismiss'),
  install: () => ipcRenderer.invoke('reelfiles:update', 'install'),
  forget: () => ipcRenderer.invoke('reelfiles:update', 'forget'),
})
