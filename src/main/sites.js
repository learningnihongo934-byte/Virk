// Per-site rules. Patterns:
//   "example.com"        example.com and its subdomains
//   "*.example.com"      same
//   "=example.com"       exactly example.com
//   "*://*/*.pdf"        any pattern containing "/" is matched against the full URL
// Later/more specific rules win. Rule fields: css, js, userAgent, zoom,
// javascript (bool), dark (on|off|auto), adblock (bool), cookies (allow|block),
// redirect (new host), permissions ({ media: 'allow', ... }).
const { store } = require('./store')

const cache = new Map()
function globToRegex(g) {
  return new RegExp('^' + g.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i')
}
function matcher(pattern) {
  let m = cache.get(pattern)
  if (m) return m
  if (pattern.includes('/')) { const re = globToRegex(pattern); m = (host, url) => re.test(url) }
  else if (pattern.startsWith('=')) { const h = pattern.slice(1).toLowerCase(); m = (host) => host === h }
  else if (pattern.includes('*') && !pattern.startsWith('*.')) { const re = globToRegex(pattern); m = (host) => re.test(host) }
  else {
    const h = pattern.replace(/^\*\./, '').toLowerCase()
    m = (host) => host === h || host.endsWith('.' + h)
  }
  cache.set(pattern, m)
  return m
}

function rulesFor(url) {
  let host = ''
  try { host = new URL(url).hostname.toLowerCase() } catch { return {} }
  const sites = store.get('sites') || {}
  const hits = Object.keys(sites).filter((p) => sites[p] && matcher(p)(host, url))
  hits.sort((a, b) => a.replace(/^\*\.|^=/, '').length - b.replace(/^\*\.|^=/, '').length)
  const out = {}
  for (const p of hits) {
    const r = sites[p]
    for (const k of Object.keys(r)) {
      if (k === 'permissions') out.permissions = { ...(out.permissions || {}), ...r.permissions }
      else if (k === 'css' || k === 'js') out[k] = (out[k] ? out[k] + '\n' : '') + r[k]
      else out[k] = r[k]
    }
  }
  return out
}

function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

module.exports = { rulesFor, matcher, globToRegex, hostOf }
