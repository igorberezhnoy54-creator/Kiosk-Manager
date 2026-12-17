'use strict';

// Preload bridge for the Kiosk Manager Windows client.
// Exposes a minimal, promise-based API to the renderer (context-isolated).

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Call the backend: call(path, method, body, token)
  // e.g. api.call('/api/client/preset', 'GET', null, token)
  call: (apiPath, method, body, token) =>
    ipcRenderer.invoke('api-call', apiPath, method, body, token),

  // Local configuration (currently: { api_base }).
  getConfig: () => ipcRenderer.invoke('get-config'),

  // Persist the manually entered server address (setup screen); the main
  // process then starts/reloads the kiosk with it.
  saveConfig: (apiBase) => ipcRenderer.invoke('save-config', apiBase),

  // Open a URL in the OS default browser (button action_type=open_url,
  // FEATURE-interactive-screens.md §1). The main process re-validates the
  // http/https scheme; URLs are never opened inside the kiosk WebView.
  openUrl: (url) => ipcRenderer.invoke('open-external', url),

  // Ask the main process to quit the application.
  quit: () => ipcRenderer.invoke('quit')
});
