// Keyboard: every key press in every tab and in the browser UI passes through
// here first. Bindings come from settings (keys.default / vimNormal / vimInsert),
// so anything can be rebound, chained (arrays) or turned off (null).
const { store } = require('./store')

const MOD_ORDER = ['Cmd', 'Ctrl', 'Alt', 'Shift']
const MOD_ALIASES = { cmd: 'Cmd', command: 'Cmd', meta: 'Cmd', super: 'Cmd', mod: process.platform === 'darwin' ? 'Cmd' : 'Ctrl', ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', opt: 'Alt', shift: 'Shift' }
const NAMED = { esc: 'Escape', escape: 'Escape', enter: 'Enter', return: 'Enter', tab: 'Tab', space: 'Space', ' ': 'Space', backspace: 'Backspace', delete: 'Delete', del: 'Delete', up: 'Up', down: 'Down', left: 'Left', right: 'Right', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', plus: '+' }
for (let i = 1; i <= 24; i++) NAMED['f' + i] = 'F' + i
const CODE_KEYS = { BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Space: 'Space' }

// Turn one Electron input event into a key name like "Cmd+Shift+T", "G" or "Escape".
function keyName(input) {
  const k = input.key
  if (!k || ['Meta', 'Control', 'Alt', 'Shift', 'CapsLock', 'Dead', 'Unidentified'].includes(k)) return null
  const mods = []
  if (input.meta) mods.push('Cmd')
  if (input.control) mods.push('Ctrl')
  if (input.alt) mods.push('Alt')
  let base = NAMED[k.toLowerCase()] || (k.length === 1 ? k : k)
  const named = !!NAMED[k.toLowerCase()] && k.length > 1 || k === ' '
  if (mods.length) {
    // with Cmd/Ctrl/Alt, use the physical key so Alt+P is "Alt+P", not "π"
    const c = input.code || ''
    if (c.startsWith('Key')) base = c.slice(3)
    else if (c.startsWith('Digit')) base = c.slice(5)
    else if (CODE_KEYS[c]) base = CODE_KEYS[c]
    else if (base.length === 1) base = base.toUpperCase()
    if (input.shift) mods.push('Shift')
    return [...mods, base].join('+')
  }
  if (named || base === 'Space') return (input.shift ? 'Shift+' : '') + base
  return base // printable, Shift already applied ("G", ":", "$")
}

// Canonicalise a binding written by a person: "cmd+shift+t" -> "Cmd+Shift+T"
function normChord(s) {
  if (s === '+' || s === ' ') return s === ' ' ? 'Space' : '+'
  const parts = s.split(/\+(?!$)/)
  const key = parts.pop()
  const mods = new Set()
  for (const m of parts) { const a = MOD_ALIASES[m.toLowerCase()]; if (a) mods.add(a) }
  let base = NAMED[key.toLowerCase()] || key
  if (key.length > 1 && !NAMED[key.toLowerCase()]) base = key[0].toUpperCase() + key.slice(1)
  if (mods.size === 1 && mods.has('Shift') && base.length === 1) return base.toUpperCase()
  if ([...mods].some((m) => m !== 'Shift') && base.length === 1) base = base.toUpperCase()
  return [...MOD_ORDER.filter((m) => mods.has(m)), base].join('+')
}
function isNamedWord(s) { return !!NAMED[s.toLowerCase()] || /^F\d+$/.test(s) }
// "gg" -> ["g","g"], "Cmd+K Cmd+S" -> ["Cmd+K","Cmd+S"], "Escape" -> ["Escape"]
function parseSeq(s) {
  s = String(s)
  if (/\s/.test(s.trim())) return s.trim().split(/\s+/).map(normChord)
  if (s.includes('+') && s.length > 1) return [normChord(s)]
  if (s.length > 1 && !isNamedWord(s)) return [...s].map(normChord)
  return [normChord(s)]
}

const compiled = new WeakMap()
function compile(map) {
  if (!map) return { exact: new Map(), prefix: new Set() }
  let c = compiled.get(map)
  if (c) return c
  c = { exact: new Map(), prefix: new Set() }
  for (const [k, v] of Object.entries(map)) {
    if (v == null || v === '') continue
    const seq = parseSeq(k)
    c.exact.set(seq.join(' '), v)
    for (let i = 1; i < seq.length; i++) c.prefix.add(seq.slice(0, i).join(' '))
  }
  compiled.set(map, c)
  return c
}

// Which binding (if any) runs a command — used to show shortcuts in menus.
function bindingFor(command) {
  const keys = store.get('keys')
  for (const [k, v] of Object.entries(keys.default || {})) if (v === command) return parseSeq(k).join(' ')
  return null
}
function toAccelerator(seq) {
  if (!seq || seq.includes(' ')) return undefined
  return seq.replace('Cmd', 'CommandOrControl').replace('Ctrl', 'Control').replace('Alt', 'Option').replace(/\bUp$/, 'Up')
}

let runCommand = () => {}
function onCommand(fn) { runCommand = fn }

// source: 'page' (a tab) or 'chrome' (the browser UI)
function handle(win, tab, event, input, source) {
  if (input.type !== 'keyDown') return
  if (win.recording && source === 'page') return // settings page is recording a shortcut
  const k = keyName(input)
  if (!k) return
  const keys = store.get('keys')
  const vim = !!keys.vim
  const st = win.keyState || (win.keyState = { buf: [], count: '', timer: null })

  if (source === 'page' && vim && win.mode === 'hint') return // the page draws and reads hints
  if (vim && win.mode === 'passthrough' && source === 'page') {
    if (k === 'Shift+Escape' || k === 'Escape') { event.preventDefault(); win.setMode('normal') }
    return
  }

  const maps = []
  let normal = false
  if (source === 'page' && vim) {
    if (win.mode === 'normal' && !(tab && tab.editable)) { maps.push(compile(keys.vimNormal)); normal = true }
    else maps.push(compile(keys.vimInsert))
  }
  maps.push(compile(keys.default))

  const reset = () => { st.buf = []; st.count = ''; clearTimeout(st.timer); st.timer = null }

  // counts: 5j
  if (normal && /^[0-9]$/.test(k) && !st.buf.length && (k !== '0' || st.count) && !maps[0].exact.has(k)) {
    st.count += k
    event.preventDefault()
    return
  }

  const tryFind = (buf) => {
    const seq = buf.join(' ')
    let exact = null, prefix = false
    for (const m of maps) {
      if (exact == null && m.exact.has(seq)) exact = m.exact.get(seq)
      if (m.prefix.has(seq)) prefix = true
    }
    return { exact, prefix }
  }

  let buf = [...st.buf, k]
  let r = tryFind(buf)
  if (r.exact == null && !r.prefix && st.buf.length) { buf = [k]; r = tryFind(buf) }

  const fire = (cmd) => {
    const count = parseInt(st.count, 10) || 1
    reset()
    runCommand(cmd, { win, tab, count })
  }

  if (r.exact != null && !r.prefix) { event.preventDefault(); fire(r.exact); return }
  if (r.prefix) {
    event.preventDefault()
    st.buf = buf
    clearTimeout(st.timer)
    const pending = r.exact
    st.timer = setTimeout(() => { if (pending != null) fire(pending); else reset() }, keys.sequenceTimeout || 1000)
    return
  }
  reset()
}

module.exports = { handle, keyName, normChord, parseSeq, bindingFor, toAccelerator, onCommand }
