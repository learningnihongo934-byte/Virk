This is your Virk folder. Everything about the browser lives here.

  config.js        code that configures Virk (runs on save)
  settings.json    what the Settings page writes
  ui/              your browser UI: custom.css, custom.js, or a whole new index.html
  pages/           your versions of virk:// pages (newtab.html, settings.html, ...)
  plugins/         one folder per plugin, each with a plugin.js
  extensions/      Chrome extensions (unpacked/ is yours, store/ is from the Web Store)
  data/            bookmarks.json, history.jsonl, session.json, downloads.json

Saving any of these files applies it immediately.
If you break the UI: View menu > Safe Mode, or launch with --safe.
