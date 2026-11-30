// ~/.virk/config.js — runs when Virk starts and every time you save this file.
// Anything set here wins over Settings (those rows show "set in config.js").
// Uncomment lines to try them. Full API: Settings › config.js, or the README.

module.exports = (virk) => {
  // --- look
  // virk.set('ui.layout', 'left')            // top | bottom | left | right | none
  // virk.set('ui.items', ['nav', 'url', 'spacer', 'tabs', 'downloads', 'menu'])
  // virk.set('ui.autoHide', true)
  // virk.ui.css(`#bar { background: #e4e1d8 }`)

  // --- keys
  // virk.set('keys.vim', true)
  // virk.bind('Cmd+Shift+Y', 'tab.open youtube.com')
  // virk.bind('gh', ['tab.new', 'open github.com'], 'normal')

  // --- your own commands
  // virk.command('tab.closeDupes', ({ win }) => {
  //   const seen = new Set()
  //   for (const t of [...win.tabs]) seen.has(t.url) ? win.closeTab(t) : seen.add(t.url)
  // }, 'Close duplicate tabs')

  // --- sites
  // virk.site('reddit.com', { redirect: 'old.reddit.com' })
  // virk.site('youtube.com', { css: '#comments, ytd-reel-shelf-renderer { display: none !important }' })

  // --- network
  // virk.request.block('*://*.doubleclick.net/*')
}
