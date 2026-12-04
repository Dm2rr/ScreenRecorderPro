'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const send = (channel, ...args) => ipcRenderer.send(channel, ...args);
const subscriptions = new Map();
function on(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  const dispose = () => ipcRenderer.removeListener(channel, listener);
  const set = subscriptions.get(channel) || new Set(); set.add(dispose); subscriptions.set(channel, set);
  return dispose;
}
contextBridge.exposeInMainWorld('screenpro', Object.freeze({
  getVersion: () => invoke('app:get-version'), checkUpdate: () => invoke('app:check-update'), installUpdate: () => invoke('app:install-update'), getSettings: () => invoke('app:get-settings'), setSetting: (k,v) => invoke('app:set-setting',k,v),
  getSources: () => invoke('capture:get-sources'), chooseFolder: () => invoke('dialog:choose-folder'),
  beginRecording: name => invoke('recording:begin',name), appendRecording: chunk => invoke('recording:append',chunk), finishRecording: () => invoke('recording:finish'), cancelRecording: () => invoke('recording:cancel'),
  saveScreenshot: (data,name) => invoke('media:save-screenshot',data,name), listMedia: () => invoke('media:list'), openMedia: p => invoke('media:open',p), showInFolder: p => invoke('media:show-in-folder',p), deleteMedia: p => invoke('media:delete',p),
  minimize: () => send('window:minimize'), toggleMaximize: () => send('window:toggle-maximize'), close: () => send('window:close'), toggleFloating: () => send('floating:toggle'), closeFloating: () => send('floating:close'), floatingAction: a => send('floating:action',a), setFloatingState: s => send('floating:set-state',s), openPlayer: p => send('player:open',p), on
}));
