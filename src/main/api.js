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
  if (f.ai) return /^virk:\/\/ai\//.test(e.senderFrame && e.senderFrame.url || '') ? { ...f, kind: 'ai' } : null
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
    if (/^\?\s*\S/.test(String(input || ''))) { s.win.setOverlay(false); return require('./ai').ask(s.win, { text: String(input).replace(/^\?\s*/, '') }) }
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
  // --- AI sidebar
  aiState(s) { return { tab: s.win.active ? { id: s.win.active.id, aiKey: s.win.active.aiKey, title: s.win.active.title, url: s.win.active.url, private: s.win.private } : null, ai: store.get('ai'), ui: store.get('ui'), commands: commands.list().map((c) => ({ name: c.name, desc: c.desc, safe: require('./ai').isSafe(c.name) })) } },
  aiContext(s, opts) { return require('./ai').context(s.win, opts || {}) },
  aiHistory(s, key) { return require('./ai').historyGet(key) },
  aiHistorySave(s, key, messages) { require('./ai').historySet(s.win, key, messages) },
  aiHistoryClearAll() { require('./ai').historyClearAll() },
  aiRun(s, cmd) { return require('./ai').run(s.win, cmd, false) },
  aiRunApproved(s, cmd) { return require('./ai').run(s.win, cmd, true) },
  aiCite(s, kind, ref) { return require('./ai').cite(s.win, kind, ref) },
  aiClose(s) { require('./ai').setOpen(s.win, false) },
  aiResize(s, w, h, final) {
    const a = store.get('ai')
    if (a.placement === 'floating') { s.win.aiFloat = { ...a.float, ...(s.win.aiFloat || {}), w, h } } else s.win.aiWidth = w
    s.win.layout()
    if (final) a.placement === 'floating' ? store.setUser('ai.float', { ...a.float, ...s.win.aiFloat }) : store.setUser('ai.width', Math.round(w))
  },
  aiMove(s, dx, dy, final) {
    const a = store.get('ai')
    if (a.placement !== 'floating' || !s.win.aiView) return
    const b = s.win.aiView.getBounds()
    s.win.aiFloat = { ...a.float, ...(s.win.aiFloat || {}), x: b.x + dx, y: b.y + dy, w: b.width, h: b.height }
    s.win.layout()
    if (final) store.setUser('ai.float', s.win.aiFloat)
  },
  aiFocusPage(s) { if (s.win.active) s.win.active.wc.focus() },
  // --- presets & backgrounds
  presets() { return require('./presets').list() },
  presetApply(s, kind, id) { return require('./presets').apply(kind, id) },
  presetSave(s, kind, name) { return require('./presets').save(kind, name) },
  presetRemove(s, id) { return require('./presets').remove(id) },
  async pickBackground(s, target = 'newtab') {
    const r = await dialog.showOpenDialog({ title: 'Choose a background picture', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const ext = path.extname(r.filePaths[0]).toLowerCase() || '.jpg'
    const name = `bg-${Date.now().toString(36)}${ext}`
    fs.copyFileSync(r.filePaths[0], path.join(P.pages, name))
    const url = `virk://newtab/${name}`
    if (target === 'bar') store.setUser('ui.barBackground', `center / cover url(${url})`)
    else { store.setUser('newtab.image', url); store.setUser('newtab.background', 'image') }
    return url
  },
  // --- native menus for the UI
  bookmarkMenu(s, folder, x, y) {
    const { Menu } = require('electron')
    const all = data.bookmarks.all()
    const build = (f) => {
      const subs = f === ''
        ? [...new Set(all.map((b) => (b.folder || '').split('/')[0]).filter((x) => x && !/^bookmarks bar$/i.test(x)))]
        : [...new Set(all.map((b) => b.folder || '').filter((x) => x.startsWith(f + '/')).map((x) => f + '/' + x.slice(f.length + 1).split('/')[0]))]
      const items = subs.map((sf) => ({ label: sf.split('/').pop(), submenu: build(sf) }))
      for (const b of f === '' ? [] : all.filter((b) => (b.folder || '') === f)) items.push({ label: (b.title || b.url).slice(0, 60), click: () => s.win.active ? s.win.active.navigate(b.url) : s.win.addTab(b.url) })
      if (items.length) items.push({ type: 'separator' }, { label: 'Open all in tabs', click: () => commands.run('bookmark.openFolder ' + f, { win: s.win }) })
      return items.length ? items : [{ label: '(empty)', enabled: false }]
    }
    Menu.buildFromTemplate(build(folder)).popup({ window: s.win.win, x: Math.round(x), y: Math.round(y) })
  },
  bookmarkContext(s, id) {
    const { Menu } = require('electron')
    const b = data.bookmarks.all().find((x) => x.id === id)
    if (!b) return
    Menu.buildFromTemplate([
      { label: 'Open in New Tab', click: () => s.win.addTab(b.url, { background: true }) },
      { label: 'Open in New Window', click: () => W.create({ urls: [b.url] }) },
      { label: 'Open in Private Window', click: () => W.create({ urls: [b.url], private: true }) },
      { type: 'separator' },
      { label: 'Copy Address', click: () => clipboard.writeText(b.url) },
      { label: 'Edit…', click: () => s.win.openInternal('bookmarks') },
      { label: 'Delete', click: () => { data.bookmarks.remove(id); W.broadcast('bookmarks', null) } },
      { type: 'separator' },
      { label: 'Hide Bookmarks Bar', click: () => store.setUser('ui.bookmarksBar', false) },
    ]).popup({ window: s.win.win })
  },
  bookmarkDrop(s, url, title) { if (/^(https?|file):/.test(url) && !data.bookmarks.has(url)) { data.bookmarks.add({ url, title: title || url, folder: 'Bookmarks bar' }); W.broadcast('bookmarks', null); s.win.pushState() } },
  siteMenu(s, x, y) {
    const { Menu } = require('electron')
    const t = s.win.active
    if (!t) return
    let host = ''
    try { host = new URL(t.url).hostname } catch {}
    if (!host) return
    const site = t.siteRules()
    const perm = (name, label) => ({ label, submenu: ['ask', 'allow', 'deny'].map((v) => ({ label: v[0].toUpperCase() + v.slice(1), type: 'radio', checked: ((site.permissions || {})[name] || 'ask') === v, click: () => store.setUser(['sites', host, 'permissions', name], v) })) })
    const secure = /^https:/.test(t.url)
    Menu.buildFromTemplate([
      { label: host, enabled: false },
      { label: secure ? 'Connection is secure (HTTPS)' : 'Connection is not secure', enabled: false },
      { type: 'separator' },
      perm('media', 'Camera & Microphone'), perm('geolocation', 'Location'), perm('notifications', 'Notifications'), perm('clipboard-read', 'Clipboard'),
      { type: 'separator' },
      { label: 'Dark Mode', type: 'checkbox', checked: !!t.dark, click: () => commands.run('dark.toggleSite', { win: s.win, tab: t }) },
      { label: 'Ad Blocking', type: 'checkbox', checked: site.adblock !== false, click: () => commands.run('adblock.toggleSite', { win: s.win, tab: t }) },
      { label: 'JavaScript', type: 'checkbox', checked: site.javascript !== false, click: () => commands.run('js.toggleSite', { win: s.win, tab: t }) },
      { label: `${requireBlocked(t)} blocked on this page`, enabled: false },
      { type: 'separator' },
      { label: 'Clear Cookies & Site Data', click: async () => { await t.wc.session.clearStorageData({ origin: new URL(t.url).origin }); s.win.send('toast', { text: `Cleared data for ${host}` }); t.wc.reload() } },
      { label: 'Site Rules…', click: () => s.win.openInternal('settings', '#sites') },
    ]).popup({ window: s.win.win, x: Math.round(x), y: Math.round(y) })
  },
  closedTabs(s) { return s.win.closed.slice().reverse().map((c) => ({ url: c.url })) },
  // --- app
  app() {
    return { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, home: P.home, isDefault: app.isDefaultProtocolClient('https'), ua: sessions.chromeUA() }
  },
  restart() { app.relaunch(); app.quit() },
}
// methods internal pages may call (the browser UI may call everything)
const PAGE_OK = new Set(['run', 'commands', 'navigate', 'resolve', 'copy', 'settings', 'settingsSet', 'settingsReset', 'settingsResetAll', 'bookmarks', 'bookmarkAdd', 'bookmarkRemove', 'bookmarkUpdate', 'history', 'historyRemove', 'historyClear', 'topSites', 'downloads', 'downloadOpen', 'downloadReveal', 'downloadCancel', 'downloadPause', 'downloadsClear', 'fileRead', 'fileWrite', 'fileExists', 'fileDelete', 'fileList', 'fileReveal', 'fileOpen', 'bundled', 'eject', 'bundledList', 'plugins', 'pluginToggle', 'pluginsReload', 'pluginNew', 'extensions', 'extensionLoad', 'extensionRemove', 'importSources', 'importRun', 'clearData', 'pickFolder', 'app', 'restart', 'suggest', 'recordKeys', 'presets', 'presetApply', 'presetSave', 'presetRemove', 'pickBackground', 'aiHistoryClearAll'])
const requireBlocked = (t) => require('./requests').blockedByWc.get(t.wc.id) || 0

function install() {
  ipcMain.handle('virk:call', async (e, method, ...args) => {
    const s = sender(e)
    if (!s) throw new Error('Not allowed')
    if (s.kind === 'page' && !PAGE_OK.has(method)) throw new Error('Not allowed from pages: ' + method)
    if (s.kind === 'ai' && !PAGE_OK.has(method) && !method.startsWith('ai') && method !== 'focusUi') throw new Error('Not allowed from the AI sidebar: ' + method)
    const fn = M[method]
    if (!fn) throw new Error('Unknown method ' + method)
    return fn(s, ...args)
  })
}

module.exports = { install }
