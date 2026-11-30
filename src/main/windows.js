// A Virk window is a BaseWindow holding:
//   - one "chrome" view: the browser UI (virk://chrome), covering the whole
//     window, drawn by HTML you can replace entirely
//   - tab views: real web pages, placed wherever the UI's #viewport element is
// When the UI needs to draw over the page (command bar, suggestions), it asks
// for "overlay" and is raised above the page.
const { BaseWindow, WebContentsView, nativeTheme, systemPreferences, clipboard, screen } = require('electron')
const path = require('path')
const fs = require('fs')
const { store } = require('./store')
const { P } = require('./paths')
const keys = require('./keys')
const bus = require('./bus')
const data = require('./data')
const sessions = require('./sessions')
const requests = require('./requests')
const { rulesFor, hostOf } = require('./sites')

const wins = new Set()
let lastFocused = null
let nextTabId = 1
const PAGE_PRELOAD = path.join(P.preload, 'page.js')
const CHROME_PRELOAD = path.join(P.preload, 'chrome.js')
const isDark = () => nativeTheme.shouldUseDarkColors
const isInternal = (u) => /^virk:/.test(u || '')
const isNewTab = (u) => /^virk:\/\/newtab\/?$/.test(u || '') || u === 'about:blank'

function accent() {
  try { const c = systemPreferences.getAccentColor(); return c ? '#' + c.slice(0, 6) : '#0a84ff' } catch { return '#0a84ff' }
}
function newTabUrl() { return store.get('general.newTab') || 'virk://newtab' }

let readabilitySrc = null
function readability() {
  if (!readabilitySrc) readabilitySrc = fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8')
  return readabilitySrc
}

// ---------------------------------------------------------------- Tab
class Tab {
  constructor(win, url, opts = {}) {
    this.win = win
    this.id = nextTabId++
    this.pinned = !!opts.pinned
    this.title = ''
    this.favicon = ''
    this.loading = false
    this.editable = false
    this.dark = false
    this.reader = false
    this.crashed = false
    this.playing = false
    this.hoverUrl = ''
    this.opener = opts.opener || null
    this.aiKey = opts.aiKey || Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const prefs = {
      session: win.session,
      preload: PAGE_PRELOAD,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      scrollBounce: true,
      plugins: true,
    }
    this.view = opts.webContents ? new WebContentsView({ webContents: opts.webContents }) : new WebContentsView({ webPreferences: prefs })
    this.wc = this.view.webContents
    this.url = url || ''
    this.wire()
    if (url) this.navigate(url)
  }

  get muted() { return this.wc.isAudioMuted() }
  info() {
    const wc = this.wc
    const dead = wc.isDestroyed()
    return {
      id: this.id, url: this.url, title: this.title || (isNewTab(this.url) ? 'New Tab' : this.url), favicon: this.favicon,
      loading: this.loading, pinned: this.pinned, crashed: this.crashed, reader: this.reader, dark: this.dark,
      canGoBack: !dead && wc.navigationHistory.canGoBack(), canGoForward: !dead && wc.navigationHistory.canGoForward(),
      audible: !dead && wc.isCurrentlyAudible(), muted: !dead && wc.isAudioMuted(),
      zoom: dead ? 1 : wc.getZoomFactor(), bookmarked: data.bookmarks.has(this.url),
      blocked: requests.blockedByWc.get(wc.id) || 0, hoverUrl: this.hoverUrl,
    }
  }
  update() { this.win.pushState() }
  send(type, payload) { if (!this.wc.isDestroyed()) this.wc.send('virk:cmd', type, payload) }
  navigate(url) {
    if (!url) return
    this.url = url
    this.wc.loadURL(url).catch(() => {})
    this.update()
  }
  siteRules() { return rulesFor(this.url) }
  setZoom(f) { this.wc.setZoomFactor(f); this.update(); this.win.send('toast', { text: `Zoom ${Math.round(f * 100)}%`, short: true }) }

  wire() {
    const wc = this.wc
    const win = this.win
    wc.on('before-input-event', (e, input) => keys.handle(win, this, e, input, 'page'))
    wc.on('did-start-loading', () => { this.loading = true; this.update() })
    wc.on('did-stop-loading', () => { this.loading = false; this.update() })
    wc.on('did-navigate', (e, url) => {
      this.url = url; this.crashed = false; this.reader = false; this.dark = false; this.favicon = ''
      requests.blockedByWc.delete(wc.id)
      if (!win.private && store.get('privacy.recordHistory')) data.history.add(url, this.title)
      const site = this.siteRules()
      if (site.zoom) wc.setZoomFactor(site.zoom)
      else if ((store.get('pages.defaultZoom') || 1) !== 1 && Math.abs(wc.getZoomFactor() - 1) < 0.001) wc.setZoomFactor(store.get('pages.defaultZoom'))
      bus.emit('navigate', this.api(), url)
      if (win.active === this) require('./ai').pushTab(win)
      this.update()
      data.session.save()
    })
    wc.on('did-navigate-in-page', (e, url, isMain) => {
      if (!isMain) return
      this.url = url
      if (!win.private && store.get('privacy.recordHistory')) data.history.add(url, this.title)
      this.update()
      data.session.save()
    })
    wc.on('page-title-updated', (e, title) => {
      this.title = title
      if (!win.private) data.history.title(this.url, title)
      this.update()
    })
    wc.on('page-favicon-updated', (e, favs) => { this.favicon = (favs && favs[0]) || ''; this.update() })
    wc.on('media-started-playing', () => { this.playing = true; this.update() })
    wc.on('media-paused', () => { this.playing = false; this.update() })
    wc.on('audio-state-changed', () => this.update())
    wc.on('update-target-url', (e, url) => { this.hoverUrl = url; this.update() })
    wc.on('dom-ready', () => this.inject())
    wc.on('did-finish-load', () => { this.applyDark(); bus.emit('load', this.api()) })
    wc.on('did-fail-load', (e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return
      this.loading = false
      this.update()
      const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
      const html = `<style>body{font:15px -apple-system,sans-serif;color:#555;display:grid;place-items:center;height:90vh;margin:0}@media(prefers-color-scheme:dark){body{background:#1e1e1e;color:#aaa}}main{max-width:460px}h1{font-size:19px;font-weight:600;color:inherit}code{font-size:12px;opacity:.7}button{font:inherit;padding:5px 14px;margin-top:10px}</style><main><h1>Can't open this page</h1><p>${esc(hostOf(url) || url)} — ${esc(desc)}</p><code>${code}</code><br><button onclick="location.replace(${esc(JSON.stringify(url))})">Try again</button></main>`
      wc.executeJavaScript(`document.documentElement.innerHTML=${JSON.stringify(html)}`).catch(() => {})
    })
    wc.on('render-process-gone', (e, d) => {
      if (d.reason === 'clean-exit') return
      this.crashed = true
      this.update()
    })
    wc.on('enter-html-full-screen', () => win.setHtmlFullscreen(this, true))
    wc.on('leave-html-full-screen', () => win.setHtmlFullscreen(this, false))
    wc.on('found-in-page', (e, r) => win.send('findResult', { active: r.activeMatchOrdinal, matches: r.matches }))
    wc.on('context-menu', (e, params) => require('./menus').pageMenu(win, this, params))
    wc.on('zoom-changed', (e, dir) => require('./commands').run(dir === 'in' ? 'zoom.in' : 'zoom.out', { win, tab: this }))
    wc.on('will-navigate', (e, url) => {
      // web pages may not navigate into virk:// pages
      if (isInternal(url) && !isInternal(wc.getURL())) e.preventDefault()
    })
    wc.on('ipc-message', (e, ch, type, payload) => { if (ch === 'virk:page') this.onPage(type, payload) })
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (disposition === 'new-window') {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 600, height: 700, webPreferences: { session: win.session, preload: PAGE_PRELOAD, sandbox: true, contextIsolation: true } } }
      }
      const background = disposition === 'background-tab'
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { webPreferences: { session: win.session, preload: PAGE_PRELOAD, sandbox: true, contextIsolation: true, plugins: true } },
        createWindow: (options) => {
          const t = win.addTab(null, { background, webContents: options.webContents, opener: this, after: this })
          t.url = url
          return t.wc
        },
      }
    })
  }

  onPage(type, p) {
    const win = this.win
    if (type === 'editable') {
      this.editable = !!p
      if (store.get('keys.vim')) {
        if (p && win.mode === 'normal') win.setMode('insert', true)
        else if (!p && win.mode === 'insert' && win.autoInsert) win.setMode('normal')
      }
    } else if (type === 'edge') {
      if (win.active === this) win.send('peek', p)
    } else if (type === 'hintsDone') {
      if (win.mode === 'hint') win.setMode(win.modeBeforeHint || 'normal')
      if (p && p.url) {
        if (p.action === 'newTab') win.addTab(p.url, { background: true, after: this })
        if (p.action === 'copy') { clipboard.writeText(p.url); win.send('toast', { text: 'Copied link' }) }
      }
      if (p && p.focused) win.setMode('insert', true)
    } else if (type === 'dark') {
      this.dark = !!p; this.update()
    } else if (type === 'escape') {
      if (win.mode === 'hint') win.setMode('normal')
    }
  }

  inject() {
    const url = this.wc.getURL()
    if (!/^(https?|file):/.test(url)) return
    const site = this.siteRules()
    const pages = store.get('pages')
    const plug = require('./plugins').pageInjectionsFor(url)
    const css = [requests.cosmeticCSS(url), pages.css, site.css, ...plug.css].filter(Boolean).join('\n')
    if (css.trim()) this.wc.insertCSS(css).catch(() => {})
    for (const code of [pages.js, site.js, ...plug.js].filter((s) => s && s.trim())) this.wc.executeJavaScript(code).catch((e) => console.error('[virk] page js', e.message))
    this.applyDark()
  }
  applyDark() {
    const url = this.wc.getURL()
    if (!/^(https?|file):/.test(url)) return
    const site = this.siteRules()
    const g = store.get('pages.forceDark')
    const on = site.dark === 'on' || (site.dark !== 'off' && (g === 'always' || (g === 'withSystem' && isDark())))
    this.send('dark', { on, force: site.dark === 'on' })
  }
  async toggleReader() {
    if (this.reader) { this.reader = false; this.wc.reload(); return }
    const r = store.get('pages.reader')
    const css = `:root{color-scheme:light dark}body{margin:0;background:#f7f5f0;color:#222;font:${r.fontSize}px/${r.lineHeight} ${r.font}}
@media(prefers-color-scheme:dark){body{background:#1c1c1e;color:#ddd}a{color:#8ab4f8}}
article{max-width:${r.width}px;margin:0 auto;padding:56px 24px 120px}h1{font-size:1.7em;line-height:1.2;margin:0 0 .3em}
.byline{opacity:.6;font-size:.8em;margin-bottom:2em;font-family:-apple-system,sans-serif}img,video,figure{max-width:100%;height:auto}
pre{overflow:auto;font-size:.8em}a{color:#1a5fb4}${r.css || ''}`
    const code = `${readability()};(() => {
      const a = new Readability(document.cloneNode(true)).parse(); if (!a) return false;
      const esc = s => String(s || '').replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
      document.documentElement.innerHTML = '<head><meta charset="utf-8"><title>' + esc(a.title) + '</title><style>' + ${JSON.stringify(css)} + '</style></head><body><article><h1>' + esc(a.title) + '</h1><div class="byline">' + esc(a.byline || a.siteName || '') + '</div>' + a.content + '</article></body>';
      return true })()`
    const ok = await this.wc.executeJavaScriptInIsolatedWorld(1001, [{ code }]).catch(() => false)
    if (ok) { this.reader = true; this.dark = false; this.update() } else this.win.send('toast', { text: 'No article found on this page' })
  }
  togglePip() {
    return this.wc.executeJavaScript(`(async () => {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'off' }
      const vids = [...document.querySelectorAll('video')].filter(v => v.readyState > 0);
      const v = vids.find(v => !v.paused) || vids.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
      if (!v) return 'none';
      v.disablePictureInPicture = false; await v.requestPictureInPicture(); return 'on' })()`, true)
      .then((r) => r === 'none' && this.win.send('toast', { text: 'No video on this page' })).catch(() => {})
  }
  api() {
    const t = this
    return {
      id: t.id, get url() { return t.url }, get title() { return t.title }, webContents: t.wc,
      navigate: (u) => t.navigate(require('./resolve').resolve(u)), exec: (code) => t.wc.executeJavaScript(code, true),
      css: (text) => t.wc.insertCSS(text), close: () => t.win.closeTab(t), activate: () => t.win.activate(t),
      reload: () => t.wc.reload(), window: t.win.api(),
    }
  }
  destroy() { try { if (!this.wc.isDestroyed()) this.wc.close() } catch {} }
}

// ---------------------------------------------------------------- Window
class VWindow {
  constructor(opts = {}) {
    this.private = !!opts.private
    this.session = this.private ? sessions.newPrivate() : sessions.main
    this.tabs = []
    this.active = null
    this.closed = []
    this.insets = { top: store.get('ui.barHeight') || 38, left: 0, right: 0, bottom: 0 }
    this.overlay = false
    this.htmlFs = null
    this.mode = store.get('keys.vim') ? 'normal' : 'insert'
    this.autoInsert = false
    const ws = store.get('window')
    const b = opts.bounds && visibleBounds(opts.bounds)
    this.win = new BaseWindow({
      width: (b && b.width) || ws.width, height: (b && b.height) || ws.height, x: b ? b.x : undefined, y: b ? b.y : undefined,
      minWidth: 380, minHeight: 260, show: false, title: 'Virk',
      titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 13, y: 12 },
      backgroundColor: this.themeColor(),
    })
    this.chrome = new WebContentsView({
      webPreferences: {
        session: sessions.chrome, preload: CHROME_PRELOAD, sandbox: false, contextIsolation: true, nodeIntegration: false,
        additionalArguments: [`--virk-ext=${!this.private && store.get('extensions.enabled') ? 1 : 0}`],
      },
    })
    this.chrome.setBackgroundColor('#00000000')
    this.win.contentView.addChildView(this.chrome)
    const cwc = this.chrome.webContents
    cwc.on('before-input-event', (e, input) => keys.handle(this, this.active, e, input, 'chrome'))
    cwc.on('did-finish-load', () => {
      this.pushSettings(); this.pushState(true); this.send('downloads', sessions.downloadsSummary())
      setTimeout(() => this.show(), 60)
      if (this.pendingFocusUrl) { this.pendingFocusUrl = false; setTimeout(() => this.focusUrl(false), 80) }
    })
    cwc.on('render-process-gone', () => setTimeout(() => !cwc.isDestroyed() && cwc.reload(), 500))
    cwc.on('will-navigate', (e) => e.preventDefault())
    cwc.setWindowOpenHandler(({ url }) => { this.addTab(url); return { action: 'deny' } })
    this.loadChrome()
    this.showTimer = setTimeout(() => this.show(), 700)

    this.win.on('resize', () => this.layout())
    this.win.on('focus', () => { lastFocused = this; if (this.active && !this.overlay) this.active.wc.focus() })
    this.win.on('enter-full-screen', () => { this.send('fullscreen', true); this.applyWindowChrome() })
    this.win.on('leave-full-screen', () => { this.send('fullscreen', false); this.applyWindowChrome() })
    this.win.on('close', () => {
      if (!this.private && !data.session.quitting) data.session.save()
      for (const t of this.tabs) bus.emit('tab:close', t.api())
    })
    this.win.on('closed', () => {
      wins.delete(this)
      for (const t of this.tabs) t.destroy()
      try { cwc.close() } catch {}
      if (lastFocused === this) lastFocused = null
      bus.emit('window:close', this.api())
      if (this.private) this.session.clearStorageData().catch(() => {})
    })
    wins.add(this)
    lastFocused = this
    this.applyWindowChrome()

    const urls = opts.urls && opts.urls.length ? opts.urls : [null]
    for (const u of urls) {
      const item = typeof u === 'object' && u ? u : { url: u }
      this.addTab(item.url || newTabUrl(), { background: true, pinned: item.pinned, focusUrl: !item.url, aiKey: item.aiKey })
    }
    const ai = Math.min(Math.max(opts.active || 0, 0), this.tabs.length - 1)
    this.activate(this.tabs[ai])
    if (!urls[0] || isNewTab(this.tabs[ai].url)) this.pendingFocusUrl = true
    bus.emit('window:new', this.api())
  }

  show() { clearTimeout(this.showTimer); if (!this.win.isDestroyed() && !this.win.isVisible()) this.win.show() }
  loadChrome() { this.chrome.webContents.loadURL('virk://chrome/index.html') }
  reloadChrome() { this.chrome.webContents.reloadIgnoringCache() }
  themeColor() {
    const c = store.get('ui.colors')[isDark() ? 'dark' : 'light']
    return /^#[0-9a-f]{6}$/i.test(c.bar) ? c.bar : isDark() ? '#2a2a2c' : '#ebebeb'
  }
  applyWindowChrome() {
    const ui = store.get('ui')
    const fs = this.win.isFullScreen()
    let show = ui.trafficLights === 'show' || (ui.trafficLights === 'auto' && (ui.layout === 'top' || ui.layout === 'left') && !ui.autoHide)
    try { this.win.setWindowButtonVisibility(show || fs) } catch {}
    try {
      const pos = ui.layout === 'left' ? { x: 14, y: 14 } : { x: 13, y: Math.max(4, Math.round((ui.barHeight - 16) / 2)) }
      this.win.setWindowButtonPosition(pos)
    } catch {}
    try { this.win.setVibrancy(ui.vibrancy && ui.vibrancy !== 'none' ? ui.vibrancy : null) } catch {}
    try { this.win.setBackgroundColor(ui.vibrancy && ui.vibrancy !== 'none' ? '#00000000' : this.themeColor()) } catch {}
  }

  // ----- layout
  layout() {
    if (this.win.isDestroyed()) return
    const { width, height } = this.win.getContentBounds()
    this.chrome.setBounds({ x: 0, y: 0, width, height })
    const t = this.active
    if (!t) return
    if (this.htmlFs === t) return t.view.setBounds({ x: 0, y: 0, width, height })
    const i = this.insets
    let r = { x: Math.round(i.left), y: Math.round(i.top), width: Math.max(0, Math.round(width - i.left - i.right)), height: Math.max(0, Math.round(height - i.top - i.bottom)) }
    r = require('./ai').layout(this, r, { width, height })
    t.view.setBounds(r)
  }
  setViewport(r) {
    if (!r) return
    this.insets = { top: r.y, left: r.x, right: Math.max(0, r.W - r.x - r.w), bottom: Math.max(0, r.H - r.y - r.h) }
    this.layout()
  }
  setOverlay(on) {
    on = !!on
    if (this.overlay === on) return
    this.overlay = on
    const cv = this.win.contentView
    if (on) { cv.addChildView(this.chrome); this.chrome.webContents.focus() }
    else if (this.active) { cv.addChildView(this.active.view); require('./ai').raise(this) }
  }
  setHtmlFullscreen(tab, on) {
    if (on) {
      this.htmlFs = tab
      if (!this.win.isFullScreen()) { this.fsByHtml = true; this.win.setFullScreen(true) }
    } else {
      this.htmlFs = null
      if (this.fsByHtml) { this.fsByHtml = false; this.win.setFullScreen(false) }
    }
    this.layout()
  }

  // ----- tabs
  addTab(url, opts = {}) {
    const tab = new Tab(this, url, opts)
    const pos = store.get('general.newTabPosition')
    let idx = this.tabs.length
    const ref = opts.after || (pos === 'afterCurrent' ? this.active : null)
    if (opts.index != null) idx = opts.index
    else if (ref && this.tabs.includes(ref)) {
      idx = this.tabs.indexOf(ref) + 1
      while (opts.after && idx < this.tabs.length && this.tabs[idx].opener === ref) idx++
    }
    this.tabs.splice(idx, 0, tab)
    this.sortPinned()
    if (!this.private) require('./extensions').addTab(tab.wc, this.win)
    bus.emit('tab:new', tab.api())
    if (!opts.background) this.activate(tab)
    if (opts.focusUrl && !opts.background && (!url || isNewTab(url))) this.focusUrl(false)
    this.pushState()
    data.session.save()
    return tab
  }
  newTab(url, opts = {}) {
    const u = url || newTabUrl()
    return this.addTab(u, { focusUrl: !url && isNewTab(u), ...opts })
  }
  activate(tab) {
    if (!tab || this.win.isDestroyed()) return
    const prev = this.active
    if (prev === tab) return
    const cv = this.win.contentView
    if (prev) {
      if (prev.playing && store.get('pages.pip.autoOnTabSwitch')) prev.togglePip()
      cv.removeChildView(prev.view)
    }
    this.active = tab
    if (this.overlay) cv.addChildView(tab.view, 0)
    else { cv.addChildView(tab.view); require('./ai').raise(this) }
    this.layout()
    require('./ai').pushTab(this)
    if (!this.overlay) tab.wc.focus()
    if (!this.private) require('./extensions').selectTab(tab.wc)
    if (store.get('keys.vim') && this.mode !== 'passthrough') this.setMode(tab.editable ? 'insert' : 'normal', tab.editable)
    bus.emit('tab:activate', tab.api())
    this.pushState()
  }
  closeTab(tab) {
    const i = this.tabs.indexOf(tab)
    if (i < 0) return
    let entries = null
    try { entries = { entries: tab.wc.navigationHistory.getAllEntries(), index: tab.wc.navigationHistory.getActiveIndex() } } catch {}
    if (!isNewTab(tab.url)) this.closed.push({ url: tab.url, index: i, history: entries, pinned: tab.pinned })
    if (this.closed.length > 50) this.closed.shift()
    this.tabs.splice(i, 1)
    bus.emit('tab:close', tab.api())
    if (this.active === tab) {
      this.active = null
      this.win.contentView.removeChildView(tab.view)
      const next = (tab.opener && this.tabs.includes(tab.opener) && this.tabs[i] && this.tabs[i].opener !== tab.opener ? tab.opener : null) || this.tabs[i] || this.tabs[i - 1]
      if (next) this.activate(next)
    }
    tab.destroy()
    if (!this.tabs.length) {
      if (store.get('general.closeWindowWithLastTab')) return this.win.close()
      this.newTab()
    }
    this.pushState()
    data.session.save()
  }
  reopenTab() {
    const c = this.closed.pop()
    if (!c) return
    const t = this.addTab(null, { index: Math.min(c.index, this.tabs.length), pinned: c.pinned })
    if (c.history && c.history.entries && c.history.entries.length) {
      t.wc.navigationHistory.restore({ entries: c.history.entries, index: c.history.index }).catch(() => t.navigate(c.url))
      t.url = c.url
    } else t.navigate(c.url)
  }
  select(i) { if (this.tabs[i]) this.activate(this.tabs[i]) }
  cycle(d) {
    if (!this.tabs.length) return
    const i = this.tabs.indexOf(this.active)
    this.activate(this.tabs[(((i + d) % this.tabs.length) + this.tabs.length) % this.tabs.length])
  }
  moveTab(tab, idx) {
    const i = this.tabs.indexOf(tab)
    if (i < 0) return
    idx = Math.max(0, Math.min(this.tabs.length - 1, idx))
    this.tabs.splice(i, 1)
    this.tabs.splice(idx, 0, tab)
    this.sortPinned()
    this.pushState()
    data.session.save()
  }
  sortPinned() {
    const p = this.tabs.filter((t) => t.pinned), u = this.tabs.filter((t) => !t.pinned)
    this.tabs = [...p, ...u]
  }
  openInternal(name, hash = '') {
    const prefix = `virk://${name}/`
    const t = this.tabs.find((x) => (x.url || '').startsWith(prefix))
    if (t) { this.activate(t); if (hash) t.navigate(prefix + hash); return }
    if (this.active && isNewTab(this.active.url)) return this.active.navigate(prefix + hash)
    this.addTab(prefix + hash)
  }

  // ----- modes, keys, UI requests
  setMode(m, auto = false) {
    if (m === 'hint' && this.mode !== 'hint') this.modeBeforeHint = this.mode === 'insert' ? 'normal' : this.mode
    this.mode = m
    this.autoInsert = m === 'insert' && auto
    bus.emit('mode', m)
    this.pushState()
  }
  startHints(tab, action) {
    if (store.get('keys.vim')) this.setMode('hint')
    tab.wc.focus()
    tab.send('hints', { action, chars: store.get('keys.hintChars') || 'asdfghjkl', css: store.get('keys.hintCSS') || '' })
  }
  focusUrl(edit) {
    this.chrome.webContents.focus()
    this.send('focusUrl', { edit })
  }
  openPalette(mode, text) {
    this.chrome.webContents.focus()
    this.send('palette', { mode, text: text || '' })
  }
  focusPage() { if (this.active) this.active.wc.focus() }
  toggleSiteRule(tab, field, [onVal, offVal], defaultOn) {
    const host = hostOf(tab.url)
    if (!host) return
    const site = tab.siteRules()
    let cur
    if (field === 'dark') cur = tab.dark
    else cur = site[field] === undefined ? !!defaultOn : site[field] === onVal
    const next = cur ? offVal : onVal
    store.setUser(['sites', host, field], next)
    this.send('toast', { text: `${field === 'dark' ? 'Dark mode' : field === 'adblock' ? 'Ad blocking' : 'JavaScript'} ${next === onVal ? 'on' : 'off'} for ${host}` })
    if (field === 'dark') tab.applyDark()
    else tab.wc.reload()
  }
  askPermission(req, cb) {
    const id = Math.random().toString(36).slice(2)
    this.pendingPerms = this.pendingPerms || new Map()
    this.pendingPerms.set(id, cb)
    this.send('permission', { id, ...req })
  }
  answerPermission(id, allow, remember) {
    const cb = this.pendingPerms && this.pendingPerms.get(id)
    if (cb) { this.pendingPerms.delete(id); cb(!!allow, !!remember) }
  }

  // ----- talking to the UI
  send(name, payload) {
    const wc = this.chrome.webContents
    if (!wc.isDestroyed()) wc.send('virk:event', name, payload)
  }
  snapshot() {
    return {
      tabs: this.tabs.map((t) => t.info()), active: this.active ? this.active.id : null,
      mode: this.mode, vim: !!store.get('keys.vim'), private: this.private, fullscreen: this.win.isFullScreen(), aiOpen: !!this.aiOpen,
      focused: this.win.isFocused(),
    }
  }
  pushState(now) {
    if (now) { clearTimeout(this.stateTimer); this.stateTimer = null; return this.send('state', this.snapshot()) }
    if (this.stateTimer) return
    this.stateTimer = setTimeout(() => { this.stateTimer = null; if (!this.win.isDestroyed()) this.send('state', this.snapshot()) }, 16)
  }
  pushSettings() {
    this.send('settings', { settings: store.get(), dark: isDark(), accent: accent(), platform: process.platform, safe: require('./protocol').isSafe(), widgets: require('./plugins').widgets() })
  }
  serialize() {
    const b = this.win.getBounds()
    return { bounds: b, active: Math.max(0, this.tabs.indexOf(this.active)), tabs: this.tabs.filter((t) => t.url && !isInternal(t.url) || /^virk:\/\/(settings|history|bookmarks|downloads)/.test(t.url)).map((t) => ({ url: t.url, pinned: t.pinned, aiKey: t.aiKey })), ai: !!this.aiOpen }
  }
  api() {
    const w = this
    return {
      get tabs() { return w.tabs.map((t) => t.api()) }, get active() { return w.active && w.active.api() },
      private: w.private, browserWindow: w.win, ui: w.chrome.webContents,
      open: (u, o = {}) => w.addTab(require('./resolve').resolve(u), o).api(), send: (n, p) => w.send(n, p), close: () => w.win.close(),
    }
  }
}

function visibleBounds(b) {
  try {
    const d = screen.getDisplayMatching(b)
    const a = d.workArea
    if (b.x + b.width < a.x + 40 || b.x > a.x + a.width - 40 || b.y < a.y - 10 || b.y > a.y + a.height - 40) return { width: b.width, height: b.height }
    return b
  } catch { return null }
}

// ---------------------------------------------------------------- registry
function create(opts) {
  const w = new VWindow(opts)
  return w
}
function all() { return [...wins] }
function focused() {
  const fw = BaseWindow.getFocusedWindow()
  for (const w of wins) if (w.win === fw) return w
  return lastFocused && wins.has(lastFocused) ? lastFocused : all()[0] || null
}
function fromWebContents(wc) {
  for (const w of wins) {
    if (w.chrome.webContents === wc) return { win: w, tab: w.active, chrome: true }
    if (w.aiView && w.aiView.webContents === wc) return { win: w, tab: w.active, chrome: false, ai: true }
    for (const t of w.tabs) if (t.wc === wc) return { win: w, tab: t, chrome: false }
  }
  return null
}
function broadcastPages(name, payload) {
  for (const w of wins) {
    for (const t of w.tabs) if (/^virk:/.test(t.url) && !t.wc.isDestroyed()) t.wc.send('virk:event', name, payload)
    if (w.aiView && !w.aiView.webContents.isDestroyed()) w.aiView.webContents.send('virk:event', name, payload)
  }
}
function broadcast(name, payload) { for (const w of wins) w.send(name, payload); broadcastPages(name, payload) }

store.on('change', () => {
  clearTimeout(broadcastPages.t)
  broadcastPages.t = setTimeout(() => broadcastPages('settings', null), 40)
  for (const w of wins) {
    w.pushSettings()
    w.applyWindowChrome()
    if (w.aiOpen && !store.get('ai.enabled')) require('./ai').setOpen(w, false)
    w.layout()
    if (!store.get('keys.vim') && w.mode !== 'insert') w.setMode('insert')
    else if (store.get('keys.vim') && w.mode === 'insert' && !(w.active && w.active.editable)) w.setMode('normal')
    w.pushState()
  }
})
nativeTheme.on('updated', () => { for (const w of wins) { w.pushSettings(); w.applyWindowChrome(); for (const t of w.tabs) t.applyDark() } })
requests.onBlocked.add((id) => { for (const w of wins) if (w.active && w.active.wc.id === id) w.pushState() })

module.exports = { create, all, focused, fromWebContents, broadcast, Tab, VWindow, isNewTab }
