'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld(
  'terminal',
  Object.freeze({
    call: async (name, payload = {}) => {
      const result = await ipcRenderer.invoke('action', name, payload);
      if (!result.ok) throw Error(result.error);
      return result.data;
    },
    subscribe: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('state', handler);
      return () => ipcRenderer.removeListener('state', handler);
    },
  }),
);
