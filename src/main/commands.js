// Commands are the one currency of Virk: keys, menus, the palette, plugins and
// config.js all run commands by name. A command spec can be:
//   "tab.new"                 a name
//   "open https://x.com"      a name plus an argument string
//   ["tab.new", "url.focus"]  a macro (runs in order)
//   (ctx) => {}               a function (from code)
const { clipboard, shell, app, dialog } = require('electron')
const path = require('path')
const { store } = require('./store')

const registry = new Map()
const W = () => require('./windows')
const toast = (ctx, text) => ctx.win && ctx.win.send('toast', { text })

function register(name, fn, opts = {}) {
  registry.set(name, { name, fn, desc: opts.desc || '', owner: opts.owner || 'core', hidden: !!opts.hidden })
}
function clearOwner(owner) { for (const [k, v] of registry) if (v.owner === owner) registry.delete(k) }
function list() {
  const keys = require('./keys')
  return [...registry.values()].filter((c) => !c.hidden).map((c) => ({ name: c.name, desc: c.desc, owner: c.owner, keys: keys.bindingFor(c.name) }))
}
async function run(spec, ctx = {}) {
  if (!ctx.win) ctx.win = W().focused()
  if (ctx.win && !ctx.tab) ctx.tab = ctx.win.active
  try {
    if (typeof spec === 'function') return await spec(ctx)
    if (Array.isArray(spec)) { for (const s of spec) await run(s, { ...ctx }); return }
    if (!spec || typeof spec !== 'string') return
    const i = spec.indexOf(' ')
    const name = i < 0 ? spec : spec.slice(0, i)
    const arg = i < 0 ? '' : spec.slice(i + 1).trim()
    const c = registry.get(name)
    if (!c) return toast(ctx, `Unknown command: ${name}`)
    return await c.fn(ctx, arg)
  } catch (e) {
    console.error('[virk] command failed', spec, e)
    toast(ctx, `${typeof spec === 'string' ? spec : 'Command'} failed: ${e.message}`)
  }
}

// ---------- built-in commands ----------
const c = (name, desc, fn, opts) => register(name, fn, { desc, ...opts })
const T = (fn) => (ctx, arg) => ctx.tab && fn(ctx.tab, ctx, arg)
const times = (ctx) => Math.max(1, Math.min(ctx.count || 1, 500))

// tabs
c('tab.new', 'New tab', (ctx, arg) => ctx.win ? ctx.win.newTab(arg || null, { focusUrl: !arg }) : W().create({ urls: [arg || null] }))
c('tab.open', 'Open a URL in a new tab', (ctx, arg) => ctx.win.newTab(require('./resolve').resolve(arg)))
c('tab.openBackground', 'Open a URL in a background tab', (ctx, arg) => ctx.win.newTab(require('./resolve').resolve(arg), { background: true }))
c('tab.close', 'Close tab', T((t, ctx) => ctx.win.closeTab(t)))
c('tab.reopen', 'Reopen closed tab', (ctx) => ctx.win.reopenTab())
c('tab.next', 'Next tab', (ctx) => ctx.win.cycle(times(ctx)))
c('tab.prev', 'Previous tab', (ctx) => ctx.win.cycle(-times(ctx)))
c('tab.select', 'Go to tab N', (ctx, arg) => ctx.win.select(parseInt(arg, 10) - 1))
c('tab.first', 'First tab', (ctx) => ctx.win.select(0))
c('tab.last', 'Last tab', (ctx) => ctx.win.select(ctx.win.tabs.length - 1))
c('tab.duplicate', 'Duplicate tab', T((t, ctx) => ctx.win.newTab(t.url)))
c('tab.pin', 'Pin / unpin tab', T((t, ctx) => { t.pinned = !t.pinned; ctx.win.sortPinned(); ctx.win.pushState() }))
c('tab.mute', 'Mute / unmute tab', T((t, ctx) => { t.wc.setAudioMuted(!t.wc.isAudioMuted()); t.update() }))
c('tab.closeOthers', 'Close other tabs', T((t, ctx) => ctx.win.tabs.filter((x) => x !== t && !x.pinned).forEach((x) => ctx.win.closeTab(x))))
c('tab.closeRight', 'Close tabs to the right', T((t, ctx) => ctx.win.tabs.slice(ctx.win.tabs.indexOf(t) + 1).forEach((x) => ctx.win.closeTab(x))))
c('tab.moveLeft', 'Move tab left', T((t, ctx) => ctx.win.moveTab(t, ctx.win.tabs.indexOf(t) - 1)))
c('tab.moveRight', 'Move tab right', T((t, ctx) => ctx.win.moveTab(t, ctx.win.tabs.indexOf(t) + 1)))
c('tab.moveToNewWindow', 'Move tab to a new window', T((t, ctx) => { const url = t.url; ctx.win.closeTab(t); W().create({ urls: [url] }) }))

// page
c('page.back', 'Back', T((t, ctx) => { for (let i = 0; i < times(ctx); i++) t.wc.navigationHistory.canGoBack() && t.wc.navigationHistory.goBack() }))
c('page.forward', 'Forward', T((t, ctx) => { for (let i = 0; i < times(ctx); i++) t.wc.navigationHistory.canGoForward() && t.wc.navigationHistory.goForward() }))
c('page.reload', 'Reload', T((t) => t.wc.reload()))
c('page.hardReload', 'Reload, ignoring cache', T((t) => t.wc.reloadIgnoringCache()))
c('page.stop', 'Stop loading', T((t) => t.wc.stop()))
c('page.js', 'Run JavaScript in the page', T((t, ctx, arg) => t.wc.executeJavaScript(arg, true)))
c('page.css', 'Add CSS to the page', T((t, ctx, arg) => t.wc.insertCSS(arg)))
c('page.print', 'Print', T((t) => t.wc.print({})))
c('page.save', 'Save page as…', T(async (t, ctx) => {
  const r = await dialog.showSaveDialog({ defaultPath: path.join(app.getPath('downloads'), (t.title || 'page').replace(/[/:*?"<>|]/g, '_') + '.html') })
  if (!r.canceled) await t.wc.savePage(r.filePath, 'HTMLComplete')
}))
c('page.viewSource', 'View source', T((t, ctx) => /^https?:/.test(t.url) && ctx.win.newTab('view-source:' + t.url)))
c('open', 'Open a URL or search in this tab', (ctx, arg) => ctx.tab ? ctx.tab.navigate(require('./resolve').resolve(arg)) : ctx.win.newTab(require('./resolve').resolve(arg)))

c('page.home', 'Go to the homepage', T((t) => t.navigate(require('./resolve').resolve(store.get('general.homepage') || 'virk://newtab'))))
c('page.openFile', 'Open a file…', async (ctx) => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Web pages, PDFs, images', extensions: ['html', 'htm', 'pdf', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'json', 'xml', 'mp4', 'webm', 'mp3'] }, { name: 'All files', extensions: ['*'] }] })
  if (!r.canceled && r.filePaths[0]) ctx.win.newTab('file://' + r.filePaths[0])
})
c('page.screenshot', 'Screenshot the visible page to Downloads', T(async (t, ctx) => {
  const img = await t.wc.capturePage()
  const host = require('./sites').hostOf(t.url) || 'page'
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  const file = path.join(app.getPath('downloads'), `Virk ${host} ${stamp}.png`)
  require('fs').writeFileSync(file, img.toPNG())
  clipboard.writeImage(img)
  toast(ctx, 'Screenshot saved to Downloads and copied')
}))
c('bookmark.allTabs', 'Bookmark all tabs into a folder', (ctx) => {
  const folder = 'Tabs ' + new Date().toLocaleString()
  require('./data').bookmarks.addMany(ctx.win.tabs.filter((t) => /^https?:/.test(t.url)).map((t) => ({ url: t.url, title: t.title, folder })))
  toast(ctx, `Saved ${ctx.win.tabs.length} tabs to “${folder}”`)
})
c('bookmark.openFolder', 'Open every bookmark in a folder', (ctx, arg) => {
  for (const b of require('./data').bookmarks.all().filter((b) => b.folder === arg)) ctx.win.addTab(b.url, { background: true })
})
c('ui.toggleBookmarksBar', 'Show / hide the bookmarks bar', () => store.setUser('ui.bookmarksBar', !store.get('ui.bookmarksBar')))
c('tab.focus', 'Switch to a tab by its id', (ctx, arg) => { const t = ctx.win.tabs.find((x) => x.id === Number(arg)); if (t) ctx.win.activate(t) })
c('find.text', 'Find text in the page (find.text words)', T((t, ctx, arg) => { if (arg) { t.wc.findInPage(arg); ctx.win.send('find', { open: true }) } }))
// AI sidebar
const AI = () => require('./ai')
c('ai.toggle', 'Show / hide the AI sidebar', (ctx) => AI().toggle(ctx.win))
c('ai.open', 'Open the AI sidebar', (ctx) => AI().setOpen(ctx.win, true))
c('ai.close', 'Close the AI sidebar', (ctx) => AI().setOpen(ctx.win, false))
c('ai.ask', 'Ask the AI (ai.ask your question)', (ctx, arg) => AI().ask(ctx.win, { text: arg }))
c('ai.summarize', 'Summarize this page with AI', (ctx) => AI().ask(ctx.win, { action: 'summarize' }))
c('ai.explain', 'Explain the selected text with AI', (ctx, arg) => AI().ask(ctx.win, { action: 'explain', text: arg }))
c('ai.translate', 'Translate the selected text with AI', (ctx, arg) => AI().ask(ctx.win, { action: 'translate', text: arg }))
c('ai.findTab', 'Ask the AI which tab has something', (ctx, arg) => AI().ask(ctx.win, { action: 'findTab', text: arg }))
c('preset.look', 'Apply a look preset (by name)', (ctx, arg) => require('./presets').apply('look', arg))
c('preset.settings', 'Apply a settings preset (by name)', (ctx, arg) => require('./presets').apply('settings', arg))

// address bar
c('url.focus', 'Focus the address bar', (ctx) => ctx.win.focusUrl(false))
c('url.edit', 'Edit the current address', (ctx) => ctx.win.focusUrl(true))
c('url.copy', 'Copy page address', T((t, ctx) => { clipboard.writeText(t.url); toast(ctx, 'Copied address') }))
c('url.copyMarkdown', 'Copy page as a Markdown link', T((t, ctx) => { clipboard.writeText(`[${t.title}](${t.url})`); toast(ctx, 'Copied link') }))
c('url.openClipboard', 'Open the clipboard', T((t) => t.navigate(require('./resolve').resolve(clipboard.readText()))))
c('url.openClipboardNewTab', 'Open the clipboard in a new tab', (ctx) => ctx.win.newTab(require('./resolve').resolve(clipboard.readText())))
c('url.up', 'Go up one level', T((t) => { try { const u = new URL(t.url); u.hash = ''; u.search = ''; u.pathname = u.pathname.replace(/\/[^/]*\/?$/, '/') || '/'; t.navigate(u.href) } catch {} }))
c('url.root', 'Go to the site root', T((t) => { try { t.navigate(new URL(t.url).origin + '/') } catch {} }))

// scrolling & vim helpers
for (const [n, d] of [['down', 'Scroll down'], ['up', 'Scroll up'], ['left', 'Scroll left'], ['right', 'Scroll right'], ['halfDown', 'Scroll half a page down'], ['halfUp', 'Scroll half a page up'], ['pageDown', 'Page down'], ['pageUp', 'Page up'], ['top', 'Scroll to top'], ['bottom', 'Scroll to bottom']])
  c('scroll.' + n, d, T((t, ctx) => t.send('scroll', { how: n, count: times(ctx), step: store.get('keys.scrollStep'), smooth: store.get('keys.smoothScroll') })))
c('hints.open', 'Follow a link (hints)', T((t, ctx) => ctx.win.startHints(t, 'open')))
c('hints.newTab', 'Open a link in a new tab (hints)', T((t, ctx) => ctx.win.startHints(t, 'newTab')))
c('hints.copy', 'Copy a link (hints)', T((t, ctx) => ctx.win.startHints(t, 'copy')))
c('input.focusFirst', 'Focus the first text field', T((t) => t.send('focusInput')))
c('mode.normal', 'Normal mode', (ctx) => { ctx.win.setMode('normal'); ctx.tab && ctx.tab.send('blur') })
c('mode.insert', 'Insert mode', (ctx) => ctx.win.setMode('insert'))
c('mode.passthrough', 'Pass all keys to the page (Shift+Esc to leave)', (ctx) => ctx.win.setMode('passthrough'))
c('keys.toggleVim', 'Toggle vim mode', (ctx) => {
  const on = !store.get('keys.vim')
  store.setUser('keys.vim', on)
  toast(ctx, on ? 'Vim mode on' : 'Vim mode off')
})

// find
c('find.open', 'Find in page', (ctx) => ctx.win.send('find', { open: true }))
c('find.next', 'Find next', (ctx) => ctx.win.send('find', { next: true }))
c('find.prev', 'Find previous', (ctx) => ctx.win.send('find', { prev: true }))
c('find.close', 'Close find', (ctx) => ctx.win.send('find', { close: true }))

// zoom
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
const zoomStep = (t, dir) => {
  const z = t.wc.getZoomFactor()
  const next = dir > 0 ? ZOOMS.find((v) => v > z + 0.001) : [...ZOOMS].reverse().find((v) => v < z - 0.001)
  t.setZoom(next || z)
}
c('zoom.in', 'Zoom in', T((t) => zoomStep(t, 1)))
c('zoom.out', 'Zoom out', T((t) => zoomStep(t, -1)))
c('zoom.reset', 'Actual size', T((t) => t.setZoom(t.siteRules().zoom || store.get('pages.defaultZoom') || 1)))
c('zoom.set', 'Set zoom (e.g. zoom.set 1.25)', T((t, ctx, arg) => t.setZoom(parseFloat(arg) || 1)))

// palette & UI
c('palette.open', 'Open the command bar', (ctx, arg) => ctx.win.openPalette('all', arg))
c('palette.commands', 'Search commands', (ctx) => ctx.win.openPalette('commands'))
c('palette.tabs', 'Search open tabs', (ctx) => ctx.win.openPalette('tabs'))
c('ui.toggleBar', 'Show / hide the bar', (ctx) => ctx.win.send('toggleBar'))
c('ui.layout', 'Move the bar (top, bottom, left, right, none)', (ctx, arg) => store.setUser('ui.layout', arg || 'top'))
c('ui.theme', 'Switch theme (system, light, dark)', (ctx, arg) => store.setUser('ui.theme', arg || (store.get('ui.theme') === 'dark' ? 'light' : 'dark')))
c('ui.reload', 'Reload the browser UI', () => W().all().forEach((w) => w.reloadChrome()))
c('ui.safeMode', 'Reload the browser UI without your customisations', () => { require('./protocol').setSafe(true); W().all().forEach((w) => w.reloadChrome()) })
c('ui.toast', 'Show a message', (ctx, arg) => toast(ctx, arg))

// windows
c('window.new', 'New window', () => W().create({}))
c('window.private', 'New private window', () => W().create({ private: true }))
c('window.close', 'Close window', (ctx) => ctx.win.win.close())

// internal pages
const page = (name) => (ctx) => ctx.win.openInternal(name)
c('open.settings', 'Settings', page('settings'))
c('open.history', 'History', page('history'))
c('open.bookmarks', 'Bookmarks', page('bookmarks'))
c('open.downloads', 'Downloads', page('downloads'))
c('open.extensions', 'Extensions', (ctx) => ctx.win.openInternal('settings', '#extensions'))
c('open.aiSettings', 'AI settings', (ctx) => ctx.win.openInternal('settings', '#ai'))
c('open.keys', 'Keyboard shortcuts', (ctx) => ctx.win.openInternal('settings', '#keys'))
c('open.webStore', 'Chrome Web Store', (ctx) => ctx.win.newTab('https://chromewebstore.google.com/'))
c('open.configFolder', 'Show ~/.virk in Finder', () => shell.openPath(require('./paths').P.home))
c('config.edit', 'Edit config.js in your editor', () => shell.openPath(require('./paths').P.config))
c('config.reload', 'Reload config.js and plugins', async (ctx) => { await require('./plugins').reloadAll(); toast(ctx, 'Config reloaded') })

// bookmarks
c('bookmark.toggle', 'Bookmark this page', T((t, ctx) => { const on = require('./data').bookmarks.toggle(t.url, t.title); toast(ctx, on ? 'Bookmarked' : 'Bookmark removed'); ctx.win.pushState() }))

// page tools
c('reader.toggle', 'Reader view', T((t) => t.toggleReader()))
c('pip.toggle', 'Picture in picture', T((t) => t.togglePip()))
c('dark.toggleSite', 'Toggle dark mode for this site', T((t, ctx) => ctx.win.toggleSiteRule(t, 'dark', ['on', 'off'])))
c('adblock.toggleSite', 'Toggle ad blocking for this site', T((t, ctx) => ctx.win.toggleSiteRule(t, 'adblock', [true, false], true)))
c('js.toggleSite', 'Toggle JavaScript for this site', T((t, ctx) => ctx.win.toggleSiteRule(t, 'javascript', [true, false], true)))
c('devtools.toggle', 'Developer tools', T((t) => t.wc.isDevToolsOpened() ? t.wc.closeDevTools() : t.wc.openDevTools({ mode: 'detach' })))
c('devtools.ui', 'Inspect the browser UI', (ctx) => ctx.win.chrome.webContents.openDevTools({ mode: 'detach' }))

// data & app
c('history.clear', 'Clear history', (ctx) => { require('./data').history.clear(); toast(ctx, 'History cleared') })
c('app.restart', 'Restart Virk', () => { app.relaunch(); app.quit() })
c('app.quit', 'Quit', () => app.quit())
c('app.setDefault', 'Make Virk the default browser', (ctx) => { app.setAsDefaultProtocolClient('http'); app.setAsDefaultProtocolClient('https'); toast(ctx, 'macOS will ask you to confirm') })

module.exports = { register, clearOwner, list, run }
