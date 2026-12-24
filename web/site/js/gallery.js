// The strips on /galleries/ get buttons for a mouse, which cannot push sideways.
//
// The switcher on /photos/all/: another category arrives in place, and the prints both views
// share slide to where they belong. Without this file the same links load the same pages.

import glass from './glass.js'

const root = document.documentElement
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion !== 'full'
const address = () => location.pathname + location.search

let shown = ''
let wired = false
let latest = 0
const pages = new Map()

export default function init(el) {
  if (el.dataset.gallery === 'reels') return el.querySelectorAll('.reel__view').forEach(pulls)
  if (el.dataset.gallery !== 'wall') return
  shown = address()
  centre(el, 'instant')
  watch(el)
  if (wired) return
  wired = true
  document.addEventListener('click', onClick)
  // The page is asked for when a pointer comes near, so the click finds it ready.
  const near = e => { const a = link(e); if (a) load(addressOf(a.href)).catch(() => {}) }
  document.addEventListener('pointerover', near, { passive: true })
  document.addEventListener('focusin', near)
  addEventListener('popstate', () => { if (document.querySelector('.wall') && address() !== shown) go(address(), false) })
}

/** One button at each end of a strip that is longer than the window. The photos are links already, so a keyboard needs neither. */
function pulls(view) {
  const roll = view.querySelector('.reel__roll')
  const make = way => {
    const b = document.createElement('button')
    b.type = 'button'; b.tabIndex = -1; b.hidden = true
    b.className = 'reel__pull glass' + (way < 0 ? ' reel__pull--back' : '')
    b.setAttribute('aria-hidden', 'true')
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'
    b.addEventListener('click', () => roll.scrollBy({ left: way * roll.clientWidth * .72, behavior: calm() ? 'instant' : 'smooth' }))
    view.append(b)
    return b
  }
  const back = make(-1), on = make(1)
  const show = () => { back.hidden = roll.scrollLeft < 8; on.hidden = roll.scrollLeft > roll.scrollWidth - roll.clientWidth - 8 }
  roll.addEventListener('scroll', show, { passive: true })
  new ResizeObserver(show).observe(roll)
  glass(view)
}

const link = e => e.target.closest?.('.switch__link, .wall .bare__link[href^="/photos/all/"]')

function onClick(e) {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = link(e)
  if (!a) return
  e.preventDefault()
  const to = addressOf(a.href)
  if (to !== shown) go(to, true)
}

/** Path and query of a link. The owner's preview stays a preview. */
function addressOf(href) {
  const url = new URL(href)
  if (new URLSearchParams(location.search).get('preview')) url.searchParams.set('preview', 'draft')
  return url.pathname + url.search
}

function load(key) {
  if (!pages.has(key)) {
    const page = fetch(key, { headers: { accept: 'text/html' } }).then(async r => {
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html')
      if (!doc.querySelector('.wall')) throw new Error('not a wall')
      return doc
    })
    page.catch(() => pages.delete(key))
    pages.set(key, page)
    setTimeout(() => pages.delete(key), 60000)
  }
  return pages.get(key)
}

async function go(to, push) {
  const turn = ++latest
  let doc
  try { doc = await load(to) } catch { location.href = to; return }
  if (turn !== latest) return
  const wall = document.querySelector('.wall'), next = document.importNode(doc.querySelector('.wall'), true)
  if (push) history.pushState(null, '', to)
  shown = address()
  const swap = () => {
    const list = wall.querySelector('.switch__list'), at = list?.scrollLeft ?? 0
    const held = document.activeElement?.closest?.('.switch__link')?.getAttribute('href')
    wall.replaceChildren(...next.childNodes)
    document.title = doc.title
    document.body.style.cssText = doc.body.style.cssText
    const now = wall.querySelector('.switch__list')
    if (now) now.scrollLeft = at
    glass(wall)
    watch(wall)
    if (held) [...wall.querySelectorAll('.switch__link')].find(a => a.getAttribute('href') === held)?.focus({ preventScroll: true })
    if (scrollY > 0) scrollTo({ top: 0, behavior: 'instant' })
  }
  if (calm() || !document.startViewTransition) { swap(); centre(wall, 'instant'); return }
  // Prints on screen before and after keep their identity through the change.
  const before = name(wall)
  const t = document.startViewTransition(() => { unname(before); swap(); t.after = name(wall) })
  t.finished.finally(() => unname(t.after ?? []))
  t.ready.catch(() => {})
  centre(wall, 'smooth')
}

function name(wall) {
  const out = []
  for (const a of wall.querySelectorAll('.frame')) {
    const r = a.getBoundingClientRect()
    if (r.top > innerHeight) break
    if (r.bottom < 0) continue
    a.style.viewTransitionName = 'print-' + a.dataset.view.replace(/[^a-zA-Z0-9]/g, '_')
    a.style.viewTransitionClass = 'print'
    out.push(a)
  }
  return out
}

function unname(list) {
  for (const a of list) { a.style.viewTransitionName = ''; a.style.viewTransitionClass = '' }
}

let watcher

/** The switcher turns to glass only while it floats over photographs. */
function watch(wall) {
  watcher?.disconnect()
  const el = wall.querySelector('.switch')
  if (!el) return
  // Held at its resting line, the pane reaches one pixel above the area watched here.
  const line = Math.round(parseFloat(getComputedStyle(el).top) || 0) + 1
  watcher = new IntersectionObserver(([e]) => el.classList.toggle('switch--rest', e.intersectionRatio === 1 || e.boundingClientRect.top > line), { rootMargin: `-${line}px 0px 0px`, threshold: [0, 1] })
  watcher.observe(el)
}

/** Brings the current name into the middle of a switcher wider than the screen. */
function centre(wall, behavior) {
  const list = wall.querySelector('.switch__list'), a = list?.querySelector('[aria-current]')
  if (a && list.scrollWidth > list.clientWidth) list.scrollTo({ left: a.offsetLeft - (list.clientWidth - a.offsetWidth) / 2, behavior })
}
