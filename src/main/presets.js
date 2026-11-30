// Presets: 10 looks and 10 settings bundles, plus any you save yourself
// (~/.virk/presets/*.json). Applying one first clears the fields its kind
// owns, so switching presets never leaves leftovers. config.js still wins.
const fs = require('fs')
const path = require('path')
const { P } = require('./paths')
const { store, getPath } = require('./store')

const DIR = path.join(P.home, 'presets')
const col = (light, dark) => ({ light, dark })
const L = (bar, fg, muted, border, field, fieldFocus, hover, tabActive, accent, popup, extra = {}) =>
  ({ bar, fg, muted, border, field, fieldFocus, hover, tab: 'transparent', tabActive, accent, popup, private: extra.private || '#3a3a5c' })

// what each kind resets before applying
const OWNS = {
  look: ['ui', 'newtab'],
  settings: ['privacy', 'keys.vim', 'keys.smoothScroll', 'keys.hintChars', 'pages.forceDark', 'pages.pip', 'pages.reader', 'search.suggest', 'search.engine',
    'general.startup', 'general.newTabPosition', 'general.confirmQuit', 'extensions', 'ui.autoHide', 'ui.layout', 'ui.bookmarksBar', 'ui.animations', 'ui.tabClose', 'sites.localhost'],
}

const LOOKS = [
  { id: 'native', name: 'Native', desc: 'Plain macOS greys that follow light and dark mode. The default.', set: [] },
  { id: 'graphite', name: 'Graphite', desc: 'Darker neutral greys with a graphite accent instead of blue.', set: [
    ['ui.colors', col(L('#d9d9dc', '#1d1d1f', '#636366', '#c2c2c7', 'rgba(0,0,0,.07)', '#f5f5f7', 'rgba(0,0,0,.07)', '#efeff1', '#636366', '#f2f2f4'),
      L('#1f1f21', '#e5e5ea', '#8e8e93', '#353538', 'rgba(255,255,255,.07)', '#141416', 'rgba(255,255,255,.07)', '#353538', '#aeaeb2', '#262628'))],
    ['newtab', { background: 'color', color: '#232325', textColor: 'light' }],
  ] },
  { id: 'paper', name: 'Paper', desc: 'Cream paper and ink, serif type, a red-pencil accent.', set: [
    ['ui.colors', col(L('#ece5d6', '#2b2721', '#7a7064', '#d6ccb8', 'rgba(60,40,10,.07)', '#faf6ec', 'rgba(60,40,10,.07)', '#f7f2e6', '#a33a2a', '#f7f2e6'),
      L('#2a2520', '#e9e1d2', '#a39886', '#3d362e', 'rgba(255,240,210,.07)', '#1e1a16', 'rgba(255,240,210,.07)', '#3a332b', '#d9765f', '#2f2923'))],
    ['ui.font', '"Iowan Old Style", "Palatino", Georgia, serif'], ['ui.fontSize', 13], ['ui.radius', 4],
    ['newtab', { background: 'color', color: '#f1ebdd', textColor: 'dark', css: '.time{font-family:"Iowan Old Style",Georgia,serif;font-weight:400}' }],
  ] },
  { id: 'nord', name: 'Nord', desc: 'The Nord palette: frosted blues on polar night.', set: [
    ['ui.colors', col(L('#e5e9f0', '#2e3440', '#4c566a', '#d8dee9', 'rgba(46,52,64,.07)', '#eceff4', 'rgba(46,52,64,.07)', '#eceff4', '#5e81ac', '#eceff4'),
      L('#2e3440', '#eceff4', '#a3adbf', '#3b4252', 'rgba(236,239,244,.07)', '#242933', 'rgba(236,239,244,.07)', '#3b4252', '#88c0d0', '#353c4a'))],
    ['ui.theme', 'dark'],
    ['newtab', { background: 'gradient', gradient: 'linear-gradient(170deg, #3b4252 0%, #2e3440 60%, #434c5e 100%)', textColor: 'light' }],
  ] },
  { id: 'solarized', name: 'Solarized', desc: 'Ethan Schoonover\'s Solarized, light and dark.', set: [
    ['ui.colors', col(L('#eee8d5', '#586e75', '#93a1a1', '#ded6bf', 'rgba(88,110,117,.08)', '#fdf6e3', 'rgba(88,110,117,.08)', '#fdf6e3', '#268bd2', '#fdf6e3'),
      L('#073642', '#93a1a1', '#657b83', '#0f4553', 'rgba(147,161,161,.08)', '#002b36', 'rgba(147,161,161,.08)', '#0d4251', '#2aa198', '#073642'))],
    ['newtab', { background: 'color', color: '#fdf6e3', textColor: 'dark' }],
  ] },
  { id: 'sidebar', name: 'Sidebar', desc: 'Vertical tabs on the left with the address field on top.', set: [
    ['ui.layout', 'left'], ['ui.sidebarWidth', 250], ['ui.items', ['nav', 'url', 'tabs', 'spacer', 'extensions', 'downloads', 'ai', 'menu']],
    ['ui.colors', col({ bar: '#e8e8ec', tabActive: '#ffffff' }, { bar: '#232326', tabActive: '#38383c' })],
    ['newtab', { background: 'gradient', gradient: 'linear-gradient(160deg, #f1f1f4 0%, #dcdce3 100%)', textColor: 'dark' }],
  ] },
  { id: 'zen', name: 'Zen', desc: 'The bar hides until your pointer touches the top. A quiet sage new tab.', set: [
    ['ui.autoHide', true], ['ui.bookmarksBar', false], ['ui.items', ['nav', 'url', 'tabs', 'ai', 'menu']],
    ['newtab', { background: 'gradient', gradient: 'linear-gradient(180deg, #dfe6da 0%, #c4cfbd 100%)', textColor: 'dark', showTopSites: false, greeting: 'Breathe.' }],
  ] },
  { id: 'terminal', name: 'Terminal', desc: 'Monospace everything, square corners, black and phosphor green.', set: [
    ['ui.theme', 'dark'], ['ui.font', '"SF Mono", Menlo, monospace'], ['ui.fontSize', 11], ['ui.radius', 0], ['ui.barHeight', 32],
    ['ui.colors', col(L('#e8e8e8', '#111', '#555', '#bbb', 'rgba(0,0,0,.06)', '#fff', 'rgba(0,0,0,.08)', '#fff', '#1a7f37', '#f4f4f4'),
      L('#0c0c0c', '#c8c8c8', '#6a6a6a', '#262626', '#161616', '#000', '#1a1a1a', '#1d1d1d', '#4ec96b', '#111'))],
    ['newtab', { background: 'color', color: '#0c0c0c', textColor: 'light', css: 'body{font-family:"SF Mono",Menlo,monospace}.time{font-weight:300;color:#4ec96b}' }],
  ] },
  { id: 'sakura', name: 'Sakura', desc: 'Soft cherry-blossom pinks with a plum accent.', set: [
    ['ui.colors', col(L('#f5e6ea', '#3a2a30', '#8d6f7a', '#e8cfd6', 'rgba(120,40,70,.06)', '#fff8fa', 'rgba(120,40,70,.06)', '#fff8fa', '#b0306a', '#fff8fa'),
      L('#2c2226', '#f2e4e9', '#b598a3', '#40323a', 'rgba(255,220,230,.07)', '#211a1d', 'rgba(255,220,230,.07)', '#3d2f36', '#e07aa6', '#30262a'))],
    ['newtab', { background: 'gradient', gradient: 'linear-gradient(160deg, #fbe3ea 0%, #f6d2c9 55%, #f2c4d2 100%)', textColor: 'dark' }],
  ] },
  { id: 'walnut', name: 'Walnut', desc: 'Warm wood browns and a copper accent.', set: [
    ['ui.colors', col(L('#e6dbcf', '#2e241d', '#7d6a5b', '#d2c3b2', 'rgba(70,40,20,.07)', '#f7f1ea', 'rgba(70,40,20,.07)', '#f7f1ea', '#a8582a', '#f7f1ea'),
      L('#2a211b', '#efe4d8', '#ad9a89', '#3d3027', 'rgba(255,230,200,.07)', '#1e1813', 'rgba(255,230,200,.07)', '#3b2f26', '#d08a4a', '#30261f'))],
    ['newtab', { background: 'gradient', gradient: 'linear-gradient(165deg, #3b2c22 0%, #2a211b 100%)', textColor: 'light' }],
  ] },
]

const SETTINGS = [
  { id: 'balanced', name: 'Balanced', desc: 'The defaults: ad blocking on, dark pages, suggestions on, normal keys.', set: [] },
  { id: 'private', name: 'Private', desc: 'Strictest blocking, no history, third-party cookies off, everything cleared on quit, DuckDuckGo.', set: [
    ['privacy.adblockLists', 'full'], ['privacy.blockThirdPartyCookies', true], ['privacy.recordHistory', false],
    ['privacy.clearOnExit', { history: true, cookies: true, cache: true }], ['search.suggest', false], ['search.engine', 'https://duckduckgo.com/?q=%s'],
    ['privacy.permissions', { default: 'deny', notifications: 'deny', geolocation: 'deny', media: 'ask', 'clipboard-read': 'deny' }], ['general.startup', 'newtab'],
  ] },
  { id: 'vim', name: 'Vim', desc: 'hjkl scrolling, f for link hints, : for commands, gt/gT for tabs.', set: [['keys.vim', true], ['keys.smoothScroll', false]] },
  { id: 'keyboard', name: 'Keyboard only', desc: 'No bar at all. Vim keys plus the command bar (⌘K or :) for everything.', set: [['keys.vim', true], ['ui.layout', 'none'], ['ui.bookmarksBar', false]] },
  { id: 'focus', name: 'Focus', desc: 'Auto-hiding bar, no bookmarks bar, no suggestions, notifications blocked.', set: [
    ['ui.autoHide', true], ['ui.bookmarksBar', false], ['search.suggest', false],
    ['privacy.permissions', { default: 'ask', notifications: 'deny', geolocation: 'ask', media: 'ask', 'clipboard-read': 'ask' }],
  ] },
  { id: 'classic', name: 'Classic', desc: 'Behaves like Chrome: light pages left alone, new tabs at the end, close buttons on every tab.', set: [
    ['pages.forceDark', 'off'], ['general.newTabPosition', 'end'], ['ui.tabClose', 'always'], ['ui.bookmarksBar', true], ['search.engine', 'https://www.google.com/search?q=%s'],
  ] },
  { id: 'developer', name: 'Developer', desc: 'No forced dark or ad blocking on localhost, pages left as authored, extensions on.', set: [
    ['pages.forceDark', 'off'], ['sites.localhost', { adblock: false, dark: 'off' }], ['extensions', { enabled: true, webStore: true }], ['general.confirmQuit', true],
  ] },
  { id: 'reader', name: 'Reader', desc: 'Bigger reader view type, dark pages only at night, auto picture-in-picture.', set: [
    ['pages.forceDark', 'withSystem'], ['pages.reader', { font: 'Charter, Georgia, serif', fontSize: 22, width: 720, lineHeight: 1.7, css: '' }], ['pages.pip', { autoOnTabSwitch: true }],
  ] },
  { id: 'lite', name: 'Lite', desc: 'Lighter on battery: ads-only list, no cosmetic filtering, no animations, no suggestions.', set: [
    ['privacy.adblockLists', 'ads'], ['privacy.cosmeticFiltering', false], ['ui.animations', false], ['search.suggest', false], ['keys.smoothScroll', false],
  ] },
  { id: 'watch', name: 'Watch', desc: 'For video: auto picture-in-picture when you switch tabs, pages left light, ad blocking on.', set: [
    ['pages.pip', { autoOnTabSwitch: true }], ['pages.forceDark', 'off'], ['privacy.adblockLists', 'adsAndTracking'],
  ] },
]

function userPresets() {
  let files = []
  try { files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')) } catch {}
  return files.map((f) => { try { return { ...JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')), id: 'user:' + f.replace(/\.json$/, ''), user: true } } catch { return null } }).filter(Boolean)
}
function list() {
  const u = userPresets()
  const strip = (p) => ({ id: p.id, name: p.name, desc: p.desc, user: !!p.user, colors: previewColors(p) })
  return { look: [...LOOKS, ...u.filter((p) => p.kind === 'look')].map(strip), settings: [...SETTINGS, ...u.filter((p) => p.kind === 'settings')].map(strip) }
}
function previewColors(p) {
  const c = (p.set || []).find(([k]) => k === 'ui.colors')
  const nt = (p.set || []).find(([k]) => k === 'newtab')
  return { light: c ? c[1].light : null, dark: c ? c[1].dark : null, newtab: nt ? nt[1] : null }
}
function find(kind, idOrName) {
  const all = kind === 'look' ? [...LOOKS, ...userPresets().filter((p) => p.kind === 'look')] : [...SETTINGS, ...userPresets().filter((p) => p.kind === 'settings')]
  const q = String(idOrName || '').toLowerCase()
  return all.find((p) => p.id.toLowerCase() === q || p.name.toLowerCase() === q || p.id.toLowerCase() === 'user:' + q)
}
function apply(kind, id) {
  const p = find(kind, id)
  if (!p) throw new Error(`No ${kind} preset “${id}”`)
  store.applyUser(OWNS[kind], p.set || [])
  const W = require('./windows')
  for (const w of W.all()) w.send('toast', { text: `${p.name} applied` })
  return p.name
}
function save(kind, name, desc = '') {
  if (!OWNS[kind]) throw new Error('Unknown preset kind')
  const set = []
  for (const k of OWNS[kind]) { const v = getPath(store.user, k); if (v !== undefined) set.push([k, v]) }
  fs.mkdirSync(DIR, { recursive: true })
  const slug = kind + '-' + String(name).toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')
  fs.writeFileSync(path.join(DIR, slug + '.json'), JSON.stringify({ name, kind, desc: desc || 'Saved ' + new Date().toLocaleDateString(), set }, null, 2))
  return slug
}
function remove(id) {
  const f = path.join(DIR, String(id).replace(/^user:/, '') + '.json')
  if (f.startsWith(DIR + path.sep) && fs.existsSync(f)) fs.unlinkSync(f)
}

module.exports = { list, apply, save, remove, LOOKS, SETTINGS }
