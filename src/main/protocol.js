// virk:// serves the browser UI and the internal pages. For every file, a copy
// in ~/.virk wins over the bundled one, so any of them can be rewritten:
//   virk://chrome/<file>   ~/.virk/ui/<file>     else src/ui/<file>
//   virk://<page>/         ~/.virk/pages/<page>.html  else src/pages/<page>.html
//   virk://<page>/<file>   ~/.virk/pages/<file>  else src/pages/<file>
//   virk://plugin/<name>/<file>   ~/.virk/plugins/<name>/<file>
const fs = require('fs')
const path = require('path')
const { protocol } = require('electron')
const { P } = require('./paths')

let safe = process.argv.includes('--safe')
function setSafe(v) { safe = v }
function isSafe() { return safe }

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain' }

function within(base, rel) {
  const f = path.resolve(base, rel)
  return f === base || f.startsWith(base + path.sep) ? f : null
}
function pick(userDir, bundledDir, rel) {
  const u = !safe && within(userDir, rel)
  if (u && fs.existsSync(u) && fs.statSync(u).isFile()) return u
  const b = within(bundledDir, rel)
  if (b && fs.existsSync(b) && fs.statSync(b).isFile()) return b
  return null
}

function fileFor(url) {
  const u = new URL(url)
  const host = u.hostname
  let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '')
  if (host === 'chrome') {
    if (!rel) rel = 'index.html'
    // custom.css / custom.js are optional add-ons; serve empty when missing
    if ((rel === 'custom.css' || rel === 'custom.js') && (safe || !fs.existsSync(path.join(P.ui, rel)))) return { empty: rel }
    return { file: pick(P.ui, P.bundledUI, rel) }
  }
  if (host === 'vendor') {
    // third-party browser libraries the built-in pages use (read-only allowlist)
    const [lib, ...rest] = rel.split('/')
    const VENDOR = { 'web-llm': () => path.dirname(require.resolve('@mlc-ai/web-llm')) }
    if (!VENDOR[lib]) return { file: null }
    return { file: within(VENDOR[lib](), rest.join('/') || 'index.js') }
  }
  if (host === 'plugin') {
    const [name, ...rest] = rel.split('/')
    return { file: within(P.plugins, path.join(name, rest.join('/') || 'index.html')) }
  }
  if (!rel) rel = host + '.html'
  return { file: pick(P.pages, P.bundledPages, rel) }
}

async function handle(req) {
  try {
    const r = fileFor(req.url)
    if (r.empty) return new Response('', { headers: { 'content-type': TYPES[path.extname(r.empty)] } })
    if (!r.file || !fs.existsSync(r.file)) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    const body = await fs.promises.readFile(r.file)
    return new Response(body, { headers: { 'content-type': TYPES[path.extname(r.file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' } })
  } catch (e) {
    return new Response(String(e), { status: 500 })
  }
}

function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'virk', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])
}
const done = new WeakSet()
function install(ses) {
  if (done.has(ses)) return
  done.add(ses)
  ses.protocol.handle('virk', handle)
}

module.exports = { registerScheme, install, setSafe, isSafe }
