// Where everything lives. ~/.virk is the user's folder: config, UI overrides,
// plugins, extensions and data. VIRK_HOME overrides it (handy for testing).
const path = require('path')
const fs = require('fs')
const os = require('os')

const HOME = process.env.VIRK_HOME || path.join(os.homedir(), '.virk')
const SRC = path.join(__dirname, '..')
const APP = path.join(SRC, '..')

const P = {
  home: HOME,
  config: path.join(HOME, 'config.js'),
  settings: path.join(HOME, 'settings.json'),
  ui: path.join(HOME, 'ui'),
  pages: path.join(HOME, 'pages'),
  plugins: path.join(HOME, 'plugins'),
  extensions: path.join(HOME, 'extensions'),
  unpacked: path.join(HOME, 'extensions', 'unpacked'),
  store: path.join(HOME, 'extensions', 'store'),
  data: path.join(HOME, 'data'),
  app: APP,
  src: SRC,
  bundledUI: path.join(SRC, 'ui'),
  bundledPages: path.join(SRC, 'pages'),
  inject: path.join(SRC, 'inject'),
  preload: path.join(SRC, 'preload'),
  examples: path.join(APP, 'examples'),
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name)
    if (e.isDirectory()) copyDir(a, b)
    else if (!fs.existsSync(b)) fs.copyFileSync(a, b)
  }
}

function ensure() {
  for (const d of [P.home, P.ui, P.pages, P.plugins, P.unpacked, P.store, P.data]) fs.mkdirSync(d, { recursive: true })
  const seeded = path.join(P.data, '.seeded')
  if (!fs.existsSync(seeded)) {
    if (!fs.existsSync(P.config)) fs.copyFileSync(path.join(P.examples, 'config.js'), P.config)
    copyDir(path.join(P.examples, 'plugins'), P.plugins)
    fs.copyFileSync(path.join(P.examples, 'README.txt'), path.join(P.home, 'README.txt'))
    fs.writeFileSync(seeded, new Date().toISOString())
  }
}

// Resolve a path inside ~/.virk, refusing anything that escapes it.
function inside(rel) {
  const r = path.resolve(HOME, rel || '.')
  if (r !== HOME && !r.startsWith(HOME + path.sep)) throw new Error('Path is outside ~/.virk')
  return r
}

module.exports = { P, ensure, inside, copyDir }
