// Preload for the browser UI (virk://chrome). Exposes window.virk.
const { contextBridge, ipcRenderer } = require('electron')

const handlers = new Map()
ipcRenderer.on('virk:event', (e, name, payload) => {
  for (const fn of [...(handlers.get(name) || []), ...(handlers.get('*') || [])]) {
    try { name === '*' ? fn(payload) : fn(payload, name) } catch (err) { console.error('[virk]', name, err) }
  }
})

const call = (method, ...args) => ipcRenderer.invoke('virk:call', method, ...args)
contextBridge.exposeInMainWorld('virk', {
  call,
  run: (cmd) => call('run', cmd),
  on(name, fn) {
    if (!handlers.has(name)) handlers.set(name, new Set())
    handlers.get(name).add(fn)
    return () => handlers.get(name).delete(fn)
  },
  platform: process.platform,
  extensions: process.argv.includes('--virk-ext=1'),
})

if (process.argv.includes('--virk-ext=1')) {
  try { require('electron-chrome-extensions/browser-action').injectBrowserAction() } catch (e) { console.warn('[virk] extension actions unavailable', e) }
}
