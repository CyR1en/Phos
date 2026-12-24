// The darkroom: every `[data-view]` link on the site opens here.
//
// All it needs is in the page: the link's `<img>` gives sources, size and placeholder, and
// `data-tone`, `data-title`, `data-text` and `data-mark` give its light and its words. Links inside the same
// `data-view-set` belong together. While a finger is down nothing is read from the layout:
// handlers do arithmetic and one frame callback writes transforms.

import glass from './glass.js'

const GAP = 24                     // between neighbouring photos, px
const CELL = 34                    // one frame of the strip, px
const IDLE = 2800
const root = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const still = () => reduced.matches || root.dataset.motion === 'still'
const travels = () => !still() && root.dataset.motion !== 'calm'
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
/** Follows the finger less and less the further it goes past an edge. */
const rubber = (d, room) => Math.sign(d) * (1 - 1 / (Math.abs(d) * .55 / room + 1)) * room

let ui                              // elements, built on first use
let now = null                      // what is open: { photos, index, ... }
let ready = false

export default function init() {
  if (!ready) {
    ready = true
    document.addEventListener('click', onLink)
    addEventListener('popstate', follow)
    addEventListener('resize', () => now && measure())
  }
  // The page body was replaced (admin preview): what was open is gone.
  if (now && !document.contains(now.photos[now.index].link)) shut()
  const id = wanted()
  if (!id || now) return
  const link = linkNow(id)
  if (link) arrive(link)
  else old(id, arrive)
}

/** The page was opened with a photo in its address. */
function arrive(link) {
  // Give Back something to return to, unless this entry is already ours after a reload.
  if (history.state?.phos !== 'view') {
    const here = location.pathname + location.search
    history.replaceState(history.state, '', here)
    history.pushState({ phos: 'view' }, '', here + hash(link.dataset.view))
  }
  open(link)
}

// -- Address -----------------------------------------------------------------

const hash = id => '#photo=' + encodeURIComponent(id).replaceAll('%2F', '/')

function wanted() {
  if (!location.hash.startsWith('#photo=')) return ''
  try { return decodeURIComponent(location.hash.slice(7)) } catch { return '' }
}

/** A scene has one arrangement for phones and one for larger screens; only one of them is laid out. */
const laidOut = a => a.getClientRects().length > 0 || !!a.querySelector('img[srcset]')?.getClientRects().length

const linkFor = id => [...document.querySelectorAll('[data-view]')].find(a => a.dataset.view === id && laidOut(a))

/**
 * The same, but nothing for an address of 1.x: that wrote the slash after the folder as `%2F`, which Phos never does. Its
 * names have no ending, so `a%2Fshot.jpg` is what it called the file `shot.jpg.png`, whatever is called `shot.jpg` by now.
 */
const linkNow = id => (/^#photo=[^/]*%2F/i.test(location.hash) ? null : linkFor(id))

/**
 * Hands `then` the link of a photo that 1.x called `id`, if it is on this page: that had the folder in small letters and
 * dashes, and the file without its ending. The photo can have moved since, and another one can have its name, so the
 * server is asked which one it is. Only when it says that 1.x had none of this name, somebody may have written one of
 * today's addresses that way. A photo that is deleted, or a question without an answer, opens nothing.
 */
async function old(id, then) {
  const parts = id.split('/')
  if (parts.length !== 2 || !parts[1]) return
  const copy = `/photos/thumbs/${parts.map(encodeURIComponent).join('/')}.webp`
  const answer = await fetch(copy, { method: 'HEAD' }).catch(() => null)
  const key = answer?.ok && new URL(answer.url).pathname.match(/^\/p\/([^/]+)\//)?.[1]
  // Somebody may have opened a photo meanwhile, or gone somewhere else.
  if ((now && !now.closing) || wanted() !== id) return
  const link = key ? [...document.querySelectorAll('[data-view]')].find(a => laidOut(a) && a.querySelector('img[srcset]')?.getAttribute('srcset').includes(`/p/${key}/`))
    : answer?.status === 404 && !answer.headers.has('X-Phos-Old') ? linkFor(id) : null
  if (link) then(link)
}

/** Back, Forward, or an edited address. */
function follow() {
  // What was still to be written belongs to the entry that was just left.
  clearTimeout(addressTimer)
  const id = wanted(), link = id && linkNow(id)
  // A photo that is not here cannot be shown, and the one before it is not what this address is about.
  if (!link) {
    if (now) now.back = false
    close(false)
    // Only later: WebKit decides about scrolling after this event.
    setTimeout(() => { if (!now) history.scrollRestoration = 'auto' }, 200)
    // Some browsers go back to where the page was before the viewer opened. Stay with the photo.
    if (keep !== null) { const y = keep; keep = null; scrollTo({ top: y, behavior: 'instant' }) }
    if (id) old(id, open)
    return
  }
  // A viewer on its way out is not turned round: the photo opens again.
  const i = now && !now.closing ? now.photos.findIndex(p => p.id === link.dataset.view) : -1
  if (i >= 0) jump(i)
  else open(link)
}

let addressTimer, keep = null
function address() {
  clearTimeout(addressTimer)
  // Browsers refuse more than about a hundred changes in half a minute; scrubbing makes more.
  addressTimer = setTimeout(() => {
    // The state stays what it is: an address typed over an open photo is not an entry of ours to go back from.
    if (now && !now.closing) try { history.replaceState(history.state, '', hash(now.photos[now.index].id)) } catch {}
  }, 180)
}

// -- What the page knows about a photo ----------------------------------------

function onLink(e) {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const link = e.target.closest?.('[data-view]')
  if (!link || !read(link)) return
  e.preventDefault()
  history.scrollRestoration = 'manual'
  history.pushState({ phos: 'view' }, '', hash(link.dataset.view))
  open(link)
}

function read(link) {
  // A link may also hold a soft or decorative copy; the photo is the one with sources.
  const img = link.querySelector('img[srcset]')
  const sources = (img?.getAttribute('srcset') || '').split(',').map(s => s.trim().split(/\s+/))
    .filter(s => s[1]).map(([url, w]) => ({ url, w: parseInt(w) })).sort((a, b) => a.w - b.w)
  if (!sources.length) return null
  const d = link.dataset
  return {
    link, img, sources, id: d.view,
    w: +img.getAttribute('width') || 3, h: +img.getAttribute('height') || 2,
    tone: d.tone || img.style.getPropertyValue('--tone') || getComputedStyle(img).getPropertyValue('--tone') || '#808080',
    focus: img.style.getPropertyValue('--focus') || '50% 50%',
    blur: img.dataset.soft || img.style.backgroundImage || img.parentNode.style.getPropertyValue('--soft') || 'none',
    title: d.title || '', text: d.text || '', alt: img.alt || d.text || d.title || '',
    marks: d.mark ? d.mark.split('|') : [],
  }
}

/** Everything that belongs with `link`, in page order, once each. */
function together(link) {
  const set = link.closest('[data-view-set]')
  const within = set ? `[data-view-set="${CSS.escape(set.dataset.viewSet)}"] [data-view]` : '[data-view]'
  const seen = new Map()
  for (const a of document.querySelectorAll(within)) {
    if (!set && a.closest('[data-view-set]')) continue
    if (a !== link && (seen.has(a.dataset.view) || !laidOut(a))) continue
    const p = read(a)
    if (p) seen.set(p.id, p)
  }
  return [...seen.values()]
}

// -- The room ------------------------------------------------------------------

const ICON = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`

function build() {
  const dialog = document.createElement('dialog')
  dialog.className = 'viewer on-photo'
  dialog.tabIndex = -1
  dialog.setAttribute('aria-label', 'Photo viewer')
  dialog.innerHTML = `
    <div class="viewer__room"><i></i><i></i></div>
    <div class="viewer__box"></div>
    <div class="viewer__stage"><div class="viewer__track"></div></div>
    <p class="viewer__place mark" aria-live="polite"></p>
    <button class="viewer__close viewer__knob glass" type="button" aria-label="Close">${ICON('M6 6l12 12M18 6L6 18')}</button>
    <button class="viewer__prev viewer__knob glass" type="button" aria-label="Previous photo">${ICON('M14.5 5l-7 7 7 7')}</button>
    <button class="viewer__next viewer__knob glass" type="button" aria-label="Next photo">${ICON('M9.5 5l7 7-7 7')}</button>
    <div class="viewer__foot">
      <div class="viewer__words"><p class="viewer__title"></p><p class="viewer__text"></p></div>
      <div class="viewer__strip" role="slider" tabindex="0" aria-label="Photo" aria-valuemin="1"><div class="viewer__cells"></div></div>
      <p class="viewer__marks mark"></p>
    </div>`
  document.body.append(dialog)
  glass(dialog)
  const $ = c => dialog.querySelector('.viewer__' + c)
  ui = { dialog, room: $('room'), glow: [...$('room').children], box: $('box'), stage: $('stage'), track: $('track'), place: $('place'), prev: $('prev'), next: $('next'), title: $('title'), text: $('text'), words: $('words'), marks: $('marks'), strip: $('strip'), cells: $('cells') }
  $('close').onclick = () => close()
  ui.prev.onclick = () => go(-1)
  ui.next.onclick = () => go(1)
  dialog.addEventListener('cancel', e => { e.preventDefault(); close() })
  // This comes a moment after closing. By then the viewer may be open again with another photo.
  dialog.addEventListener('close', () => { if (now && !dialog.open) { if (!now.closing) leave(); shut() } })
  dialog.addEventListener('keydown', onKey)
  dialog.addEventListener('wheel', onWheel, { passive: false })
  dialog.addEventListener('pointermove', e => e.pointerType === 'mouse' && wake(), { passive: true })
  dialog.addEventListener('focusin', wake)
  // A browser that follows a new `#photo=` moves the focus to that link once the viewer is open. Keys must keep working here.
  dialog.addEventListener('focusout', () => setTimeout(() => {
    if (now && !now.closing && document.hasFocus() && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true })
  }))
  for (const [t, f] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]]) ui.stage.addEventListener(t, f)
  for (const [t, f] of [['pointerdown', scrubDown], ['pointermove', scrubMove], ['pointerup', scrubUp], ['pointercancel', scrubUp]]) ui.strip.addEventListener(t, f)
  // Safari's own pinch would zoom the page underneath.
  dialog.addEventListener('gesturestart', e => e.preventDefault())
}

let idleTimer
function wake() {
  ui.dialog.classList.remove('is-idle')
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    // Someone who is on a control with the keyboard keeps it in sight.
    if (now && !ui.dialog.querySelector('.viewer__knob:focus-visible, .viewer__strip:focus-visible')) ui.dialog.classList.add('is-idle')
  }, IDLE)
}

function open(link) {
  if (now) shut()
  if (!ui) build()
  const photos = together(link)
  const index = Math.max(0, photos.findIndex(p => p.id === link.dataset.view))
  if (!photos.length) return
  now = { photos, index, slides: new Map(), cells: new Map(), closing: false }
  const from = placeOf(photos[index])
  ui.dialog.classList.toggle('is-single', photos.length < 2)
  ui.dialog.classList.remove('is-idle', 'is-zoomed')
  ui.strip.setAttribute('aria-valuemax', photos.length)
  ui.dialog.showModal()
  ui.dialog.focus({ preventScroll: true })
  measure()
  describe()
  wake()
  const slide = now.slides.get(index)
  ui.dialog.animate({ opacity: [0, 1] }, { duration: still() ? 1 : 180 })
  if (!from || !travels()) return hole(photos[index])
  // The photo grows out of its place on the page.
  ui.dialog.getAnimations().forEach(a => a.cancel())
  const ease = 'cubic-bezier(.22,.9,.24,1)'
  now.flight = slide.photo.animate([frameAt(slide, from), { transform: 'none', clipPath: 'inset(0px round 0px)' }], { duration: 480, easing: ease })
  now.flight.onfinish = () => { if (now) now.flight = null }
  ui.room.animate({ opacity: [0, 1] }, { duration: 380, easing: 'ease-out' })
  ui.dialog.classList.add('is-opening')
  setTimeout(() => ui.dialog.classList.remove('is-opening'), 240)
  hole(photos[index])
}

/** Where a photo is on the page right now, or null when it cannot be seen. */
function placeOf(p) {
  if (!p.link.isConnected) return null
  const el = p.img, r = el.getBoundingClientRect()
  if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null
  if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true })) return null
  const css = getComputedStyle(el), at = css.objectPosition.split(' ').map(parseFloat)
  return { x: r.left, y: r.top, w: r.width, h: r.height, px: (at[0] ?? 50) / 100, py: (at[1] ?? 50) / 100, radius: parseFloat(css.borderTopLeftRadius) || 0 }
}

/** The keyframe that lays the slide's photo exactly over `t`, cropped the way the page crops it. */
function frameAt({ at }, t) {
  const s = Math.max(t.w / at.w, t.h / at.h)
  const ox = (t.w - at.w * s) * t.px, oy = (t.h - at.h * s) * t.py
  const inset = [-oy, at.w * s + ox - t.w, at.h * s + oy - t.h, -ox].map(v => (Math.max(0, v) / s).toFixed(2) + 'px').join(' ')
  return { transform: `translate(${t.x + ox - at.x}px, ${t.y + oy - at.y}px) scale(${s})`, clipPath: `inset(${inset} round ${(t.radius / s).toFixed(2)}px)` }
}

/** Leaves an empty place on the page for the photo that is in the viewer. */
function hole(p) {
  now?.hole?.forEach(img => { img.style.visibility = '' })
  if (now) now.hole = p ? [...p.link.querySelectorAll('img')] : null
  if (p) now.hole.forEach(img => { img.style.visibility = 'hidden' })
}

function leave() {
  clearTimeout(addressTimer)
  if (history.state?.phos === 'view') { keep = scrollY; history.back() }
  else if (wanted()) history.replaceState(null, '', location.pathname + location.search)
}

function close(back = true) {
  if (!now || now.closing) return
  now.closing = true
  now.back = back
  stop()
  const p = now.photos[now.index], slide = now.slides.get(now.index)
  let to = travels() ? placeOf(p) : null
  const room = v.room.p, dur = still() ? 1 : to ? 380 : 220
  ui.dialog.classList.add('is-closing')
  if (now.flight) { try { now.flight.commitStyles() } catch {} now.flight.cancel() }
  const from = { transform: getComputedStyle(slide.photo).transform, clipPath: 'inset(0px round 0px)' }
  const ease = 'cubic-bezier(.3,.7,.2,1)'
  if (to) slide.photo.animate([from, frameAt(slide, to)], { duration: dur, easing: ease, fill: 'forwards' })
  else slide.photo.animate({ opacity: [1, 0] }, { duration: dur, fill: 'forwards' })
  const a = ui.room.animate({ opacity: [room, 0] }, { duration: dur, easing: 'ease-out', fill: 'forwards' })
  const mine = now
  a.finished.catch(() => {}).then(() => { if (now === mine) { if (now.back) leave(); shut() } })
}

function shut() {
  if (!now) return
  const { link } = now.photos[now.index]
  clearTimeout(idleTimer)
  stop()
  hole(null)
  now = null
  if (ui.dialog.open) ui.dialog.close()
  ui.dialog.classList.remove('is-closing', 'is-idle', 'is-zoomed')
  ui.dialog.getAnimations({ subtree: true }).forEach(a => a.cancel())
  ui.track.replaceChildren()
  ui.cells.replaceChildren()
  if (link.isConnected) link.focus({ preventScroll: true })
}

// -- Layout: read once, on opening and on resize --------------------------------

function measure() {
  const b = ui.box.getBoundingClientRect()
  now.box = { x: b.left, y: b.top, w: b.width, h: b.height }
  now.W = innerWidth
  now.H = ui.dialog.clientHeight
  now.step = now.W + GAP
  now.half = Math.ceil(ui.strip.clientWidth / CELL / 2) + 1
  now.dpr = navigator.connection?.saveData ? 1 : Math.min(devicePixelRatio || 1, 3)
  for (const s of now.slides.values()) s.el.remove()
  now.slides.clear()
  rest()
  v.track.p = v.track.to = -now.index * now.step
  v.strip.p = v.strip.to = now.index
  around(now.index)
  frames()
  paint()
}

function fit(p) {
  const { box } = now, s = Math.min(box.w / p.w, box.h / p.h, 1)
  const w = p.w * s, h = p.h * s
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

function slideFor(i) {
  const have = now.slides.get(i)
  if (have || !now.photos[i]) return have
  const p = now.photos[i], at = fit(p), el = document.createElement('div'), photo = document.createElement('div')
  el.className = 'viewer__slide'
  photo.className = 'viewer__photo'
  el.style.transform = `translate(${i * now.step + at.x}px, ${at.y}px)`
  photo.style.cssText = `width:${at.w}px;height:${at.h}px;background-image:${p.blur}`
  const slide = { i, p, at, el, photo, has: 0 }
  if (p.img.complete && p.img.naturalWidth) {
    // Already decoded for the page, so it paints in the very next frame.
    const img = new Image()
    img.src = p.img.currentSrc
    img.alt = ''
    photo.append(img)
    slide.has = p.sources.find(s => new URL(s.url, location).href === p.img.currentSrc)?.w ?? 0
  }
  el.append(photo)
  ui.track.append(el)
  now.slides.set(i, slide)
  return slide
}

/** Keeps the photos next to `i` in the room and lets the others go. */
function around(i) {
  for (let k = i - 1; k <= i + 1; k++) slideFor(k)
  for (const [k, s] of now.slides) if (Math.abs(k - i) > 1 && Math.abs(k - now.index) > 1) { s.el.remove(); now.slides.delete(k) }
  for (const [k, s] of now.slides) {
    if (k === now.index) s.photo.setAttribute('role', 'img'), s.photo.setAttribute('aria-label', s.p.alt || 'Photograph')
    s.el.ariaHidden = k !== now.index
  }
  clearTimeout(now.sharpTimer)
  now.sharpTimer = setTimeout(sharpen, 90)
}

/** Loads the size the screen needs: the photo on show first, then its neighbours. */
async function sharpen() {
  const mine = now
  if (!mine || mine.closing) return
  const at = mine.index
  await sharper(mine.slides.get(at), v.s.to ?? v.s.p)
  if (now !== mine || mine.index !== at) return
  for (const k of [at + 1, at - 1]) sharper(mine.slides.get(k), 1)
}

async function sharper(slide, scale) {
  if (!slide) return
  const need = slide.at.w * scale * now.dpr * .98
  const pick = slide.p.sources.find(s => s.w >= need) ?? slide.p.sources.at(-1)
  if (pick.w <= slide.has || pick.w <= slide.asked) return
  slide.asked = pick.w
  const img = new Image()
  img.alt = ''
  img.src = pick.url
  try { await img.decode() } catch { slide.asked = 0; return }
  if (pick.w <= slide.has || !slide.el.isConnected) return
  slide.has = pick.w
  const old = [...slide.photo.children]
  slide.photo.append(img)
  // The decoded photo covers the softer one before that goes, so nothing flashes.
  requestAnimationFrame(() => requestAnimationFrame(() => old.forEach(o => o.remove())))
}

// -- Words and strip -----------------------------------------------------------

function describe() {
  const { photos, index } = now, p = photos[index], n = photos.length
  ui.place.textContent = n > 1 ? `${index + 1} of ${n}` : ''
  ui.title.textContent = p.title
  ui.text.textContent = p.text
  ui.words.hidden = !p.title && !p.text
  ui.marks.replaceChildren(...p.marks.map(m => Object.assign(document.createElement('span'), { textContent: m })))
  ui.prev.disabled = index === 0
  ui.next.disabled = index === n - 1
  ui.strip.setAttribute('aria-valuenow', index + 1)
  ui.strip.setAttribute('aria-valuetext', `${index + 1} of ${n}${p.title ? ', ' + p.title : ''}`)
  now.lamp = now.lamp ? 0 : 1
  ui.glow[now.lamp].style.setProperty('--tone', p.tone)
  ui.glow[now.lamp].style.opacity = 1
  ui.glow[1 - now.lamp].style.opacity = 0
}

function frames() {
  const { photos, cells, half } = now, mid = Math.round(v.strip.p)
  if (photos.length < 2) return
  for (let i = Math.max(0, mid - half); i <= Math.min(photos.length - 1, mid + half); i++) {
    if (cells.has(i)) continue
    const p = photos[i], cell = new Image(), loaded = p.img.complete && p.img.naturalWidth
    cell.className = 'viewer__cell'
    cell.alt = ''
    cell.draggable = false
    cell.decoding = 'async'
    cell.src = loaded ? p.img.currentSrc : p.sources[0].url
    cell.style.cssText = `left:${i * CELL}px;object-position:${p.focus};background-image:${p.blur}`
    cells.set(i, cell)
    ui.cells.append(cell)
  }
  for (const [i, cell] of cells) if (Math.abs(i - mid) > half + 4) { cell.remove(); cells.delete(i) }
  if (now.lit !== cells.get(now.index)) {
    now.lit?.classList.remove('is-now')
    now.lit = cells.get(now.index)
    now.lit?.classList.add('is-now')
  }
}

// -- Motion ---------------------------------------------------------------------
// Each value is a critically damped spring that can be caught at any moment and let go again
// with the speed it has.

const value = p => ({ p, v: 0, to: null, w: 17 })
const v = { track: value(0), strip: value(0), x: value(0), y: value(0), s: value(1), room: value(1) }
let raf = 0, last = 0

function aim(key, to, w = 17, speed) {
  const a = v[key]
  a.to = to
  a.w = w
  if (speed !== undefined) a.v = speed
  if (still()) { a.p = to; a.v = 0 }
  run()
}

function set(key, p) { const a = v[key]; a.p = p; a.v = 0; a.to = null; run() }

function run() { if (!raf) { last = 0; raf = requestAnimationFrame(tick) } }
function stop() { cancelAnimationFrame(raf); raf = 0; for (const k in v) { v[k].v = 0; v[k].to = null } }

/** Photo at rest: fitted, not zoomed, lights as they should be. */
function rest() {
  for (const [k, p] of [['x', 0], ['y', 0], ['s', 1], ['room', 1]]) { v[k].p = p; v[k].v = 0; v[k].to = null }
}

function tick(t) {
  raf = 0
  if (!now) return
  const dt = last ? Math.min(.05, (t - last) / 1000) : 1 / 60
  last = t
  let busy = false
  for (const k in v) {
    const a = v[k]
    if (a.to === null) continue
    const d = a.p - a.to, j = a.v + a.w * d, e = Math.exp(-a.w * dt)
    a.p = a.to + (d + j * dt) * e
    a.v = (a.v - a.w * j * dt) * e
    const fine = k === 's' || k === 'room' ? .0008 : k === 'strip' ? .004 : .15
    if (Math.abs(a.p - a.to) < fine && Math.abs(a.v) < fine * 40) { a.p = a.to; a.v = 0; a.to = null } else busy = true
  }
  paint()
  if (busy) raf = requestAnimationFrame(tick)
  else if (!touch) settle()
}

function paint() {
  const slide = now.slides.get(now.index)
  ui.track.style.transform = `translate3d(${v.track.p}px,0,0)`
  if (slide) slide.photo.style.transform = v.s.p === 1 && !v.x.p && !v.y.p ? 'none' : `translate(${v.x.p}px,${v.y.p}px) scale(${v.s.p})`
  if (now.room !== v.room.p) ui.room.style.opacity = now.room = v.room.p
  ui.cells.style.transform = `translate3d(${-(v.strip.p + .5) * CELL}px,0,0)`
  // Photos the track passes on its way must be there too.
  const seen = clamp(Math.round(-v.track.p / now.step), 0, now.photos.length - 1)
  if (seen !== now.seen) { now.seen = seen; slideFor(seen - 1); slideFor(seen); slideFor(seen + 1) }
  if (now.coasting) {
    const i = clamp(Math.round(v.strip.p), 0, now.photos.length - 1)
    if (i !== now.index) show(i)
  }
  if (Math.round(v.strip.p) !== now.mid) { now.mid = Math.round(v.strip.p); frames() }
}

/** Everything has come to rest. */
function settle() {
  now.coasting = false
  ui.dialog.classList.remove('is-moving')
  ui.dialog.classList.toggle('is-zoomed', v.s.p > 1.01)
  around(now.index)
}

// -- Going from photo to photo ----------------------------------------------------

/** Makes photo `i` the current one. The caller decides how the track gets there. */
function select(i) {
  const old = now.slides.get(now.index)
  if (old) old.photo.style.transform = 'none'
  now.index = i
  rest()
  hole(now.photos[i])
  describe()
  address()
  clearTimeout(now.sharpTimer)
  now.sharpTimer = setTimeout(sharpen, 120)
  // While the room is dark, bring the photo's place on the page into view to return to.
  clearTimeout(now.bringTimer)
  now.bringTimer = setTimeout(() => bring(now?.photos[now.index]), 260)
}

function bring(p) {
  if (!p || now.closing || touch) return
  const r = p.link.getBoundingClientRect()
  if (r.top >= 0 && r.bottom <= innerHeight) return
  p.link.scrollIntoView({ block: 'center', behavior: 'instant' })
}

function go(by, speed) {
  if (!now || now.closing) return
  const i = clamp(now.index + by, 0, now.photos.length - 1)
  if (now.flight) now.flight.finish()
  if (i === now.index) {
    // Nothing further: lean against the end and come back.
    aim('track', -i * now.step, 17, speed ?? -by * 900)
    return
  }
  select(i)
  if (!travels()) { v.track.p = -i * now.step; v.track.to = null }
  aim('track', -i * now.step, 15, speed)
  aim('strip', i, 15)
}

/** Straight there, without passing the photos in between. */
function show(i) {
  select(i)
  v.track.p = -i * now.step
  v.track.v = 0
  v.track.to = null
  now.seen = i
  around(i)
}

function jump(i) {
  i = clamp(i, 0, now.photos.length - 1)
  if (i === now.index) return
  if (Math.abs(i - now.index) === 1) return go(i - now.index)
  if (now.flight) now.flight.finish()
  show(i)
  if (Math.abs(v.strip.p - i) > now.half) v.strip.p = i
  aim('strip', i, 15)
}

// -- Zoom --------------------------------------------------------------------------

function most() {
  const s = now.slides.get(now.index)
  return clamp(s.p.sources.at(-1).w / (s.at.w * now.dpr), 2.5, 10)
}

/** How far the photo may move at scale `s` before its edge leaves the edge of the screen. */
function limits(s) {
  const { at } = now.slides.get(now.index), w = at.w * s, h = at.h * s
  const axis = (size, room, start) => size <= room ? [(room - size) / 2 - start, (room - size) / 2 - start] : [room - size - start, -start]
  return { x: axis(w, now.W, at.x), y: axis(h, now.H, at.y) }
}

function zoomAt(x, y, s, w = 15) {
  const { at } = now.slides.get(now.index)
  s = clamp(s, 1, most())
  if (s <= 1.001) { aim('x', 0, w); aim('y', 0, w); aim('s', 1, w); aim('room', 1, w); ui.dialog.classList.remove('is-zoomed'); return }
  const cx = (x - at.x - v.x.p) / v.s.p, cy = (y - at.y - v.y.p) / v.s.p, l = limits(s)
  aim('x', clamp(x - at.x - cx * s, ...l.x), w)
  aim('y', clamp(y - at.y - cy * s, ...l.y), w)
  aim('s', s, w)
  ui.dialog.classList.add('is-zoomed')
}

/** In to where one can see the skin of the photo, or back out. */
function toggleZoom(x, y) {
  const { at } = now.slides.get(now.index)
  if (now.flight) now.flight.finish()
  zoomAt(x, y, (v.s.to ?? v.s.p) > 1.05 ? 1 : Math.max(2.4, now.W / at.w, now.H / at.h))
}

const onPhoto = (x, y) => {
  const { at } = now.slides.get(now.index), px = (x - at.x - v.x.p) / v.s.p, py = (y - at.y - v.y.p) / v.s.p
  return px >= 0 && py >= 0 && px <= at.w && py <= at.h
}

// -- Fingers and mouse ----------------------------------------------------------------

const fingers = new Map()
let touch = null                    // the gesture under way
let tapped = { t: 0, x: 0, y: 0 }, tapTimer

function down(e) {
  if (e.button || !now || now.closing) return
  if (now.flight) now.flight.finish()
  ui.stage.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  grip(e)
}

/** Starts, or starts again when a finger joins or leaves: values are caught where they are. */
function grip(e) {
  for (const k of ['track', 'x', 'y', 's', 'room']) { v[k].v = 0; v[k].to = null }
  const [a, b] = [...fingers.values()]
  const was = touch
  touch = {
    kind: b ? 'pinch' : v.s.p > 1.01 ? 'pan' : 'wait', from: { ...a }, t0: was?.t0 ?? e.timeStamp, moved: was?.moved ?? false, mouse: e.pointerType === 'mouse',
    track: v.track.p, x: v.x.p, y: v.y.p, s: v.s.p, trail: [],
  }
  if (b) {
    touch.moved = true
    touch.mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    touch.span = Math.hypot(a.x - b.x, a.y - b.y) || 1
  }
  ui.dialog.classList.add('is-moving')
}

function move(e) {
  const f = fingers.get(e.pointerId)
  if (!f || !touch || !now || now.closing) return
  f.x = e.clientX
  f.y = e.clientY
  const { at } = now.slides.get(now.index), g = touch
  if (g.kind === 'pinch') {
    const [a, b] = [...fingers.values()]
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, top = most()
    let s = g.s * Math.hypot(a.x - b.x, a.y - b.y) / g.span
    if (s < 1) s = 1 - rubber(1 - s, 1)
    if (s > top) s = top * (1 + rubber(s / top - 1, .6))
    v.s.p = s
    v.x.p = mid.x - at.x - (g.mid.x - at.x - g.x) / g.s * s
    v.y.p = mid.y - at.y - (g.mid.y - at.y - g.y) / g.s * s
    v.room.p = clamp(1 - (1 - s) * 1.4, .2, 1)
    return run()
  }
  const dx = f.x - g.from.x, dy = f.y - g.from.y
  g.trail.push({ t: e.timeStamp, x: f.x, y: f.y })
  if (g.trail.length > 12) g.trail.shift()
  if (g.kind === 'wait') {
    if (Math.hypot(dx, dy) < 7) return
    g.kind = Math.abs(dx) >= Math.abs(dy) ? 'swipe' : 'drop'
    g.from = { x: f.x, y: f.y }     // no jump by the distance it took to decide
    g.moved = true
    return
  }
  if (g.kind === 'pan') {
    if (Math.hypot(dx, dy) > 5) g.moved = true
    const l = limits(v.s.p), hold = (x, [lo, hi], room) => x < lo ? lo + rubber(x - lo, room) : x > hi ? hi + rubber(x - hi, room) : x
    v.x.p = hold(g.x + dx, l.x, now.W)
    v.y.p = hold(g.y + dy, l.y, now.H)
  } else if (g.kind === 'swipe') {
    const p = g.track + dx, lo = -(now.photos.length - 1) * now.step
    v.track.p = p > 0 ? rubber(p, now.W) : p < lo ? lo + rubber(p - lo, now.W) : p
  } else {
    // The photo hangs from the finger, a little smaller the lower it goes.
    const far = Math.max(0, dy) / now.H, s = 1 - Math.min(.45, far * .7)
    v.s.p = s
    v.x.p = f.x - at.x - (g.from.x - at.x) * s
    v.y.p = (dy > 0 ? f.y : g.from.y + rubber(dy, now.H * .4)) - at.y - (g.from.y - at.y) * s
    v.room.p = clamp(1 - far * 1.7, 0, 1)
  }
  run()
}

function speed(trail, t) {
  const recent = trail.filter(p => t - p.t < 90), a = recent[0], b = recent.at(-1)
  if (!a || b.t - a.t < 8) return { x: 0, y: 0 }
  return { x: (b.x - a.x) / (b.t - a.t) * 1000, y: (b.y - a.y) / (b.t - a.t) * 1000 }
}

function up(e) {
  if (!fingers.delete(e.pointerId) || !touch || !now) return
  if (now.closing) { touch = null; return }
  const g = touch, f = { x: e.clientX, y: e.clientY }
  if (fingers.size) return grip(e)
  touch = null
  const sp = speed(g.trail, e.timeStamp), lost = e.type === 'pointercancel'
  if (!g.moved) { run(); return lost ? undefined : tap(f, g, e.timeStamp) }
  if (g.kind === 'pinch' || (v.s.p < .999 && g.kind !== 'drop')) {
    if (v.s.p < .8) return close()
    return zoomAt(f.x, f.y, v.s.p, 18)
  }
  if (g.kind === 'pan') {
    const l = limits(v.s.p)
    for (const k of ['x', 'y']) {
      const to = clamp(v[k].p + sp[k] * .22, ...l[k])
      aim(k, to, v[k].p < l[k][0] || v[k].p > l[k][1] ? 16 : 9, sp[k])
    }
    const s = clamp(v.s.p, 1, most())
    if (s !== v.s.p) zoomAt(f.x, f.y, s, 18)
    return
  }
  if (g.kind === 'swipe') {
    // Only this gesture counts, not what was left of the last one when it was caught in flight.
    const land = f.x - g.from.x + sp.x * .16
    const by = Math.abs(land) > now.W * .42 ? -Math.sign(land) : 0
    if (by && now.photos[now.index + by]) return go(by, sp.x)
    return aim('track', -now.index * now.step, 16, sp.x)
  }
  const fell = f.y - g.from.y
  if (!lost && sp.y > -100 && (fell > now.H * .17 || (fell > 24 && sp.y > 520))) return close()
  for (const [k, to] of [['x', 0], ['y', 0], ['s', 1], ['room', 1]]) aim(k, to, 16)
}

function tap(at, g, t) {
  clearTimeout(tapTimer)
  const twice = t - tapped.t < 320 && Math.hypot(at.x - tapped.x, at.y - tapped.y) < 36
  tapped = twice ? { t: 0, x: 0, y: 0 } : { t, ...at }
  if (g.mouse) {
    if (twice) return
    if (onPhoto(at.x, at.y) || v.s.p > 1.01) toggleZoom(at.x, at.y)
    else close()
    return
  }
  if (twice) return toggleZoom(at.x, at.y)
  tapTimer = setTimeout(() => {
    if (!now) return
    if (ui.dialog.classList.contains('is-idle')) wake()
    else { clearTimeout(idleTimer); ui.dialog.classList.add('is-idle') }
  }, 330)
}

// -- Wheel, trackpad and keys -------------------------------------------------------------

let wheelled = 0, wheelRest

function onWheel(e) {
  e.preventDefault()
  if (!now || now.closing || touch) return
  if (now.flight) now.flight.finish()
  const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * unit, dy = e.deltaY * unit
  const zoomed = (v.s.to ?? v.s.p) > 1.01
  // A trackpad sends small, uneven steps, often sideways; a wheel sends big vertical ones.
  const pad = !e.ctrlKey && !e.deltaMode && (dx !== 0 || Math.abs(dy) < 40)
  if (zoomed && pad) {
    const l = limits(v.s.to ?? v.s.p)
    aim('x', clamp((v.x.to ?? v.x.p) - dx, ...l.x), 40)
    aim('y', clamp((v.y.to ?? v.y.p) - dy, ...l.y), 40)
    return
  }
  if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) {
    clearTimeout(wheelRest)
    wheelRest = setTimeout(() => { wheelled = 0 }, 140)
    if (wheelled === null) return
    wheelled += dx
    // One push, one photo, however long the trackpad keeps coasting.
    if (Math.abs(wheelled) > 60) { const by = Math.sign(wheelled); wheelled = null; go(by) }
    return
  }
  const s = (v.s.to ?? v.s.p) * Math.exp(-dy * (e.ctrlKey ? .011 : .0022))
  zoomAt(e.clientX, e.clientY, s, 26)
}

function onKey(e) {
  if (!now || now.closing || e.metaKey || e.ctrlKey || e.altKey) return
  const mid = [now.W / 2, now.box.y + now.box.h / 2], s = v.s.to ?? v.s.p
  const act = {
    ArrowRight: () => go(1), ArrowLeft: () => go(-1), ArrowDown: () => go(1), ArrowUp: () => go(-1),
    PageDown: () => go(1), PageUp: () => go(-1), Home: () => jump(0), End: () => jump(now.photos.length - 1),
    Escape: () => s > 1.01 ? zoomAt(...mid, 1) : close(), '+': () => zoomAt(...mid, s * 1.5), '=': () => zoomAt(...mid, s * 1.5), '-': () => zoomAt(...mid, s / 1.5), 0: () => zoomAt(...mid, 1),
  }[e.key]
  if (act) { e.preventDefault(); act(); wake(); return }
  if (e.key === ' ' && e.target === ui.dialog) { e.preventDefault(); go(e.shiftKey ? -1 : 1) }
}

// -- The strip ----------------------------------------------------------------------------

let scrub = null

function scrubDown(e) {
  if (e.button || !now || now.closing) return
  if (now.flight) now.flight.finish()
  ui.strip.setPointerCapture(e.pointerId)
  const r = ui.strip.getBoundingClientRect()
  scrub = { x: e.clientX, at: v.strip.p, mid: r.left + r.width / 2, moved: false, trail: [] }
  now.coasting = false
  v.strip.to = null
}

function scrubMove(e) {
  if (!scrub || !now) return
  const dx = e.clientX - scrub.x
  if (!scrub.moved && Math.abs(dx) < 4) return
  scrub.moved = true
  scrub.trail.push({ t: e.timeStamp, x: e.clientX, y: 0 })
  if (scrub.trail.length > 12) scrub.trail.shift()
  const p = scrub.at - dx / CELL, end = now.photos.length - 1
  set('strip', p < 0 ? rubber(p, 3) : p > end ? end + rubber(p - end, 3) : p)
  const i = clamp(Math.round(p), 0, end)
  if (i !== now.index) show(i)
  wake()
}

function scrubUp(e) {
  if (!scrub || !now) return
  const g = scrub, end = now.photos.length - 1
  scrub = null
  if (!g.moved) return e.type === 'pointerup' ? jump(Math.round(g.at + (e.clientX - g.mid) / CELL)) : undefined
  const push = -speed(g.trail, e.timeStamp).x / CELL, to = clamp(Math.round(v.strip.p + push * .25), 0, end)
  now.coasting = travels()
  if (!travels() && to !== now.index) show(to)
  aim('strip', to, 8, push)
}
