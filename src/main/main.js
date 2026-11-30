// Virk — a minimal browser where everything can be changed.
const { app, nativeTheme, dialog, BaseWindow } = require('electron')
const fs = require('fs')
const { P, ensure } = require('./paths')

// Chromium switches must be set before the app is ready, so read them early.
let early = {}
try { early = JSON.parse(fs.readFileSync(P.settings, 'utf8')) } catch {}
const eng = early.engine || {}
for (const f of eng.flags || []) {
  const [k, ...v] = String(f).trim().replace(/^--/, '').split('=')
  if (k) v.length ? app.commandLine.appendSwitch(k, v.join('=')) : app.commandLine.appendSwitch(k)
}
if (eng.enableFeatures) app.commandLine.appendSwitch('enable-features', eng.enableFeatures)
if (eng.disableFeatures) app.commandLine.appendSwitch('disable-features', eng.disableFeatures)

app.setName('Virk')
require('./protocol').registerScheme()
app.userAgentFallback = app.userAgentFallback.replace(/ Electron\/\S+/, '').replace(/ virk\/\S+/i, '')

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0) }

const pending = []
const urlArgs = (argv) => argv.filter((a) => /^(https?|file|virk):/i.test(a))
pending.push(...urlArgs(process.argv.slice(1)))

function openUrl(url) {
  if (!app.isReady()) return pending.push(url)
  const W = require('./windows')
  const w = W.focused()
  if (w) { w.addTab(url); w.win.show(); w.win.focus() } else W.create({ urls: [url] })
}
app.on('open-url', (e, url) => { e.preventDefault(); openUrl(url) })
app.on('open-file', (e, file) => { e.preventDefault(); openUrl('file://' + file) })
app.on('second-instance', (e, argv) => {
  const urls = urlArgs(argv)
  if (urls.length) urls.forEach(openUrl)
  else { const w = require('./windows').focused(); if (w) { w.win.show(); w.win.focus() } else require('./windows').create({}) }
})

app.whenReady().then(async () => {
  ensure()
  const { store } = require('./store')
  store.readUser()
  store.recompute()
  nativeTheme.themeSource = store.get('ui.theme') || 'system'
  store.on('change', (s) => { if (nativeTheme.themeSource !== s.ui.theme) nativeTheme.themeSource = s.ui.theme || 'system' })

  const commands = require('./commands')
  require('./keys').onCommand((cmd, ctx) => commands.run(cmd, ctx))
  require('./api').install()
  const sessions = require('./sessions')
  const main = sessions.main
  sessions.chrome
  require('./requests').ensureAdblock()

  const plugins = require('./plugins')
  await plugins.reloadAll()
  plugins.watch()
  require('./menus').buildAppMenu()

  if (!require('./protocol').isSafe()) {
    await Promise.race([require('./extensions').init(main, sessions.chrome), new Promise((r) => setTimeout(r, 4000))]).catch((e) => console.error(e))
  }

  const W = require('./windows')
  const data = require('./data')
  const g = store.get('general')
  const saved = g.startup === 'restore' ? data.session.load() : null
  if (saved && saved.windows && saved.windows.length) {
    for (const w of saved.windows) {
      const nw = W.create({ bounds: w.bounds, urls: w.tabs, active: w.active })
      if (w.ai && store.get('ai.enabled')) require('./ai').setOpen(nw, true)
    }
  } else if (!pending.length) {
    W.create({ urls: [g.startup === 'homepage' ? g.homepage : null] })
  }
  if (pending.length) { const urls = pending.splice(0); const w = W.focused(); if (w) urls.forEach((u) => w.addTab(u)); else W.create({ urls }) }

  app.on('activate', () => { if (!W.all().length) W.create({}) })
})

app.on('window-all-closed', () => {
  const { store } = require('./store')
  if (process.platform !== 'darwin' || store.get('general.quitOnLastWindow')) app.quit()
})

let confirmed = false
app.on('before-quit', (e) => {
  const { store } = require('./store')
  if (store.get('general.confirmQuit') && !confirmed && BaseWindow.getAllWindows().length) {
    const r = dialog.showMessageBoxSync({ type: 'question', buttons: ['Quit', 'Cancel'], defaultId: 0, message: 'Quit Virk?' })
    if (r !== 0) return e.preventDefault()
  }
  confirmed = true
  require('./data').session.freeze()
})

app.on('will-quit', async (e) => {
  const { store } = require('./store')
  const c = store.get('privacy.clearOnExit') || {}
  if (!(c.history || c.cookies || c.cache) || app.__cleared) return
  e.preventDefault()
  app.__cleared = true
  const ses = require('./sessions').main
  try {
    if (c.history) require('./data').history.clear()
    if (c.cookies) await ses.clearStorageData({ storages: ['cookies'] })
    if (c.cache) await ses.clearCache()
  } catch {}
  app.quit()
})
