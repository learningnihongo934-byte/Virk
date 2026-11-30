// One dispatcher per session owns Electron's webRequest hooks (it only allows
// one listener each) and runs, in order: site redirects, your request rules,
// plugin hooks, then the ad blocker.
const fs = require('fs')
const path = require('path')
const { parse } = require('tldts')
const { store } = require('./store')
const { P } = require('./paths')
const { rulesFor, globToRegex } = require('./sites')

const hooks = { before: [], headers: [], response: [] } // { fn, owner }
const codeRules = [] // from virk.request.block/redirect/headers in code
function addHook(kind, fn, owner) { hooks[kind].push({ fn, owner }) }
function addRule(rule, owner) { codeRules.push({ ...rule, owner }) }
function clearOwner(owner) {
  for (const k of Object.keys(hooks)) hooks[k] = hooks[k].filter((h) => h.owner !== owner)
  for (let i = codeRules.length - 1; i >= 0; i--) if (codeRules[i].owner === owner) codeRules.splice(i, 1)
}

const blockedByWc = new Map()
const onBlocked = new Set()

// ---------- ad blocker ----------
let engine = null, custom = null, loading = null
const TYPE = { mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font', object: 'object', xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket', other: 'other' }
async function loadAdblock() {
  const { FiltersEngine } = require('@ghostery/adblocker')
  const lists = store.get('privacy.adblockLists') || 'adsAndTracking'
  const cachePath = path.join(P.data, `adblock-${lists}.bin`)
  const caching = { path: cachePath, read: fs.promises.readFile, write: fs.promises.writeFile }
  const fn = lists === 'full' ? 'fromPrebuiltFull' : lists === 'ads' ? 'fromPrebuiltAdsOnly' : 'fromPrebuiltAdsAndTracking'
  try {
    engine = await FiltersEngine[fn](fetch, caching)
  } catch (e) {
    console.error('[virk] adblock lists failed to load', e.message)
  }
  // refresh cached lists weekly
  try { const age = Date.now() - fs.statSync(cachePath).mtimeMs; if (age > 7 * 864e5) fs.unlinkSync(cachePath) } catch {}
  rebuildCustom()
}
function rebuildCustom() {
  const { FiltersEngine } = require('@ghostery/adblocker')
  const txt = store.get('privacy.customFilters') || ''
  custom = txt.trim() ? FiltersEngine.parse(txt) : null
}
function ensureAdblock() { if (!loading && store.get('privacy.adblock')) loading = loadAdblock() }
let lastLists = null, lastCustom = null
store.on('change', (s) => {
  if (s.privacy.adblockLists !== lastLists && lastLists !== null) { engine = null; loading = null }
  if (s.privacy.customFilters !== lastCustom && lastCustom !== null) { try { rebuildCustom() } catch {} }
  lastLists = s.privacy.adblockLists; lastCustom = s.privacy.customFilters
  ensureAdblock()
})

function adblockMatch(details, pageUrl) {
  if (!engine && !custom) return null
  const { Request } = require('@ghostery/adblocker')
  const req = Request.fromRawDetails({ url: details.url, sourceUrl: pageUrl || details.referrer || '', type: TYPE[details.resourceType] || 'other', requestId: String(details.id) })
  for (const e of [custom, engine]) {
    if (!e) continue
    const r = e.match(req)
    if (r.redirect) return { redirectURL: r.redirect.dataUrl }
    if (r.match) return { cancel: true }
  }
  return null
}
function cosmeticCSS(url) {
  if (!store.get('privacy.adblock') || !store.get('privacy.cosmeticFiltering')) return ''
  const p = parse(url)
  let css = ''
  for (const e of [custom, engine]) {
    if (!e) continue
    try {
      const r = e.getCosmeticsFilters({ url, hostname: p.hostname || '', domain: p.domain || '', getBaseRules: false, getInjectionRules: false, getExtendedRules: false, getRulesFromDOM: false, getRulesFromHostname: true })
      if (r.active && r.styles) css += r.styles
    } catch {}
  }
  return css
}

// ---------- request rules ----------
const ruleCache = new Map()
function ruleRe(m) {
  let re = ruleCache.get(m)
  if (!re) {
    re = m.startsWith('/') && m.lastIndexOf('/') > 0 ? new RegExp(m.slice(1, m.lastIndexOf('/')), m.slice(m.lastIndexOf('/') + 1)) : globToRegex(m.includes('://') || m.startsWith('*') ? m : '*' + m + '*')
    ruleCache.set(m, re)
  }
  return re
}
function allRules() { return [...(store.get('requests.rules') || []).filter((r) => r && r.on !== false && r.match), ...codeRules] }
function matching(url, action) {
  const out = []
  for (const r of allRules()) {
    if (r.action !== action) continue
    try { if (ruleRe(r.match).test(url)) out.push(r) } catch {}
  }
  return out
}

function pageUrlOf(details) {
  try {
    if (details.resourceType === 'mainFrame') return details.url
    return details.webContents ? details.webContents.getURL() : ''
  } catch { return '' }
}
const skip = (url) => !/^(https?|wss?):/i.test(url)
const runHooks = (kind, details) => {
  let out = null
  for (const h of hooks[kind]) {
    try { const r = h.fn(details); if (r) { out = { ...(out || {}), ...r }; if (r.cancel || r.redirectURL) break } } catch (e) { console.error('[virk] request hook', e) }
  }
  return out
}

function install(ses) {
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => {
    if (skip(d.url)) return cb({})
    const page = pageUrlOf(d)
    const site = rulesFor(page || d.url)
    // site redirect: { redirect: "old.reddit.com" }
    if (d.resourceType === 'mainFrame' && site.redirect) {
      try {
        const u = new URL(d.url)
        if (u.hostname !== site.redirect) { u.hostname = site.redirect; return cb({ redirectURL: u.href }) }
      } catch {}
    }
    for (const r of matching(d.url, 'block')) return cb({ cancel: true })
    for (const r of matching(d.url, 'redirect')) {
      const to = r.match.startsWith('/') ? d.url.replace(ruleRe(r.match), r.to) : r.to
      if (to && to !== d.url) return cb({ redirectURL: to })
    }
    const h = runHooks('before', d)
    if (h && (h.cancel || h.redirectURL)) return cb(h)
    if (d.resourceType !== 'mainFrame' && store.get('privacy.adblock') && site.adblock !== false) {
      const m = adblockMatch(d, page)
      if (m) {
        const id = d.webContentsId
        if (id != null) { blockedByWc.set(id, (blockedByWc.get(id) || 0) + 1); for (const f of onBlocked) f(id) }
        return cb(m)
      }
    }
    cb({})
  })

  ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (d, cb) => {
    if (skip(d.url)) return cb({ requestHeaders: d.requestHeaders })
    const headers = d.requestHeaders
    const pv = store.get('privacy')
    const page = pageUrlOf(d)
    const site = rulesFor(page || d.url)
    if (pv.doNotTrack) headers.DNT = '1'
    if (pv.globalPrivacyControl) headers['Sec-GPC'] = '1'
    if (site.userAgent) headers['User-Agent'] = site.userAgent
    if (site.cookies === 'block') delete headers.Cookie
    if (pv.blockThirdPartyCookies && page && headers.Cookie) {
      try { if (parse(page).domain !== parse(d.url).domain) delete headers.Cookie } catch {}
    }
    for (const r of matching(d.url, 'headers')) {
      for (const [k, v] of Object.entries(r.set || {})) headers[k] = v
      for (const k of r.remove || []) for (const hk of Object.keys(headers)) if (hk.toLowerCase() === k.toLowerCase()) delete headers[hk]
    }
    const h = runHooks('headers', d)
    if (h && h.cancel) return cb({ cancel: true })
    cb({ requestHeaders: (h && h.requestHeaders) || headers })
  })

  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => {
    if (skip(d.url)) return cb({})
    const headers = d.responseHeaders || {}
    const page = pageUrlOf(d)
    const site = rulesFor(page || d.url)
    let changed = false
    if (site.javascript === false && (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame')) {
      headers['Content-Security-Policy'] = [...(headers['Content-Security-Policy'] || []), "script-src 'none'"]
      changed = true
    }
    const third = store.get('privacy.blockThirdPartyCookies') && page && (() => { try { return parse(page).domain !== parse(d.url).domain } catch { return false } })()
    if (site.cookies === 'block' || third) {
      for (const k of Object.keys(headers)) if (k.toLowerCase() === 'set-cookie') { delete headers[k]; changed = true }
    }
    const h = runHooks('response', d)
    if (h && h.responseHeaders) return cb({ responseHeaders: h.responseHeaders })
    cb(changed ? { responseHeaders: headers } : {})
  })
}

module.exports = { install, addHook, addRule, clearOwner, cosmeticCSS, blockedByWc, onBlocked, ensureAdblock }
