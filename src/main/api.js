// IPC used by the browser UI (virk://chrome) and the internal pages
// (virk://settings etc). Web pages never get this: their preload doesn't
// expose it, and every call checks who is asking.
const { ipcMain, dialog, shell, app, clipboard } = require('electron')
const fs = require('fs')
const path = require('path')
const { store, toPath } = require('./store')
const { P, inside, copyDir } = require('./paths')
const W = require('./windows')
const commands = require('./commands')
const data = require('./data')
const resolve = require('./resolve')
const plugins = require('./plugins')
const extensions = require('./extensions')
const importer = require('./importer')
const sessions = require('./sessions')
const { SCHEMA } = require('./defaults')
const menus = require('./menus')

function sender(e) {
  const f = W.fromWebContents(e.sender)
  if (!f) return null
  if (f.chrome) return { ...f, kind: 'chrome' }
  const frame = e.senderFrame
  if (frame && frame === e.sender.mainFrame && /^virk:/.test(frame.url)) return { ...f, kind: 'page' }
  return null
}

const M = {
  // --- window & UI
  ready(s) { s.win.show(); return s.win.snapshot() },
  state(s) { return s.win.snapshot() },
  viewport(s, r) { s.win.setViewport(r) },
  overlay(s, on) { s.win.setOverlay(on) },
  focusPage(s) { s.win.setOverlay(false); s.win.focusPage() },
  focusUi(s) { s.win.chrome.webContents.focus() },
  run(s, cmd) { return commands.run(cmd, { win: s.win, tab: s.win.active }) },
  commands() { return commands.list() },
  navigate(s, input, opts = {}) {
    const url = resolve.resolve(input)
    if (!url) return
    const w = s.win
    if (opts.newTab || !w.active) w.addTab(url, { background: !!opts.background })
    else w.active.navigate(url)
    w.setOverlay(false)
    if (w.active && !opts.background) w.active.wc.focus()
  },
  resolve(s, input) { return resolve.resolve(input) },
  suggest(s, text) { return resolve.suggest(text, s.win) },
  suggestRemote(s, text) { return resolve.suggestRemote(text) },
  tabActivate(s, id) { const t = s.win.tabs.find((x) => x.id === id); if (t) s.win.activate(t) },
  tabClose(s, id) { const t = s.win.tabs.find((x) => x.id === id); if (t) s.win.closeTab(t) },
  tabMove(s, id, idx) { const t = s.win.tabs.find((x) => x.id === id); if (t) s.win.moveTab(t, idx) },
  tabMenu(s, id) { const t = s.win.tabs.find((x) => x.id === id); if (t) menus.tabMenu(s.win, t) },
  tabNew(s, url) { s.win.newTab(url || null) },
  mainMenu(s, x, y) { menus.mainMenu(s.win, x, y) },
  find(s, text, opts = {}) { const t = s.win.active; if (t && text) t.wc.findInPage(text, opts) },
  findStop(s) { const t = s.win.active; if (t) t.wc.stopFindInPage('keepSelection') },
  permission(s, id, allow, remember) { s.win.answerPermission(id, allow, remember) },
  mode(s, m) { s.win.setMode(m) },
  recordKeys(s, on) { s.win.recording = !!on },
  copy(s, text) { clipboard.writeText(String(text)) },
  // --- settings
  settings() { return { ...store.snapshot(), schema: SCHEMA } },
  settingsSet(s, p, v) { store.setUser(toPath(p), v) },
  settingsReset(s, p) { store.resetUser(toPath(p)) },
  settingsResetAll() { store.user = {}; store.writeUser(); store.recompute() },
  // --- bookmarks / history / downloads
  bookmarks() { return data.bookmarks.all() },
  bookmarkAdd(s, b) { data.bookmarks.add(b) },
  bookmarkRemove(s, id) { data.bookmarks.remove(id) },
  bookmarkUpdate(s, id, patch) { data.bookmarks.update(id, patch) },
  history(s, q) { return data.history.list(q || {}) },
  historyRemove(s, url) { data.history.remove(url) },
  historyClear() { data.history.clear() },
  topSites(s, n) { return data.history.top(n || 8) },
  downloads() { return data.downloads.items.slice().reverse() },
  downloadOpen(s, id) { const d = data.downloads.items.find((x) => x.id === id); if (d) shell.openPath(d.path) },
  downloadReveal(s, id) { const d = data.downloads.items.find((x) => x.id === id); if (d) shell.showItemInFolder(d.path) },
  downloadCancel(s, id) { const d = data.downloads.items.find((x) => x.id === id); if (d && d.item) d.item.cancel() },
  downloadPause(s, id) { const d = data.downloads.items.find((x) => x.id === id); if (d && d.item) d.item.isPaused() ? d.item.resume() : d.item.pause() },
  downloadsClear() { data.downloads.items = data.downloads.items.filter((d) => d.state === 'progressing'); data.downloads.save(); W.broadcast('downloads', sessions.downloadsSummary()) },
  downloadsSummary() { return sessions.downloadsSummary() },
  // --- files in ~/.virk
  fileRead(s, rel) { const f = inside(rel); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null },
  fileWrite(s, rel, text) { const f = inside(rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) },
  fileExists(s, rel) { return fs.existsSync(inside(rel)) },
  fileDelete(s, rel) { const f = inside(rel); if (fs.existsSync(f)) fs.renameSync(f, f + '.bak') },
  fileList(s, rel) { try { return fs.readdirSync(inside(rel), { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() })) } catch { return [] } },
  fileReveal(s, rel) { shell.showItemInFolder(inside(rel)) },
  fileOpen(s, rel) { shell.openPath(inside(rel)) },
  bundled(s, rel) {
    // read a bundled UI/page file, so the editor can show the default
    const [kind, ...rest] = String(rel).split('/')
    const base = kind === 'ui' ? P.bundledUI : kind === 'pages' ? P.bundledPages : null
    if (!base) return null
    const f = path.resolve(base, rest.join('/'))
    return f.startsWith(base) && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null
  },
  eject(s, what) {
    // copy the bundled files into ~/.virk so you can rewrite them
    if (what === 'ui') { copyDir(P.bundledUI, P.ui); return fs.readdirSync(P.bundledUI) }
    const f = path.join(P.bundledPages, what)
    if (fs.existsSync(f) && !fs.existsSync(path.join(P.pages, what))) fs.copyFileSync(f, path.join(P.pages, what))
    return [what]
  },
  bundledList() { return { ui: fs.readdirSync(P.bundledUI), pages: fs.readdirSync(P.bundledPages) } },
  // --- plugins & extensions
  plugins() { return plugins.pluginStatus() },
  pluginToggle(s, name, on) {
    const d = new Set(store.get('plugins.disabled') || [])
    on ? d.delete(name) : d.add(name)
    store.setUser('plugins.disabled', [...d])
    return plugins.reloadAll()
  },
  pluginsReload() { return plugins.reloadAll() },
  pluginNew(s, name) {
    name = String(name || 'my-plugin').replace(/[^\w-]/g, '-')
    const dir = path.join(P.plugins, name)
    if (fs.existsSync(dir)) throw new Error('A plugin with that name exists')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'plugin.js'), `// ${name}: describe what it does here\nmodule.exports = (virk) => {\n  virk.command('${name}.hello', () => virk.notify('Hello from ${name}'), 'Say hello')\n}\n`)
    return name
  },
  extensions() { return { enabled: extensions.enabled, list: extensions.list() } },
  async extensionLoad(s) {
    const r = await dialog.showOpenDialog({ title: 'Choose an unpacked extension folder', properties: ['openDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const e = await extensions.loadUnpacked(r.filePaths[0])
    return e && e.name
  },
  extensionRemove(s, id) { return extensions.remove(id) },
  // --- import & data
  importSources() { return importer.sources() },
  importRun(s, id, opts) { return importer.run(id, opts) },
  async clearData(s, what = {}) {
    const ses = sessions.main
    if (what.history) data.history.clear()
    if (what.cookies) await ses.clearStorageData({ storages: ['cookies'] })
    if (what.storage) await ses.clearStorageData({ storages: ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'filesystem', 'websql', 'shadercache'] })
    if (what.cache) await ses.clearCache()
  },
  async pickFolder() { const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0] },
  // --- app
  app() {
    return { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, home: P.home, isDefault: app.isDefaultProtocolClient('https'), ua: sessions.chromeUA() }
  },
  restart() { app.relaunch(); app.quit() },
}
// methods internal pages may call (the browser UI may call everything)
const PAGE_OK = new Set(['run', 'commands', 'navigate', 'resolve', 'copy', 'settings', 'settingsSet', 'settingsReset', 'settingsResetAll', 'bookmarks', 'bookmarkAdd', 'bookmarkRemove', 'bookmarkUpdate', 'history', 'historyRemove', 'historyClear', 'topSites', 'downloads', 'downloadOpen', 'downloadReveal', 'downloadCancel', 'downloadPause', 'downloadsClear', 'fileRead', 'fileWrite', 'fileExists', 'fileDelete', 'fileList', 'fileReveal', 'fileOpen', 'bundled', 'eject', 'bundledList', 'plugins', 'pluginToggle', 'pluginsReload', 'pluginNew', 'extensions', 'extensionLoad', 'extensionRemove', 'importSources', 'importRun', 'clearData', 'pickFolder', 'app', 'restart', 'suggest', 'recordKeys'])

function install() {
  ipcMain.handle('virk:call', async (e, method, ...args) => {
    const s = sender(e)
    if (!s) throw new Error('Not allowed')
    if (s.kind === 'page' && !PAGE_OK.has(method)) throw new Error('Not allowed from pages: ' + method)
    const fn = M[method]
    if (!fn) throw new Error('Unknown method ' + method)
    return fn(s, ...args)
  })
}

module.exports = { install }
