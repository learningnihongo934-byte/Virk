// Virk default UI. Exposes window.Virk so ~/.virk/ui/custom.js can add or
// replace bar items:
//   Virk.register('clock', { render(ctx) { return Virk.h('span', {}, 'hi') }, update(el, ctx) {} })
// then add 'clock' to Settings › Look › Bar items (or ui.items in config.js).
(() => {
  const V = window.virk
  const body = document.body
  const $ = (s, r = document) => r.querySelector(s)

  // ---------- tiny DOM helpers ----------
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
      else if (k === 'html') el.innerHTML = v
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
      else el.setAttribute(k, v === true ? '' : v)
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)))
    return el
  }
  const P = {
    back: '<path d="M10 3 5 8l5 5"/>', forward: '<path d="m6 3 5 5-5 5"/>',
    reload: '<path d="M13 8a5 5 0 1 1-1.46-3.54"/><path d="M13.2 2.6v2.6h-2.6"/>', close: '<path d="m4.5 4.5 7 7m0-7-7 7"/>',
    plus: '<path d="M8 3.5v9M3.5 8h9"/>', dots: '<circle cx="3.5" cy="8" r="1.1" fill="currentColor"/><circle cx="8" cy="8" r="1.1" fill="currentColor"/><circle cx="12.5" cy="8" r="1.1" fill="currentColor"/>',
    download: '<path d="M8 2.5v8M4.7 7.3 8 10.6l3.3-3.3M3 13.5h10"/>', shield: '<path d="M8 2.2 3.2 4v3.8c0 3 2.1 4.9 4.8 6 2.7-1.1 4.8-3 4.8-6V4z"/>',
    lock: '<rect x="4" y="7.2" width="8" height="6.3" rx="1.4"/><path d="M5.6 7.2V5.4a2.4 2.4 0 0 1 4.8 0v1.8"/>',
    speaker: '<path d="M3 6.2h2.2L8.2 3.6v8.8L5.2 9.8H3z"/><path d="M10.6 6a2.8 2.8 0 0 1 0 4M12.2 4.4a5 5 0 0 1 0 7.2"/>',
    muted: '<path d="M3 6.2h2.2L8.2 3.6v8.8L5.2 9.8H3z"/><path d="m10.6 6.3 3.2 3.4m0-3.4-3.2 3.4"/>',
    star: '<path d="m8 2.4 1.7 3.6 3.9.5-2.9 2.7.8 3.9L8 11.2l-3.5 1.9.8-3.9-2.9-2.7 3.9-.5z"/>',
    reader: '<path d="M3 3.8h10M3 6.6h10M3 9.4h10M3 12.2h6"/>', search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>',
    globe: '<circle cx="8" cy="8" r="5.6"/><path d="M2.4 8h11.2M8 2.4c-2 2.4-2 8.8 0 11.2M8 2.4c2 2.4 2 8.8 0 11.2"/>',
    tab: '<rect x="2.5" y="3.5" width="11" height="9" rx="1.6"/><path d="M2.5 6.2h11"/>', cmd: '<path d="m4 5 3 3-3 3M8.5 11.5h4"/>',
    clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.2l2 1.3"/>',
    sparkle: '<path d="M7 2.2c.4 2.6 1.4 3.6 4 4-2.6.4-3.6 1.4-4 4-.4-2.6-1.4-3.6-4-4 2.6-.4 3.6-1.4 4-4z"/><path d="M12.3 9.6c.2 1.2.7 1.7 1.9 1.9-1.2.2-1.7.7-1.9 1.9-.2-1.2-.7-1.7-1.9-1.9 1.2-.2 1.7-.7 1.9-1.9z"/>',
  }
  function icon(name, size = 16) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', size); s.setAttribute('height', size)
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.5')
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round')
    s.innerHTML = P[name] || ''
    return s
  }
  const btn = (ic, title, onclick, extra = {}) => h('button', { class: 'btn', title, onclick, ...extra }, typeof ic === 'string' ? icon(ic) : ic)

  // ---------- state ----------
  const state = { tabs: [], active: null, mode: 'insert', vim: false, private: false, fullscreen: false }
  const Virk = window.Virk = {
    state, settings: null, dark: false, accent: '#0a84ff', downloads: { active: 0, recent: 0, progress: 1, items: [] }, widgets: { items: [], css: '', js: [] },
    items: new Map(), h, icon, btn, call: V.call, run: V.run, on: V.on,
    register(name, def) { this.items.set(name, def); if (this.settings) build() },
    tab() { return state.tabs.find((t) => t.id === state.active) || null },
    rebuild: () => build(),
    toast, infobar, openPalette, focusUrl,
  }
  const S = () => Virk.settings || {}
  const ui = () => S().ui || {}
  const vertical = () => ['left', 'right'].includes(ui().layout)

  // ---------- overlays (drawn over the page) ----------
  const overlays = new Set()
  function ovOpen(name) { overlays.add(name); V.call('overlay', true) }
  function ovClose(name, focusPage) {
    if (!overlays.delete(name)) return
    if (!overlays.size) V.call(focusPage ? 'focusPage' : 'overlay', false)
  }
  const overlayRoot = $('#overlay')
  function viewportScrim(onDown) {
    const r = $('#viewport').getBoundingClientRect()
    return h('div', { class: 'scrim', style: { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }, onmousedown: onDown })
  }

  // ---------- helpers ----------
  const isNewTab = (u) => /^virk:\/\/newtab\/?$/.test(u || '') || u === 'about:blank' || !u
  function splitUrl(url) {
    try {
      const u = new URL(url)
      if (u.protocol === 'virk:') return { host: 'virk://' + u.hostname, rest: u.pathname === '/' ? '' : u.pathname, secure: true }
      if (!/^https?:$/.test(u.protocol)) return { host: url, rest: '', secure: false }
      return { host: u.hostname.replace(/^www\./, ''), rest: (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash, secure: u.protocol === 'https:', port: u.port }
    } catch { return { host: url || '', rest: '', secure: false } }
  }
  function favEl(t, size = 16) {
    if (t.loading && !S().noSpinner) return h('div', { class: 'spin' })
    if (t.favicon && ui().showFavicons !== false) { const img = h('img', { src: t.favicon, draggable: 'false' }); img.onerror = () => img.replaceWith(icon('globe', size)); return img }
    if (/^virk:/.test(t.url)) return icon(isNewTab(t.url) ? 'plus' : 'dots', 14)
    return icon('globe', 14)
  }
  const ctx = () => ({ state, settings: S(), tab: Virk.tab(), Virk })

  // ---------- bar items ----------
  Virk.register('nav', {
    render() {
      const el = h('div', {})
      el._b = btn('back', 'Back', () => V.run('page.back'))
      el._f = btn('forward', 'Forward', () => V.run('page.forward'))
      el._r = btn('reload', 'Reload', () => V.run(Virk.tab() && Virk.tab().loading ? 'page.stop' : 'page.reload'))
      el.append(el._b, el._f, el._r)
      el._b.addEventListener('contextmenu', () => V.run('open.history'))
      return el
    },
    update(el, { tab }) {
      el._b.disabled = !(tab && tab.canGoBack)
      el._f.disabled = !(tab && tab.canGoForward)
      const loading = !!(tab && tab.loading)
      if (el._r._loading !== loading) { el._r._loading = loading; el._r.replaceChildren(icon(loading ? 'close' : 'reload')); el._r.title = loading ? 'Stop' : 'Reload' }
    },
  })

  // address field + suggestions
  let urlApi = null
  Virk.register('url', {
    small: false,
    render() {
      const wrap = h('div', { class: 'url' })
      const mode = h('span', { class: 'mode' })
      const lock = h('button', { class: 'site', title: 'Site settings', onmousedown: (e) => e.stopPropagation(), onclick: () => { const r = lock.getBoundingClientRect(); V.call('siteMenu', r.left, r.bottom + 6) } })
      const input = h('input', { spellcheck: 'false', autocomplete: 'off', placeholder: 'Search or enter address' })
      const shown = h('div', { class: 'shown' })
      const toastEl = h('div', { class: 'toast' })
      const zoom = h('button', { class: 'btn pill', title: 'Reset zoom', onclick: () => V.run('zoom.reset') })
      const reader = btn('reader', 'Leave reader view', () => V.run('reader.toggle'))
      const star = btn('star', 'Bookmark', () => V.run('bookmark.toggle'))
      const end = h('div', { class: 'end' }, zoom, reader, star)
      const prog = h('div', { class: 'bar-progress' })
      wrap.append(mode, lock, input, shown, end, toastEl, prog)
      let focused = false, sel = -1, list = [], popup = null, listEl = null, typed = '', deleting = false, reqId = 0, original = ''

      const tabUrl = () => { const t = Virk.tab(); return t && !isNewTab(t.url) ? t.url : '' }
      function renderShown() {
        const t = Virk.tab()
        if (t && t.hoverUrl) { shown.className = 'shown hover'; shown.textContent = t.hoverUrl; return }
        shown.className = 'shown'
        const u = tabUrl()
        if (!u) { shown.textContent = ''; return }
        const p = splitUrl(u)
        const disp = ui().urlDisplay || 'domain'
        shown.replaceChildren(h('span', { class: 'host' }, p.host + (p.port ? ':' + p.port : '')), disp === 'domain' ? '' : h('span', { class: 'rest' }, disp === 'full' ? p.rest : (p.rest.split(/[?#]/)[0])))
      }
      function openPopup() {
        if (popup) return
        listEl = h('div', { class: 'list' })
        popup = h('div', { class: 'popup' }, listEl)
        const scrim = viewportScrim(() => input.blur())
        popup._scrim = scrim
        overlayRoot.append(scrim, popup)
        place()
      }
      function place() {
        if (!popup) return
        const r = wrap.getBoundingClientRect()
        const w = Math.min(Math.max(r.width, vertical() ? 480 : 440), innerWidth - 16)
        const left = Math.max(8, Math.min(r.left, innerWidth - w - 8))
        Object.assign(popup.style, { left: left + 'px', width: w + 'px' })
        if (ui().layout === 'bottom') { popup.style.bottom = (innerHeight - r.top + 6) + 'px'; popup.style.top = '' }
        else { popup.style.top = (r.bottom + 6) + 'px'; popup.style.bottom = '' }
      }
      function closePopup() { if (popup) { popup._scrim.remove(); popup.remove(); popup = null; listEl = null } list = []; sel = -1 }
      function renderList() {
        if (!list.length) { closePopup(); return }
        openPopup()
        listEl.replaceChildren(...list.map((s, i) => suggestionRow(s, i === sel, () => pick(s, {}))))
      }
      async function refresh() {
        const id = ++reqId
        const text = input.value.slice(0, input.selectionStart === input.selectionEnd ? undefined : input.selectionStart)
        typed = text
        if (!text.trim()) { list = []; renderList(); return }
        const local = await V.call('suggest', text)
        if (id !== reqId) return
        list = local; sel = 0
        if (!deleting) autocomplete(text, local)
        renderList()
        const remote = await V.call('suggestRemote', text)
        if (id !== reqId || !remote.length) return
        const have = new Set(list.map((x) => x.title.toLowerCase()))
        list = list.concat(remote.filter((r) => !have.has(r.title.toLowerCase()))).slice(0, (S().search || {}).maxSuggestions + 6 || 14)
        renderList()
      }
      function autocomplete(text, items) {
        if (/\s/.test(text) || text.startsWith('>')) return
        const t = text.toLowerCase()
        for (const s of items) {
          if (s.type !== 'history' && s.type !== 'bookmark') continue
          const bare = s.url.replace(/^https?:\/\/(www\.)?/, '')
          if (!bare.toLowerCase().startsWith(t)) continue
          let comp = t.includes('/') ? bare : bare.split('/')[0]
          if (comp.length <= text.length) continue
          if (input.value !== text) return
          input.value = text + comp.slice(text.length)
          input.setSelectionRange(text.length, input.value.length)
          return
        }
      }
      function pick(s, opts) {
        if (!s) return
        if (s.type === 'tab') { V.call('tabActivate', s.id); input.blur(); return }
        if (s.type === 'command') { input.blur(); V.run(s.url); return }
        go(s.url, opts)
      }
      function go(text, opts = {}) {
        if (!text || !text.trim()) return
        closePopup()
        focused = false
        input.blur()
        V.call('navigate', text, opts)
      }
      input.addEventListener('focus', () => {
        focused = true
        wrap.classList.add('focus')
        original = tabUrl()
        if (!input.value || input.value !== original) input.value = original
        requestAnimationFrame(() => input.select())
        ovOpen('url')
        if (ui().autoHide) peek(true, 'url')
      })
      input.addEventListener('blur', () => {
        focused = false
        wrap.classList.remove('focus')
        closePopup()
        input.value = tabUrl()
        ovClose('url')
        if (ui().autoHide) peek(false, 'url')
        renderShown()
      })
      input.addEventListener('beforeinput', (e) => { deleting = /^delete/.test(e.inputType) })
      input.addEventListener('input', () => refresh())
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'n' || e.key === 'p'))) {
          if (!list.length) return
          e.preventDefault()
          const d = e.key === 'ArrowDown' || e.key === 'n' ? 1 : -1
          sel = (sel + d + list.length) % list.length
          const s = list[sel]
          input.value = s.type === 'search' || s.type === 'suggestion' ? s.title : s.type === 'command' ? '>' + s.url : s.url
          renderList()
        } else if (e.key === 'Enter') {
          e.preventDefault()
          const opts = { newTab: e.metaKey || e.altKey, background: e.shiftKey && (e.metaKey || e.altKey) }
          const s = list[sel]
          const autoDone = input.selectionStart !== input.selectionEnd && input.selectionEnd === input.value.length
          if (s && sel > 0) pick(s, opts)
          else if (s && s.type === 'command') pick(s, opts)
          else go(autoDone ? input.value : input.value, opts)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          if (list.length) { closePopup(); input.value = original; input.select() }
          else { input.blur(); V.call('focusPage') }
        } else if (e.key === 'Tab' && input.selectionStart !== input.selectionEnd) {
          e.preventDefault()
          input.setSelectionRange(input.value.length, input.value.length)
          refresh()
        }
      })
      wrap.addEventListener('mousedown', (e) => { if (e.target === wrap || e.target === shown || shown.contains(e.target)) { e.preventDefault(); input.focus() } })
      let toastT = null
      urlApi = {
        focus(edit) { input.focus(); if (!edit) { input.value = ''; refresh() } },
        toast(text, ms) { toastEl.textContent = text; wrap.classList.add('toasting'); clearTimeout(toastT); toastT = setTimeout(() => wrap.classList.remove('toasting'), ms) },
        get visible() { return wrap.offsetParent !== null && !body.classList.contains('bar-hidden') && (!ui().autoHide || body.classList.contains('peek')) },
        place,
      }
      wrap._update = () => {
        const t = Virk.tab()
        if (!focused) { input.value = tabUrl(); renderShown() }
        const p = splitUrl(tabUrl())
        const web = /^https?:/.test(tabUrl())
        lock.style.display = web ? '' : 'none'
        const sec = /^https:/.test(tabUrl()) ? 'lock' : 'globe'
        if (lock._ic !== sec) { lock._ic = sec; lock.replaceChildren(icon(sec, 12)); lock.title = sec === 'lock' ? 'Secure — site settings' : 'Not secure — site settings' }
        mode.style.display = state.vim ? '' : 'none'
        mode.textContent = { normal: 'N', insert: 'I', hint: 'F', passthrough: 'P' }[state.mode] || ''
        mode.className = 'mode ' + state.mode
        mode.title = state.mode + ' mode'
        const z = t ? Math.round(t.zoom * 100) : 100
        zoom.style.display = z !== 100 ? '' : 'none'; zoom.textContent = z + '%'
        reader.style.display = t && t.reader ? '' : 'none'; reader.classList.toggle('on', !!(t && t.reader))
        star.style.display = /^https?:/.test(tabUrl()) ? '' : 'none'; star.classList.toggle('on', !!(t && t.bookmarked))
        star.firstChild.setAttribute('fill', t && t.bookmarked ? 'currentColor' : 'none')
        prog.style.display = t && t.loading ? '' : 'none'
        input.placeholder = state.private ? 'Private — search or enter address' : 'Search or enter address'
      }
      return wrap
    },
    update(el) { el._update() },
  })

  function suggestionRow(s, selected, onPick) {
    const ic = h('span', { class: 'ic' })
    if (s.favicon) ic.append(h('img', { src: s.favicon }))
    else ic.append(icon({ search: 'search', suggestion: 'search', url: 'globe', history: 'clock', bookmark: 'star', tab: 'tab', command: 'cmd', ai: 'sparkle' }[s.type] || 'globe', 14))
    const sub = s.type === 'search' || s.type === 'suggestion' || s.type === 'command' ? '' : (s.url || '').replace(/^https?:\/\/(www\.)?/, '')
    const tag = s.type === 'tab' ? 'Switch to tab' : s.type === 'bookmark' ? 'Bookmark' : s.type === 'search' ? 'Search' : ''
    return h('div', { class: 'row-s' + (selected ? ' sel' : ''), onmousedown: (e) => { e.preventDefault(); onPick() } },
      ic, h('span', { class: 't' }, s.title || s.url), sub ? h('span', { class: 'sub' }, '— ' + sub) : h('span', { class: 'sub' }),
      s.keys ? h('span', { class: 'kbd' }, s.keys.replace(/Cmd\+/g, '⌘').replace(/Shift\+/g, '⇧').replace(/Alt\+/g, '⌥').replace(/Ctrl\+/g, '⌃')) : tag ? h('span', { class: 'tag' }, tag) : null)
  }

  // tabs
  Virk.register('tabs', {
    small: false,
    render() {
      const el = h('div', {})
      const strip = h('div', { class: 'tabs' })
      const pinnedRow = h('div', { class: 'pinned-row' })
      const plus = btn('plus', 'New tab', () => V.run('tab.new'))
      plus.classList.add('newtab')
      el.append(strip)
      if (ui().newTabButton !== false) el.append(plus)
      el._strip = strip; el._pinned = pinnedRow; el._els = new Map()
      strip.addEventListener('wheel', (e) => { if (!vertical() && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { strip.scrollLeft += e.deltaY; e.preventDefault() } }, { passive: false })
      new ResizeObserver(() => narrow(el)).observe(strip)
      return el
    },
    update(el) {
      const strip = el._strip, els = el._els
      const ids = new Set(state.tabs.map((t) => t.id))
      for (const [id, te] of els) if (!ids.has(id)) { te.remove(); els.delete(id) }
      const vert = vertical()
      const order = []
      for (const t of state.tabs) {
        let te = els.get(t.id)
        if (!te) { te = tabEl(t); els.set(t.id, te) }
        updateTab(te, t)
        order.push(te)
      }
      const pinned = order.filter((te) => te._t.pinned), rest = order.filter((te) => !te._t.pinned)
      if (vert && pinned.length) {
        if (el._pinned.parentNode !== strip) strip.prepend(el._pinned)
        syncChildren(el._pinned, pinned)
        syncChildren(strip, [el._pinned, ...rest])
      } else {
        if (el._pinned.parentNode) el._pinned.remove()
        syncChildren(strip, order)
      }
      narrow(el)
      const a = els.get(state.active)
      if (a && el._lastActive !== state.active) { el._lastActive = state.active; a.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
    },
  })
  function syncChildren(parent, kids) {
    const cur = [...parent.children]
    if (cur.length === kids.length && cur.every((c, i) => c === kids[i])) return
    parent.replaceChildren(...kids)
  }
  function narrow(el) {
    if (vertical()) { for (const te of el._els.values()) te.classList.remove('narrow'); return }
    const n = state.tabs.filter((t) => !t.pinned).length || 1
    const w = (el._strip.clientWidth - state.tabs.filter((t) => t.pinned).length * 36) / n
    for (const te of el._els.values()) te.classList.toggle('narrow', !te._t.pinned && w < 64)
  }
  let dragId = null
  function tabEl(t) {
    const te = h('div', { class: 'tab', draggable: 'true' })
    te._fav = h('div', { class: 'fav' })
    te._title = h('div', { class: 'title' })
    te._audio = h('button', { class: 'btn audio', onclick: (e) => { e.stopPropagation(); V.call('tabActivate', te._t.id).then(() => V.run('tab.mute')) } })
    te._close = btn('close', 'Close tab', (e) => { e.stopPropagation(); V.call('tabClose', te._t.id) })
    te._close.classList.add('close')
    te.append(te._fav, te._title, te._audio, te._close)
    te.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('.btn')) V.call('tabActivate', te._t.id) })
    te.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); V.call('tabClose', te._t.id) } })
    te.addEventListener('contextmenu', (e) => { e.preventDefault(); V.call('tabMenu', te._t.id) })
    te.addEventListener('dragstart', (e) => { dragId = te._t.id; te.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/uri-list', te._t.url) })
    te.addEventListener('dragend', () => { dragId = null; te.classList.remove('dragging'); document.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after')) })
    te.addEventListener('dragover', (e) => {
      if (dragId == null) return
      e.preventDefault()
      const r = te.getBoundingClientRect()
      const after = vertical() ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2
      te.classList.toggle('drop-after', after); te.classList.toggle('drop-before', !after)
    })
    te.addEventListener('dragleave', () => te.classList.remove('drop-before', 'drop-after'))
    te.addEventListener('drop', (e) => {
      e.preventDefault()
      const after = te.classList.contains('drop-after')
      te.classList.remove('drop-before', 'drop-after')
      if (dragId == null || dragId === te._t.id) return
      const from = state.tabs.findIndex((x) => x.id === dragId)
      let to = state.tabs.findIndex((x) => x.id === te._t.id) + (after ? 1 : 0)
      if (from < to) to--
      V.call('tabMove', dragId, to)
    })
    return te
  }
  function updateTab(te, t) {
    const prev = te._t || {}
    te._t = t
    te.classList.toggle('active', t.id === state.active)
    te.classList.toggle('pinned', !!t.pinned)
    te.classList.toggle('crashed', !!t.crashed)
    te.title = t.title + (t.url && !isNewTab(t.url) ? '\n' + t.url : '')
    if (prev.title !== t.title) te._title.textContent = t.title
    if (prev.favicon !== t.favicon || prev.loading !== t.loading || prev.url !== t.url) te._fav.replaceChildren(favEl(t))
    const a = t.muted ? 'muted' : t.audible ? 'speaker' : ''
    if (te._audio._a !== a) { te._audio._a = a; te._audio.replaceChildren(a ? icon(a, 14) : ''); te._audio.style.display = a ? '' : 'none'; te._audio.title = t.muted ? 'Unmute' : 'Mute' }
  }

  Virk.register('extensions', {
    render() {
      if (!V.extensions || state.private) return h('span', {})
      const layout = ui().layout
      const align = layout === 'bottom' ? 'top left' : layout === 'left' ? 'bottom right' : 'bottom left'
      return h('browser-action-list', { partition: 'persist:virk', alignment: align })
    },
  })
  Virk.register('downloads', {
    render() {
      const b = btn('download', 'Downloads', () => V.run('open.downloads'))
      b._ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      return b
    },
    update(el) {
      const d = Virk.downloads
      el.style.display = d.active || d.recent ? '' : 'none'
      el.classList.toggle('on', d.active > 0)
      const p = d.progress
      if (d.active && p >= 0 && p < 1) {
        el.replaceChildren(ring(p))
        el.title = `Downloading — ${Math.round(p * 100)}%`
      } else if (el._mode !== 'icon') { el.replaceChildren(icon('download')); el.title = 'Downloads' }
      el._mode = d.active && p >= 0 && p < 1 ? 'ring' : 'icon'
    },
  })
  function ring(p) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'ring')
    const c = 2 * Math.PI * 6
    s.innerHTML = `<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 8 8)" stroke-linecap="round"/>`
    return s
  }
  Virk.register('menu', { render() { const b = btn('dots', 'Menu'); b.onclick = () => { const r = b.getBoundingClientRect(); V.call('mainMenu', r.left, ui().layout === 'bottom' ? r.top - 4 : r.bottom + 4) }; return b } })
  Virk.register('spacer', { render: () => h('div', { class: 'spacer' }) })
  Virk.register('newtab', { render: () => btn('plus', 'New tab', () => V.run('tab.new')) })
  Virk.register('home', { render: () => btn(h('span', { html: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2.8 7.4 8 3l5.2 4.4V13H9.6V9.8H6.4V13H2.8z"/></svg>', style: { display: 'flex' } }), 'Home', () => V.run('page.home')) })
  Virk.register('ai', {
    render: () => btn('sparkle', 'AI sidebar', () => V.run('ai.toggle')),
    update(el) { el.classList.toggle('on', !!state.aiOpen); el.style.display = (S().ai || {}).enabled === false ? 'none' : '' },
  })
  Virk.register('screenshot', { render: () => btn('download', 'Screenshot', () => V.run('page.screenshot')) })
  Virk.register('title', { small: false, render: () => h('div', { class: 'item-text', style: { flex: '1' } }), update(el, { tab }) { el.textContent = tab ? tab.title : '' } })
  Virk.register('status', { small: false, render: () => h('div', { class: 'item-text', style: { flex: '1' } }), update(el, { tab }) { el.textContent = (tab && tab.hoverUrl) || '' } })
  Virk.register('mode', { render: () => h('span', { class: 'pill' }), update(el) { el.style.display = state.vim ? '' : 'none'; el.textContent = state.mode.toUpperCase() } })
  Virk.register('zoom', { render: () => h('button', { class: 'btn pill', onclick: () => V.run('zoom.reset') }), update(el, { tab }) { const z = tab ? Math.round(tab.zoom * 100) : 100; el.style.display = z === 100 ? 'none' : ''; el.textContent = z + '%' } })
  Virk.register('shield', { render: () => btn('shield', 'Blocked on this page', () => V.run('adblock.toggleSite')), update(el, { tab }) { const n = tab ? tab.blocked : 0; el.title = `${n} blocked — click to toggle for this site`; if (el._n !== n) { el._n = n; el.replaceChildren(icon('shield'), n ? h('span', { style: { fontSize: '10px' } }, n) : '') } } })
  Virk.register('bookmark', { render: () => btn('star', 'Bookmark', () => V.run('bookmark.toggle')), update(el, { tab }) { el.classList.toggle('on', !!(tab && tab.bookmarked)); el.firstChild.setAttribute('fill', tab && tab.bookmarked ? 'currentColor' : 'none') } })
  Virk.register('reader', { render: () => btn('reader', 'Reader view', () => V.run('reader.toggle')), update(el, { tab }) { el.classList.toggle('on', !!(tab && tab.reader)) } })
  Virk.register('clock', { render: () => h('span', { class: 'item-text' }), update(el) { const f = () => { el.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }; f(); clearInterval(el._t); el._t = setInterval(f, 15000) } })
  Virk.register('bookmarks', {
    small: false,
    render() { const el = h('div', { class: 'bm-bar' }); V.call('bookmarks').then((list) => {
      const bar = list.filter((b) => /^bookmarks bar/i.test(b.folder || '') || !b.folder).slice(0, 30)
      el.replaceChildren(...bar.map((b) => h('button', { class: 'btn', title: b.url, onclick: (e) => V.call('navigate', b.url, { newTab: e.metaKey }) }, h('span', {}, b.title || b.url))))
    }); return el },
  })

  // ---------- bookmarks bar ----------
  const FOLDER = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2 4.2c0-.6.4-1 1-1h3.2l1.4 1.5H13c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z"/></svg>'
  function bmFav(url) {
    let host = ''
    try { host = new URL(url).hostname } catch {}
    const known = state.tabs.find((t) => t.favicon && (() => { try { return new URL(t.url).hostname === host } catch { return false } })())
    if (known) { const img = h('img', { src: known.favicon }); img.onerror = () => img.replaceWith(icon('globe', 14)); return img }
    if (!host) return icon('globe', 14)
    const img = h('img', { src: `https://${host}/favicon.ico` })
    img.onerror = () => img.replaceWith(icon('globe', 14))
    return img
  }
  async function renderBookmarks() {
    const el = $('#bookmarks')
    const on = ui().bookmarksBar !== false
    body.classList.toggle('show-bm', on)
    if (!on) { reportViewport(); return }
    const all = await V.call('bookmarks')
    const isBar = (f) => /^bookmarks bar$/i.test(f || '') || !f
    const items = []
    // sub-folders of the bar first, then other top-level folders behind "Other"
    const subs = [...new Set(all.map((b) => b.folder || '').filter((f) => /^bookmarks bar\//i.test(f)).map((f) => f.split('/').slice(0, 2).join('/')))]
    for (const f of subs) {
      const b = h('button', { class: 'bm folder', title: f.split('/')[1] }, h('span', { html: FOLDER, style: { display: 'flex' } }), h('span', {}, f.split('/')[1]))
      b.onclick = () => { const r = b.getBoundingClientRect(); V.call('bookmarkMenu', f, r.left, r.bottom + 4) }
      items.push(b)
    }
    for (const bk of all.filter((b) => isBar(b.folder))) {
      const b = h('button', { class: 'bm', title: (bk.title || '') + '\n' + bk.url }, bmFav(bk.url), h('span', {}, bk.title || bk.url.replace(/^https?:\/\/(www\.)?/, '')))
      b.addEventListener('click', (e) => V.call('navigate', bk.url, { newTab: e.metaKey, background: e.metaKey && !e.shiftKey }))
      b.addEventListener('auxclick', (e) => { if (e.button === 1) V.call('navigate', bk.url, { newTab: true, background: true }) })
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); V.call('bookmarkContext', bk.id) })
      items.push(b)
    }
    const others = [...new Set(all.map((b) => (b.folder || '').split('/')[0]).filter((f) => f && !/^bookmarks bar$/i.test(f)))]
    if (!items.length) items.push(h('span', { class: 'hint' }, 'Bookmark a page with ⌘D and it shows up here. Drag links here too.'))
    if (others.length) {
      const more = h('button', { class: 'bm folder more', title: 'Other bookmarks' }, h('span', { html: FOLDER, style: { display: 'flex' } }), h('span', {}, 'Other'))
      more.onclick = () => { const r = more.getBoundingClientRect(); V.call('bookmarkMenu', others.length === 1 ? others[0] : '', r.left, r.bottom + 4) }
      items.push(more)
    }
    el.replaceChildren(...items)
    reportViewport()
  }
  {
    const el = $('#bookmarks')
    el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/uri-list')) { e.preventDefault(); el.classList.add('drop') } })
    el.addEventListener('dragleave', () => el.classList.remove('drop'))
    el.addEventListener('drop', (e) => {
      e.preventDefault(); el.classList.remove('drop')
      const url = (e.dataTransfer.getData('text/uri-list') || '').split('\n')[0].trim()
      const t = state.tabs.find((x) => x.url === url)
      if (url) V.call('bookmarkDrop', url, t ? t.title : e.dataTransfer.getData('text/plain'))
    })
  }
  V.on('bookmarks', () => { renderBookmarks(); if ((ui().items || []).includes('bookmarks')) build() })

  // ---------- building the bar ----------
  let built = []
  function build() {
    if (!Virk.settings) return
    const bar = $('#bar')
    bar.replaceChildren()
    built = []
    const vert = vertical()
    const widgetDefs = new Map(Virk.widgets.items.map((w) => [w.id, w]))
    let row = null
    for (const name of ui().items || []) {
      let def = Virk.items.get(name)
      if (!def && widgetDefs.has(name)) def = widgetItem(widgetDefs.get(name))
      if (!def) continue
      let el
      try { el = def.render(ctx()) } catch (e) { console.error('[virk] item', name, e); continue }
      if (!el) continue
      el.classList.add('item', 'item-' + name)
      built.push({ name, def, el })
      if (vert && def.small !== false) {
        if (!row) { row = h('div', { class: 'row' }); bar.append(row) }
        row.append(el)
      } else { row = null; bar.append(el) }
    }
    // widgets not placed anywhere go at the end
    for (const [id, w] of widgetDefs) if (!(ui().items || []).includes(id) && w.auto !== false) {
      const def = widgetItem(w); const el = def.render(ctx()); el.classList.add('item', 'item-' + id); built.push({ name: id, def, el })
      if (vert) { if (!row) { row = h('div', { class: 'row' }); bar.append(row) } row.append(el) } else bar.append(el)
    }
    update()
    reportViewport()
  }
  function widgetItem(w) {
    return {
      render() {
        const b = h('button', { class: 'btn', title: w.title || w.id, html: w.html || w.id })
        if (w.command) b.onclick = () => V.run(w.command)
        return b
      },
    }
  }
  function update() {
    const c = ctx()
    for (const b of built) if (b.def.update) { try { b.def.update(b.el, c) } catch (e) { console.error('[virk] item update', b.name, e) } }
    document.title = (Virk.tab() && Virk.tab().title) || 'Virk'
    body.classList.toggle('vim', state.vim)
  }

  // ---------- settings → CSS ----------
  function applySettings() {
    const u = ui()
    const c = (u.colors || {})[Virk.dark ? 'dark' : 'light'] || {}
    const accent = !c.accent || c.accent === 'system' ? Virk.accent : c.accent
    const v = {
      bar: c.bar, fg: c.fg, muted: c.muted, border: c.border, field: c.field, 'field-focus': c.fieldFocus, hover: c.hover,
      tab: c.tab, 'tab-active': c.tabActive, accent, popup: c.popup, private: c.private,
      font: u.font, mono: u.monoFont, fs: u.fontSize + 'px', radius: u.radius + 'px', 'bar-h': u.barHeight + 'px', 'side-w': u.sidebarWidth + 'px',
      'tab-max': u.tabMaxWidth + 'px', 'tab-min': u.tabMinWidth + 'px', 'url-w': u.urlWidth + '%',
      'bar-bg': u.barBackground || null,
    }
    $('#virk-vars').textContent = ':root{' + Object.entries(v).filter(([, x]) => x != null && x !== '' && !/undefined/.test(x)).map(([k, x]) => `--${k}:${x}`).join(';') + `;color-scheme:${Virk.dark ? 'dark' : 'light'}}`
    $('#virk-user-css').textContent = u.css || ''
    $('#virk-plugin-css').textContent = Virk.widgets.css || ''
    const layout = u.layout || 'top'
    body.className = body.className.replace(/\b(layout-\w+|horizontal|vertical|autohide|lights|dark|private|tabclose-\w+|no-anim|fullscreen)\b/g, '').trim()
    const lights = !state.fullscreen && (u.trafficLights === 'show' || (u.trafficLights === 'auto' && (layout === 'top' || layout === 'left') && !u.autoHide))
    body.classList.add('layout-' + layout, vertical() ? 'vertical' : 'horizontal', 'tabclose-' + (u.tabClose || 'hover'))
    if (u.autoHide && layout !== 'none') body.classList.add('autohide')
    if (lights) body.classList.add('lights')
    if (Virk.dark) body.classList.add('dark')
    if (state.private) body.classList.add('private')
    if (state.fullscreen) body.classList.add('fullscreen')
    if (u.animations === false) body.classList.add('no-anim')
    runPluginJs()
  }
  let ranJs = ''
  function runPluginJs() {
    const sig = JSON.stringify(Virk.widgets.js)
    if (sig === ranJs) return
    if (ranJs && ranJs !== '[]') return location.reload()
    ranJs = sig
    for (const { owner, js } of Virk.widgets.js) { try { new Function('Virk', 'virk', js)(Virk, V) } catch (e) { console.error('[virk] plugin ui js', owner, e) } }
  }

  // ---------- viewport → main process ----------
  let lastVp = ''
  function reportViewport() {
    const r = $('#viewport').getBoundingClientRect()
    const v = { x: r.left, y: r.top, w: r.width, h: r.height, W: innerWidth, H: innerHeight }
    const k = JSON.stringify(v)
    if (k === lastVp) return
    lastVp = k
    V.call('viewport', v)
  }
  new ResizeObserver(reportViewport).observe($('#viewport'))
  addEventListener('resize', () => { reportViewport(); urlApi && urlApi.place() })

  // ---------- infobars & toasts ----------
  function infobar(el) {
    el.classList.add('infobar')
    $('#infobars').append(el)
    return () => el.remove()
  }
  function toast(text, opts = {}) {
    if (opts.error) {
      const close = btn('close', 'Dismiss', () => rm())
      const rm = infobar(h('div', { class: 'error' }, h('span', { class: 'msg' }, text), close))
      return
    }
    const ms = opts.short ? 900 : 1700
    if (urlApi && urlApi.visible && Virk.items.get('url') && (ui().items || []).includes('url')) return urlApi.toast(text, ms)
    const rm = infobar(h('div', {}, h('span', { class: 'msg' }, text)))
    setTimeout(rm, ms + 300)
  }

  // ---------- find in page ----------
  let find = null
  function openFind() {
    if (!find) {
      const input = h('input', { placeholder: 'Find in page', spellcheck: 'false' })
      const count = h('span', { class: 'count' })
      const el = h('div', { class: 'find' }, input, count, btn('back', 'Previous (⇧↩)', () => step(false)), btn('forward', 'Next (↩)', () => step(true)), h('span', { class: 'push' }), btn('close', 'Done (esc)', () => closeFind()))
      const step = (fwd) => input.value && V.call('find', input.value, { forward: fwd, findNext: false })
      input.addEventListener('input', () => { if (input.value) V.call('find', input.value, { findNext: true }); else { V.call('findStop'); count.textContent = '' } })
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); step(!e.shiftKey) }
        if (e.key === 'Escape') { e.preventDefault(); closeFind() }
      })
      find = { el, input, count, step, rm: infobar(el) }
    }
    V.call('focusUi').then(() => { find.input.focus(); find.input.select() })
  }
  function closeFind() { if (!find) return; find.rm(); find = null; V.call('findStop'); V.call('focusPage') }

  // ---------- permission prompts ----------
  const PERM = { media: 'use your camera or microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard', midi: 'use MIDI devices', midiSysex: 'use MIDI devices', openExternal: 'open another app', 'display-capture': 'record your screen', hid: 'use HID devices', serial: 'use serial ports', usb: 'use USB devices', idleDetection: 'know when you are idle', 'window-management': 'manage windows', 'storage-access': 'use its cookies here' }
  function permissionPrompt(p) {
    let what = PERM[p.permission] || `use “${p.permission}”`
    if (p.permission === 'media' && p.media) what = 'use your ' + p.media.map((m) => (m === 'video' ? 'camera' : m === 'audio' ? 'microphone' : m)).join(' and ')
    const remember = h('input', { type: 'checkbox' })
    const answer = (allow) => { rm(); V.call('permission', p.id, allow, remember.checked) }
    const rm = infobar(h('div', {}, h('span', { class: 'msg' }, `${p.origin.replace(/^https?:\/\//, '')} wants to ${what}.`),
      h('label', { class: 'check' }, remember, 'Remember'),
      h('button', { class: 'pbtn', onclick: () => answer(false) }, 'Block'), h('button', { class: 'pbtn primary', onclick: () => answer(true) }, 'Allow')))
  }

  // ---------- command bar (palette) ----------
  let pal = null
  function openPalette(mode = 'all', text = '') {
    if (pal) closePalette()
    V.call('focusUi')
    const input = h('input', { spellcheck: 'false', placeholder: mode === 'tabs' ? 'Search tabs' : 'Search, open, or > run a command' })
    const listEl = h('div', { class: 'list' })
    const hint = h('div', { class: 'hint' }, mode === 'tabs' ? '↩ switch   esc close' : 'Type > for commands   ↩ open   ⌘↩ new tab   esc close')
    const box = h('div', { class: 'popup palette' }, h('div', { class: 'in' }, icon(mode === 'tabs' ? 'tab' : 'search', 18), input), listEl, hint)
    const scrim = h('div', { class: 'scrim dim', onmousedown: () => closePalette(true) })
    overlayRoot.append(scrim, box)
    ovOpen('palette')
    let list = [], sel = 0, req = 0
    pal = { box, scrim, input }
    input.value = mode === 'commands' ? '>' + text : text
    const render = () => { listEl.replaceChildren(...list.map((s, i) => suggestionRow(s, i === sel, () => pickP(s, {})))); const r = listEl.children[sel]; r && r.scrollIntoView({ block: 'nearest' }) }
    async function refresh() {
      const id = ++req
      const q = input.value
      if (mode === 'tabs' || (!q && mode === 'all')) {
        const tq = q.toLowerCase()
        list = state.tabs.filter((t) => !tq || (t.title || '').toLowerCase().includes(tq) || (t.url || '').toLowerCase().includes(tq)).map((t) => ({ type: 'tab', title: t.title, url: t.url, id: t.id, favicon: t.favicon }))
        if (mode === 'all') list = list.filter((t) => t.id !== state.active).slice(0, 8).concat((await V.call('suggest', '')).slice(0, 6))
      } else {
        list = await V.call('suggest', q)
        if (id !== req) return
        sel = 0; render()
        if (!q.startsWith('>')) {
          const remote = await V.call('suggestRemote', q)
          if (id !== req) return
          const have = new Set(list.map((x) => (x.title || '').toLowerCase()))
          list = list.concat(remote.filter((r) => !have.has(r.title.toLowerCase())))
        }
      }
      if (id !== req) return
      sel = 0; render()
    }
    function pickP(s, opts) {
      if (!s) return
      closePalette(false)
      if (s.type === 'tab') return V.call('tabActivate', s.id).then(() => V.call('focusPage'))
      if (s.type === 'command') return V.run(s.url)
      V.call('navigate', s.url, opts)
    }
    input.addEventListener('input', refresh)
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n') || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); sel = Math.min(list.length - 1, sel + 1); render() }
      else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p') || (e.key === 'Tab' && e.shiftKey)) { e.preventDefault(); sel = Math.max(0, sel - 1); render() }
      else if (e.key === 'Enter') { e.preventDefault(); const s = list[sel] || (input.value.trim() && { type: 'url', url: input.value }); pickP(s, { newTab: e.metaKey || e.altKey }) }
      else if (e.key === 'Escape') { e.preventDefault(); closePalette(true) }
    })
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length) })
    refresh()
  }
  function closePalette(focusPage) {
    if (!pal) return
    pal.box.remove(); pal.scrim.remove(); pal = null
    ovClose('palette', focusPage)
  }

  // ---------- address bar focus, peeking ----------
  function focusUrl(edit) {
    const visibleUrl = urlApi && (ui().items || []).includes('url') && ui().layout !== 'none' && !body.classList.contains('bar-hidden')
    if (!visibleUrl) { const t = Virk.tab(); return openPalette('all', edit && t && !isNewTab(t.url) ? t.url : '') }
    if (ui().autoHide) peek(true, 'url')
    V.call('focusUi').then(() => urlApi.focus(edit))
  }
  const peekers = new Set()
  let peekTimer = null
  function peek(on, who = 'edge') {
    if (on) peekers.add(who); else peekers.delete(who)
    const show = peekers.size > 0
    if (show === body.classList.contains('peek')) return
    body.classList.toggle('peek', show)
    if (show) ovOpen('peek'); else ovClose('peek')
  }
  $('#bar').addEventListener('mouseenter', () => { clearTimeout(peekTimer); if (body.classList.contains('peek')) peek(true, 'hover') })
  $('#bar').addEventListener('mouseleave', () => { peek(false, 'hover'); peek(false, 'edge') })

  // ---------- events from the browser ----------
  V.on('settings', (p) => {
    Virk.settings = p.settings; Virk.dark = p.dark; Virk.accent = p.accent; Virk.safe = p.safe
    Virk.widgets = p.widgets || Virk.widgets
    applySettings(); build(); renderBookmarks()
    if (p.safe && !Virk._safeShown) { Virk._safeShown = true; toast('Safe mode: your UI files, config.js and plugins are off. Restart to leave.', { error: true }) }
  })
  V.on('state', (s) => {
    const fsChanged = s.fullscreen !== state.fullscreen || s.private !== state.private
    Object.assign(state, s)
    if (fsChanged && Virk.settings) applySettings()
    update()
  })
  V.on('downloads', (d) => { Virk.downloads = d; update() })
  V.on('focusUrl', (p) => focusUrl(p && p.edit))
  V.on('palette', (p) => openPalette(p.mode, p.text))
  V.on('find', (p) => { if (p.close) return closeFind(); if (!find || p.open) return openFind(); find.step(!p.prev) })
  V.on('findResult', (r) => { if (find) find.count.textContent = r.matches ? `${r.active}/${r.matches}` : 'No matches' })
  V.on('toast', (t) => toast(t.text, t))
  V.on('permission', permissionPrompt)
  V.on('toggleBar', () => { body.classList.toggle('bar-hidden') })
  V.on('fullscreen', (on) => { state.fullscreen = on; applySettings() })
  V.on('peek', (side) => {
    const u = ui()
    if (!u.autoHide || side !== u.layout) return
    peek(true, 'edge')
    clearTimeout(peekTimer)
    peekTimer = setTimeout(() => { if (!$('#bar').matches(':hover')) peek(false, 'edge') }, 1500)
  })

  V.call('ready').then((s) => { Object.assign(state, s); update() })
})()
