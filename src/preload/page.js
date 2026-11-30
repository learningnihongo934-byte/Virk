// Preload for every tab. Runs in an isolated world: the page can't see it.
// Handles vim scrolling and link hints, reports focus for insert mode, the
// edge-peek for an auto-hiding bar, and force-dark. On virk:// pages it also
// exposes window.virk for the settings/history/etc pages.
const { contextBridge, ipcRenderer } = require('electron')

const send = (type, payload) => ipcRenderer.send('virk:page', type, payload)
const isInternal = location.protocol === 'virk:'

if (isInternal) {
  const handlers = new Map()
  ipcRenderer.on('virk:event', (e, name, payload) => { for (const fn of handlers.get(name) || []) try { fn(payload) } catch (err) { console.error(err) } })
  contextBridge.exposeInMainWorld('virk', {
    call: (m, ...a) => ipcRenderer.invoke('virk:call', m, ...a),
    run: (cmd) => ipcRenderer.invoke('virk:call', 'run', cmd),
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); return () => handlers.get(name).delete(fn) },
  })
}

// ---------- focus → insert mode ----------
function isEditable(el) {
  if (!el) return false
  if (el.isContentEditable) return true
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME' || tag === 'EMBED' || tag === 'OBJECT') return true
  if (tag === 'INPUT') return !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(el.type)
  return false
}
function deepActive() {
  let a = document.activeElement
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement
  return a
}
let lastEditable = null
function reportFocus() {
  const e = isEditable(deepActive())
  if (e !== lastEditable) { lastEditable = e; send('editable', e) }
}
addEventListener('focusin', reportFocus, true)
addEventListener('focusout', () => setTimeout(reportFocus, 0), true)
addEventListener('DOMContentLoaded', reportFocus)

// ---------- edge peek (auto-hide bar) ----------
let lastEdge = 0
addEventListener('mousemove', (e) => {
  const now = Date.now()
  if (now - lastEdge < 200) return
  let side = null
  if (e.clientY <= 3) side = 'top'
  else if (e.clientY >= innerHeight - 3) side = 'bottom'
  else if (e.clientX <= 3) side = 'left'
  else if (e.clientX >= innerWidth - 3) side = 'right'
  if (side) { lastEdge = now; send('edge', side) }
}, { passive: true, capture: true })

// ---------- scrolling ----------
function scrollable(el) {
  if (!el || el === document.body) return false
  const s = getComputedStyle(el)
  return (/(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4) || (/(auto|scroll|overlay)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 4)
}
function findScroller() {
  const se = document.scrollingElement || document.documentElement
  let el = deepActive()
  while (el && el !== document.documentElement) { if (scrollable(el)) return el; el = el.parentElement }
  if (se.scrollHeight > innerHeight + 4) return se
  // pages that scroll an inner element: pick the biggest visible one
  let best = null, area = 0
  for (const e of document.querySelectorAll('body *')) {
    if (!scrollable(e)) continue
    const r = e.getBoundingClientRect()
    const a = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0))
    if (a > area) { area = a; best = e }
  }
  return best || se
}
function doScroll({ how, count = 1, step = 70, smooth = true }) {
  const el = findScroller()
  const behavior = smooth ? 'smooth' : 'instant'
  const h = el === document.scrollingElement ? innerHeight : el.clientHeight
  const n = count
  const by = { down: [0, step * n], up: [0, -step * n], left: [-step * n, 0], right: [step * n, 0], halfDown: [0, (h / 2) * n], halfUp: [0, (-h / 2) * n], pageDown: [0, h * 0.9 * n], pageUp: [0, -h * 0.9 * n] }[how]
  if (by) return el.scrollBy({ left: by[0], top: by[1], behavior })
  if (how === 'top') el.scrollTo({ top: 0, behavior })
  if (how === 'bottom') el.scrollTo({ top: el.scrollHeight, behavior })
}

// ---------- link hints ----------
const CLICKABLE = 'a[href], button, input:not([type=hidden]), select, textarea, summary, label[for], [role=button], [role=link], [role=tab], [role=checkbox], [role=menuitem], [role=option], [role=switch], [onclick], [contenteditable=""], [contenteditable=true], [tabindex]:not([tabindex="-1"]), video, audio'
function visibleRect(el) {
  const rects = el.getClientRects()
  for (const r of rects) {
    if (r.width < 3 || r.height < 3) continue
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
    const x = Math.min(Math.max(r.left + 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + Math.min(r.height / 2, 8), 0), innerHeight - 1)
    const top = document.elementFromPoint(x, y)
    if (top && (top === el || el.contains(top) || top.contains(el))) return r
    if (!top) return r
  }
  return null
}
function labels(n, chars) {
  chars = [...new Set(chars.split(''))]
  if (chars.length < 2) chars = 'asdfghjkl'.split('')
  let len = 1
  while (chars.length ** len < n) len++
  const out = []
  for (let i = 0; i < n; i++) {
    let s = '', x = i
    for (let j = 0; j < len; j++) { s = chars[x % chars.length] + s; x = Math.floor(x / chars.length) }
    out.push(s)
  }
  return out
}
let hintState = null
function endHints(result) {
  if (!hintState) return
  hintState.host.remove()
  removeEventListener('keydown', hintState.onKey, true)
  hintState = null
  send('hintsDone', result || null)
}
function startHints({ action, chars, css }) {
  if (hintState) endHints()
  const els = []
  const seen = new Set()
  const walk = (root) => {
    for (const el of root.querySelectorAll(CLICKABLE)) {
      if (seen.has(el) || el.disabled) continue
      if (action !== 'open' && !el.href) continue
      const r = visibleRect(el)
      if (r) { seen.add(el); els.push([el, r]) }
    }
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot)
  }
  walk(document)
  if (!els.length) return send('hintsDone', null)
  const names = labels(els.length, chars || 'asdfghjkl')
  const host = document.createElement('virk-hints')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `<style>
    .h{position:fixed;font:600 11px/1 ui-monospace,"SF Mono",Menlo,monospace;text-transform:uppercase;padding:2px 3px;border-radius:3px;
       background:#fdf6c4;color:#222;border:1px solid #c9b74a;box-shadow:0 1px 2px rgba(0,0,0,.25);letter-spacing:.5px;white-space:nowrap}
    .h b{color:#b48a00;font-weight:600}.h.off{display:none}${css || ''}</style>`
  const items = els.map(([el, r], i) => {
    const d = document.createElement('div')
    d.className = 'h'
    d.textContent = names[i]
    d.style.left = Math.max(0, r.left - 2) + 'px'
    d.style.top = Math.max(0, r.top - 2) + 'px'
    root.appendChild(d)
    return { el, name: names[i], d }
  })
  ;(document.body || document.documentElement).appendChild(host)
  let typed = ''
  const onKey = (e) => {
    e.preventDefault(); e.stopImmediatePropagation()
    if (e.key === 'Escape') return endHints()
    if (e.key === 'Backspace') typed = typed.slice(0, -1)
    else if (e.key.length === 1) typed += e.key.toLowerCase()
    else return
    const left = items.filter((it) => it.name.startsWith(typed))
    for (const it of items) {
      const on = it.name.startsWith(typed)
      it.d.classList.toggle('off', !on)
      if (on) it.d.innerHTML = `<b>${typed.toUpperCase()}</b>${it.name.slice(typed.length).toUpperCase()}`
    }
    if (!left.length) return endHints()
    if (left.length === 1 && left[0].name === typed) {
      const el = left[0].el
      const url = el.href ? String(el.href) : ''
      if (action === 'open') {
        if (isEditable(el)) { el.focus(); return endHints({ focused: true }) }
        endHints()
        el.focus({ preventScroll: true })
        el.click()
        return
      }
      endHints({ action, url })
    }
  }
  hintState = { host, onKey }
  addEventListener('keydown', onKey, true)
}

// ---------- dark mode ----------
let darkStyle = null
function luminance(c) {
  const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/)
  if (!m) return null
  if (m[4] !== undefined && parseFloat(m[4]) < 0.1) return null
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function pageIsLight() {
  for (const el of [document.body, document.documentElement]) {
    if (!el) continue
    const l = luminance(getComputedStyle(el).backgroundColor)
    if (l !== null) return l > 0.45
  }
  return true // no background = white canvas
}
const DARK_CSS = `html{filter:invert(.93) hue-rotate(180deg)!important;background:#fff!important}
img,video,picture,canvas,iframe,embed,object,svg image,[style*="background-image"],[data-virk-nodark]{filter:invert(1) hue-rotate(180deg)!important}
img [style*="background-image"],picture img,video *{filter:none!important}`
function setDark({ on, force }) {
  const apply = () => {
    const want = on && (force || darkStyle || pageIsLight())
    if (want && !darkStyle) {
      darkStyle = document.createElement('style')
      darkStyle.id = 'virk-dark'
      darkStyle.textContent = DARK_CSS
      ;(document.head || document.documentElement).appendChild(darkStyle)
    } else if (!want && darkStyle) { darkStyle.remove(); darkStyle = null }
    send('dark', !!darkStyle)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', apply, { once: true })
  else apply()
}

// ---------- commands from the browser ----------
ipcRenderer.on('virk:cmd', (e, type, p) => {
  if (type === 'scroll') doScroll(p)
  else if (type === 'hints') startHints(p)
  else if (type === 'dark') setDark(p)
  else if (type === 'blur') { const a = deepActive(); if (a && a.blur) a.blur(); if (hintState) endHints() }
  else if (type === 'focusInput') {
    const el = [...document.querySelectorAll('input, textarea, [contenteditable=true]')].find((x) => isEditable(x) && visibleRect(x))
    if (el) { el.focus(); el.select && el.select() }
  }
})
