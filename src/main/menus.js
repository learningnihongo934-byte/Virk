// Native menus. Shortcut labels come from your keymap; the keys themselves are
// handled by keys.js, so rebinding a key updates the menu too.
const { Menu, clipboard, shell, app, nativeImage } = require('electron')
const { store } = require('./store')
const keys = require('./keys')
const commands = require('./commands')

const W = () => require('./windows')
const run = (cmd, ctx) => () => commands.run(cmd, ctx || {})
function item(label, cmd, extra = {}) {
  const acc = keys.toAccelerator(keys.bindingFor(cmd))
  return { label, click: run(cmd), accelerator: acc, registerAccelerator: false, ...extra }
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin'
  const vim = !!store.get('keys.vim')
  const template = [
    ...(isMac ? [{
      label: 'Virk',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        item('Settings…', 'open.settings'),
        item('Edit config.js', 'config.edit'),
        item('Show ~/.virk', 'open.configFolder'),
        item('Make Virk the Default Browser', 'app.setDefault'),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit Virk', accelerator: 'Cmd+Q', click: () => app.quit() },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        item('New Tab', 'tab.new'),
        item('New Window', 'window.new'),
        item('New Private Window', 'window.private'),
        item('Open Location…', 'url.focus'),
        item('Open File…', 'page.openFile'),
        item('Command Bar…', 'palette.open'),
        { type: 'separator' },
        item('Close Tab', 'tab.close'),
        item('Reopen Closed Tab', 'tab.reopen'),
        item('Close Window', 'window.close', { accelerator: 'Cmd+Shift+W', registerAccelerator: true }),
        { type: 'separator' },
        item('Save Page As…', 'page.save'),
        item('Take Screenshot', 'page.screenshot'),
        item('Print…', 'page.print'),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' },
        { type: 'separator' },
        item('Find…', 'find.open'), item('Find Next', 'find.next'), item('Find Previous', 'find.prev'),
        { type: 'separator' },
        item('Copy Page Address', 'url.copy'),
        item('Copy as Markdown Link', 'url.copyMarkdown'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Reload', 'page.reload'), item('Reload Ignoring Cache', 'page.hardReload'), item('Stop', 'page.stop'),
        { type: 'separator' },
        item('Reader View', 'reader.toggle'), item('Picture in Picture', 'pip.toggle'), item('Dark Mode for This Site', 'dark.toggleSite'),
        { type: 'separator' },
        item('Zoom In', 'zoom.in'), item('Zoom Out', 'zoom.out'), item('Actual Size', 'zoom.reset'),
        { type: 'separator' },
        item('Show/Hide Bar', 'ui.toggleBar'),
        item('Show/Hide AI Sidebar', 'ai.toggle'),
        item('Summarize Page with AI', 'ai.summarize'),
        { label: 'Bar Position', submenu: ['top', 'bottom', 'left', 'right', 'none'].map((p) => ({ label: p[0].toUpperCase() + p.slice(1), type: 'radio', checked: store.get('ui.layout') === p, click: run('ui.layout ' + p) })) },
        { label: 'Theme', submenu: ['system', 'light', 'dark'].map((p) => ({ label: p[0].toUpperCase() + p.slice(1), type: 'radio', checked: store.get('ui.theme') === p, click: run('ui.theme ' + p) })) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        item('Developer Tools', 'devtools.toggle'), item('Inspect Browser UI', 'devtools.ui'), item('View Source', 'page.viewSource'),
        item('Reload Browser UI', 'ui.reload'), item('Safe Mode (no customisations)', 'ui.safeMode'),
      ],
    },
    {
      label: 'History',
      submenu: [item('Back', 'page.back'), item('Forward', 'page.forward'), item('Home', 'page.home'), { type: 'separator' },
        { label: 'Recently Closed', submenu: recentlyClosed() }, item('Reopen Closed Tab', 'tab.reopen'), { type: 'separator' },
        item('Show All History', 'open.history'), item('Clear History', 'history.clear')],
    },
    {
      label: 'Bookmarks',
      submenu: [item('Bookmark This Page', 'bookmark.toggle'), item('Bookmark All Tabs…', 'bookmark.allTabs'), item('Show/Hide Bookmarks Bar', 'ui.toggleBookmarksBar'), item('Show All Bookmarks', 'open.bookmarks'),
        { type: 'separator' }, ...bookmarkItems()],
    },
    {
      label: 'Presets',
      submenu: [
        { label: 'Looks', submenu: require('./presets').list().look.map((p) => ({ label: p.name, click: run('preset.look ' + p.id) })) },
        { label: 'Settings', submenu: require('./presets').list().settings.map((p) => ({ label: p.name, click: run('preset.settings ' + p.id) })) },
        { type: 'separator' },
        { label: 'Browse Presets…', click: () => { const w = W().focused(); if (w) w.openInternal('settings', '#presets') } },
      ],
    },
    {
      label: 'Tools',
      submenu: [
        item('Downloads', 'open.downloads'), item('Extensions', 'open.extensions'), item('Chrome Web Store', 'open.webStore'),
        { type: 'separator' },
        { label: 'Vim Mode', type: 'checkbox', checked: vim, click: run('keys.toggleVim'), accelerator: keys.toAccelerator(keys.bindingFor('keys.toggleVim')), registerAccelerator: false },
        item('Keyboard Shortcuts', 'open.keys'),
        { type: 'separator' },
        item('Toggle Ad Blocking for This Site', 'adblock.toggleSite'), item('Toggle JavaScript for This Site', 'js.toggleSite'),
        { type: 'separator' },
        item('Reload config.js & Plugins', 'config.reload'),
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function recentlyClosed() {
  const w = W().focused()
  const list = w ? w.closed.slice(-12).reverse() : []
  if (!list.length) return [{ label: 'Nothing yet', enabled: false }]
  return list.map((c) => ({ label: c.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70), click: () => { const ww = W().focused(); if (ww) ww.addTab(c.url) } }))
}
function bookmarkItems() {
  const list = require('./data').bookmarks.all().filter((b) => /^bookmarks bar$/i.test(b.folder || '') || !b.folder).slice(0, 30)
  return list.map((b) => ({ label: (b.title || b.url).slice(0, 60), click: () => { const w = W().focused(); if (w && w.active) w.active.navigate(b.url) } }))
}

function pageMenu(win, tab, p) {
  const ctx = { win, tab }
  const t = []
  const sep = () => t.length && t[t.length - 1].type !== 'separator' && t.push({ type: 'separator' })
  const extra = (when) => require('./plugins').contextItems(when).concat((store.get('contextMenu.extra') || []).filter((m) => [].concat(m.when || 'page').includes(when)))
    .map((m) => ({ label: m.label, click: () => commands.run(typeof m.command === 'function' ? (c) => m.command(c, p) : m.command, ctx) }))
  if (p.linkURL) {
    t.push({ label: 'Open Link in New Tab', click: () => win.addTab(p.linkURL, { background: true, after: tab }) })
    t.push({ label: 'Open Link in New Window', click: () => W().create({ urls: [p.linkURL] }) })
    t.push({ label: 'Open Link in Private Window', click: () => W().create({ urls: [p.linkURL], private: true }) })
    t.push({ label: 'Copy Link', click: () => clipboard.writeText(p.linkURL) })
    if (store.get('ai.enabled')) t.push({ label: 'Ask Virk AI About This Link', click: () => require('./ai').ask(win, { text: `What is likely at this link, based on the page? ${p.linkText ? '"' + p.linkText + '" ' : ''}${p.linkURL}` }) })
    if (p.linkText) t.push({ label: 'Copy Link Text', click: () => clipboard.writeText(p.linkText) })
    t.push(...extra('link'))
    sep()
  }
  if (p.mediaType === 'image' && p.srcURL) {
    t.push({ label: 'Open Image in New Tab', click: () => win.addTab(p.srcURL, { background: true, after: tab }) })
    t.push({ label: 'Copy Image', click: () => tab.wc.copyImageAt(p.x, p.y) })
    t.push({ label: 'Copy Image Address', click: () => clipboard.writeText(p.srcURL) })
    t.push({ label: 'Save Image As…', click: () => tab.wc.downloadURL(p.srcURL) })
    t.push(...extra('image'))
    sep()
  }
  if (p.mediaType === 'video') {
    t.push({ label: 'Picture in Picture', click: () => tab.togglePip() })
    if (p.srcURL && /^https?:/.test(p.srcURL)) t.push({ label: 'Save Video As…', click: () => tab.wc.downloadURL(p.srcURL) })
    t.push(...extra('video'))
    sep()
  }
  if (p.isEditable) {
    if (p.misspelledWord && p.dictionarySuggestions.length) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) t.push({ label: s, click: () => tab.wc.replaceMisspelling(s) })
      t.push({ label: 'Add to Dictionary', click: () => tab.wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) })
      sep()
    }
    t.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' })
    sep()
  } else if (p.selectionText && p.selectionText.trim()) {
    const sel = p.selectionText.trim()
    t.push({ role: 'copy' })
    t.push({ label: `Search for “${sel.length > 28 ? sel.slice(0, 28) + '…' : sel}”`, click: () => win.addTab(require('./resolve').resolve(sel.includes(' ') || !require('./resolve').looksLikeUrl(sel) ? store.get('search.engine').replace(/%s/g, encodeURIComponent(sel)) : sel), { after: tab }) })
    if (store.get('ai.enabled')) {
      t.push({ label: 'Explain with Virk AI', click: () => require('./ai').ask(win, { action: 'explain', text: sel }) })
      t.push({ label: `Translate to ${store.get('ai.translateTo') || 'English'} with Virk AI`, click: () => require('./ai').ask(win, { action: 'translate', text: sel }) })
      t.push({ label: 'Ask Virk AI About This…', click: () => require('./ai').ask(win, { action: 'aboutSelection', text: sel }) })
    }
    t.push(...extra('selection'))
    sep()
  }
  if (!p.linkURL && p.mediaType === 'none' && !p.isEditable && !(p.selectionText || '').trim()) {
    t.push({ label: 'Back', enabled: tab.wc.navigationHistory.canGoBack(), click: run('page.back', ctx) })
    t.push({ label: 'Forward', enabled: tab.wc.navigationHistory.canGoForward(), click: run('page.forward', ctx) })
    t.push({ label: 'Reload', click: run('page.reload', ctx) })
    sep()
    if (store.get('ai.enabled')) {
      t.push({ label: 'Summarize with Virk AI', click: run('ai.summarize', ctx) })
      t.push({ label: 'Ask Virk AI About This Page', click: () => require('./ai').ask(win, { focus: true }) })
      sep()
    }
    t.push({ label: 'Reader View', click: run('reader.toggle', ctx) })
    t.push({ label: tab.dark ? 'Turn Off Dark Mode Here' : 'Dark Mode Here', click: run('dark.toggleSite', ctx) })
    t.push({ label: 'Copy Page Address', click: run('url.copy', ctx) })
    t.push({ label: 'View Source', click: run('page.viewSource', ctx) })
    t.push(...extra('page'))
    sep()
  }
  try {
    const ext = require('./extensions').contextItems(tab.wc, p)
    if (ext.length) { t.push(...ext); sep() }
  } catch {}
  t.push({ label: 'Inspect', click: () => { tab.wc.inspectElement(p.x, p.y); if (tab.wc.isDevToolsOpened()) tab.wc.devToolsWebContents && tab.wc.devToolsWebContents.focus() } })
  Menu.buildFromTemplate(t).popup({})
}

function tabMenu(win, tab) {
  const ctx = { win, tab }
  Menu.buildFromTemplate([
    { label: 'New Tab', click: run('tab.new', ctx) },
    { type: 'separator' },
    { label: 'Reload', click: run('page.reload', ctx) },
    { label: 'Duplicate', click: run('tab.duplicate', ctx) },
    { label: tab.pinned ? 'Unpin' : 'Pin', click: run('tab.pin', ctx) },
    { label: tab.wc.isAudioMuted() ? 'Unmute' : 'Mute', click: run('tab.mute', ctx) },
    { label: 'Move to New Window', click: run('tab.moveToNewWindow', ctx) },
    { label: 'Copy Address', click: () => clipboard.writeText(tab.url) },
    { type: 'separator' },
    { label: 'Close', click: run('tab.close', ctx) },
    { label: 'Close Other Tabs', click: run('tab.closeOthers', ctx) },
    { label: 'Close Tabs to the Right', click: run('tab.closeRight', ctx) },
  ]).popup({})
}

function mainMenu(win, x, y) {
  const tab = win.active
  const ctx = { win, tab }
  const z = tab ? Math.round(tab.wc.getZoomFactor() * 100) : 100
  const t = [
    { label: 'New Tab', click: run('tab.new', ctx) },
    { label: 'New Window', click: run('window.new', ctx) },
    { label: 'New Private Window', click: run('window.private', ctx) },
    { type: 'separator' },
    { label: 'Bookmarks', click: run('open.bookmarks', ctx) },
    { label: 'History', click: run('open.history', ctx) },
    { label: 'Downloads', click: run('open.downloads', ctx) },
    { label: 'Extensions', click: run('open.extensions', ctx) },
    { type: 'separator' },
    { label: `Zoom ${z}%`, submenu: [{ label: 'Zoom In', click: run('zoom.in', ctx) }, { label: 'Zoom Out', click: run('zoom.out', ctx) }, { label: 'Actual Size', click: run('zoom.reset', ctx) }] },
    { label: 'Reader View', click: run('reader.toggle', ctx) },
    { label: 'Picture in Picture', click: run('pip.toggle', ctx) },
    { label: 'Find in Page', click: run('find.open', ctx) },
    { type: 'separator' },
    { label: 'This Site', submenu: [
      { label: 'Dark Mode', type: 'checkbox', checked: !!(tab && tab.dark), click: run('dark.toggleSite', ctx) },
      { label: 'Ad Blocking', type: 'checkbox', checked: !!(tab && tab.siteRules().adblock !== false), click: run('adblock.toggleSite', ctx) },
      { label: 'JavaScript', type: 'checkbox', checked: !!(tab && tab.siteRules().javascript !== false), click: run('js.toggleSite', ctx) },
      { type: 'separator' },
      { label: 'Site Rules…', click: () => win.openInternal('settings', '#sites') },
    ] },
    { label: 'Vim Mode', type: 'checkbox', checked: !!store.get('keys.vim'), click: run('keys.toggleVim', ctx) },
    { type: 'separator' },
    { label: 'Customise', submenu: [
      { label: 'Settings…', click: run('open.settings', ctx) },
      { label: 'Keyboard Shortcuts…', click: run('open.keys', ctx) },
      { label: 'Interface Files…', click: () => win.openInternal('settings', '#files') },
      { label: 'Plugins…', click: () => win.openInternal('settings', '#plugins') },
      { type: 'separator' },
      { label: 'Edit config.js', click: run('config.edit', ctx) },
      { label: 'Show ~/.virk', click: run('open.configFolder', ctx) },
      { label: 'Inspect Browser UI', click: run('devtools.ui', ctx) },
    ] },
    { label: 'Settings', click: run('open.settings', ctx) },
  ]
  Menu.buildFromTemplate(t).popup({ window: win.win, x: Math.round(x), y: Math.round(y) })
}

store.on('change', () => { clearTimeout(buildAppMenu.t); buildAppMenu.t = setTimeout(buildAppMenu, 50) })
// keep Recently Closed / Bookmarks menus fresh
require('./bus').on('tab:close', () => { clearTimeout(buildAppMenu.t); buildAppMenu.t = setTimeout(buildAppMenu, 300) })
setInterval(() => { try { buildAppMenu() } catch {} }, 60000)

module.exports = { buildAppMenu, pageMenu, tabMenu, mainMenu }
