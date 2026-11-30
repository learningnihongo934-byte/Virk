// One-time import of bookmarks and history from Chromium browsers on this Mac.
// Passwords are never touched.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFile } = require('child_process')
const data = require('./data')

const AS = path.join(os.homedir(), 'Library', 'Application Support')
const BROWSERS = [
  ['Chrome', 'Google/Chrome'], ['Chrome Beta', 'Google/Chrome Beta'], ['Chrome Canary', 'Google/Chrome Canary'],
  ['Brave', 'BraveSoftware/Brave-Browser'], ['Edge', 'Microsoft Edge'], ['Arc', 'Arc/User Data'],
  ['Vivaldi', 'Vivaldi'], ['Chromium', 'Chromium'], ['Opera', 'com.operasoftware.Opera'],
]

function profileName(dir) {
  try {
    const ls = JSON.parse(fs.readFileSync(path.join(dir, '..', 'Local State'), 'utf8'))
    return ls.profile.info_cache[path.basename(dir)].name
  } catch { return path.basename(dir) }
}
function sources() {
  const out = []
  for (const [name, rel] of BROWSERS) {
    const root = path.join(AS, rel)
    let entries = []
    try { entries = fs.readdirSync(root) } catch { continue }
    for (const p of entries) {
      if (p !== 'Default' && !/^Profile \d+$/.test(p) && p !== 'Opera Stable') continue
      const dir = p === 'Opera Stable' ? root : path.join(root, p)
      const hasB = fs.existsSync(path.join(dir, 'Bookmarks')), hasH = fs.existsSync(path.join(dir, 'History'))
      if (hasB || hasH) out.push({ id: dir, browser: name, profile: profileName(dir), bookmarks: hasB, history: hasH })
    }
  }
  return out
}

function readBookmarks(dir) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'Bookmarks'), 'utf8'))
  const out = []
  const walk = (node, folder) => {
    if (!node) return
    if (node.type === 'url') out.push({ title: node.name, url: node.url, folder, added: node.date_added ? Math.round(Number(node.date_added) / 1000 - 11644473600000) : Date.now() })
    for (const c of node.children || []) walk(c, node.type === 'folder' && node.name ? (folder ? folder + '/' : '') + node.name : folder)
  }
  for (const [k, root] of Object.entries(j.roots || {})) {
    if (!root || typeof root !== 'object') continue
    const label = k === 'bookmark_bar' ? 'Bookmarks bar' : k === 'other' ? 'Other' : k === 'synced' ? 'Mobile' : root.name
    for (const c of root.children || []) walk(c, label)
  }
  return out
}

function readHistory(dir) {
  return new Promise((resolve, reject) => {
    const tmp = path.join(os.tmpdir(), `virk-history-${process.pid}-${Date.now()}.sqlite`)
    try { fs.copyFileSync(path.join(dir, 'History'), tmp) } catch (e) { return reject(e) }
    const sql = 'select url, title, visit_count, last_visit_time from urls where hidden = 0 order by last_visit_time desc limit 50000'
    execFile('/usr/bin/sqlite3', ['-json', tmp, sql], { maxBuffer: 256 * 1024 * 1024 }, (err, out) => {
      try { fs.unlinkSync(tmp) } catch {}
      if (err) return reject(err)
      try {
        const rows = out.trim() ? JSON.parse(out) : []
        resolve(rows.filter((r) => /^https?:/.test(r.url)).map((r) => ({ url: r.url, title: r.title, visits: r.visit_count || 1, last: Math.round(Number(r.last_visit_time) / 1000 - 11644473600000) })))
      } catch (e) { reject(e) }
    })
  })
}

async function run(id, { bookmarks = true, history = true } = {}) {
  const src = sources().find((s) => s.id === id)
  if (!src) throw new Error('Profile not found')
  const res = { bookmarks: 0, history: 0 }
  if (bookmarks && src.bookmarks) { const b = readBookmarks(id); data.bookmarks.addMany(b); res.bookmarks = b.length }
  if (history && src.history) { const h = await readHistory(id); data.history.addMany(h); res.history = h.length }
  return res
}

module.exports = { sources, run }
