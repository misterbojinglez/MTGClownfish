// What the game page may ask of the desktop app, and nothing more: fullscreen, for its Settings dialog, quitting,
// for the start screen's Exit Game, and the page zoom it scales the interface with (client/src/uiScale.ts).
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  setFullScreen: (on) => ipcRenderer.send('fullscreen:set', !!on),
  isFullScreen: () => ipcRenderer.invoke('fullscreen:get'),
  onFullScreen: (fn) => {
    ipcRenderer.on('fullscreen:changed', (_e, on) => fn(!!on));
  },
  /** Exit Game, on the start screen */
  quit: () => ipcRenderer.send('app:quit'),
  getZoom: () => webFrame.getZoomFactor(),
  setZoom: (f) => {
    const z = Number(f);
    if (Number.isFinite(z) && z >= 0.5 && z <= 3) webFrame.setZoomFactor(z);
  },
  /** the View menu's Larger / Smaller / Actual Size: +1, -1 or 0 */
  onZoomStep: (fn) => {
    ipcRenderer.on('zoom:step', (_e, step) => fn(Math.sign(Number(step)) || 0));
  },
});
