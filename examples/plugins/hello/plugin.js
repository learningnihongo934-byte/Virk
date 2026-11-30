// Example plugin: a word counter, a bar button and a page tweak. Turn it on in Settings › Plugins.
module.exports = (virk) => {
  // a command (shows up in the command bar with Cmd+K, then ">")
  virk.command('hello.words', async ({ tab }) => {
    const n = await tab.wc.executeJavaScript('document.body.innerText.split(/\\s+/).filter(Boolean).length')
    virk.notify(`${n.toLocaleString()} words on this page`)
  }, 'Count the words on this page')

  // a key for it
  virk.bind('Cmd+Alt+W', 'hello.words')

  // a button in the bar (add "hello" to Settings › Look › Bar items to place it)
  virk.ui.widget({ id: 'hello', html: 'Aa', title: 'Count words', command: 'hello.words' })

  // an item in the right-click menu
  virk.menu.add({ label: 'Count words', when: 'page', command: 'hello.words' })

  // remember something between runs
  const store = virk.storage()
  virk.on('navigate', () => store.set('pages', (store.get('pages', 0)) + 1))
}
