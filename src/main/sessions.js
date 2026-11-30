// Browser sessions: one persistent session for normal windows, a throwaway one
// per private window, and one for the browser UI itself.
const { session, app, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { store } = require('./store')
const protocol = require('./protocol')
const requests = require('./requests')
const { rulesFor } = require('./sites')
const data = require('./data')
const bus = require('./bus')

const ALWAYS = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock', 'speaker-selection', 'fileSystem'])
const granted = new Map() // origin|permission -> true (answered "allow once" this run)

function chromeUA() {
  return app.userAgentFallback.replace(/ Electron\/\S+/, '').replace(/ virk\/\S+/i, '').replace(/ Virk\/\S+/, '')
}
function applyUA(ses) { ses.setUserAgent(store.get('privacy.userAgent') || chromeUA()) }

function permissionFor(url, permission) {
  if (ALWAYS.has(permission)) return 'allow'
  if (/^virk:/.test(url)) return 'allow'
  let origin = ''
  try { origin = new URL(url).origin } catch {}
  if (granted.get(origin + '|' + permission)) return 'allow'
  const site = rulesFor(url)
  const p = store.get('privacy.permissions') || {}
  return (site.permissions && site.permissions[permission]) || p[permission] || p.default || 'ask'
}

function expandHome(p) { return p.replace(/^~(?=$|\/)/, os.homedir()) }
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext)
  let p = path.join(dir, name), i = 1
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`)
  return p
}

function setup(ses, { isPrivate = false } = {}) {
  protocol.install(ses)
  requests.install(ses)
  applyUA(ses)

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || ''
    const v = permissionFor(url, permission)
    if (v === 'allow') return callback(true)
    if (v === 'deny') return callback(false)
    const W = require('./windows')
    const found = wc && W.fromWebContents(wc)
    if (!found || !found.win) return callback(false)
    let origin = url
    try { origin = new URL(url).origin } catch {}
    found.win.askPermission({ origin, permission, media: details && details.mediaTypes }, (allow, remember) => {
      if (allow) granted.set(origin + '|' + permission, true)
      if (remember) {
        try { store.setUser(['sites', new URL(url).hostname, 'permissions', permission], allow ? 'allow' : 'deny') } catch {}
      }
      callback(allow)
    })
  })
  ses.setPermissionCheckHandler((wc, permission, origin) => permissionFor(origin || (wc && wc.getURL()) || '', permission) === 'allow')

  ses.on('will-download', (e, item, wc) => {
    const g = store.get('general')
    const dir = expandHome(g.downloadsDir || '~/Downloads')
    try { fs.mkdirSync(dir, { recursive: true }) } catch {}
    if (g.askWhereToSave) item.setSaveDialogOptions({ defaultPath: path.join(dir, item.getFilename()) })
    else item.setSavePath(uniquePath(dir, item.getFilename()))
    const d = { id: data.uid(), name: item.getFilename(), url: item.getURL(), path: item.getSavePath(), total: item.getTotalBytes(), received: 0, state: 'progressing', started: Date.now(), private: isPrivate }
    Object.defineProperty(d, 'item', { value: item, enumerable: false })
    data.downloads.items.push(d)
    const W = require('./windows')
    let last = 0
    const push = (force) => { const now = Date.now(); if (force || now - last > 250) { last = now; W.broadcast('downloads', downloadsSummary()) } }
    item.on('updated', (ev, state) => {
      d.received = item.getReceivedBytes(); d.total = item.getTotalBytes(); d.path = item.getSavePath()
      d.name = path.basename(d.path || d.name)
      d.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
      push()
    })
    item.once('done', (ev, state) => {
      d.state = state; d.path = item.getSavePath(); d.name = path.basename(d.path || d.name); d.received = item.getReceivedBytes(); d.done = Date.now()
      if (state === 'completed' && app.dock) app.dock.downloadFinished(d.path)
      if (!isPrivate) data.downloads.save()
      push(true)
      bus.emit('download', d)
    })
    push(true)
  })
  return ses
}

function downloadsSummary() {
  const items = data.downloads.items.slice(-50)
  const active = items.filter((d) => d.state === 'progressing' || d.state === 'paused')
  const recent = items.filter((d) => d.started > Date.now() - 30 * 60e3)
  const total = active.reduce((a, d) => a + (d.total || 0), 0)
  const got = active.reduce((a, d) => a + (d.received || 0), 0)
  return { active: active.length, recent: recent.length, progress: total ? got / total : active.length ? -1 : 1, items: items.slice(-8).reverse() }
}

let main = null, chrome = null, privateN = 0
const S = {
  get main() { return main || (main = setup(session.fromPartition('persist:virk'))) },
  get chrome() {
    if (!chrome) { chrome = session.fromPartition('virk-chrome'); protocol.install(chrome) }
    return chrome
  },
  newPrivate() { return setup(session.fromPartition('virk-private-' + ++privateN), { isPrivate: true }) },
  applyUA,
  chromeUA,
  downloadsSummary,
}
store.on('change', () => { if (main) applyUA(main) })

module.exports = S
