'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * A deliberately small, explicit bridge. The renderer never gets Node or raw
 * ipcRenderer access; it can only ask for the attendance operations below.
 */
contextBridge.exposeInMainWorld('dayou', {
  getBootstrap: () => ipcRenderer.invoke('attendance:get-bootstrap'),
  toggleDate: (dateKey) => ipcRenderer.invoke('attendance:toggle-date', dateKey),
  updateSettings: (patch) => ipcRenderer.invoke('attendance:update-settings', patch),
  resetPosition: () => ipcRenderer.invoke('attendance:reset-position'),
  openDataFolder: () => ipcRenderer.invoke('attendance:open-data-folder'),
  hideWindow: () => ipcRenderer.invoke('attendance:hide-window'),
  quitApp: () => ipcRenderer.invoke('attendance:quit-app'),
  onStateChanged: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('attendance:state-changed', (_event, state) => callback(state));
  },
});
