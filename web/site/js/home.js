// The parts of the home page that need a hand: the print behind the services, turning the quotes,
// and keyboard focus inside sections that are pinned. Everything here is an addition. The page is
// complete without it.

import photos, { brush, faraway } from './photo.js'

const still = () => document.documentElement.dataset.motion !== 'full' || matchMedia('(prefers-reduced-motion: reduce)').matches

export default function init(root) {
  const work = root.querySelector('.work'), offer = root.querySelector('[data-offer]'), words = root.querySelector('[data-words]'), lit = root.querySelector('.invite--lit')
  if (!still()) {
    root.querySelectorAll('.work, .stack, .invite').forEach(photos)
    root.querySelectorAll('.stack__item:not(:last-child) .stack__soft').forEach(far => faraway(far, far.parentNode.querySelector('.stack__photo')))
  }
  if (lit) rake(lit)
  if (work) followFocus(work)
  if (offer) print(offer)
  if (words) turn(words)
}

// A pinned strip cannot scroll itself, so a photo that gets keyboard focus is brought into view by
// moving the page to the place where the strip shows it.
function followFocus(work) {
  const stage = work.querySelector('.work__stage'), strip = work.querySelector('.work__strip')
  work.addEventListener('focusin', e => {
    if (!e.target.matches(':focus-visible') || !strip.contains(e.target)) return
    // Where the strip scrolls by itself, snapping would pull it back to the photo before.
    if (getComputedStyle(stage).position !== 'sticky') return e.target.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' })
    const at = e.target.getBoundingClientRect(), along = at.left + at.width / 2 - strip.getBoundingClientRect().left
    // Words that stand above the photos have to pass first.
    const over = Math.max(0, stage.offsetHeight - innerHeight)
    const travel = strip.offsetWidth - innerWidth, runway = work.offsetHeight - innerHeight - over
    if (travel <= 0) return
    const part = Math.min(1, Math.max(0, (along - innerWidth / 2) / travel))
    scrollTo({ top: work.getBoundingClientRect().top + scrollY + over + part * runway, behavior: 'smooth' })
  })
}

// One tall print behind the list of services. It shows the photo of the name you point at or focus,
// racking it into focus, and lies a little deeper than the type: it drifts against the pointer and
// the scroll. A white copy of the names is kept exactly over the real ones inside the print.
function print(offer) {
  const wide = matchMedia('(min-width: 60rem) and (hover: hover) and (pointer: fine)')
  const body = offer.querySelector('.offer__body'), items = [...offer.querySelectorAll('.offer__item')]
  let sheet, far, copy, twins, shots, active = -1, top = 1, frame = 0, seen = false
  let x = 0, y = 0, toX = 0, toY = 0, left = 0, above = 0, slack = 0, held = 0

  const build = () => {
    offer.classList.add('is-print')
    offer.style.setProperty('--total', Math.max(...items.map(i => parseFloat(getComputedStyle(i.querySelector('.offer__link')).getPropertyValue('--run')) || 1)))
    offer.style.setProperty('--rows', items.length)
    sheet = document.createElement('div')
    sheet.className = 'offer__print on-photo'
    sheet.setAttribute('aria-hidden', 'true')
    sheet.inert = true
    far = document.createElement('div')
    far.className = 'offer__far'
    shots = items.map(i => {
      const img = i.querySelector('.offer__photo').cloneNode()
      img.className = 'offer__shot'
      img.sizes = '66vh'
      far.append(img)
      return img
    })
    copy = body.cloneNode(true)
    copy.classList.add('offer__copy')
    copy.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'))
    copy.querySelectorAll('.offer__photo').forEach(n => n.remove())
    twins = [...copy.querySelectorAll('.offer__item')]
    sheet.append(far, copy)
    offer.append(sheet)
    active = -1
    show(0)
    measure()
  }
  const clear = () => {
    offer.classList.remove('is-print')
    items.forEach(i => i.classList.remove('is-on'))
    sheet?.remove()
    sheet = undefined
  }
  const show = i => {
    if (i === active) return
    const first = active < 0
    active = i
    // The names stay white on the print, so a bright photo gets more shade.
    sheet.style.setProperty('--bright', items[i].querySelector('.offer__link').style.getPropertyValue('--bright') || 0)
    ;[items, twins].forEach(list => list.forEach((n, k) => n.classList.toggle('is-on', k === i)))
    shots[i].style.zIndex = Math.min(++top, 8)
    if (top > 8) { shots.forEach((s, k) => { s.style.zIndex = k === i ? 2 : 1 }); top = 2 }
    if (!first && !still()) shots[i].animate([{ opacity: 0, filter: 'blur(26px)' }, { opacity: 1, filter: 'blur(12px)', offset: .4 }, { opacity: 1, filter: 'blur(0)' }], { duration: 620, easing: 'cubic-bezier(.16,1,.3,1)' })
  }
  const measure = () => {
    if (!sheet) return
    left = sheet.offsetLeft
    above = sheet.offsetTop
    // A list much longer than the window takes the print along.
    slack = Math.max(0, offer.clientHeight - sheet.offsetHeight - above * 2)
    copy.style.width = offer.clientWidth + 'px'
    copy.style.height = offer.clientHeight + 'px'
    aim()
  }
  const draw = () => {
    sheet.style.transform = `translate3d(${x}px, ${y + held}px, 0)`
    copy.style.transform = `translate3d(${-left - x}px, ${-above - y - held}px, 0)`
    far.style.transform = `translate3d(${x * .7}px, ${y * .5}px, 0)`
  }
  let pointer = 0
  const aim = () => {
    if (!sheet) return
    const box = offer.getBoundingClientRect(), off = (box.top + box.height / 2 - innerHeight / 2) / innerHeight
    held = Math.min(slack, Math.max(0, -box.top))
    toX = still() ? 0 : pointer * -30
    toY = still() ? 0 : Math.max(-1, Math.min(1, off)) * -46
    frame ||= requestAnimationFrame(step)
  }
  const step = () => {
    frame = 0
    if (!sheet) return
    x += (toX - x) * .12
    y += (toY - y) * .2
    if (Math.abs(toX - x) + Math.abs(toY - y) > .2) frame = requestAnimationFrame(step)
    else { x = toX; y = toY }
    draw()
  }

  offer.addEventListener('pointermove', e => {
    if (!sheet || e.pointerType === 'touch') return
    pointer = e.clientX / innerWidth * 2 - 1
    const over = items.findIndex(i => i.contains(e.target))
    if (over >= 0) show(over)
    aim()
  }, { passive: true })
  offer.addEventListener('focusin', e => {
    const i = items.findIndex(n => n.contains(e.target))
    if (sheet && i >= 0) show(i)
  })
  const scrolled = () => {
    if (!offer.isConnected) return removeEventListener('scroll', scrolled)
    if (seen) aim()
  }
  addEventListener('scroll', scrolled, { passive: true })
  new IntersectionObserver(all => { seen = all.at(-1).isIntersecting }).observe(offer)
  new ResizeObserver(measure).observe(offer)
  const fit = () => { if (wide.matches && !sheet) build(); else if (!wide.matches && sheet) clear() }
  wide.addEventListener('change', fit)
  fit()
}

// The light that crosses the last photo. The night is a sheet 350 vw long with two openings, a slit and
// then everything: the front edge of each is crisp, the back is soft. The flare is the same sheet in
// the photo's own colour. Both are only gradients, so a small canvas holds them. Where nothing moves
// they stay empty, and the photo is lit as the style sheet says.
const NIGHT = [[118, 0], [132, .3], [148, .72], [172, .955], [206, .955], [222, .5], [233, 0], [240, 0], [243, .955]]
const FLARE = [[84, 0], [122, .46], [150, 0], [218, 0], [238, .62], [243, 0]]
function rake(lit) {
  const paint = (canvas, stops, colour, under) => {
    const w = 3.5 * innerWidth, h = lit.firstElementChild.offsetHeight, g = brush(canvas)
    canvas.width = 1400; canvas.height = 100
    g.setTransform(1400 / w, 0, 0, 100 / h, 0, 0)
    // As CSS lays out `linear-gradient(98deg)`.
    const a = 98 * Math.PI / 180, x = Math.sin(a), y = -Math.cos(a), half = (w * x + h * y) / 2
    const sheet = g.createLinearGradient(w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half)
    for (const [at, part] of stops) sheet.addColorStop(at / 100 * innerWidth / (2 * half), colour + Math.round(part * 255).toString(16).padStart(2, '0'))
    if (under) { g.fillStyle = under; g.fillRect(0, 0, w, h) }
    g.fillStyle = sheet
    g.fillRect(0, 0, w, h)
  }
  const tone = lit.style.getPropertyValue('--tone').trim()
  const both = () => {
    const moves = CSS.supports('animation-timeline: view()') && CSS.supports('animation-range: contain 0% contain 100%') && !still()
    lit.toggleAttribute('data-lit', moves)
    if (!moves) return lit.querySelectorAll('canvas').forEach(c => { c.width = 1 })
    paint(lit.querySelector('.invite__night'), NIGHT, '#000000')
    paint(lit.querySelector('.invite__flare'), FLARE, /^#[0-9a-f]{6}$/i.test(tone) ? tone : '#808080', '#000')
  }
  let later = 0
  both()
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', both)
  addEventListener('resize', () => { clearTimeout(later); later = setTimeout(both, 160) }, { passive: true })
}

// Quotes scroll sideways by themselves. This adds the buttons, and gives the section the height of the quote that is shown,
// where the page alone keeps room for the tallest. The height follows the turn, whether a finger or a button moves it, so there
// is nothing to time, and a turn without motion is a single step. The list itself keeps its size, or browsers stop scrolling
// it: what lies below the quote is clipped, and what comes after moves up. Room that the least height of the section has
// anyway stays free, so that the buttons keep their place under quotes of ordinary length.
function turn(words) {
  const list = words.querySelector('.words__list'), items = [...list.children], bar = words.querySelector('.words__turn')
  if (items.length < 2 || !bar) return
  bar.hidden = false
  words.classList.add('is-turning')
  const buttons = [...bar.querySelectorAll('[data-turn]')]
  let frame = 0, tall = [], most = 0, less = 0
  // The quote a turn began with, how far above the window its beginning was, and how much of that has been made up.
  let from = 0, above = null, made = 0
  // Somebody who comes back is put where they were by the browser, usually before this runs. That place was measured with the
  // quote they had chosen, so it is chosen again, and the page does not move with the height until they touch it.
  let back = performance.getEntriesByType('navigation')[0]?.type !== 'navigate'
  for (const touch of ['wheel', 'pointerdown', 'keydown']) addEventListener(touch, () => { back = false }, { passive: true, once: true })
  const place = () => Math.min(items.length - 1, Math.max(0, list.scrollLeft / (list.clientWidth || 1)))
  const set = at => {
    const i = Math.floor(at), next = tall[i + 1] ?? tall[i]
    less = Math.max(0, most - tall[i] - (next - tall[i]) * (at - i))
    bar.style.marginTop = -less.toFixed(2) + 'px'
    list.style.clipPath = less ? `inset(0 0 ${less.toFixed(2)}px)` : ''
  }
  const draw = () => {
    frame = 0
    const at = place(), now = Math.round(at)
    buttons[0].setAttribute('aria-disabled', now === 0)
    buttons[1].setAttribute('aria-disabled', now === items.length - 1)
    if (at !== from) above ??= Math.max(0, -list.getBoundingClientRect().top)
    set(at)
    // Somebody at the end of a long quote has its beginning above the window. The next one comes in from its own beginning.
    if (above) {
      const to = (above + innerHeight * .12) * Math.min(1, Math.abs(at - from))
      scrollBy({ top: made - to, behavior: 'instant' })
      made = to
    }
    if (Math.abs(at - now) < .01) {
      if (from !== now) try { history.replaceState({ ...history.state, quote: now }, '') } catch {}
      from = now; above = null; made = 0
    }
  }
  const measure = () => {
    const before = most - less, root = document.documentElement
    // Browsers move the page along by themselves, but not all of them.
    root.style.overflowAnchor = 'none'
    requestAnimationFrame(() => { root.style.overflowAnchor = '' })
    words.style.setProperty('--least', '0px')
    const look = getComputedStyle(words), box = list.getBoundingClientRect()
    most = box.height
    const rest = box.top - words.firstElementChild.getBoundingClientRect().top + bar.getBoundingClientRect().height + parseFloat(look.paddingTop) + parseFloat(look.paddingBottom)
    words.style.setProperty('--least', Math.max(0, Math.min(most, parseFloat(look.minHeight) - rest)).toFixed(2) + 'px')
    tall = items.map(i => i.getBoundingClientRect().height)
    set(place())
    // Whoever is reading further down does not notice.
    if (box.top < 0 && !back) scrollBy({ top: most - less - (before || most), behavior: 'instant' })
  }
  list.addEventListener('scroll', () => { frame ||= requestAnimationFrame(draw) }, { passive: true })
  for (const b of buttons) b.addEventListener('click', () => {
    const to = Math.min(items.length - 1, Math.max(0, Math.round(place()) + +b.dataset.turn))
    list.scrollTo({ left: to * list.clientWidth, behavior: still() ? 'auto' : 'smooth' })
  })
  // It measures once now, and again when the type arrives or the window changes.
  const seen = new ResizeObserver(measure)
  items.forEach(i => seen.observe(i.firstElementChild))
  addEventListener('resize', measure, { passive: true })
  if (back && history.state?.quote > 0) {
    from = Math.min(items.length - 1, history.state.quote)
    list.scrollTo({ left: from * list.clientWidth, behavior: 'instant' })
  }
  measure()
  draw()
}
