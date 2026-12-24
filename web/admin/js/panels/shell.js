// The console around the page: the live canvas, the inspector beside it, the dock below, and keys.
import { h, effect, signal, scope, mount, untrack } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { button, iconButton, icon, toast, sheet, finishTyping } from '../lib/ui.js'
import { canvas } from '../lib/canvas.js'
import { publishButton, publishByKey } from './publish.js'
import { showLost } from '../lib/lost.js'
import { shortcuts, mod, shift } from './keys.js'

const phoneSized = matchMedia('(max-width:48rem)')
const go = hash => { location.hash = hash }

export function shell({ places, route }) {
  const hidden = signal(false)           // the inspector is put away
  const module = signal(null)
  const small = signal(phoneSized.matches)
  phoneSized.addEventListener('change', () => small.set(phoneSized.matches))

  const page = canvas({ onPick: region => { fromCanvas = region.id; hidden.set(false); if (location.hash !== region.hash) go(region.hash); else settle() } })
  let fromCanvas = ''
  const whole = h('main', { class: 'whole', hidden: true })
  const body = h('div', { class: 'inspector__body' })
  const place = () => places[route().place]
  const head = () => module()?.head?.(route()) ?? { title: module()?.title ?? place().label }

  const widths = h('div', { class: 'widths', role: 'group', 'aria-label': 'Width of the page' }, ['desktop', 'tablet', 'phone'].map(name =>
    iconButton({ label: { desktop: 'Full width', tablet: 'Tablet width', phone: 'Phone width' }[name], icon: name, pressed: () => page.size() === name, onClick: () => { page.size.set(name) } })))

  const inspector = h('div', { class: 'inspector glass glass--pane', role: 'main', 'aria-label': 'Edit', dataset: { away: () => hidden(), sheet: 'half' } },
    h('div', { class: 'inspector__head' },
      h('div', { class: 'inspector__grip', 'aria-hidden': 'true' }),
      () => head().back && h('a', { class: 'ui-icon-button inspector__back', href: head().back, 'aria-label': 'Back' }, icon('left')),
      h('h1', { class: 'inspector__title', tabindex: '-1' }, () => head().title),
      widths,
      iconButton({ label: () => (hidden() ? 'Show the panel' : 'Hide the panel'), icon: () => (hidden() ? 'left' : 'right'), keys: '\\', class: 'inspector__away', onClick: () => { hidden.update(v => !v) } })),
    body)
  grab(inspector)

  const panel = signal(0)
  new ResizeObserver(() => { if (inspector.offsetWidth) panel.set(inspector.offsetWidth) }).observe(inspector)
  effect(() => {
    small()
    const on = !place().whole && !hidden() && !small()
    page.free.set({ left: 0, top: 0, right: on ? panel() + 14 : 0, bottom: small() ? 84 : 78 })
  })
  effect(() => { if (small()) page.size.set('desktop') })

  // Routes
  let leave = null
  let last = ''
  let key = ''
  effect(() => {
    const params = route()
    const next = [params.place, params.id, ...params.rest].join('/')
    if (next === key) return
    key = next
    const spot = places[params.place]
    untrack(() => enter(spot, params, next))
  })
  function enter(spot, params, id) {
    spot.load().then(m => m.default, error => { console.warn(error.message); return soon(spot) }).then(async m => {
      if (key !== id) return
      finishTyping()
      // Someone on the keyboard stays where the change happened: on the new form's title, or on the row they came from.
      const at = document.activeElement
      const follow = !spot.whole && (at === document.body || body.contains(at) || inspector.firstElementChild.contains(at))
      const from = last
      last = '#/' + id
      leave?.()
      const root = spot.whole ? whole : body
      whole.hidden = !spot.whole
      page.el.hidden = !!spot.whole
      inspector.hidden = !!spot.whole
      document.title = `${m.title ?? spot.label} – ${store.site.peek().identity.name} admin`
      const { value, stop } = scope(() => { module.set(m); return m.mount(root, params) })
      leave = () => { leave = null; stop(); if (typeof value === 'function') value(); root.replaceChildren() }
      body.scrollTop = 0
      if (follow) (body.querySelector(`a[href="${CSS.escape(from)}"]`) ?? inspector.querySelector('.inspector__title')).focus({ preventScroll: true })
      if (follow && body.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' })
      if (spot.whole) page.pause()
      else await page.show(m.page?.(params) ?? spot.page ?? (page.page && page.page !== '/not-found/' ? page.page : '/'))
      if (!spot.whole) settle()
    }).catch(error => { console.error(error); toast('This part of the admin did not open. Reload the page to try again.', { kind: 'error' }) })
  }

  // The form and the page point at the same thing.
  function settle() {
    const { id } = route.peek()
    const part = id && body.querySelector(`[data-part="${CSS.escape(id)}"]`)
    if (part && part.previousElementSibling) part.scrollIntoView({ block: 'start', behavior: 'smooth' })
    const region = module.peek()?.region?.(route.peek()) ?? id
    page.select(region, { reveal: !!region && fromCanvas !== region })
    fromCanvas = ''
  }
  body.addEventListener('focusin', e => {
    if (e.target.matches('input, textarea, select')) e.target.scrollIntoView({ block: 'nearest' })
    const id = e.target.closest('[data-part]')?.dataset.part
    const moment = e.target.closest('[data-at]')?.dataset.at
    if (id && moment !== undefined) page.select(id, { reveal: true, at: +moment })
    else if (id && id !== route.peek().id) page.select(id, { reveal: true })
  })

  // Trouble with saving is said once, where it cannot be missed, until it is solved.
  effect(() => { if (store.conflict()) untrack(conflict) })
  const trouble = h('div', { class: 'trouble', role: 'alert' }, () => (store.conflict() || store.trouble()) && h('div', { class: 'trouble__in glass' },
    icon('warning'), h('span', null, h('b', null, 'Not saved. '), store.conflict() ? 'Someone else changed this site. Nothing is saved, and new photos may not show, until you decide.' : store.trouble()),
    store.lost().length > 0 && button({ label: 'See what it was', onClick: showLost }),
    store.conflict() ? button({ label: 'Decide', onClick: conflict }) : (!store.lost().length || store.save() === 'failed') && button({ label: 'Try again', onClick: () => store.flush() })))

  shortcuts({ undo, redo, save, publish: publishByKey, panel: () => hidden.update(v => !v), places: Object.keys(places), back: () => { const b = head().back; if (b && !place().whole) go(b) } })

  return [page.el, whole, inspector, dock({ places, route }), trouble]
}

function undo() { const l = store.undo(); if (l) toast(`Undone: ${l}`, { time: 1800 }) }
function redo() { const l = store.redo(); if (l) toast(`Redone: ${l}`, { time: 1800 }) }
async function save() {
  finishTyping()
  await store.flush()
  if (store.conflict.peek()) conflict()
  else if (!store.unsaved()) toast('Saved to your draft. Visitors see it when you publish.')
  else if (store.apart()) toast(`Saved to your draft, but ${store.apart()}.`)
}

function dock({ places, route }) {
  const links = Object.entries(places).map(([id, p]) => h('a', {
    class: 'bar__link', href: '#/' + id, 'aria-current': () => (route().place === id ? 'page' : null),
    on: { click: e => { if (route.peek().place === id && !route.peek().id) e.preventDefault() } },
  }, icon(p.icon), h('span', null, p.label), id === 'inbox' && (() => store.unread() > 0 && h('span', { class: 'bar__count' }, h('span', { 'aria-hidden': 'true' }, String(store.unread())), h('span', { class: 'ui-hidden' }, `${store.unread()} unread`)))))
  const row = h('div', { class: 'bar__places' }, links)
  effect(() => {
    const { place } = route()
    const el = links[Object.keys(places).indexOf(place)]
    requestAnimationFrame(() => { if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: el.offsetLeft - row.clientWidth / 2 + el.offsetWidth / 2, behavior: 'smooth' }) })
  })
  return h('nav', { class: 'bar glass', 'aria-label': 'Admin' },
    h('div', { class: 'bar__history' },
      iconButton({ label: () => (store.undoLabel() ? `Undo: ${store.undoLabel()}` : 'Undo'), keys: `${mod}Z`, icon: 'undo', disabled: () => !store.canUndo(), onClick: undo }),
      iconButton({ label: () => (store.redoLabel() ? `Redo: ${store.redoLabel()}` : 'Redo'), keys: `${mod}${shift}Z`, icon: 'redo', disabled: () => !store.canRedo(), onClick: redo })),
    row,
    publishButton())
}

let deciding = false
function conflict() {
  if (deciding) return
  deciding = true
  const answer = (which, close) => async () => { await store.resolve(which); close() }, later = () => { deciding = false }
  if (store.outdated.peek()) return void sheet({
    title: 'This window is too old', class: 'ui-sheet--small', onClose: later,
    content: h('p', { class: 'ui-sheet__text' }, 'So many photos were moved since you last worked here that Phos cannot tell which ones your changes are about, so they cannot be saved. Copy the words you still need out of the fields before you load the site as it is now.'),
    actions: close => [button({ label: 'Not yet', onClick: close }), button({ label: 'Load the site as it is now', kind: 'primary', onClick: answer('theirs', close) })],
  })
  sheet({
    title: 'Someone else changed this site', class: 'ui-sheet--small',
    content: h('p', { class: 'ui-sheet__text' }, 'It was saved from another window or device while you were working here. Load that version, or keep yours and replace it. Undo brings yours back if you load the other one.'),
    actions: close => [button({ label: 'Keep mine', onClick: answer('mine', close) }), button({ label: 'Load the other version', kind: 'primary', onClick: answer('theirs', close) })],
    onClose: later,
  })
}

// On a phone the inspector is a sheet: pull its top edge to give the page or the form more room.
function grab(el) {
  const head = el.firstElementChild
  head.addEventListener('pointerdown', e => {
    if (!phoneSized.matches || e.target.closest('a, button')) return
    const start = e.clientY
    const from = el.offsetHeight
    let moved = 0
    head.setPointerCapture(e.pointerId)
    el.dataset.dragging = ''
    const move = ev => { moved = start - ev.clientY; el.style.height = Math.max(72, from + moved) + 'px' }
    const end = () => {
      head.removeEventListener('pointermove', move)
      delete el.dataset.dragging
      el.style.height = ''
      const order = ['low', 'half', 'full']
      const at = order.indexOf(el.dataset.sheet)
      if (Math.abs(moved) < 6) el.dataset.sheet = el.dataset.sheet === 'half' ? 'full' : 'half'
      else el.dataset.sheet = order[Math.min(2, Math.max(0, at + (moved > 0 ? 1 : -1) * (Math.abs(moved) > innerHeight * .4 ? 2 : 1)))]
    }
    head.addEventListener('pointermove', move)
    head.addEventListener('pointerup', end, { once: true })
    head.addEventListener('pointercancel', end, { once: true })
  })
}

const soon = place => ({
  title: place.label,
  mount(root) { return mount(root, h('div', { class: place.whole ? 'soon' : 'form' }, place.whole && h('h1', { class: 'head' }, place.label), h('p', { class: 'quiet' }, 'This part is still being made. It opens here as soon as it is ready.'))) },
})
