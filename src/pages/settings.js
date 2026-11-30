// Virk settings page. Writes to ~/.virk/settings.json through virk.call().
// Anything config.js sets shows as "set in config.js" and can't be changed here.
const $ = (s, r = document) => r.querySelector(s)
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'html') el.innerHTML = v
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)))
  return el
}
const call = (m, ...a) => virk.call(m, ...a)
const get = (o, p) => p.reduce((x, k) => (x == null ? undefined : x[k]), o)
const P = (s) => (Array.isArray(s) ? s : s.split('.'))
let snap = null, cmds = [], current = location.hash.slice(1) || 'general'

const ENGINES = { Google: 'https://www.google.com/search?q=%s', DuckDuckGo: 'https://duckduckgo.com/?q=%s', Bing: 'https://www.bing.com/search?q=%s', Brave: 'https://search.brave.com/search?q=%s', Kagi: 'https://kagi.com/search?q=%s', Startpage: 'https://www.startpage.com/do/search?q=%s', Ecosia: 'https://www.ecosia.org/search?q=%s' }
const ITEMS = {
  nav: 'back / forward / reload', url: 'address field', tabs: 'tab strip', extensions: 'extension buttons', downloads: 'download progress',
  menu: '⋯ menu', spacer: 'flexible space', newtab: '+ button', title: 'page title', status: 'hovered link', mode: 'vim mode', zoom: 'zoom level',
  shield: 'blocked count', bookmark: 'bookmark star', reader: 'reader button', clock: 'clock', bookmarks: 'bookmarks inline in the bar',
  home: 'home button', screenshot: 'screenshot button', ai: 'AI sidebar button',
}
const SECTIONS = [
  ['presets', 'Presets'], ['-'],
  ['general', 'General'], ['search', 'Search'], ['look', 'Look'], ['newtab', 'New tab & background'], ['ai', 'AI sidebar'], ['pages', 'Pages'], ['privacy', 'Privacy'], ['keys', 'Keyboard'],
  ['-'], ['sites', 'Site rules'], ['requests', 'Request rules'], ['files', 'Interface files'], ['plugins', 'Plugins'], ['extensions', 'Extensions'],
  ['-'], ['engine', 'Engine'], ['data', 'Data & import'], ['config', 'config.js'], ['about', 'About'],
]
const SCHEMA_SECTION = { General: 'general', Search: 'search', Look: 'look', Pages: 'pages', Privacy: 'privacy', Keyboard: 'keys', Engine: 'engine' }

const pinned = (path) => snap.pinned.some((p) => { const n = Math.min(p.length, path.length); for (let i = 0; i < n; i++) if (p[i] !== path[i]) return false; return true })
const userHas = (path) => get(snap.user, path) !== undefined
const val = (path) => get(snap.effective, path)
const set = (path, v) => call('settingsSet', P(path), v)
const reset = (path) => call('settingsReset', P(path))

async function load() {
  snap = await call('settings')
  if (!cmds.length) cmds = await call('commands')
}

// ---------- nav ----------
function nav() {
  $('#navlinks').replaceChildren(...SECTIONS.map(([id, name]) => id === '-' ? h('div', { class: 'sep' }) : h('a', { href: '#' + id, class: current === id ? 'on' : '' }, name)))
}
addEventListener('hashchange', () => { current = location.hash.slice(1) || 'general'; $('#search').value = ''; render() })
$('#search').addEventListener('input', () => render())

// ---------- generic setting rows ----------
function settingRow([key, type, label, desc, options]) {
  const path = P(key)
  const isPinned = pinned(path)
  const wide = /^(code|map|items|colors|list|perms|background)/.test(type)
  const row = h('div', { class: 'set' + (wide ? ' wide' : '') + (isPinned ? ' pinned' : ''), 'data-search': (key + ' ' + label + ' ' + (desc || '')).toLowerCase() })
  const side = h('div', { class: 'side' })
  if (isPinned) side.append(h('span', { class: 'pin', title: 'config.js sets this. Change it there.' }, 'set in config.js'))
  else if (userHas(path)) side.append(h('button', { class: 'link', title: 'Back to the default', onclick: () => reset(path) }, 'Reset'))
  row.append(h('div', { class: 'lbl' }, label, desc ? h('div', { class: 'd' }, desc) : null), side, h('div', { class: 'ctl' }, control(path, type, options)))
  return row
}
function control(path, type, options) {
  const v = val(path)
  if (type === 'bool') return h('input', { type: 'checkbox', checked: !!v, onchange: (e) => set(path, e.target.checked) })
  if (type === 'select') return h('select', { onchange: (e) => set(path, e.target.value) }, ...options.map((o) => h('option', { value: o, selected: o === v }, o)))
  if (type === 'number') return h('input', { type: 'number', value: v, step: 'any', onchange: (e) => e.target.value !== '' && set(path, Number(e.target.value)) })
  if (type === 'text') return h('input', { type: 'text', value: v == null ? '' : v, spellcheck: 'false', onchange: (e) => set(path, e.target.value) })
  if (type === 'engine') {
    const name = Object.keys(ENGINES).find((k) => ENGINES[k] === v) || 'Custom'
    const txt = h('input', { type: 'text', value: v, spellcheck: 'false', onchange: (e) => set(path, e.target.value) })
    return [h('select', { onchange: (e) => e.target.value !== 'Custom' && set(path, ENGINES[e.target.value]) }, ...[...Object.keys(ENGINES), 'Custom'].map((k) => h('option', { selected: k === name }, k))), txt]
  }
  if (type.startsWith('code')) {
    const ta = h('textarea', { spellcheck: 'false', value: v || '', placeholder: type === 'code:css' ? '/* CSS */' : type === 'code:js' ? '// JavaScript' : '' })
    const save = h('button', { class: 'primary', onclick: () => set(path, ta.value) }, 'Save')
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end') }
      if (e.key === 's' && e.metaKey) { e.preventDefault(); set(path, ta.value) }
    })
    return [ta, save, h('span', { class: 'muted' }, '⌘S saves')]
  }
  if (type === 'list') {
    const ta = h('textarea', { spellcheck: 'false', value: (v || []).join('\n'), style: { minHeight: '70px' } })
    return [ta, h('button', { class: 'primary', onclick: () => set(path, ta.value.split('\n').map((s) => s.trim()).filter(Boolean)) }, 'Save')]
  }
  if (type === 'map') {
    const box = h('div', { class: 'kv' })
    for (const [k, url] of Object.entries(v || {})) {
      if (url == null) continue
      box.append(h('input', { value: k, disabled: true }), h('input', { value: url, onchange: (e) => set([...path, k], e.target.value) }), h('button', { class: 'link', onclick: () => set([...path, k], null) }, 'Remove'))
    }
    const nk = h('input', { placeholder: 'keyword' }), nu = h('input', { placeholder: 'https://…%s…' })
    box.append(nk, nu, h('button', { onclick: () => nk.value && nu.value && set([...path, nk.value.trim()], nu.value.trim()) }, 'Add'))
    return box
  }
  if (type === 'perms') {
    const box = h('div', { class: 'kv', style: { gridTemplateColumns: '160px 120px' } })
    for (const k of ['default', 'notifications', 'geolocation', 'media', 'clipboard-read', 'midi', 'idleDetection', 'display-capture', 'openExternal', 'hid', 'serial', 'usb']) {
      box.append(h('span', {}, k === 'media' ? 'camera / mic' : k), h('select', { onchange: (e) => set([...path, k], e.target.value) }, ...['ask', 'allow', 'deny'].map((o) => h('option', { selected: (v || {})[k] === o || (!(v || {})[k] && o === 'ask') }, o))))
    }
    return box
  }
  if (type === 'colors') {
    const box = h('div', { class: 'colors' })
    for (const [k, c] of Object.entries(v || {})) {
      const txt = h('input', { type: 'text', value: c, spellcheck: 'false', onchange: (e) => set([...path, k], e.target.value) })
      const pick = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(c) ? c : '#888888', oninput: (e) => { txt.value = e.target.value }, onchange: (e) => set([...path, k], e.target.value) })
      box.append(h('label', {}, h('span', {}, k), pick, txt))
    }
    return box
  }
  if (type === 'items') return itemsEditor(path, v || [])
  if (type === 'secret') {
    const inp = h('input', { type: 'password', value: v || '', placeholder: 'not set', spellcheck: 'false', autocomplete: 'off', onchange: (e) => set(path, e.target.value.trim()) })
    return [inp, h('button', { class: 'link', onclick: () => { inp.type = inp.type === 'password' ? 'text' : 'password' } }, 'Show')]
  }
  if (type === 'aimodel') {
    const M = [['@cf/google/gemma-4-26b-a4b-it', 'Gemma 4 26B — default, ~3 neurons per answer'], ['@cf/qwen/qwen3.8-27b', 'Qwen 3.8 27B — smarter, ~10× the cost'], ['@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1 24B'], ['@cf/qwen/qwen2.5-coder-32b-instruct', 'Qwen2.5 Coder 32B — code'], ['@cf/openai/gpt-oss-20b', 'gpt-oss 20B'], ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Llama 3.3 70B — big, ~150 answers a day']]
    const known = M.some(([id]) => id === v)
    return [h('select', { onchange: (e) => e.target.value !== 'custom' && set(path, e.target.value) }, ...M.map(([id, n]) => h('option', { value: id, selected: id === v }, n)), h('option', { value: 'custom', selected: !known }, 'Other…')),
      h('input', { type: 'text', value: v, spellcheck: 'false', title: 'Any Workers AI text model id', onchange: (e) => set(path, e.target.value.trim()) })]
  }
  if (type === 'localmodel') {
    const M = [['Llama-3.2-1B-Instruct-q4f16_1-MLC', 'Llama 3.2 1B · ~0.9 GB'], ['Qwen3.5-2B-q4f16_1-MLC', 'Qwen 3.5 2B · ~2.2 GB'], ['Llama-3.2-3B-Instruct-q4f16_1-MLC', 'Llama 3.2 3B · ~2.3 GB (default)'], ['Phi-4-mini-instruct-q4f16_1-MLC', 'Phi-4 mini · ~3.4 GB'], ['Qwen3.5-4B-q4f16_1-MLC', 'Qwen 3.5 4B · ~3.9 GB'], ['Llama-3.1-8B-Instruct-q4f16_1-MLC', 'Llama 3.1 8B · ~5 GB'], ['Qwen3-8B-q4f16_1-MLC', 'Qwen3 8B · ~5.7 GB']]
    return h('select', { onchange: (e) => set(path, e.target.value) }, ...M.map(([id, n]) => h('option', { value: id, selected: id === v }, n)))
  }
  if (type === 'background') {
    const nt = val(['newtab']) || {}
    const mode = h('select', { onchange: (e) => set(path, e.target.value) }, ...['none', 'color', 'gradient', 'image'].map((o) => h('option', { selected: o === v }, o)))
    const out = [mode]
    if (v === 'color') {
      out.push(h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(nt.color) ? nt.color : '#2c2c2e', onchange: (e) => set(['newtab', 'color'], e.target.value) }),
        h('input', { type: 'text', value: nt.color, spellcheck: 'false', onchange: (e) => set(['newtab', 'color'], e.target.value) }))
    } else if (v === 'gradient') {
      const GR = { Dawn: 'linear-gradient(160deg, #fbe3d6 0%, #f3c6c6 50%, #d9c5e8 100%)', Sea: 'linear-gradient(170deg, #cfe7ee 0%, #9cc6d6 100%)', Sage: 'linear-gradient(180deg, #dfe6da 0%, #c4cfbd 100%)', Dusk: 'linear-gradient(165deg, #3a3550 0%, #1f1d2b 100%)', Slate: 'linear-gradient(170deg, #3b4252 0%, #2e3440 100%)', Sand: 'linear-gradient(160deg, #f1e7d4 0%, #e0cfb1 100%)', Ember: 'linear-gradient(160deg, #3b2c22 0%, #6a3a24 100%)', Mist: 'linear-gradient(160deg, #f1f1f4 0%, #dcdce3 100%)' }
      out.push(h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', width: '100%' } }, ...Object.entries(GR).map(([n, g]) => h('button', { title: n, style: { width: '46px', height: '30px', background: g, border: nt.gradient === g ? '2px solid var(--accent)' : '1px solid var(--border)' }, onclick: () => set(['newtab', 'gradient'], g) }))),
        h('input', { type: 'text', value: nt.gradient, spellcheck: 'false', style: { width: '100%' }, onchange: (e) => set(['newtab', 'gradient'], e.target.value) }))
    } else if (v === 'image') {
      out.push(h('button', { class: 'primary', onclick: () => call('pickBackground', 'newtab') }, 'Choose picture…'),
        h('input', { type: 'text', value: nt.image, placeholder: 'or paste an image URL', spellcheck: 'false', onchange: (e) => set(['newtab', 'image'], e.target.value) }))
      if (nt.image) out.push(h('div', { style: { width: '100%', height: '90px', borderRadius: '8px', border: '1px solid var(--border)', background: `center / cover url("${nt.image}")` } }))
    }
    out.push(h('button', { class: 'link', onclick: () => call('pickBackground', 'bar') }, 'Use a picture for the bar too…'))
    return out
  }
  return h('span', { class: 'muted' }, JSON.stringify(v))
}

function itemsEditor(path, list) {
  const all = [...list, ...Object.keys(ITEMS).filter((k) => !list.includes(k))]
  const box = h('div', { class: 'items' })
  let drag = null
  const save = () => set(path, [...box.children].filter((c) => c.querySelector('input').checked).map((c) => c.dataset.name))
  for (const name of all) {
    const it = h('div', { class: 'it' + (list.includes(name) ? '' : ' off'), draggable: 'true', 'data-name': name },
      h('input', { type: 'checkbox', checked: list.includes(name), onchange: save }), h('span', { class: 'n' }, name), h('span', { class: 'd' }, ITEMS[name] || 'plugin / custom'))
    it.addEventListener('dragstart', () => { drag = it })
    it.addEventListener('dragover', (e) => { e.preventDefault(); it.classList.add('over') })
    it.addEventListener('dragleave', () => it.classList.remove('over'))
    it.addEventListener('drop', (e) => { e.preventDefault(); it.classList.remove('over'); if (drag && drag !== it) { box.insertBefore(drag, it); save() } })
    box.append(it)
  }
  return box
}

function schemaSection(name) {
  const group = snap.schema.find(([g]) => g === name)
  return h('div', { class: 'panel rows' }, ...(group ? group[1] : []).map(settingRow))
}

// ---------- sections ----------
const R = {}
R.general = () => [h('h1', {}, 'General'), schemaSection('General')]
R.search = () => [h('h1', {}, 'Search'), h('p', { class: 'lead' }, 'Anything you type that isn\'t an address goes to the search engine. Keywords pick a different one.'), schemaSection('Search')]
R.look = () => [h('h1', {}, 'Look'), h('p', { class: 'lead' }, 'For deeper changes, edit the interface files themselves under ', h('a', { href: '#files' }, 'Interface files'), '.'), schemaSection('Look')]
R.newtab = () => [h('h1', {}, 'New tab & background'), h('p', { class: 'lead' }, 'Open a new tab (⌘T) to see changes live. The bar\'s own background is under ', h('a', { href: '#look' }, 'Look'), '. For a completely different page, edit newtab.html in ', h('a', { href: '#files' }, 'Interface files'), '.'), schemaSection('New tab')]
R.ai = () => {
  const st = h('span', { class: 'muted' })
  const test = async () => {
    const a = val(['ai'])
    st.textContent = 'Checking…'
    try {
      const r = await fetch(a.url.replace(/\/+$/, '') + '/ping', { headers: { authorization: 'Bearer ' + a.key } })
      st.textContent = r.ok ? 'Connected ✓' : r.status === 401 ? 'Key rejected' : 'Error ' + r.status
    } catch (e) { st.textContent = 'Cannot reach the Worker' }
  }
  return [h('h1', {}, 'AI sidebar'),
    h('p', { class: 'lead' }, 'Open it with the ✦ button, by typing ', h('code', {}, '? question'), ' in the address bar, or from the right-click menu. The cloud model runs on your free Cloudflare Worker (10,000 neurons a day). When that\'s unavailable, a model on this Mac takes over.'),
    h('div', { class: 'toolbar' }, h('button', { onclick: test }, 'Test cloud connection'), st, h('span', { class: 'grow', style: { flex: 1 } }), h('button', { class: 'danger', onclick: () => confirm('Delete every saved AI chat?') && call('aiHistoryClearAll') }, 'Clear all chats…')),
    schemaSection('AI')]
}
R.presets = async () => {
  const p = await call('presets')
  const swatch = (c) => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches
    const pal = { ...(dark ? snap.defaults.ui.colors.dark : snap.defaults.ui.colors.light), ...((dark ? c.dark : c.light) || {}) }
    const nt = c.newtab || {}
    const page = nt.background === 'gradient' ? nt.gradient : nt.background === 'color' ? nt.color : dark ? '#1c1c1e' : '#fff'
    return h('div', { style: { height: '64px', borderRadius: '7px', overflow: 'hidden', border: '1px solid var(--border)', display: 'grid', gridTemplateRows: '16px 1fr' } },
      h('div', { style: { background: pal.bar, display: 'flex', alignItems: 'center', gap: '4px', padding: '0 6px' } },
        h('i', { style: { width: '26px', height: '7px', borderRadius: '4px', background: pal.tabActive } }), h('i', { style: { width: '40px', height: '7px', borderRadius: '4px', background: pal.field } }), h('i', { style: { width: '7px', height: '7px', borderRadius: '50%', background: pal.accent === 'system' ? '#0a84ff' : pal.accent, marginLeft: 'auto' } })),
      h('div', { style: { background: page } }))
  }
  const card = (kind, x) => h('div', { class: 'panel', style: { padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' } },
    kind === 'look' ? swatch(x.colors) : null,
    h('div', {}, h('b', {}, x.name), x.user ? h('span', { class: 'tag', style: { marginLeft: '6px' } }, 'yours') : null),
    h('div', { class: 'muted', style: { flex: '1', fontSize: '12px' } }, x.desc),
    h('div', { style: { display: 'flex', gap: '6px' } }, h('button', { class: 'primary', onclick: () => call('presetApply', kind, x.id) }, 'Apply'),
      x.user ? h('button', { class: 'link', style: { color: 'var(--danger)' }, onclick: () => confirm(`Delete preset “${x.name}”?`) && call('presetRemove', x.id).then(render) }, 'Delete') : null))
  const grid = (kind, list) => h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '10px' } }, ...list.map((x) => card(kind, x)))
  const saveBtn = (kind) => h('button', { onclick: async () => { const n = prompt(kind === 'look' ? 'Name this look' : 'Name these settings'); if (n) { await call('presetSave', kind, n); render() } } }, kind === 'look' ? 'Save current look as preset…' : 'Save current settings as preset…')
  return [h('h1', {}, 'Presets'),
    h('p', { class: 'lead' }, 'One click sets many things at once. Looks change colours, fonts, layout and the new tab background; settings presets change behaviour. Apply one, then tweak anything. Your own presets are JSON files in ~/.virk/presets.'),
    h('div', { class: 'toolbar' }, h('h2', { style: { margin: 0, flex: 1 } }, 'Looks'), saveBtn('look')), grid('look', p.look),
    h('div', { class: 'toolbar', style: { marginTop: '28px' } }, h('h2', { style: { margin: 0, flex: 1 } }, 'Settings'), saveBtn('settings')), grid('settings', p.settings)]
}
R.pages = () => [h('h1', {}, 'Pages'), h('p', { class: 'lead' }, 'Applies to every website. Per-site versions live in ', h('a', { href: '#sites' }, 'Site rules'), '.'), schemaSection('Pages')]
R.privacy = () => [h('h1', {}, 'Privacy'), schemaSection('Privacy')]
R.engine = () => [h('h1', {}, 'Engine'), h('p', { class: 'lead' }, 'Chromium-level switches. Most need a restart. ', h('button', { onclick: () => call('restart') }, 'Restart Virk')), schemaSection('Engine')]

// keyboard
let recording = null
R.keys = () => {
  const out = [h('h1', {}, 'Keyboard'), schemaSection('Keyboard')]
  const maps = [['default', 'Everywhere', 'Shortcuts that work in pages and in the browser UI.'], ['vimNormal', 'Vim normal mode', 'Single keys and sequences like gg. Only active when vim mode is on and no text field is focused.'], ['vimInsert', 'Vim insert mode', 'While typing in a page with vim mode on.']]
  for (const [m, title, desc] of maps) out.push(h('h2', {}, title), h('p', { class: 'muted' }, desc), keymapTable(m))
  out.push(h('h2', {}, 'All commands'), h('p', { class: 'muted' }, 'Bind any of these. Add an argument after a space (', h('code', {}, 'tab.select 3'), ', ', h('code', {}, 'open https://example.com'), '), or chain several with ', h('code', {}, ';'), '. Plugins and config.js add more.'), commandTable())
  return out
}
function keymapTable(map) {
  const path = ['keys', map]
  const eff = val(path) || {}, def = (snap.defaults.keys || {})[map] || {}
  const tbody = h('tbody')
  const show = (c) => (Array.isArray(c) ? c.join('; ') : typeof c === 'string' ? c : '(function in config.js)')
  const parse = (s) => { const parts = s.split(';').map((x) => x.trim()).filter(Boolean); return parts.length > 1 ? parts : parts[0] || null }
  const entries = Object.entries(eff).filter(([, c]) => c != null)
  for (const [k, c] of entries) {
    const p = [...path, k]
    const isPin = pinned(p)
    const changed = def[k] !== c
    const keyIn = h('input', { value: k, spellcheck: 'false', disabled: isPin })
    const cmdIn = h('input', { value: show(c), spellcheck: 'false', list: 'cmdlist', disabled: isPin || typeof c === 'function' })
    const rec = h('button', { title: 'Press the new keys', disabled: isPin, onclick: () => record(keyIn, async (nk) => { if (nk && nk !== k) { await removeKey(map, k); await set([...path, nk], c) } }) }, 'Record')
    keyIn.addEventListener('change', async () => { const nk = keyIn.value.trim(); if (nk && nk !== k) { await removeKey(map, k); await set([...path, nk], c) } })
    cmdIn.addEventListener('change', () => set(p, parse(cmdIn.value)))
    tbody.append(h('tr', { class: changed ? 'changed' : '' }, h('td', { class: 'k' }, keyIn), h('td', {}, cmdIn), h('td', { class: 'a' }, rec, isPin ? h('span', { class: 'pin' }, 'config.js') : h('button', { class: 'link', onclick: () => removeKey(map, k) }, 'Remove'), !isPin && userHas(p) && def[k] ? h('button', { class: 'link', onclick: () => reset(p) }, 'Reset') : null)))
  }
  const nk = h('input', { placeholder: map === 'default' ? 'Cmd+Shift+Y' : 'gx', spellcheck: 'false' })
  const nc = h('input', { placeholder: 'command', list: 'cmdlist', spellcheck: 'false' })
  tbody.append(h('tr', {}, h('td', { class: 'k' }, nk), h('td', {}, nc), h('td', { class: 'a' },
    h('button', { onclick: () => record(nk) }, 'Record'),
    h('button', { class: 'primary', onclick: () => nk.value.trim() && nc.value.trim() && set([...path, nk.value.trim()], parse(nc.value)) }, 'Add'))))
  const removed = Object.keys(def).filter((k) => eff[k] == null)
  return h('div', {}, h('div', { class: 'panel' }, h('table', { class: 'keys' }, h('thead', {}, h('tr', {}, h('th', {}, 'Keys'), h('th', {}, 'Command'), h('th', {}))), tbody)),
    removed.length ? h('p', { class: 'muted' }, 'Unbound defaults: ', ...removed.map((k) => h('button', { class: 'link', title: 'Restore', onclick: () => reset([...path, k]) }, k + ' ↺'))) : null)
}
async function removeKey(map, k) {
  const def = (snap.defaults.keys || {})[map] || {}
  if (def[k] != null) await set(['keys', map, k], null)
  else await reset(['keys', map, k])
}
function record(input, done) {
  if (recording) recording.stop()
  const before = input.value
  input.value = 'press keys…'
  input.classList.add('rec')
  call('recordKeys', true)
  const seq = []
  let t = null
  const finish = () => {
    removeEventListener('keydown', onKey, true)
    input.classList.remove('rec')
    call('recordKeys', false)
    recording = null
    if (!seq.length) { input.value = before; return }
    const multiChord = seq.some((s) => s.includes('+') && s.length > 1)
    input.value = multiChord || seq.some((s) => s.length > 1) ? seq.join(' ') : seq.join('')
    if (done) done(input.value)
  }
  const onKey = (e) => {
    e.preventDefault(); e.stopPropagation()
    if (['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) return
    const mods = [e.metaKey && 'Cmd', e.ctrlKey && 'Ctrl', e.altKey && 'Alt'].filter(Boolean)
    const named = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }
    let key = named[e.key] || e.key
    if (mods.length) {
      const c = e.code
      key = c.startsWith('Key') ? c.slice(3) : c.startsWith('Digit') ? c.slice(5) : ({ BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`' }[c] || key)
      if (e.shiftKey) mods.push('Shift')
      seq.push([...mods, key].join('+'))
    } else if (key.length > 1) seq.push((e.shiftKey ? 'Shift+' : '') + key)
    else seq.push(key)
    input.value = seq.join(' ') + ' …'
    clearTimeout(t)
    t = setTimeout(finish, 900)
  }
  addEventListener('keydown', onKey, true)
  recording = { stop: finish }
}
function commandTable() {
  const q = h('input', { type: 'search', placeholder: 'Filter commands', style: { width: '100%', marginBottom: '8px' } })
  const tbody = h('tbody')
  const draw = () => {
    const f = q.value.toLowerCase()
    tbody.replaceChildren(...cmds.filter((c) => !f || c.name.includes(f) || (c.desc || '').toLowerCase().includes(f)).map((c) =>
      h('tr', {}, h('td', {}, h('code', {}, c.name)), h('td', {}, c.desc, c.owner !== 'core' ? h('span', { class: 'tag', style: { marginLeft: '6px' } }, c.owner) : ''), h('td', { class: 'a' }, c.keys ? h('kbd', {}, c.keys) : '', h('button', { class: 'link', onclick: () => virk.run(c.name) }, 'Run')))))
  }
  q.oninput = draw
  draw()
  return h('div', {}, q, h('div', { class: 'panel' }, h('table', { class: 'keys' }, tbody)))
}

// site rules
R.sites = () => {
  const sites = val(['sites']) || {}
  const out = [h('h1', {}, 'Site rules'), h('p', { class: 'lead' }, h('code', {}, 'example.com'), ' covers its subdomains too. ', h('code', {}, '=example.com'), ' is exact. A pattern with ', h('code', {}, '/'), ' matches whole URLs (', h('code', {}, '*://*/*.pdf'), ').')]
  const np = h('input', { placeholder: 'youtube.com', spellcheck: 'false' })
  out.push(h('div', { class: 'toolbar' }, np, h('button', { class: 'primary', onclick: () => np.value.trim() && set(['sites', np.value.trim()], { ...(sites[np.value.trim()] || {}) }).then(() => { openSite = np.value.trim() }) }, 'Add site')))
  for (const pattern of Object.keys(sites).sort()) out.push(siteBox(pattern, sites[pattern] || {}))
  if (!Object.keys(sites).length) out.push(h('div', { class: 'empty' }, 'No site rules yet. ⌘⌥D toggles dark mode per site; the ⋯ menu › This Site has more.'))
  return out
}
let openSite = null
function siteBox(pattern, r) {
  const base = ['sites', pattern]
  const isPin = pinned(base)
  const tri = (field, labels = ['default', 'on', 'off']) => h('select', { disabled: isPin, onchange: (e) => { const v = e.target.value; v === 'default' ? reset([...base, field]) : set([...base, field], field === 'dark' ? v : v === 'on') } },
    ...labels.map((l) => h('option', { selected: field === 'dark' ? (r.dark || 'default') === l || (l === 'default' && !r.dark) : r[field] === undefined ? l === 'default' : (r[field] ? 'on' : 'off') === l }, l)))
  const txt = (field, ph) => h('input', { value: r[field] == null ? '' : r[field], placeholder: ph || '', spellcheck: 'false', disabled: isPin, onchange: (e) => e.target.value === '' ? reset([...base, field]) : set([...base, field], field === 'zoom' ? Number(e.target.value) : e.target.value) })
  const code = (field, ph) => { const ta = h('textarea', { spellcheck: 'false', value: r[field] || '', placeholder: ph, disabled: isPin }); ta.addEventListener('change', () => ta.value.trim() ? set([...base, field], ta.value) : reset([...base, field])); return ta }
  const perms = h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, ...['media', 'geolocation', 'notifications', 'clipboard-read'].map((p) => h('label', {}, (p === 'media' ? 'camera/mic' : p) + ' ',
    h('select', { disabled: isPin, onchange: (e) => e.target.value === 'default' ? reset([...base, 'permissions', p]) : set([...base, 'permissions', p], e.target.value) }, ...['default', 'ask', 'allow', 'deny'].map((o) => h('option', { selected: ((r.permissions || {})[p] || 'default') === o }, o))))))
  const summary = Object.keys(r).join(', ')
  return h('details', { class: 'panel site', open: openSite === pattern },
    h('summary', {}, pattern, h('span', { class: 'muted', style: { fontFamily: 'var(--font)', flex: '1' } }, summary ? '— ' + summary : ''), isPin ? h('span', { class: 'pin' }, 'set in config.js') : h('button', { class: 'link', onclick: (e) => { e.preventDefault(); reset(base) } }, 'Delete')),
    h('div', { class: 'grid2' },
      h('span', {}, 'Dark mode'), tri('dark'), h('span', {}, 'Ad blocking'), tri('adblock'), h('span', {}, 'JavaScript'), tri('javascript'),
      h('span', {}, 'Cookies'), h('select', { disabled: isPin, onchange: (e) => e.target.value === 'allow' ? reset([...base, 'cookies']) : set([...base, 'cookies'], 'block') }, h('option', { selected: r.cookies !== 'block' }, 'allow'), h('option', { selected: r.cookies === 'block' }, 'block')),
      h('span', {}, 'Zoom'), txt('zoom', '1.25'), h('span', {}, 'Redirect host to'), txt('redirect', 'old.reddit.com'), h('span', {}, 'User agent'), txt('userAgent', 'default'),
      h('span', {}, 'Permissions'), perms, h('span', {}, 'CSS'), code('css', '/* restyle this site */'), h('span', {}, 'JavaScript'), code('js', '// runs on every page load here')))
}

// request rules
R.requests = () => {
  const rules = (val(['requests', 'rules']) || []).map((r) => ({ ...r }))
  const save = () => set(['requests', 'rules'], rules)
  const tbody = h('tbody')
  rules.forEach((r, i) => {
    const extra = r.action === 'redirect' ? h('input', { value: r.to || '', placeholder: 'https://… ($1 for regex groups)', onchange: (e) => { r.to = e.target.value; save() } })
      : r.action === 'headers' ? h('input', { value: Object.entries(r.set || {}).map(([k, v]) => `${k}: ${v}`).join('; ') + (r.remove && r.remove.length ? '; -' + r.remove.join('; -') : ''), placeholder: 'X-Foo: bar; -Referer', onchange: (e) => {
        r.set = {}; r.remove = []
        for (const part of e.target.value.split(';').map((s) => s.trim()).filter(Boolean)) { if (part.startsWith('-')) r.remove.push(part.slice(1).trim()); else { const j = part.indexOf(':'); if (j > 0) r.set[part.slice(0, j).trim()] = part.slice(j + 1).trim() } }
        save() } }) : h('span', { class: 'muted' }, '—')
    tbody.append(h('tr', {},
      h('td', { class: 'a' }, h('input', { type: 'checkbox', checked: r.on !== false, onchange: (e) => { r.on = e.target.checked; save() } })),
      h('td', {}, h('input', { value: r.match, spellcheck: 'false', onchange: (e) => { r.match = e.target.value; save() } })),
      h('td', { class: 'a' }, h('select', { onchange: (e) => { r.action = e.target.value; save() } }, ...['block', 'redirect', 'headers'].map((a) => h('option', { selected: r.action === a }, a)))),
      h('td', {}, extra),
      h('td', { class: 'a' }, h('button', { class: 'link', onclick: () => { rules.splice(i, 1); save() } }, 'Delete'))))
  })
  const m = h('input', { placeholder: '*://*.example.com/ads/*  or  /regex/i', spellcheck: 'false' })
  const a = h('select', {}, h('option', {}, 'block'), h('option', {}, 'redirect'), h('option', {}, 'headers'))
  tbody.append(h('tr', {}, h('td', {}), h('td', {}, m), h('td', { class: 'a' }, a), h('td', {}), h('td', { class: 'a' }, h('button', { class: 'primary', onclick: () => { if (m.value.trim()) { rules.push({ match: m.value.trim(), action: a.value, on: true }); save() } } }, 'Add'))))
  return [h('h1', {}, 'Request rules'),
    h('p', { class: 'lead' }, 'Block, redirect or rewrite any network request. Globs use ', h('code', {}, '*'), '; wrap a regex in slashes. Plugins can hook requests in code with ', h('code', {}, 'virk.request.onBefore(fn)'), '. Ad-block filters (uBlock syntax) go in ', h('a', { href: '#privacy' }, 'Privacy'), '.'),
    h('div', { class: 'panel' }, h('table', { class: 'keys' }, h('thead', {}, h('tr', {}, h('th', {}, 'On'), h('th', {}, 'Match'), h('th', {}, 'Action'), h('th', {}, 'Target / headers'), h('th', {}))), tbody))]
}

// interface files
let editing = null
R.files = async () => {
  if (editing) return fileEditor(editing)
  const b = await call('bundledList')
  const row = async (rel, title, desc, bundledRel) => {
    const exists = await call('fileExists', rel)
    return h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', {}, h('code', {}, '~/.virk/' + rel), ' ', exists ? h('span', { class: 'tag ok' }, 'yours') : h('span', { class: 'tag' }, bundledRel ? 'default' : 'empty')), h('div', { class: 'muted' }, desc)),
      h('button', { onclick: () => { editing = { rel, title, bundledRel }; render() } }, exists ? 'Edit' : bundledRel ? 'Customise' : 'Create'),
      exists ? h('button', { class: 'link', title: 'Open in your editor', onclick: () => call('fileOpen', rel) }, 'Open') : null,
      exists && bundledRel ? h('button', { class: 'link', style: { color: 'var(--danger)' }, title: 'Rename to .bak and go back to the default', onclick: async () => { await call('fileDelete', rel); render() } }, 'Reset') : null)
  }
  const ui = h('div', { class: 'panel rows files' },
    await row('ui/custom.css', 'custom.css', 'Added after the default styles. The easiest way to restyle the bar, tabs and popups.'),
    await row('ui/custom.js', 'custom.js', 'Runs after the default UI. Use Virk.register() to add bar items, Virk.on() to react to events.'),
    ...(await Promise.all(b.ui.map((f) => row('ui/' + f, f, { 'index.html': 'The whole browser UI. Keep an element with id="viewport" where pages go.', 'base.css': 'Default styles.', 'base.js': 'Default behaviour: bar items, tabs, address field, command bar, find.' }[f] || '', 'ui/' + f)))))
  const pages = h('div', { class: 'panel rows files' }, ...(await Promise.all(b.pages.map((f) => row('pages/' + f, f, f === 'newtab.html' ? 'Your new tab page.' : 'Built-in page.', 'pages/' + f)))))
  return [h('h1', {}, 'Interface files'),
    h('p', { class: 'lead' }, 'The browser UI and every built-in page are plain HTML, CSS and JS. A file in ~/.virk replaces the default; saving reloads it live. If you break the UI, use View › Safe Mode. ', h('button', { onclick: () => call('eject', 'ui').then(render) }, 'Copy the whole default UI to ~/.virk/ui'), ' ', h('button', { class: 'link', onclick: () => virk.run('devtools.ui') }, 'Inspect browser UI')),
    h('h2', {}, 'Browser UI'), ui, h('h2', {}, 'Pages'), pages]
}
async function fileEditor({ rel, title, bundledRel }) {
  let text = await call('fileRead', rel)
  const fromDefault = text == null && bundledRel
  if (text == null) text = bundledRel ? (await call('bundled', bundledRel)) || '' : ''
  const ta = h('textarea', { class: 'editor', spellcheck: 'false', value: text })
  const status = h('span', { class: 'muted' }, fromDefault ? 'Showing the default. Saving creates your copy.' : '')
  const save = async () => { await call('fileWrite', rel, ta.value); status.textContent = 'Saved ' + new Date().toLocaleTimeString() }
  ta.addEventListener('keydown', (e) => {
    if (e.key === 's' && e.metaKey) { e.preventDefault(); save() }
    if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end') }
  })
  return [h('div', { class: 'toolbar' }, h('button', { onclick: () => { editing = null; render() } }, '‹ Back'), h('h1', { style: { margin: 0, flex: 1 } }, title || rel), status,
    h('button', { class: 'link', onclick: () => call('fileExists', rel).then((x) => x ? call('fileReveal', rel) : null) }, 'Show in Finder'), h('button', { class: 'primary', onclick: save }, 'Save  ⌘S')), ta]
}

// plugins
R.plugins = async () => {
  const list = await call('plugins')
  const rows = list.map((p) => {
    const rel = p.file.includes('/.virk/') ? p.file.split('/.virk/')[1] : null
    return h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      p.isConfig ? h('span', { style: { width: '14px' } }) : h('input', { type: 'checkbox', checked: !p.off, onchange: (e) => call('pluginToggle', p.name, e.target.checked).then(render) }),
      h('div', { class: 'grow' }, h('div', {}, h('b', {}, p.isConfig ? 'config.js' : p.name), ' ', p.ok ? (p.off ? h('span', { class: 'tag' }, 'off') : h('span', { class: 'tag ok' }, 'running')) : h('span', { class: 'tag', style: { color: 'var(--danger)' } }, 'error')),
        h('div', { class: 'muted' }, p.desc || ''), p.commands && p.commands.length ? h('div', { class: 'muted' }, 'Commands: ', ...p.commands.map((c) => h('code', { style: { marginRight: '6px' } }, c))) : null,
        p.error ? h('pre', { class: 'err' }, p.error) : null),
      rel ? h('button', { onclick: () => { editing = { rel, title: p.isConfig ? 'config.js' : p.name }; location.hash = '#files' } }, 'Edit') : null)
  })
  return [h('h1', {}, 'Plugins'),
    h('p', { class: 'lead' }, 'A plugin is a folder in ~/.virk/plugins with a plugin.js that gets the same ', h('code', {}, 'virk'), ' API as config.js. Saving a file reloads it.'),
    h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: async () => { const n = prompt('Plugin name', 'my-plugin'); if (n) { const name = await call('pluginNew', n); await call('pluginsReload'); editing = { rel: `plugins/${name}/plugin.js`, title: name }; location.hash = '#files' } } }, 'New plugin'),
      h('button', { onclick: () => call('pluginsReload').then(render) }, 'Reload all'), h('button', { class: 'link', onclick: () => call('fileReveal', 'plugins/.') }, 'Show folder')),
    h('div', { class: 'panel rows' }, ...rows)]
}

// extensions
R.extensions = async () => {
  const e = await call('extensions')
  const rows = e.list.map((x) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', {}, x.name), ' ', h('span', { class: 'muted' }, x.version), ' ', h('span', { class: 'tag' }, x.source), h('div', { class: 'muted ellip' }, x.description)),
    h('button', { class: 'link', style: { color: 'var(--danger)' }, onclick: () => confirm(`Remove ${x.name}?`) && call('extensionRemove', x.id).then(render) }, 'Remove')))
  return [h('h1', {}, 'Extensions'),
    h('p', { class: 'lead' }, 'Chrome extensions work on a best-effort basis: content scripts, popups, storage and most tab APIs are supported; some newer APIs are not. Ad blocking is built in (Privacy), so you don\'t need uBlock.'),
    !e.enabled ? h('p', { class: 'err' }, 'Extensions are off. Turn them on in Engine and restart.') : null,
    h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => virk.run('open.webStore') }, 'Open Chrome Web Store'), h('button', { onclick: () => call('extensionLoad').then((n) => n && render()) }, 'Load unpacked…')),
    rows.length ? h('div', { class: 'panel rows' }, ...rows) : h('div', { class: 'empty' }, 'No extensions installed.')]
}

// data
R.data = async () => {
  const srcs = await call('importSources')
  const box = h('div', { class: 'panel rows' }, ...srcs.map((s) => {
    const b = h('input', { type: 'checkbox', checked: s.bookmarks, disabled: !s.bookmarks }), hi = h('input', { type: 'checkbox', checked: s.history, disabled: !s.history })
    const st = h('span', { class: 'muted' })
    return h('div', { class: 'row' }, h('div', { class: 'grow' }, h('b', {}, s.browser), ' — ', s.profile), h('label', {}, b, ' bookmarks'), h('label', {}, hi, ' history'), st,
      h('button', { onclick: async (e) => { e.target.disabled = true; st.textContent = 'Importing…'; try { const r = await call('importRun', s.id, { bookmarks: b.checked, history: hi.checked }); st.textContent = `${r.bookmarks} bookmarks, ${r.history} pages` } catch (err) { st.textContent = err.message } e.target.disabled = false } }, 'Import'))
  }))
  const what = { history: h('input', { type: 'checkbox' }), cookies: h('input', { type: 'checkbox' }), storage: h('input', { type: 'checkbox' }), cache: h('input', { type: 'checkbox', checked: true }) }
  const app = await call('app')
  return [h('h1', {}, 'Data & import'),
    h('h2', {}, 'Import from another browser'), h('p', { class: 'muted' }, 'Copies bookmarks and history. Passwords are never read; use your password manager.'), srcs.length ? box : h('div', { class: 'empty' }, 'No Chromium-based browsers found.'),
    h('h2', {}, 'Default browser'), h('p', {}, app.isDefault ? 'Virk is your default browser.' : h('button', { onclick: () => virk.run('app.setDefault') }, 'Make Virk the default browser')),
    h('h2', {}, 'Clear browsing data'), h('div', { class: 'panel row', style: { gap: '18px' } }, ...Object.entries(what).map(([k, el]) => h('label', {}, el, ' ' + k)), h('span', { class: 'grow' }),
      h('button', { class: 'danger', onclick: async (e) => { const sel = Object.fromEntries(Object.entries(what).map(([k, el]) => [k, el.checked])); if (!Object.values(sel).some(Boolean)) return; if (!confirm('Clear ' + Object.keys(sel).filter((k) => sel[k]).join(', ') + '? This cannot be undone.')) return; await call('clearData', sel); e.target.textContent = 'Cleared' } }, 'Clear…')),
    h('h2', {}, 'Your files'), h('p', { class: 'muted' }, 'Everything is plain files in ', h('code', {}, app.home), ': settings.json, config.js, ui/, pages/, plugins/, extensions/, data/ (bookmarks.json, history.jsonl, session.json).'),
    h('p', {}, h('button', { onclick: () => virk.run('open.configFolder') }, 'Show in Finder'), ' ', h('button', { class: 'danger', onclick: () => confirm('Reset every setting made on this page? config.js is not touched.') && call('settingsResetAll') }, 'Reset all settings…'))]
}

// config.js
R.config = async () => {
  const p = (await call('plugins')).find((x) => x.isConfig)
  return [h('h1', {}, 'config.js'),
    h('p', { class: 'lead' }, h('code', {}, '~/.virk/config.js'), ' runs at startup and every time you save it. Whatever it sets wins over this page.'),
    p && !p.ok ? h('pre', { class: 'err' }, p.error) : null,
    h('div', { class: 'toolbar' }, h('button', { class: 'primary', onclick: () => { editing = { rel: 'config.js', title: 'config.js' }; location.hash = '#files' } }, 'Edit here'), h('button', { onclick: () => virk.run('config.edit') }, 'Open in your editor'), h('button', { onclick: () => virk.run('config.reload') }, 'Reload')),
    h('h2', {}, 'Cheat sheet'),
    h('div', { class: 'panel cheat' }, `module.exports = (virk) => {
  virk.set('ui.layout', 'left')                    // any setting, by path
  virk.bind('Cmd+Shift+Y', 'open https://youtube.com')
  virk.bind('gh', ['tab.new', 'open github.com'], 'normal')   // vim map, macro
  virk.command('tab.closeDupes', ({ win }) => { /* … */ }, 'Close duplicate tabs')
  virk.site('reddit.com', { redirect: 'old.reddit.com', dark: 'on' })
  virk.site('*.youtube.com', { css: '#comments { display: none }' })
  virk.request.block('*://*.doubleclick.net/*')
  virk.request.onBefore((d) => d.url.includes('tracker') ? { cancel: true } : null)
  virk.on('navigate', (tab, url) => virk.log(url))
  virk.page.css('body { font-family: Inter }', 'news.ycombinator.com')
  virk.ui.css('#bar { background: #d8d4c8 }')       // style the browser UI
  virk.ui.widget({ id: 'gh', html: 'GH', title: 'GitHub', command: 'tab.open github.com' })
  virk.menu.add({ label: 'Archive this page', when: 'page', command: (c) => c.tab.navigate('https://archive.ph/' + c.tab.url) })
  virk.tabs.open('https://example.com', { background: true })
  virk.storage().set('count', 1)                    // per-plugin JSON storage
  virk.electron                                       // the whole Electron API
}`),
    h('p', { class: 'muted' }, 'Full reference: the README in the Virk repository.')]
}

// about
R.about = async () => {
  const a = await call('app')
  return [h('h1', {}, 'Virk'), h('p', { class: 'lead' }, 'A minimal browser where everything can be changed.'),
    h('div', { class: 'panel rows' }, ...[['Version', a.version], ['Chromium', a.chrome], ['Electron', a.electron], ['Your folder', a.home], ['User agent', a.ua]].map(([k, v]) => h('div', { class: 'row' }, h('span', { style: { width: '120px' }, class: 'muted' }, k), h('code', { class: 'grow', style: { wordBreak: 'break-all' } }, v)))),
    h('p', {}, h('button', { onclick: () => call('restart') }, 'Restart'), ' ', h('button', { onclick: () => virk.run('ui.safeMode') }, 'Safe mode'), ' ', h('button', { onclick: () => virk.run('devtools.ui') }, 'Inspect browser UI')),
    h('p', { class: 'muted' }, 'Made by Virat Reddy Kaukuntla.')]
}

// ---------- render ----------
async function render() {
  nav()
  const main = $('#main')
  const q = $('#search').value.trim().toLowerCase()
  let content
  if (q) {
    const rows = []
    for (const [, group] of snap.schema) for (const s of group) rows.push(settingRow(s))
    const hits = rows.filter((r) => r.dataset.search.includes(q))
    content = [h('h1', {}, 'Results'), hits.length ? h('div', { class: 'panel rows' }, ...hits) : h('div', { class: 'empty' }, 'No settings match.')]
  } else content = await (R[current] || R.general)()
  const scroll = main.scrollTop
  main.replaceChildren(h('div', { class: 'wrap' }, ...[].concat(content)), h('datalist', { id: 'cmdlist' }, ...cmds.map((c) => h('option', { value: c.name }, c.desc))))
  main.scrollTop = scroll
  if (snap.error) main.firstChild.prepend(h('p', { class: 'err' }, snap.error))
}

virk.on('settings', async () => {
  await load()
  cmds = await call('commands')
  const a = document.activeElement
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|color|number)$/.test(a.type) && !$('#search').contains(a)) return
  if (editing) return
  render()
})
load().then(render)
