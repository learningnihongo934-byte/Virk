// Bookmarks, history, sessions and downloads. Plain files in ~/.virk/data,
// readable and editable by hand.
const fs = require('fs')
const path = require('path')
const { P } = require('./paths')

const file = (n) => path.join(P.data, n)
const readJSON = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')) } catch { return d } }
const writeJSON = (n, v) => fs.writeFileSync(file(n), JSON.stringify(v, null, 1))
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } }
const isWeb = (u) => /^https?:/i.test(u || '')
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

// ---------- bookmarks ----------
const bookmarks = {
  list: null,
  load() { this.list = readJSON('bookmarks.json', []) },
  save() {
    writeJSON('bookmarks.json', this.list)
    clearTimeout(this.t)
    this.t = setTimeout(() => require('./windows').broadcast('bookmarks', null), 50)
  },
  all() { if (!this.list) this.load(); return this.list },
  has(url) { return this.all().some((b) => b.url === url) },
  add(b) { this.all().push({ id: uid(), title: b.title || b.url, url: b.url, folder: b.folder || '', added: b.added || Date.now() }); this.save() },
  addMany(items) { const have = new Set(this.all().map((b) => b.url)); for (const b of items) if (!have.has(b.url)) { have.add(b.url); this.list.push({ id: uid(), title: b.title || b.url, url: b.url, folder: b.folder || '', added: b.added || Date.now() }) } this.save() },
  remove(id) { this.list = this.all().filter((b) => b.id !== id); this.save() },
  update(id, patch) { const b = this.all().find((x) => x.id === id); if (b) { Object.assign(b, patch); this.save() } },
  toggle(url, title) {
    if (this.has(url)) { this.list = this.all().filter((b) => b.url !== url); this.save(); return false }
    this.add({ url, title, folder: 'Bookmarks bar' }); return true
  },
}

// ---------- history ----------
// history.jsonl is an append-only log; an in-memory index serves lookups.
const history = {
  map: null,
  load() {
    this.map = new Map()
    let txt = ''
    try { txt = fs.readFileSync(file('history.jsonl'), 'utf8') } catch {}
    let lines = 0
    for (const line of txt.split('\n')) {
      if (!line) continue
      lines++
      try {
        const e = JSON.parse(line)
        if (e.del) { e.del === '*' ? this.map.clear() : this.map.delete(e.del); continue }
        const h = this.map.get(e.url) || { url: e.url, title: '', visits: 0, last: 0 }
        if (e.title) h.title = e.title
        h.visits += e.v ?? 1
        h.last = Math.max(h.last, e.t || 0)
        this.map.set(e.url, h)
      } catch {}
    }
    if (lines > this.map.size * 3 + 2000) this.compact()
  },
  compact() {
    const out = [...this.map.values()].map((h) => JSON.stringify({ url: h.url, title: h.title, t: h.last, v: h.visits })).join('\n')
    fs.writeFileSync(file('history.jsonl'), out ? out + '\n' : '')
  },
  ensure() { if (!this.map) this.load() },
  add(url, title) {
    if (!isWeb(url)) return
    this.ensure()
    const h = this.map.get(url) || { url, title: '', visits: 0, last: 0 }
    h.visits++; h.last = Date.now(); if (title) h.title = title
    this.map.set(url, h)
    fs.appendFile(file('history.jsonl'), JSON.stringify({ url, title: h.title, t: h.last }) + '\n', () => {})
  },
  title(url, title) {
    this.ensure()
    const h = this.map.get(url)
    if (!h || !title || h.title === title) return
    h.title = title
    fs.appendFile(file('history.jsonl'), JSON.stringify({ url, title, t: h.last, v: 0 }) + '\n', () => {})
  },
  addMany(items) {
    this.ensure()
    for (const i of items) {
      const h = this.map.get(i.url) || { url: i.url, title: '', visits: 0, last: 0 }
      h.visits += i.visits || 1; h.last = Math.max(h.last, i.last || 0); if (i.title && !h.title) h.title = i.title
      this.map.set(i.url, h)
    }
    this.compact()
  },
  remove(url) { this.ensure(); this.map.delete(url); fs.appendFile(file('history.jsonl'), JSON.stringify({ del: url }) + '\n', () => {}) },
  clear() { this.map = new Map(); fs.writeFileSync(file('history.jsonl'), '') },
  list({ q = '', limit = 200, before = Infinity } = {}) {
    this.ensure()
    q = q.toLowerCase()
    return [...this.map.values()].filter((h) => h.last < before && (!q || h.url.toLowerCase().includes(q) || (h.title || '').toLowerCase().includes(q)))
      .sort((a, b) => b.last - a.last).slice(0, limit)
  },
  search(q, limit = 10) {
    this.ensure()
    const now = Date.now()
    const score = (h) => {
      const u = h.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '')
      const t = (h.title || '').toLowerCase()
      let s = 0
      if (u.startsWith(q)) s += 100
      else if (u.includes(q)) s += 30
      else if (t.includes(q)) s += 20
      else return -1
      s += Math.log2(h.visits + 1) * 8
      s += Math.max(0, 20 - (now - h.last) / 864e5)
      if (u.split('/').filter(Boolean).length <= 1) s += 10
      return s
    }
    const out = []
    for (const h of this.map.values()) { const s = score(h); if (s >= 0) out.push([s, h]) }
    return out.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1])
  },
  top(n = 8) {
    this.ensure()
    const byHost = new Map()
    const week = Date.now() - 7 * 864e5
    for (const h of this.map.values()) {
      let host; try { host = new URL(h.url).hostname } catch { continue }
      const g = byHost.get(host) || { score: 0, best: null }
      g.score += h.visits + (h.last > week ? 3 : 0)
      if (!g.best || h.visits > g.best.visits) g.best = h
      byHost.set(host, g)
    }
    return [...byHost.values()].sort((a, b) => b.score - a.score).slice(0, n).map((g) => ({ ...g.best }))
  },
}

// ---------- session ----------
const session = {
  quitting: false,
  frozen: false,
  load() { return readJSON('session.json', null) },
  saveNow() {
    if (session.frozen) return
    const W = require('./windows')
    const wins = W.all().filter((w) => !w.private && !w.win.isDestroyed()).map((w) => w.serialize())
    if (wins.length) writeJSON('session.json', { windows: wins, t: Date.now() })
  },
  save: debounce(() => session.saveNow(), 800),
  freeze() { session.saveNow(); session.frozen = true; session.quitting = true },
}

// ---------- downloads ----------
const downloads = {
  items: readJSON('downloads.json', []),
  save: debounce(() => writeJSON('downloads.json', downloads.items.slice(-300).map(({ item, ...d }) => d)), 500),
}

module.exports = { bookmarks, history, session, downloads, readJSON, writeJSON, uid }
