// Turns what someone typed into a URL, and builds address-bar suggestions.
const { net } = require('electron')
const { parse } = require('tldts')
const { store } = require('./store')

function searchUrl(template, q) { return template.replace(/%s/g, encodeURIComponent(q)) }

function looksLikeUrl(s) {
  if (/\s/.test(s)) return false
  if (/^(localhost|\[[0-9a-f:]+\])(:\d+)?(\/|$)/i.test(s)) return true
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(s)) return true
  const host = s.split(/[/?#]/)[0].replace(/:\d+$/, '')
  if (!host.includes('.')) return false
  const p = parse(host)
  return !!(p.isIcann || p.isPrivate || /\.(test|local|localhost|internal|lan|home)$/.test(host))
}

function resolve(input) {
  let s = String(input || '').trim()
  if (!s) return null
  const search = store.get('search')
  const [first, ...rest] = s.split(/\s+/)
  if (rest.length && search.keywords && search.keywords[first]) return searchUrl(search.keywords[first], rest.join(' '))
  if (/^(about|virk|view-source|data|file|chrome|devtools|blob|javascript):/i.test(s)) return s
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s
  if (s.startsWith('/') || s.startsWith('~/')) return 'file://' + s.replace(/^~/, require('os').homedir())
  if (looksLikeUrl(s)) return (/^(localhost|\d|\[)/i.test(s) ? 'http://' : 'https://') + s
  return searchUrl(search.engine, s)
}

// Local suggestions: open tabs, bookmarks, history, commands.
function suggest(text, win) {
  const q = String(text || '').trim().toLowerCase()
  const data = require('./data')
  const out = []
  const max = store.get('search.maxSuggestions') || 8
  if (!q) {
    for (const h of data.history.top(max)) out.push({ type: 'history', title: h.title, url: h.url })
    return out
  }
  if (q.startsWith('?')) return [{ type: 'ai', title: 'Ask Virk AI: ' + String(text).trim().replace(/^\?\s*/, ''), url: String(text).trim() }]
  if (q.startsWith('>')) {
    const cq = q.slice(1).trim()
    return require('./commands').list().filter((c) => !cq || c.name.toLowerCase().includes(cq) || c.desc.toLowerCase().includes(cq)).slice(0, 40)
      .map((c) => ({ type: 'command', title: c.desc || c.name, url: c.name, keys: c.keys }))
  }
  const target = resolve(text)
  const isUrl = target && !target.startsWith(searchUrl(store.get('search.engine'), '').replace(/%s/, ''))
  out.push(isUrl ? { type: 'url', title: text, url: target } : { type: 'search', title: text, url: target })
  if (win) for (const t of win.tabs) if (t !== win.active && match(t.title, t.url, q)) out.push({ type: 'tab', title: t.title, url: t.url, id: t.id })
  for (const b of data.bookmarks.all()) if (match(b.title, b.url, q)) out.push({ type: 'bookmark', title: b.title, url: b.url })
  for (const h of data.history.search(q, max * 2)) out.push({ type: 'history', title: h.title, url: h.url })
  const seen = new Set()
  return out.filter((s) => { const k = s.type === 'search' || s.type === 'url' ? '!' + s.url : s.url; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, max + 4)
}
function match(title, url, q) { return (title || '').toLowerCase().includes(q) || (url || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').includes(q) }

// Remote search suggestions (OpenSearch JSON).
async function suggestRemote(text) {
  const s = store.get('search')
  if (!s.suggest || !s.suggestUrl || !text.trim() || /^[>?]/.test(text.trim())) return []
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 1500)
    const r = await net.fetch(searchUrl(s.suggestUrl, text), { signal: ctrl.signal })
    clearTimeout(timer)
    const j = JSON.parse(await r.text())
    const list = Array.isArray(j) ? j[1] : []
    return (list || []).slice(0, 6).map((x) => (typeof x === 'string' ? x : x.phrase || '')).filter(Boolean)
      .map((q) => ({ type: 'suggestion', title: q, url: searchUrl(s.engine, q) }))
  } catch { return [] }
}

module.exports = { resolve, suggest, suggestRemote, looksLikeUrl }
