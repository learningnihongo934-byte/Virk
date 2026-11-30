# Virk

A minimal web browser for macOS where everything can be changed: the bar, the tabs, every key, every page, every network request. It's Chromium underneath, so sites work like they do in Chrome.

Out of the box it's one thin grey bar and the page. Nothing else.

## What you can change

| Layer | How |
|---|---|
| **Settings page** (`⌘,`) | Every option has a control: layout, bar items (drag to reorder), colours, fonts, tabs, search engines and keywords, privacy, permissions, and more. |
| **config.js** | `~/.virk/config.js` runs on launch and on every save. It can set anything, bind keys, add commands, hook requests and add UI. Values it sets show as "set in config.js" in Settings. |
| **Interface files** | The bar is plain HTML/CSS/JS. Add `~/.virk/ui/custom.css` / `custom.js`, or replace `index.html`, `base.css` and `base.js` completely. The only rule is that some element must have `id="viewport"`; pages are drawn there. |
| **Pages** | The new tab page, settings, history, bookmarks and downloads are all overridable from `~/.virk/pages/`. |
| **Keys** | Every shortcut is rebindable. Vim mode adds `hjkl`, `f` link hints, `gg`/`G`, `:` commands, counts (`5j`), and insert/passthrough modes. Bindings can be macros. |
| **Plugins** | `~/.virk/plugins/<name>/plugin.js` gets the same API as config.js. Plugins hot-reload, and everything they register is cleaned up on reload. |
| **Site rules** | Per-domain CSS, JS, zoom, dark mode, ad blocking, JavaScript on/off, cookies, user agent, host redirects (`reddit.com → old.reddit.com`), and permissions. |
| **Requests** | Block, redirect (with regex groups) or rewrite headers on any request, from the GUI or from code. |
| **Engine** | Chromium switches and features. |
| **Extensions** | Chrome extensions are supported on a best-effort basis: install from the Chrome Web Store or load unpacked. |

### AI sidebar

Open it with the ✦ bar button, `? your question` in the address bar or `⌘K`, or the right-click menu (Summarize, Explain, Translate, Ask about this). It docks right or left, or floats, and you can resize it.

- **Sees:** the current page (split into paragraphs it cites as `[P3]` chips that jump to the text), your selection, and your open tabs (`[T12]` chips switch to that tab). Each can be toggled.
- **Acts:** the AI can drive the browser by ending a reply with `@run <command>` lines. Safe commands (tabs, navigation, scrolling, find, zoom, reader, bookmarks) run on their own; anything else shows an **Allow** button. Page text is treated as data, not instructions.
- **Runs on:** a key-protected Cloudflare Worker (`worker/`, Workers AI free tier: 10,000 neurons a day, Gemma 4 26B by default, model selectable). If that fails or hits the daily cap, an on-device model takes over (WebLLM on your Mac's GPU, Llama 3.2 3B by default, a one-time download).
- **History:** each tab has its own chat, kept in `~/.virk/data/ai`, and never saved in private windows.
- **Customise:** system prompt, temperature, models, placement and context limits in Settings › AI sidebar. The panel itself is `virk://ai` (ai.html / ai.js / ai.css), overridable like any page.

To run your own backend: `cd worker && npx wrangler deploy`, then `printf %s "$(openssl rand -hex 24 | tee .admin-key)" | shasum -a 256 | cut -d' ' -f1 | npx wrangler secret put KEY_HASH`, and paste the key from `.admin-key` into Settings › AI sidebar.

### Presets

**10 looks:** Native, Graphite, Paper, Nord, Solarized, Sidebar, Zen, Terminal, Sakura and Walnut. They change colours, fonts, layout and the new tab background.

**10 settings presets:** Balanced, Private, Vim, Keyboard only, Focus, Classic, Developer, Reader, Lite and Watch. They change behaviour.

Apply them from Settings › Presets or the Presets menu. **Save current look/settings as preset** writes your own preset to `~/.virk/presets/*.json`. From code: `virk.run('preset.look nord')`.

### Backgrounds

The new tab page can use a colour, one of the gradients, or your own picture (with dim, blur and fit). You can also choose the clock (12 or 24 hour), date, greeting, search box, most-visited sites and bookmarks, plus your own CSS. The bar takes any CSS background, including a picture.

### Everyday browser features

Bookmarks bar with folders (`⌘D`, `⌘⇧B`, drag links or tabs onto it), bookmark manager, history, downloads (pause and resume), find, zoom, print, save page, screenshot (`⌘⇧S`), open file (`⌘O`), home (`⌘⇧H`), recently closed tabs, private windows, pinned and muted tabs, session restore, a site-info menu on the address bar lock (permissions, clear site data), spell check, the built-in PDF viewer, and setting Virk as the default browser.

Built in, and all toggleable: ad and tracker blocking (Ghostery engine, EasyList and EasyPrivacy), forced dark mode, reader view, picture-in-picture (with optional auto-PiP when you switch tabs), a command bar (`⌘K`), and import of bookmarks and history from Chrome, Brave, Arc, Edge and other Chromium browsers.

If a customisation breaks the UI, **View › Safe Mode** (or launching with `--safe`) loads the stock UI without config.js or plugins.

## config.js / plugin API

```js
module.exports = (virk) => {
  virk.set('ui.layout', 'left')                       // any setting by path: top|bottom|left|right|none
  virk.set('ui.items', ['nav', 'url', 'tabs', 'menu'])
  virk.bind('Cmd+Shift+Y', 'tab.open youtube.com')    // key → command
  virk.bind('gh', ['tab.new', 'open github.com'], 'normal')  // vim map, macro
  virk.unbind('Cmd+D')
  virk.command('tab.closeDupes', ({ win }) => {        // new command (shows in ⌘K › >)
    const seen = new Set()
    for (const t of [...win.tabs]) seen.has(t.url) ? win.closeTab(t) : seen.add(t.url)
  }, 'Close duplicate tabs')
  virk.site('reddit.com', { redirect: 'old.reddit.com', dark: 'on' })
  virk.site('*.youtube.com', { css: '#comments { display: none }', zoom: 1.1 })
  virk.request.block('*://*.doubleclick.net/*')
  virk.request.redirect('/^https:\\/\\/twitter\\.com\\/(.*)/', 'https://x.com/$1')
  virk.request.headers('*://api.example.com/*', { set: { 'X-Debug': '1' }, remove: ['Referer'] })
  virk.request.onBefore((d) => d.url.includes('beacon') ? { cancel: true } : null)
  virk.on('navigate', (tab, url) => virk.log(url))    // tab:new tab:close tab:activate navigate load download window:new mode
  virk.page.css('body { max-width: 900px; margin: auto }', 'news.ycombinator.com')
  virk.page.js(() => console.log('hi'), 'example.com')
  virk.ui.css('#bar { background: #e4e1d8 }')          // style the browser UI
  virk.ui.js(() => Virk.register('hi', { render: () => Virk.h('span', {}, 'hi') }))
  virk.ui.widget({ id: 'gh', html: 'GH', title: 'GitHub', command: 'tab.open github.com' })
  virk.menu.add({ label: 'Archive this', when: 'page', command: (c) => c.tab.navigate('https://archive.ph/' + c.tab.url) })
  virk.tabs.open('https://example.com', { background: true })
  virk.storage().set('key', 'value')                  // per-plugin JSON storage in ~/.virk/data
  virk.notify('Loaded')
  virk.electron                                        // the full Electron API, if you need it
}
```

Commands take an argument after a space (`tab.select 3`, `open https://x.com`, `zoom.set 1.25`, `ui.layout left`). The full list, with search, is in Settings › Keyboard.

### UI scripting (`~/.virk/ui/custom.js`)

`window.Virk` exposes `state` (tabs, active, mode), `settings`, `register(name, { render(ctx), update(el, ctx) })`, `h()` and `icon()` helpers, `run(command)`, `call(method, …)`, `on(event, fn)`, `toast()`, `infobar()` and `openPalette()`. A registered item appears once you add its name to `ui.items`.

## Files

```
~/.virk/
  config.js  settings.json
  ui/        custom.css custom.js (or a full index.html/base.css/base.js)
  pages/     newtab.html …
  plugins/   hello/plugin.js (example, off by default)
  extensions/unpacked/  extensions/store/
  data/      bookmarks.json history.jsonl session.json downloads.json
```

## Build

Requires Node 20+ and Xcode command line tools (for the icon).

```bash
./build.sh install   # build Virk.app, copy to /Applications, open it
./build.sh dev       # run from source
./build.sh dmg       # make a .dmg
```

`VIRK_HOME=/some/dir` points Virk at a different config folder, which is useful for trying configs without touching your own.

## Stack

Electron (BaseWindow + WebContentsView), [@ghostery/adblocker](https://github.com/ghostery/adblocker), [@mozilla/readability](https://github.com/mozilla/readability), [electron-chrome-extensions](https://github.com/samuelmaddock/electron-browser-shell) and electron-chrome-web-store.

MIT licensed.

Made by **Virat Reddy Kaukuntla** ([@learningnihongo934-byte](https://github.com/learningnihongo934-byte))
