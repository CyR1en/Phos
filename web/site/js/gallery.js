// The switcher on /photos/all/: another category arrives in place, and the prints both views
// share slide to where they belong. Without this file the same links load the same pages.

import glass from './glass.js'
import air from './air.js'

const root = document.documentElement
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion !== 'full'
const address = () => location.pathname + location.search
const details = 'link[rel=canonical], meta[name=description], meta[name=robots], meta[property^="og:"], meta[name="twitter:card"]'

let shown = ''
let wired = false
let latest = 0
let restorePrints
const pages = new Map()

export default function init(el) {
  if (el.dataset.gallery !== 'wall') return
  latest++
  shown = address()
  centre(el)
  watch(el)
  if (wired) { pages.clear(); return }
  wired = true
  document.addEventListener('click', onClick)
  // The page is asked for when a pointer comes near, so the click finds it ready.
  const near = e => { const a = link(e); if (a) load(addressOf(a.href)).catch(() => {}) }
  document.addEventListener('pointerover', near, { passive: true })
  document.addEventListener('focusin', near)
  addEventListener('popstate', () => { if (document.querySelector('.wall')) go(address(), false) })
}

const link = e => e.target.closest?.('.switch__link, .wall .bare__link[href^="/photos/all/"]')

function onClick(e) {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = link(e)
  if (!a) return
  e.preventDefault()
  go(addressOf(a.href), true)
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
    const forget = () => { if (pages.get(key) === page) pages.delete(key) }
    page.catch(forget)
    pages.set(key, page)
    setTimeout(forget, 60000)
  }
  return pages.get(key)
}

async function go(to, push) {
  // Choosing the current category again cancels a pending visit, even after Back changed the URL.
  const turn = ++latest, from = location.href
  // Opening a photo adds a history entry without firing popstate.
  const current = () => turn === latest && location.href === from
  if (to === shown) {
    if (push && address() !== to) history.pushState(null, '', to)
    return
  }
  let doc
  try { doc = await load(to) } catch { if (current()) location.href = to; return }
  if (!current()) return
  const wall = document.querySelector('.wall')
  if (!wall) return
  const next = document.importNode(doc.querySelector('.wall'), true)
  const swap = () => {
    const held = document.activeElement?.closest?.('.switch__link')?.getAttribute('href')
    if (push) history.pushState(null, '', to)
    shown = address()
    wall.replaceChildren(...next.childNodes)
    document.title = doc.title
    document.head.querySelectorAll(details).forEach(el => el.remove())
    document.head.append(...Array.from(doc.head.querySelectorAll(details), el => el.cloneNode(true)))
    document.body.style.cssText = doc.body.style.cssText
    centre(wall)
    glass(wall)
    air(wall)
    watch(wall)
    if (held) [...wall.querySelectorAll('.switch__link')].find(a => a.getAttribute('href') === held)?.focus({ preventScroll: true })
    if (scrollY > 0) scrollTo({ top: 0, behavior: 'instant' })
  }
  restorePrints?.()
  if (calm() || !document.startViewTransition) return swap()
  // Prints on screen before and after keep their identity through the change.
  const names = new Map(), saved = []
  const restore = () => {
    if (restorePrints !== restore) return
    restorePrints = null
    for (const [a, name, group] of saved) {
      a.style.viewTransitionName = name
      a.style.viewTransitionClass = group
    }
  }
  restorePrints = restore
  name(wall, names, saved)
  const t = document.startViewTransition(() => {
    if (!current()) return
    swap()
    name(wall, names, saved)
  })
  t.finished.then(restore, restore)
  t.ready.catch(() => {})
}

function name(wall, names, saved) {
  for (const a of wall.querySelectorAll('.frame')) {
    const r = a.getBoundingClientRect()
    if (r.top > innerHeight) break
    if (r.bottom < 0) continue
    const id = a.dataset.view
    if (!names.has(id)) names.set(id, 'print-' + names.size)
    saved.push([a, a.style.viewTransitionName, a.style.viewTransitionClass])
    a.style.viewTransitionName = names.get(id)
    a.style.viewTransitionClass = 'print'
  }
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
function centre(wall) {
  const list = wall.querySelector('.switch__list'), a = list?.querySelector('[aria-current]')
  if (a && list.scrollWidth > list.clientWidth) list.scrollTo({ left: a.offsetLeft - (list.clientWidth - a.offsetWidth) / 2, behavior: 'instant' })
}
