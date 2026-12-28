// The light that photos throw on the wall around them. Every photo has a blurred version of 20 pixels in the page already.
// Those are drawn once more, out of focus and at the places where the photos are, on one small canvas behind the whole page,
// and the graphics chip enlarges it. So the light has the colours of each photo at each of its edges, two photos light the
// gap between them together, and all of it takes less memory than a single thumbnail.
//
// On a dark wall it is light. On a white one, where nobody would see that, it is the soft shadow a print has, with a little
// of its colour in it.
import { brush } from './photo.js'

const WIDE = 132 // points of the canvas across the window
const SIDE = 20 // about how many a photo has in its sprite
const REACH = 13 // and how far its light goes beyond the edge

// Scenes have a light of their own, and the other two are pages of one photo that fills the window.
const PHOTOS = 'main img:not(.scene *, .room *, .write *, .stack__item:not(:first-child, :last-child) *)'
const WALLS = '.work__photos a, .wall__rows a, .gal__sequence a' // base.css lets the others step back

const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)')
const sprites = new WeakMap(), near = new Set(), known = new WeakSet()
const strong = new WeakMap() // how much light a photo gives now, 1 for all of its own
const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
let wall, brushed, dark = true, frame = 0, pointed = null

/** Whether the paper is dark, whatever the palette. */
function night() {
  // A colour can be written in many ways. A canvas reads all of them.
  dot.canvas.width = dot.canvas.height = 1
  dot.fillStyle = getComputedStyle(root).backgroundColor
  dot.fillRect(0, 0, 1, 1)
  const [r, g, b] = dot.getImageData(0, 0, 1, 1).data
  return r * .3 + g * .59 + b * .11 < 128
}

/** Photos that slide over one another light only the wall above the first and below the last. The one at the end of the home
    page hangs in the dark until it has reached the top of the window. */
function shines(img, b) {
  if (img.classList.contains('is-off') || !b.width || !b.height) return false
  // Behind a photo that fills the window there is no wall to see.
  if (b.left <= 0 && b.top <= 0 && b.right >= innerWidth && b.bottom >= innerHeight) return false
  const panel = img.closest('.stack__item')
  if (panel) return (b.top > 0 && !panel.previousElementSibling) || (b.bottom < innerHeight && !panel.nextElementSibling)
  return !(b.top > 0 && img.closest('[data-lit]'))
}

/** Three passes of the plainest blur there is look like the finest one. */
function soften(p, w, h) {
  const line = (from, step, n) => {
    const own = new Float32Array(n)
    for (let i = 0; i < n; i++) own[i] = p[from + i * step]
    for (let i = 0; i < n; i++) {
      let sum = 0
      for (let k = -4; k <= 4; k++) sum += own[i + k] ?? 0
      p[from + i * step] = sum / 9
    }
  }
  for (let pass = 0; pass < 3; pass++) for (let c = 0; c < 4; c++) {
    for (let y = 0; y < h; y++) line((y * w) * 4 + c, 4, w)
    for (let x = 0; x < w; x++) line(x * 4 + c, w * 4, h)
  }
}

/** What gets blurred: the small version in the page. A page of very many photos has it only for the first ones, and the others
    are made small here once they have loaded. */
async function small(img, wide, high) {
  const soft = new Image()
  soft.src = (img.dataset.soft || img.style.backgroundImage || '').slice(5, -2) // url("...")
  if (soft.src.startsWith('data:image') && await soft.decode().then(() => true, () => false)) return soft
  if (!img.complete || !img.naturalWidth) return null
  return createImageBitmap(img, { resizeWidth: wide, resizeHeight: high, resizeQuality: 'medium' }).catch(() => null)
}

async function sprite(img) {
  const r = img.width / img.height || 1, wide = Math.max(6, Math.round(SIDE * Math.sqrt(r))), high = Math.max(6, Math.round(SIDE / Math.sqrt(r)))
  const w = wide + REACH * 2, h = high + REACH * 2, paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const soft = await small(img, wide, high)
  if (!soft) return null
  paint.canvas.width = w; paint.canvas.height = h
  paint.drawImage(soft, REACH, REACH, wide, high)
  const from = paint.getImageData(0, 0, w, h).data, p = new Float32Array(from.length)
  for (let i = 0; i < p.length; i += 4) for (let c = 0; c < 4; c++) p[i + c] = from[i + c] / 255 * (c < 3 ? from[i + 3] / 255 : 1)
  soften(p, w, h)
  const both = [new ImageData(w, h), new ImageData(w, h)]
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3]
    if (a < .002) continue
    const grey = (p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11) / a
    const rgb = [0, 1, 2].map(c => Math.max(0, Math.min(1, grey + (p[i + c] / a - grey) * 1.65)))
    const most = Math.max(...rgb, .01)
    // Light: only what is bright shines, and a white studio no more than a lamp, so that words beside it stay easy to read.
    const shine = a ** 1.15 * Math.min(1, most * 1.25) * (.52 + .5 * (most - Math.min(...rgb)) / most)
    for (let c = 0; c < 3; c++) both[0].data[i + c] = rgb[c] / most * 255
    both[0].data[i + 3] = shine * 255
    // Shadow: never black, or a dark photo would leave a smudge. Its colour is as deep as every other's.
    for (let c = 0; c < 3; c++) both[1].data[i + c] = (rgb[c] / most * .5 + .06) * 255
    both[1].data[i + 3] = a ** 1.7 * (.34 + .18 * (1 - grey)) * 255
  }
  return { r, wide, high, w, h, at: both.map(d => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(d, 0, 0); return c }) }
}

function draw() {
  frame = 0
  const { width, height } = brushed.canvas, k = width / innerWidth
  brushed.clearRect(0, 0, width, height)
  brushed.globalCompositeOperation = dark ? 'lighter' : 'source-over'
  const all = [...near].map(img => [img, sprites.get(img), img.getBoundingClientRect()])
  let more = false
  for (const [img, s, b] of all) {
    // The photo somebody points at shines, and the others give less.
    const want = !pointed ? 1 : img === pointed ? 1.35 : .55, now = strong.get(img) ?? 1, next = calm.matches || root.dataset.motion === 'still' || Math.abs(want - now) < .01 ? want : now + (want - now) * .12
    if (next !== now) { strong.set(img, next); more ||= next !== want }
    if (!s || !shines(img, b)) continue
    const x = b.width / s.wide * k, y = b.height / s.high * k, down = dark ? 0 : Math.min(b.height * .07, 34) * k, less = dark ? 0 : .06
    const w = s.w * x * (1 - less), h = s.h * y * (1 - less)
    // More than all of it is a second time on top.
    for (let left = next; left > .001; left--) {
      brushed.globalAlpha = Math.min(1, left)
      brushed.drawImage(s.at[dark ? 0 : 1], (b.left + b.width / 2) * k - w / 2, (b.top + b.height / 2) * k - h / 2 + down, w, h)
    }
  }
  if (more) relight()
}
export const relight = () => { if (brushed) frame ||= requestAnimationFrame(draw) }

// One photo in each frame: a wall that comes into sight brings a dozen, and all of them at once would hold up the scrolling.
const waiting = []
let busy = false
function next() {
  if (busy || !waiting.length) return
  busy = true
  requestAnimationFrame(async () => {
    const img = waiting.shift()
    try { sprites.set(img, await sprite(img)) } catch {}
    if (!sprites.get(img) && !img.complete) img.addEventListener('load', () => { waiting.push(img); next() }, { once: true })
    busy = false
    relight(); next()
  })
}

const eyes = new IntersectionObserver(all => {
  for (const { target, isIntersecting } of all) {
    if (!isIntersecting) { near.delete(target); continue }
    near.add(target)
    if (!sprites.has(target)) { sprites.set(target, null); waiting.push(target) }
  }
  next()
  relight()
}, { rootMargin: '40% 40%' })

/** Everything that hangs inside `area` gets its light. */
export default function air(area = document) {
  if (!wall) {
    const canvas = document.createElement('canvas')
    brushed = dot && brush(canvas)
    if (!brushed) return // The browser has no canvas to give. The page is complete without the light.
    wall = document.createElement('div')
    wall.className = 'air'; wall.setAttribute('aria-hidden', 'true')
    wall.append(canvas); document.body.append(wall)
    // There is none on paper and in forced colours, and it comes back after them.
    const fit = () => { if (wall.clientHeight) { canvas.width = WIDE; canvas.height = Math.max(1, Math.round(WIDE * wall.clientHeight / innerWidth)); relight() } }
    const look = () => { dark = night(); wall.dataset.dark = dark; relight() }
    addEventListener('scroll', relight, { passive: true, capture: true })
    new ResizeObserver(fit).observe(wall)
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
      const point = at => { if (at !== pointed) { pointed = at; relight() } }
      document.addEventListener('pointerover', e => point(e.target.closest?.(WALLS)?.querySelector('img') ?? null), { passive: true })
      document.addEventListener('pointerout', e => { if (!e.relatedTarget) point(null) }, { passive: true }) // out of the window
    }
    new MutationObserver(look).observe(root, { attributes: true, attributeFilter: ['data-mode', 'data-palette'] })
    for (const what of ['(prefers-color-scheme: dark)', '(forced-colors: active)']) matchMedia(what).addEventListener('change', look)
    fit(); look()
  }
  for (const img of area.querySelectorAll(PHOTOS)) if (!known.has(img)) { known.add(img); eyes.observe(img) }
}
