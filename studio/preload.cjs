const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  library: () => ipcRenderer.invoke('read'),
  save: (animation) => ipcRenderer.invoke('save', animation),
  window: (action) => ipcRenderer.invoke('window', action),
});
