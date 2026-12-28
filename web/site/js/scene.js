// The scene moves on its own where CSS has scroll timelines. This file drives the same keyframes
// everywhere else, paints light and dust, and lets the prints lean a little toward the pointer.
import photos, { brush } from './photo.js'

const native = CSS.supports('animation-timeline: view()')
const still = matchMedia('(prefers-reduced-motion: reduce)'), night = matchMedia('(prefers-color-scheme: dark)')
const mouse = matchMedia('(hover: hover) and (pointer: fine)')
const LEAN = 14 // px that the nearest print moves at the edge of the window

// ---- Light and dust -------------------------------------------------------------------------------
// They grow with the scene, and photo.js says what that costs. A canvas keeps the size it was given and
// the graphics chip enlarges it.

/** The colours that the photos throw into the room. All of it is gradient, so a tiny canvas does. */
function light(canvas, strength) {
  const g = sized(canvas, 160, 100, brush)
  if (!g) return
  for (const one of canvas.dataset.light.split(' ')) {
    const [x, y, rx, ry, tone] = one.split(','), glow = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    for (const [at, part] of [[0, 1], [.22, .74], [.44, .42], [.68, .16], [.86, .04], [1, 0]])
      glow.addColorStop(at, tone + Math.round(strength * part * 255).toString(16).padStart(2, '0'))
    g.setTransform(rx * 1.6, 0, 0, +ry, x * 1.6, +y)
    g.fillStyle = glow
    g.fillRect(-1, -1, 2, 2)
  }
}

/** One plane of dust, always the same. Motes are denser along the beam that falls from the upper left. */
const PLANES = [[54, .17, .75, .32, 1.5], [26, .3, .6, .18, 1], [9, 1.1, .16, .09, .5]] // how many, how wide, bright, faint, pixels per px
function dust(canvas) {
  const plane = +canvas.dataset.plane, [n, wide, bright, faint, fine] = PLANES[plane], k = Math.min(fine, devicePixelRatio)
  const w = canvas.offsetWidth * k, h = canvas.offsetHeight * k, g = sized(canvas, w, h), unit = Math.max(w / 160, h / 100)
  if (!g) return
  let seed = 7319 + plane * 977
  const next = most => (seed = seed * 48271 % 2147483647) % most / 100
  g.fillStyle = getComputedStyle(canvas).color
  for (let i = 0; i < n; i++) {
    const x = next(16000), y = next(10000), off = Math.abs((x - 30) * 120 - (y + 10) * 82) / 145.3
    g.globalAlpha = off < 16 || i % 7 === 0 ? bright : faint
    g.beginPath()
    g.arc(w / 2 + (x - 80) * unit, h / 2 + (y - 50) * unit, wide * unit / 2, 0, 7)
    g.fill()
  }
}

/** Paper that closes in from the corners. */
function dusk(canvas) {
  const g = sized(canvas, 160, 100, brush)
  if (!g) return
  g.fillStyle = getComputedStyle(canvas).color
  g.fillRect(0, 0, 160, 100)
  g.globalCompositeOperation = 'destination-in'
  g.setTransform(136, 0, 0, 85, 80, 52)
  const hole = g.createRadialGradient(0, 0, .34, 0, 0, 1)
  hole.addColorStop(0, '#0000'); hole.addColorStop(.49, '#00000073'); hole.addColorStop(1, '#000')
  g.fillStyle = hole
  g.fillRect(-1, -1, 2, 2)
}

function sized(canvas, w, h, tool = canvas => canvas.getContext('2d')) {
  canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h))
  return tool(canvas)
}

// ---- One scene ------------------------------------------------------------------------------------

export default function init(root) {
  if (root.dataset.ready !== undefined) return
  root.dataset.ready = ''
  const html = document.documentElement
  const moving = () => !still.matches && !['calm', 'still'].includes(html.dataset.motion)
  // The admin preview swaps the page under us: a scene that is gone lets go of the window.
  const life = new AbortController(), listen = { passive: true, signal: life.signal }
  let near = false, frame = 0, x = 0, y = 0, toX = 0, toY = 0

  if (moving()) photos(root)

  // Light and dust exist only while the scene is close.
  const air = [...root.querySelectorAll('canvas')]
  const paint = () => {
    const dark = html.dataset.mode === 'dark' || (html.dataset.mode !== 'light' && night.matches)
    for (const canvas of air) {
      if (!near || !canvas.offsetWidth) { if (canvas.width > 1) canvas.width = canvas.height = 1; continue }
      if (canvas.dataset.light) light(canvas, dark ? .42 : .26)
      else if (canvas.dataset.plane) dust(canvas)
      else dusk(canvas)
    }
  }
  let later = 0
  const repaint = () => { clearTimeout(later); later = setTimeout(paint, 160) }
  if (air.length) {
    const colours = new MutationObserver(paint)
    colours.observe(html, { attributes: true, attributeFilter: ['data-mode', 'data-palette'] })
    night.addEventListener('change', paint, listen)
    addEventListener('resize', repaint, listen)
    life.signal.addEventListener('abort', () => colours.disconnect())
  }

  const drive = () => {
    root.toggleAttribute('data-drive', moving())
    const box = root.getBoundingClientRect(), stage = root.querySelector('.scene__stage')
    // The same 0..1 as `animation-range: cover`, which leaves out what a lot of words add to the stage.
    const over = root.dataset.told === undefined ? 0 : stage.offsetHeight - innerHeight
    root.style.setProperty('--y', Math.min(1, Math.max(0, (innerHeight - box.top) / (box.height - over + innerHeight))).toFixed(5))
  }
  const lean = () => {
    x += (toX - x) * .09
    y += (toY - y) * .09
    const done = Math.abs(toX - x) + Math.abs(toY - y) < .05
    root.style.setProperty('--px', x.toFixed(2))
    root.style.setProperty('--py', y.toFixed(2))
    return done
  }
  const tick = () => {
    frame = 0
    if (!root.isConnected) return life.abort()
    if (!native) drive()
    if (!lean()) wake()
  }
  const wake = () => { if (near && !frame) frame = requestAnimationFrame(tick) }

  new IntersectionObserver(([entry]) => {
    if (near !== entry.isIntersecting) { near = entry.isIntersecting; paint() }
    wake()
  }, { rootMargin: '50%' }).observe(root)
  if (!native) {
    drive()
    addEventListener('scroll', wake, listen)
    addEventListener('resize', wake, listen)
    still.addEventListener('change', drive, listen)
  }
  addEventListener('pointermove', e => {
    if (!root.isConnected) return life.abort()
    if (!near || !mouse.matches || !moving()) return
    toX = (.5 - e.clientX / innerWidth) * 2 * LEAN
    toY = (.5 - e.clientY / innerHeight) * 2 * LEAN
    wake()
  }, listen)
}
