// The live page behind the glass. It shows the draft in an iframe, knows which part of the page is
// which, and trades the page for a fresh one after each save without a flash.
//
//   const c = canvas({ onPick(region) })
//   c.el                       put it in the shell
//   c.show('/about/')          which page
//   c.select('hero', { reveal, at })   outline a region, and scroll to it (or to a moment inside it, 0 to 1)
//   c.size                     signal: 'desktop' | 'tablet' | 'phone'
//   c.free                     signal: { left, top, right, bottom } px covered by panels, for the framed sizes
import { h, signal, effect } from './dom.js'
import { store } from './store.js'

export const NAMES = {
  hero: 'First screen', intro: 'Introduction', work: 'Selected work', collections: 'Collections', services: 'Services', words: 'Kind words', invite: 'Invitation',
}
// Where the page's class is not the name of the part.
const CLASSES = { collections: 'stack', services: 'offer' }
const SIZES = { tablet: [820, 1180], phone: [390, 844] }

// Runs in the page: the frame lines of a viewfinder around the part under the pointer.
const STYLE = `
.phos-frame{position:absolute;z-index:90;pointer-events:none;opacity:0;transition:opacity .16s;display:grid;container-type:size}
.phos-frame[data-on]{opacity:1}
.phos-frame>*{grid-area:1/1;position:sticky;align-self:start}
.phos-frame>i{top:10px;filter:drop-shadow(0 0 1.5px rgb(0 0 0/.55));height:min(100cqh,100vh - 20px);--w:2px;--l:1.75rem;
  background:
  linear-gradient(var(--c) 0 0) 0 0/var(--l) var(--w),linear-gradient(var(--c) 0 0) 0 0/var(--w) var(--l),
  linear-gradient(var(--c) 0 0) 100% 0/var(--l) var(--w),linear-gradient(var(--c) 0 0) 100% 0/var(--w) var(--l),
  linear-gradient(var(--c) 0 0) 0 100%/var(--l) var(--w),linear-gradient(var(--c) 0 0) 0 100%/var(--w) var(--l),
  linear-gradient(var(--c) 0 0) 100% 100%/var(--l) var(--w),linear-gradient(var(--c) 0 0) 100% 100%/var(--w) var(--l);
  background-repeat:no-repeat}
.phos-frame>b{justify-self:start;top:.75rem;margin:.75rem;padding:.3125rem .75rem;border-radius:99px;background:rgb(10 10 10/.82);color:#fff;font:460 .8125rem/1.35 var(--font);letter-spacing:0}
.phos-frame--picked>i{--l:3rem}
.phos-frame--picked>b{display:none}
html{cursor:default}a,button,summary{cursor:default!important}
@media (prefers-reduced-motion:reduce){.phos-frame{transition:none}}
`

/** The editable parts of a page, in document order: { id, name, el, hash }. */
function regionsOf(doc) {
  const out = []
  const add = (id, name, el, hash) => { if (el && !out.some(r => r.el === el)) out.push({ id, name, el, hash }) }
  const page = doc.body?.dataset.page
  if (page === 'home') {
    const site = store.site.peek()
    add('hero', NAMES.hero, doc.querySelector('[data-section=hero], [data-hero], .hero'), '#/home/hero')
    const home = doc.querySelector('[data-home]') ?? doc
    for (const s of site.home.sections) {
      if (!s.enabled) continue
      const el = home.querySelector(`[data-section="${CSS.escape(s.id)}"]`) ?? doc.getElementById(s.id)
        ?? [...home.children].find(c => c.tagName !== 'STYLE' && (c.classList.contains(s.kind) || c.classList.contains(CLASSES[s.kind]) || c.classList.contains('home-' + s.kind) || c.classList.contains('home__' + s.kind)))
      const name = s.kind === 'scene' ? site.home.scenes.find(x => x.id === s.id)?.name || 'Scene' : NAMES[s.kind]
      add(s.id, name, el, '#/home/' + encodeURIComponent(s.id))
    }
  } else if (page === 'about') {
    add('words', 'Name and story', doc.querySelector('.about'), '#/about/words')
    add('gear', 'Gear', doc.querySelector('.barrel, .about__gear'), '#/about/gear')
    add('invite', 'Invitation', doc.querySelector('.about__invite'), '#/about/invite')
  } else if (page === 'contact') add('words', 'Contact page', doc.querySelector('main'), '#/contact')
  else if (page === 'missing') add('missing', 'Page not found', doc.querySelector('main'), '#/settings/missing')
  else if (page === 'galleries') add('galleries', 'Galleries page', doc.querySelector('main'), '#/galleries')
  add('name', 'Site name', doc.querySelector('.mast__name, .mast'), '#/settings/identity')
  add('foot', 'Footer links', doc.querySelector('.foot'), '#/settings/social')
  return out
}

export function canvas({ onPick }) {
  const size = signal('desktop')
  const free = signal({ left: 0, top: 0, right: 0, bottom: 0 })
  const box = h('div', { class: 'canvas__box' })
  const el = h('div', { class: 'canvas', dataset: { size: () => size() } }, box)
  let page = ''
  let live = null            // { frame, doc, win, regions, hover, picked }
  let loading = null
  let again = 0
  let stale = false
  let picked = ''
  let paused = false
  const view = new ResizeObserver(() => fit())
  view.observe(el)

  function fit() {
    const [w, tall] = SIZES[size()] ?? [0, 0]
    const f = free()
    if (!w) {
      // Above a phone's sheet there is little height. Show the page smaller rather than cut off.
      const scale = Math.max(.5, Math.min(1, el.clientHeight / 560)) || 1
      box.style.cssText = scale < 1 ? `width:${100 / scale}%;height:${100 / scale}%;transform:scale(${scale})` : ''
      return
    }
    const roomW = el.clientWidth - f.left - f.right - 32
    const roomH = el.clientHeight - f.top - f.bottom - 28
    const scale = Math.min(1, roomW / w, Math.max(roomH / tall, .5))
    const height = Math.min(tall, roomH / scale)
    box.style.cssText = `width:${w}px;height:${height}px;transform:translate(${f.left + 16 + (roomW - w * scale) / 2}px,${f.top + 14 + (roomH - height * scale) / 2}px) scale(${scale})`
  }
  effect(fit)

  function dress(side) {
    const { doc } = side
    const style = doc.createElement('style')
    style.textContent = STYLE
    doc.head.append(style)
    const make = kind => { const f = doc.createElement('div'); f.className = 'phos-frame ' + kind; f.setAttribute('aria-hidden', 'true'); f.append(doc.createElement('i'), doc.createElement('b')); doc.body.append(f); return f }
    side.hover = make('phos-frame--hover')
    side.picked = make('phos-frame--picked')
    side.regions = regionsOf(doc)
    quiet(side)
    const at = target => side.regions.filter(r => r.el.contains(target)).at(-1)
    doc.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { const r = at(e.target); outline(side, side.hover, r && r.id !== picked ? r : null) } }, { passive: true })
    doc.documentElement.addEventListener('pointerleave', () => outline(side, side.hover, null))
    doc.addEventListener('click', e => {
      e.preventDefault()
      e.stopPropagation()
      const r = at(e.target)
      if (r) { outline(side, side.hover, null); onPick(r) }
    }, true)
    doc.addEventListener('submit', e => e.preventDefault(), true)
    // Shortcuts work wherever the focus is.
    doc.addEventListener('keydown', e => {
      const copy = new KeyboardEvent('keydown', { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true })
      if (!document.body.dispatchEvent(copy)) e.preventDefault()
    })
    new side.win.ResizeObserver(() => { outline(side, side.picked, side.regions.find(r => r.id === picked)); outline(side, side.hover, null) }).observe(doc.body)
  }

  // Where the admin's own dock lies, the site's would only be in the way.
  function quiet(side) {
    side.doc.documentElement.toggleAttribute('data-canvas-full', size.peek() === 'desktop')
    if (!side.quiet) {
      side.quiet = side.doc.createElement('style')
      side.quiet.textContent = '[data-canvas-full] .dock{display:none}'
      side.doc.head.append(side.quiet)
    }
  }

  function outline(side, frame, region) {
    if (!frame) return
    if (!region) { delete frame.dataset.on; return }
    const r = region.el.getBoundingClientRect()
    const pad = r.width >= side.win.innerWidth - 2 ? 10 : -6
    // The panel covers the right of a full page: the frame ends where the page can be seen.
    const seen = size.peek() === 'desktop' ? side.win.innerWidth - free.peek().right : side.win.innerWidth
    const w = Math.max(80, Math.min(r.width, seen - Math.max(r.left, 0)) - pad * 2)
    frame.style.cssText = `left:${Math.max(r.left, 0) + side.win.scrollX + pad}px;top:${r.top + side.win.scrollY + pad}px;width:${w}px;height:${r.height - pad * 2}px`
    // Drawn in the ink of the part itself: white on photos, black on white paper.
    frame.style.setProperty('--c', side.win.getComputedStyle(region.el).color)
    frame.lastChild.textContent = region.name
    frame.dataset.on = ''
  }

  // Scroll is remembered relative to the part at the top of the window, so changes above it do not shift it.
  function place(side) {
    const y = side.win.scrollY
    const r = side.regions.filter(r => r.id !== 'name').map(r => ({ id: r.id, top: r.el.getBoundingClientRect().top + y, height: r.el.offsetHeight })).filter(r => r.top <= y + 1).at(-1)
    return { y, id: r?.id, into: r ? y - r.top : 0, height: r?.height }
  }
  function restore(side, where) {
    const r = side.regions.find(r => r.id === where.id)
    let y = where.y
    if (r) {
      const height = r.el.offsetHeight
      // A pinned part, like the first screen stepping back, keeps the moment it was showing when its length changes.
      const vh = side.win.innerHeight, before = Math.max(0, where.height - vh), room = Math.max(0, height - vh)
      const into = Math.abs(height - where.height) < 2 ? where.into
        : where.into <= before ? (before ? where.into / before * room : 0)
          : room + (where.into - before) / Math.min(where.height, vh) * Math.min(height, vh)
      y = r.el.getBoundingClientRect().top + side.win.scrollY + into
    }
    side.win.scrollTo({ top: y, behavior: 'instant' })
  }

  async function load(keep) {
    if (loading) { stale = true; return loading }
    loading = (async () => {
      const wanted = page
      const url = wanted + (wanted.includes('?') ? '&' : '?') + 'preview=draft'
      const frame = h('iframe', { class: 'canvas__page', src: url, tabindex: '-1', title: 'Your site, with changes that are not published yet', 'data-coming': true })
      box.append(frame)
      const doc = await ready(frame)
      // Nothing came, or not a page of the site: what is there stays, and the page is asked for again until it comes.
      if (!doc?.body?.dataset.page) {
        frame.remove()
        clearTimeout(again)
        again = setTimeout(() => { if (paused) c.behind = true; else load(page === shown) }, 4000)
        return false
      }
      const side = { frame, doc, win: frame.contentWindow, regions: [] }
      dress(side)
      apply(side)
      if (keep && live) restore(side, place(live))
      await settled(side)
      // Entrances were already seen: go straight to their end.
      if (keep) for (const a of doc.getAnimations()) if (a.timeline instanceof side.win.DocumentTimeline) try { a.finish() } catch {}
      if (keep && live) restore(side, place(live))
      outline(side, side.picked, side.regions.find(r => r.id === picked))
      const old = live
      live = side
      // A part that was switched on from its own form comes into view.
      if (keep && old && picked && !old.regions.some(r => r.id === picked)) setTimeout(() => reveal(picked), 80)
      delete frame.dataset.coming
      el.dataset.ready = ''
      if (old) setTimeout(() => old.frame.remove(), 60)
      c.swaps++
      c.last = performance.now()
    })()
    let came = true
    try { came = await loading } catch (error) { console.error(error) } finally { loading = null }
    if (stale) { stale = false; return load(page === shown) }
    if (came !== false) shown = page
  }
  let shown = ''

  function apply(side) {
    const look = store.site.peek()?.look
    if (!look || !side?.doc) return
    for (const k of ['mode', 'palette', 'glass', 'letterforms', 'motion']) side.doc.documentElement.dataset[k] = look[k]
  }

  // `at` (0 to 1) is a moment inside a part that is taller than the window.
  const reveal = (id, at) => {
    const r = live?.regions.find(r => r.id === id)
    if (!r) return
    const { win } = live
    const b = r.el.getBoundingClientRect()
    const vh = win.innerHeight
    // The introduction is best seen halfway, the invitation once its light is on. A short part goes to the middle, a long one to its start.
    const top = at !== undefined ? b.top + Math.max(0, b.height - vh) * at : b.height > vh * 1.3 && r.el.matches('.intro') ? b.top + (b.height - vh) * .5
      : b.height > vh * 1.3 && r.el.matches('.invite') ? b.top + (b.height - vh) * .95 : b.height < vh ? b.top - (vh - b.height) / 2 : b.top
    if (Math.abs(top) < 8) return
    const calm = matchMedia('(prefers-reduced-motion:reduce)').matches || Math.abs(top) > vh * 4
    win.scrollTo({ top: win.scrollY + top, behavior: calm ? 'instant' : 'smooth' })
  }

  effect(() => { const look = store.site()?.look; if (look) apply(live) })
  effect(() => { size(); if (live) quiet(live) })
  effect(() => { free(); if (live) outline(live, live.picked, live.regions.find(r => r.id === picked)) })
  effect(() => { store.savedTick(); if (page && !paused) load(true); else if (page) c.behind = true })

  const c = {
    el, size, free, swaps: 0, last: 0, behind: false,
    get page() { return page },
    get doc() { return live?.doc },
    /** Shows another page, or the same one again. */
    show(next) {
      paused = false
      if (next === page && !c.behind) return loading ?? Promise.resolve()
      const same = next === page
      page = next
      c.behind = false
      if (!same) shown = ''
      return load(same)
    },
    /** Stops refreshing while another place covers the window. */
    pause() { paused = true },
    async select(id, { reveal: go, at } = {}) {
      picked = id
      await loading
      if (!live) return
      outline(live, live.picked, live.regions.find(r => r.id === id))
      if (go) reveal(id, at)
    },
    reveal,
  }
  return c
}

// The parsed page, as soon as there is one: waiting for `load` would wait for every photo.
function ready(frame) {
  return new Promise(resolve => {
    const start = performance.now()
    const look = () => {
      const doc = frame.contentDocument
      if (doc && doc.URL !== 'about:blank' && doc.readyState !== 'loading' && doc.body) resolve(doc)
      else if (performance.now() - start > 15000) resolve(doc)
      else setTimeout(look, 8)
    }
    look()
  })
}

// Good to show: styles and type are in, and the photos in view are decoded. Never waits long.
async function settled({ doc, win }) {
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const sheets = [...doc.querySelectorAll('link[rel=stylesheet]')].map(l => l.sheet ? null : new Promise(r => { l.onload = l.onerror = r }))
  await Promise.race([Promise.all(sheets), wait(2500)])
  const seen = [...doc.images].filter(i => { const b = i.getBoundingClientRect(); return b.bottom > 0 && b.top < win.innerHeight && b.width > 0 })
  await Promise.race([Promise.all([doc.fonts?.ready, ...seen.map(i => { i.loading = 'eager'; return i.decode().catch(() => {}) })]), wait(450)])
  await Promise.race([new Promise(r => win.requestAnimationFrame(() => win.requestAnimationFrame(r))), wait(80)])
}
