// The AI sidebar: one view per window (virk://ai, rewritable like every page),
// docked left/right or floating. This module places it, hands it page/tab
// context, stores each tab's chat, and gates which browser commands the AI may
// run on its own.
const { WebContentsView, session } = require('electron')
const fs = require('fs')
const path = require('path')
const { P } = require('./paths')
const { store } = require('./store')
const keys = require('./keys')
const commands = require('./commands')

const DIR = path.join(P.data, 'ai')
const PRELOAD = path.join(P.preload, 'page.js')

// Commands the AI may run without asking (when ai.autoRun is "safe").
const SAFE = new Set(['tab.new', 'tab.open', 'tab.openBackground', 'tab.close', 'tab.reopen', 'tab.next', 'tab.prev', 'tab.select', 'tab.first', 'tab.last',
  'tab.focus', 'tab.duplicate', 'tab.pin', 'tab.mute', 'tab.moveLeft', 'tab.moveRight', 'page.back', 'page.forward', 'page.reload', 'page.stop', 'page.home',
  'open', 'find.text', 'find.open', 'find.next', 'find.prev', 'find.close', 'zoom.in', 'zoom.out', 'zoom.reset', 'zoom.set', 'reader.toggle', 'pip.toggle',
  'bookmark.toggle', 'open.history', 'open.bookmarks', 'open.downloads', 'url.copy', 'palette.tabs'])
const isSafe = (cmd) => { const n = String(cmd).trim().split(/\s+/)[0]; return SAFE.has(n) || n.startsWith('scroll.') }

let aiSession = null
function ses() {
  if (!aiSession) { aiSession = session.fromPartition('persist:virk-ai'); require('./protocol').install(aiSession) }
  return aiSession
}

function ensureView(win) {
  if (win.aiView && !win.aiView.webContents.isDestroyed()) return win.aiView
  const v = new WebContentsView({ webPreferences: { session: ses(), preload: PRELOAD, sandbox: true, contextIsolation: true, spellcheck: true } })
  v.setBackgroundColor('#00000000')
  const wc = v.webContents
  wc.on('before-input-event', (e, input) => keys.handle(win, win.active, e, input, 'chrome'))
  wc.on('will-navigate', (e, url) => { if (!/^virk:\/\/ai/.test(url)) { e.preventDefault(); win.addTab(url) } })
  wc.setWindowOpenHandler(({ url }) => { win.addTab(url); return { action: 'deny' } })
  wc.on('render-process-gone', () => setTimeout(() => !wc.isDestroyed() && wc.reload(), 500))
  wc.loadURL('virk://ai/')
  win.aiView = v
  win.win.on('closed', () => { try { wc.close() } catch {} })
  return v
}

function setOpen(win, open) {
  if (open && !store.get('ai.enabled')) { win.send('toast', { text: 'The AI sidebar is off — turn it on in Settings › AI' }); return }
  const v = open ? ensureView(win) : win.aiView
  win.aiOpen = !!open
  if (v) {
    const cv = win.win.contentView
    if (open) { cv.addChildView(v); if (win.overlay) cv.addChildView(win.chrome) }
    else cv.removeChildView(v)
  }
  win.layout()
  win.pushState()
  if (open) { pushTab(win); setTimeout(() => v.webContents.focus(), 60) }
  else if (win.active) win.active.wc.focus()
}
function toggle(win) { setOpen(win, !win.aiOpen) }
function raise(win) {
  // keep the sidebar above the page (but under the browser UI when it overlays)
  if (!win.aiOpen || !win.aiView) return
  const cv = win.win.contentView
  cv.addChildView(win.aiView)
  if (win.overlay) cv.addChildView(win.chrome)
}

// Split the page area between the page and the sidebar.
function layout(win, r, full) {
  if (!win.aiOpen || !win.aiView || win.htmlFs) { if (win.aiView) win.aiView.setBounds({ x: 0, y: 0, width: 0, height: 0 }); return r }
  const a = store.get('ai')
  if (a.placement === 'floating') {
    const f = { ...a.float, ...(win.aiFloat || {}) }
    const w = Math.min(Math.max(f.w || 400, 280), full.width - 20), h = Math.min(Math.max(f.h || 560, 240), full.height - 20)
    let x = f.x < 0 ? r.x + r.width - w - 16 : f.x, y = f.y < 0 ? r.y + 16 : f.y
    x = Math.max(0, Math.min(x, full.width - w)); y = Math.max(0, Math.min(y, full.height - h))
    win.aiView.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) })
    return r
  }
  const w = Math.round(Math.min(Math.max(win.aiWidth || a.width || 380, 260), Math.max(260, r.width - 240)))
  if (a.placement === 'left') {
    win.aiView.setBounds({ x: r.x, y: r.y, width: w, height: r.height })
    return { x: r.x + w, y: r.y, width: Math.max(0, r.width - w), height: r.height }
  }
  win.aiView.setBounds({ x: r.x + r.width - w, y: r.y, width: w, height: r.height })
  return { x: r.x, y: r.y, width: Math.max(0, r.width - w), height: r.height }
}

function tabInfo(win) {
  const t = win.active
  return t ? { id: t.id, aiKey: t.aiKey, title: t.title, url: t.url, private: win.private } : null
}
function pushTab(win) {
  if (win.aiView && !win.aiView.webContents.isDestroyed()) win.aiView.webContents.send('virk:event', 'aiTab', tabInfo(win))
}
function ask(win, payload) {
  const doSend = () => win.aiView.webContents.send('virk:event', 'aiAsk', payload)
  if (!win.aiOpen) setOpen(win, true)
  const wc = win.aiView.webContents
  if (wc.isLoading()) wc.once('did-finish-load', () => setTimeout(doSend, 150)); else doSend()
}

// Readable text of the active page, split into numbered chunks for citations.
async function context(win, opts = {}) {
  const t = win.active
  const out = { tab: tabInfo(win), chunks: [], selection: '', tabs: [] }
  if (opts.tabs) out.tabs = win.tabs.map((x) => ({ id: x.id, title: x.title, url: x.url, active: x === t }))
  if (!t || !/^(https?|file):/.test(t.url) || (!opts.page && !opts.selection)) return out
  const max = Math.max(1000, Math.min(store.get('ai.maxPageChars') || 14000, 120000))
  const code = `(() => {
    const sel = String(getSelection() || '').trim().slice(0, 6000)
    const root = document.querySelector('article, main, [role=main]') || document.body
    if (!root) return { sel, chunks: [] }
    const text = (root.innerText || '').replace(/\\u00a0/g, ' ')
    const lines = text.split(/\\n+/).map(s => s.replace(/\\s+/g, ' ').trim()).filter(s => s.length > 1)
    const chunks = []; let cur = '', total = 0
    for (const l of lines) {
      if (total > ${max}) break
      if ((cur + ' ' + l).length > 700 && cur) { chunks.push(cur); total += cur.length; cur = l } else cur = cur ? cur + '\\n' + l : l
    }
    if (cur && total <= ${max}) chunks.push(cur)
    return { sel, chunks }
  })()`
  try {
    const r = await t.wc.executeJavaScriptInIsolatedWorld(1002, [{ code }])
    if (opts.page) out.chunks = r.chunks || []
    if (opts.selection) out.selection = r.sel || ''
  } catch {}
  return out
}

// ----- history
const file = (k) => path.join(DIR, String(k).replace(/[^\w-]/g, '') + '.json')
function historyGet(k) { try { return JSON.parse(fs.readFileSync(file(k), 'utf8')) } catch { return [] } }
function historySet(win, k, messages) {
  if (win.private || !store.get('ai.saveHistory') || !k) return
  fs.mkdirSync(DIR, { recursive: true })
  if (!messages || !messages.length) { try { fs.unlinkSync(file(k)) } catch {} return }
  fs.writeFileSync(file(k), JSON.stringify(messages.slice(-60)))
}
function historyClearAll() { try { fs.rmSync(DIR, { recursive: true, force: true }) } catch {} }

// ----- actions
async function run(win, cmd, approved) {
  const mode = store.get('ai.autoRun') || 'safe'
  const ok = approved || mode === 'all' || (mode === 'safe' && isSafe(cmd))
  if (!ok) return { needsApproval: true }
  await commands.run(String(cmd), { win, tab: win.active })
  return { ran: true }
}
async function cite(win, kind, ref) {
  if (kind === 'tab') { const t = win.tabs.find((x) => x.id === Number(ref)); if (t) win.activate(t); return }
  const t = win.active
  if (!t || !ref) return
  const snippet = String(ref).split(/\s+/).slice(0, 7).join(' ')
  t.wc.executeJavaScript(`(() => { getSelection().removeAllRanges(); return window.find(${JSON.stringify(snippet)}, false, false, true) })()`).catch(() => {})
}

module.exports = { setOpen, toggle, raise, layout, pushTab, ask, context, historyGet, historySet, historyClearAll, run, cite, isSafe, SAFE }
