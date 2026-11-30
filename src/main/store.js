// Settings are three layers, merged in order:
//   defaults  <  settings.json (what the settings page writes)  <  code (config.js + plugins)
// Anything config.js sets is "pinned": the settings page shows it but won't change it.
const fs = require('fs')
const { EventEmitter } = require('events')
const { DEFAULTS } = require('./defaults')
const { P } = require('./paths')

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v)
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const toPath = (p) => (Array.isArray(p) ? p : String(p).split('.'))

function merge(a, b) {
  if (!isObj(a) || !isObj(b)) return clone(b)
  const out = { ...a }
  for (const k of Object.keys(b)) out[k] = isObj(a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : clone(b[k])
  return out
}
function getPath(obj, p) {
  let o = obj
  for (const k of toPath(p)) { if (o == null) return undefined; o = o[k] }
  return o
}
function setPath(obj, p, v) {
  const parts = toPath(p)
  let o = obj
  for (const k of parts.slice(0, -1)) { if (!isObj(o[k])) o[k] = {}; o = o[k] }
  o[parts[parts.length - 1]] = v
}
function delPath(obj, p) {
  const parts = toPath(p)
  const stack = [obj]
  let o = obj
  for (const k of parts.slice(0, -1)) { if (!isObj(o[k])) return; o = o[k]; stack.push(o) }
  delete o[parts[parts.length - 1]]
  // drop empty parents
  for (let i = stack.length - 1; i > 0; i--) if (!Object.keys(stack[i]).length) delete stack[i - 1][parts[i - 1]]
}

class Store extends EventEmitter {
  constructor() {
    super()
    this.user = {}
    this.code = {}
    this.pinned = new Set()
    this.effective = clone(DEFAULTS)
    this.lastWrite = null
    this.error = null
  }
  readUser() {
    try {
      const txt = fs.existsSync(P.settings) ? fs.readFileSync(P.settings, 'utf8') : '{}'
      this.user = txt.trim() ? JSON.parse(txt) : {}
      this.error = null
    } catch (e) {
      this.error = 'settings.json: ' + e.message
    }
  }
  writeUser() {
    const txt = JSON.stringify(this.user, null, 2) + '\n'
    this.lastWrite = txt
    fs.writeFileSync(P.settings, txt)
  }
  isOwnWrite() {
    try { return fs.readFileSync(P.settings, 'utf8') === this.lastWrite } catch { return false }
  }
  recompute() {
    this.effective = merge(merge(DEFAULTS, this.user), this.code)
    this.emit('change', this.effective)
  }
  get(p) { return p ? getPath(this.effective, p) : this.effective }
  setUser(p, v) {
    if (v === undefined) delPath(this.user, p)
    else setPath(this.user, p, clone(v))
    this.writeUser()
    this.recompute()
  }
  resetUser(p) { this.setUser(p, undefined) }
  // apply many changes with one write (used by presets)
  applyUser(resets = [], sets = []) {
    for (const p of resets) delPath(this.user, toPath(p))
    for (const [p, v] of sets) setPath(this.user, toPath(p), clone(v))
    this.writeUser()
    this.recompute()
  }
  // code layer: rebuilt from scratch every time config.js/plugins reload
  beginCode() { this.code = {}; this.pinned = new Set() }
  setCode(p, v) {
    const parts = toPath(p)
    setPath(this.code, parts, clone(v))
    this.pinned.add(JSON.stringify(parts))
  }
  isPinned(p) {
    const parts = toPath(p)
    for (let i = parts.length; i > 0; i--) if (this.pinned.has(JSON.stringify(parts.slice(0, i)))) return true
    for (const k of this.pinned) if (k.startsWith(JSON.stringify(parts).slice(0, -1) + ',')) return true
    return false
  }
  snapshot() {
    return {
      effective: this.effective,
      user: this.user,
      defaults: DEFAULTS,
      pinned: [...this.pinned].map((s) => JSON.parse(s)),
      error: this.error,
    }
  }
}

module.exports = { store: new Store(), merge, getPath, setPath, isObj, clone, toPath }
