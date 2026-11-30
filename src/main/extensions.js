// Chrome extensions, best effort, via electron-chrome-extensions. Unpacked
// extensions go in ~/.virk/extensions/unpacked/<name>; Web Store installs land
// in ~/.virk/extensions/store. If anything here fails, Virk keeps working
// without extensions.
const fs = require('fs')
const path = require('path')
const { P } = require('./paths')
const { store } = require('./store')

let ext = null
let ses = null

async function init(session, chromeSession) {
  if (!store.get('extensions.enabled')) return
  ses = session
  try {
    const { ElectronChromeExtensions } = require('electron-chrome-extensions')
    const W = () => require('./windows')
    const findTab = (wc) => W().fromWebContents(wc)
    ext = new ElectronChromeExtensions({
      session,
      async createTab(details) {
        const w = W().all().find((x) => x.win.id === details.windowId) || W().focused() || W().create({ urls: [] })
        const t = w.addTab(details.url || null, { background: details.active === false })
        return [t.wc, w.win]
      },
      selectTab(wc) { const f = findTab(wc); if (f && f.tab) f.win.activate(f.tab) },
      removeTab(wc) { const f = findTab(wc); if (f && f.tab) f.win.closeTab(f.tab) },
      async createWindow(details) {
        const urls = [].concat(details.url || [])
        const w = W().create({ urls: urls.length ? urls : [null] })
        return w.win
      },
      removeWindow(win) { const w = W().all().find((x) => x.win === win); if (w) w.win.close() },
    })
    const { ElectronChromeExtensions: E } = require('electron-chrome-extensions')
    E.handleCRXProtocol(chromeSession)
  } catch (e) {
    console.error('[virk] extensions unavailable:', e.message)
    ext = null
    return
  }
  if (store.get('extensions.webStore')) {
    try {
      const { installChromeWebStore } = require('electron-chrome-web-store')
      await installChromeWebStore({ session, extensionsPath: P.store, autoUpdate: true, loadExtensions: true })
    } catch (e) { console.error('[virk] web store:', e.message) }
  }
  for (const d of safeDirs(P.unpacked)) {
    try { await session.extensions.loadExtension(d, { allowFileAccess: true }) } catch (e) { console.error('[virk] extension', d, e.message) }
  }
}
function safeDirs(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => path.join(dir, e.name)).filter((d) => fs.existsSync(path.join(d, 'manifest.json'))) } catch { return [] }
}

function addTab(wc, win) { try { if (ext) ext.addTab(wc, win) } catch {} }
function selectTab(wc) { try { if (ext) ext.selectTab(wc) } catch {} }
function contextItems(wc, params) { return ext ? ext.getContextMenuItems(wc, params) : [] }

function list() {
  if (!ses) return []
  return ses.extensions.getAllExtensions().map((e) => ({
    id: e.id, name: e.name, version: e.version, path: e.path,
    description: (e.manifest && e.manifest.description) || '',
    source: e.path.startsWith(P.store) ? 'store' : 'unpacked',
  }))
}
async function loadUnpacked(dir) {
  if (!ses) throw new Error('Extensions are turned off')
  const name = path.basename(dir)
  const dest = path.join(P.unpacked, name)
  if (path.resolve(dir) !== path.resolve(dest)) fs.cpSync(dir, dest, { recursive: true })
  return ses.extensions.loadExtension(dest, { allowFileAccess: true })
}
async function remove(id) {
  if (!ses) return
  const e = ses.extensions.getExtension(id)
  if (!e) return
  ses.extensions.removeExtension(id)
  if (e.path.startsWith(P.store) || e.path.startsWith(P.unpacked)) fs.rmSync(e.path, { recursive: true, force: true })
}

module.exports = { init, addTab, selectTab, contextItems, list, loadUnpacked, remove, get enabled() { return !!ext } }
