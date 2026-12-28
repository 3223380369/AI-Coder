'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  send: (channel, ...args) => ipcRenderer.send(channel, ...args),
  panelsSync: () => ipcRenderer.sendSync('ui:panelsSync'),
  on: (channel, cb) => {
    const allowed = ['chat:event', 'model:status', 'media:progress', 'models:download', 'engine:packProgress', 'checkpoint:new', 'tools:changed', 'container:provisionLog', 'renderFetch:pullLog', 'env:report', 'env:need'];
    if (!allowed.includes(channel)) return () => {};
    const fn = (e, data) => {
      try {
        cb(data);
      } catch (err) {
        console.error('[event:' + channel + '] handler failed', err && err.stack || err);
      }
    };
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  },
});
