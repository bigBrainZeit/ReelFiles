const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('reelUpdates', {
  status: () => ipcRenderer.invoke('reelfiles:update', 'status'),
  check: (token, remember) => ipcRenderer.invoke('reelfiles:update', 'check', token, remember),
  install: () => ipcRenderer.invoke('reelfiles:update', 'install'),
  forget: () => ipcRenderer.invoke('reelfiles:update', 'forget'),
})
