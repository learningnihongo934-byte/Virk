// Runs ~/.virk/config.js and every plugin in ~/.virk/plugins, giving each the
// same `virk` API. Everything a script registers is tagged with its owner, so a
// reload removes it cleanly before running the scripts again. ~/.virk is
// watched: save a file and the change is live.
const fs = require('fs')
const path = require('path')
const electron = require('electron')
const { P } = require('./paths')
const { store } = require('./store')
const commands = require('./commands')
const requests = require('./requests')
const bus = require('./bus')
const sites = require('./sites')

const pageInj = [] // { css, js, pattern, owner }
const uiInj = [] // { css, js, owner }
const menuItems = [] // { label, command, when, owner }
const widgetDefs = [] // { id, html, css, title, command, owner }
const listeners = [] // { event, fn, owner }
const status = new Map() // name -> { ok, error, desc, commands }

function clearOwner(owner) {
  commands.clearOwner(owner)
  requests.clearOwner(owner)
  for (const arr of [pageInj, uiInj, menuItems, widgetDefs]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i].owner === owner) arr.splice(i, 1)
  for (let i = listeners.length - 1; i >= 0; i--) if (listeners[i].owner === owner) { bus.off(listeners[i].event, listeners[i].fn); listeners.splice(i, 1) }
}

function storage(owner) {
  const f = path.join(P.data, `plugin-${owner.replace(/[^\w-]/g, '_')}.json`)
  let cache = null
  const load = () => cache || (cache = (() => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return {} } })())
  return {
    get: (k, d) => (k in load() ? load()[k] : d),
    set: (k, v) => { load()[k] = v; fs.writeFileSync(f, JSON.stringify(cache, null, 1)) },
    all: () => ({ ...load() }),
  }
}

function makeAPI(owner) {
  const W = require('./windows')
  const toast = (text) => { const w = W.focused(); if (w) w.send('toast', { text }) }
  const api = {
    version: electron.app.getVersion(),
    home: P.home,
    owner,
    electron,
    // settings (code layer — these pin the value in the settings page)
    get: (p) => store.get(p),
    set: (p, v) => store.setCode(p, v),
    settings: () => store.get(),
    // commands & keys
    command: (name, fn, desc) => commands.register(name, fn, { desc, owner }),
    run: (spec) => commands.run(spec, {}),
    commands: () => commands.list(),
    bind: (keys, command, map = 'default') => store.setCode(['keys', mapName(map), keys], command),
    unbind: (keys, map = 'default') => store.setCode(['keys', mapName(map), keys], null),
    // sites
    site: (pattern, rules) => {
      const prev = (store.code.sites && store.code.sites[pattern]) || {}
      store.setCode(['sites', pattern], { ...prev, ...rules })
    },
    // network
    request: {
      block: (match) => requests.addRule({ match, action: 'block' }, owner),
      redirect: (match, to) => requests.addRule({ match, action: 'redirect', to }, owner),
      headers: (match, { set, remove } = {}) => requests.addRule({ match, action: 'headers', set, remove }, owner),
      onBefore: (fn) => requests.addHook('before', fn, owner),
      onHeaders: (fn) => requests.addHook('headers', fn, owner),
      onResponse: (fn) => requests.addHook('response', fn, owner),
    },
    // events: tab:new tab:close tab:activate navigate load download window:new window:close mode
    on: (event, fn) => {
      const wrapped = (...a) => { try { fn(...a) } catch (e) { console.error(`[virk:${owner}]`, e); toast(`${owner}: ${e.message}`) } }
      bus.on(event, wrapped)
      listeners.push({ event, fn: wrapped, owner })
    },
    // tabs & windows
    tabs: {
      all: () => W.all().flatMap((w) => w.tabs.map((t) => t.api())),
      active: () => { const w = W.focused(); return w && w.active ? w.active.api() : null },
      open: (url, opts = {}) => { const w = W.focused() || W.create({ urls: [] }); return w.addTab(require('./resolve').resolve(url), opts).api() },
    },
    windows: {
      all: () => W.all().map((w) => w.api()),
      focused: () => { const w = W.focused(); return w && w.api() },
      open: (opts = {}) => W.create(opts).api(),
    },
    // the browser UI
    ui: {
      css: (css) => { uiInj.push({ css, owner }); pushUI() },
      js: (js) => { uiInj.push({ js: typeof js === 'function' ? `(${js})()` : js, owner }); pushUI() },
      widget: (def) => { widgetDefs.push({ ...def, owner }); pushUI() },
      send: (name, payload) => W.broadcast('plugin:' + name, payload),
      toast,
    },
    // web pages
    page: {
      css: (css, pattern) => pageInj.push({ css, pattern, owner }),
      js: (js, pattern) => pageInj.push({ js: typeof js === 'function' ? `(${js})()` : js, pattern, owner }),
    },
    menu: { add: (item) => menuItems.push({ when: 'page', ...item, owner }) },
    notify: (text) => toast(text),
    storage: () => storage(owner),
    log: (...a) => console.log(`[virk:${owner}]`, ...a),
  }
  return api
}
const mapName = (m) => ({ default: 'default', normal: 'vimNormal', vim: 'vimNormal', vimNormal: 'vimNormal', insert: 'vimInsert', vimInsert: 'vimInsert' }[m] || m)

function pushUI() {
  clearTimeout(pushUI.t)
  pushUI.t = setTimeout(() => {
    const W = require('./windows')
    for (const w of W.all()) w.pushSettings()
  }, 30)
}

function widgets() {
  return {
    items: widgetDefs.map(({ owner, ...d }) => ({ ...d, owner })),
    css: uiInj.filter((x) => x.css).map((x) => x.css).join('\n'),
    js: uiInj.filter((x) => x.js).map((x) => ({ owner: x.owner, js: x.js })),
  }
}
function pageInjectionsFor(url) {
  const css = [], js = []
  let host = ''
  try { host = new URL(url).hostname } catch {}
  for (const i of pageInj) {
    if (i.pattern && !sites.matcher(i.pattern)(host, url)) continue
    if (i.css) css.push(i.css)
    if (i.js) js.push(i.js)
  }
  return { css, js }
}
function contextItems(when) { return menuItems.filter((m) => [].concat(m.when).includes(when)) }

// ---------- loading ----------
function freshRequire(file) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(P.home + path.sep)) delete require.cache[k]
  return require(file)
}
async function runScript(owner, file) {
  const mod = freshRequire(file)
  const api = makeAPI(owner)
  let out = mod
  if (typeof mod === 'function') out = await mod(api)
  else if (mod && typeof mod.default === 'function') out = await mod.default(api)
  if (out && typeof out === 'object' && !Array.isArray(out)) {
    // a plain object export = settings
    for (const [k, v] of Object.entries(out)) if (k !== 'default' && typeof v !== 'function') store.setCode([k], merge(store.code[k], v))
  }
}
function merge(a, b) { return require('./store').merge(a || {}, b) }

function listPlugins() {
  let entries = []
  try { entries = fs.readdirSync(P.plugins, { withFileTypes: true }) } catch {}
  const out = []
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    let file = null, desc = '', name = e.name.replace(/\.js$/, '')
    if (e.isDirectory()) {
      for (const f of ['plugin.js', 'index.js']) if (fs.existsSync(path.join(P.plugins, e.name, f))) { file = path.join(P.plugins, e.name, f); break }
      try { const pj = JSON.parse(fs.readFileSync(path.join(P.plugins, e.name, 'package.json'), 'utf8')); desc = pj.description || '' } catch {}
    } else if (e.name.endsWith('.js')) file = path.join(P.plugins, e.name)
    if (!file) continue
    if (!desc) { try { const m = fs.readFileSync(file, 'utf8').match(/^\s*\/\/\s*(.+)/); if (m) desc = m[1] } catch {} }
    out.push({ name, file, desc })
  }
  return out
}

let reloading = null
async function reloadAll() {
  if (reloading) return reloading
  reloading = (async () => {
    const safe = require('./protocol').isSafe()
    for (const o of new Set([...listeners, ...pageInj, ...uiInj, ...menuItems, ...widgetDefs].map((x) => x.owner).concat(['config', ...status.keys()]))) clearOwner(o)
    status.clear()
    store.readUser()
    store.beginCode()
    if (!safe) {
      if (fs.existsSync(P.config)) {
        try { await runScript('config', P.config); status.set('config', { ok: true }) } catch (e) { status.set('config', { ok: false, error: e.stack || e.message }); console.error('[virk] config.js', e) }
      }
      const { DEFAULTS } = require('./defaults')
      const S = require('./store')
      const eff = S.merge(S.merge(DEFAULTS, store.user), store.code)
      const disabled = new Set((eff.plugins && eff.plugins.disabled) || [])
      for (const p of listPlugins()) {
        if (disabled.has(p.name)) { status.set(p.name, { ok: true, off: true, desc: p.desc }); continue }
        try { await runScript(p.name, p.file); status.set(p.name, { ok: true, desc: p.desc }) } catch (e) { status.set(p.name, { ok: false, error: e.stack || e.message, desc: p.desc }); console.error(`[virk] plugin ${p.name}`, e) }
      }
    }
    store.recompute()
    pushUI()
    const W = require('./windows')
    const errs = [...status.entries()].filter(([, s]) => !s.ok)
    if (errs.length) for (const w of W.all()) w.send('toast', { text: `${errs.map(([n]) => n === 'config' ? 'config.js' : n).join(', ')} failed to load — see Settings › Plugins`, error: true })
  })()
  try { await reloading } finally { reloading = null }
}

function pluginStatus() {
  const cmds = commands.list()
  return listPlugins().map((p) => ({ ...p, ...(status.get(p.name) || { ok: true, off: true }), commands: cmds.filter((c) => c.owner === p.name).map((c) => c.name) }))
    .concat([{ name: 'config', file: P.config, desc: 'Your config.js', ...(status.get('config') || { ok: true }), commands: cmds.filter((c) => c.owner === 'config').map((c) => c.name), isConfig: true }])
}

// ---------- watching ~/.virk ----------
function watch() {
  const W = () => require('./windows')
  let t1, t2, t3
  try {
    fs.watch(P.home, { recursive: true }, (ev, file) => {
      if (!file) return
      const f = file.split(path.sep)
      if (f[0] === 'data' || f[0] === 'extensions' || f[0] === 'logs' || /(^|\/)\.|~$|\.swp$/.test(file)) return
      if (file === 'settings.json') {
        if (store.isOwnWrite()) return
        clearTimeout(t1); t1 = setTimeout(() => { store.readUser(); store.recompute() }, 120)
      } else if (file === 'config.js' || f[0] === 'plugins') {
        clearTimeout(t2); t2 = setTimeout(() => reloadAll(), 200)
      } else if (f[0] === 'ui') {
        clearTimeout(t3); t3 = setTimeout(() => W().all().forEach((w) => w.reloadChrome()), 150)
      } else if (f[0] === 'pages') {
        setTimeout(() => W().all().forEach((w) => w.tabs.forEach((t) => /^virk:/.test(t.url) && t.wc.reload())), 150)
      }
    })
  } catch (e) { console.error('[virk] cannot watch ~/.virk', e.message) }
}

module.exports = { reloadAll, watch, widgets, pageInjectionsFor, contextItems, pluginStatus, listPlugins, makeAPI }
