const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('info'),
  list: () => ipcRenderer.invoke('list'),
  status: () => ipcRenderer.invoke('status'),
  add: (name) => ipcRenderer.invoke('add', name),
  open: (id) => ipcRenderer.invoke('open', id),
  openMain: () => ipcRenderer.invoke('open-main'),
  close: (id) => ipcRenderer.invoke('close', id),
  rename: (id, name) => ipcRenderer.invoke('rename', id, name),
  reorder: (ids) => ipcRenderer.invoke('reorder', ids),
  remove: (id) => ipcRenderer.invoke('remove', id),
  openFolder: (id) => ipcRenderer.invoke('open-folder', id),
  proxy: (id, cfg) => ipcRenderer.invoke('proxy', id, cfg),
  proxyClearLabel: (id) => ipcRenderer.invoke('proxy-clear-label', id),
  pickTelegram: () => ipcRenderer.invoke('pick-telegram'),
  pickAvatar: (id) => ipcRenderer.invoke('pick-avatar', id),
  setAvatarFile: (id, file) => ipcRenderer.invoke('set-avatar-file', id, file),
  clearAvatar: (id) => ipcRenderer.invoke('clear-avatar', id),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  openExternal: (url) => ipcRenderer.invoke('open-external', url)
});
