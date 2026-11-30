// Events plugins can listen to: tab:new, tab:close, tab:activate, navigate,
// load, download, window:new, window:close, settings, mode.
const { EventEmitter } = require('events')
const bus = new EventEmitter()
bus.setMaxListeners(200)
module.exports = bus
