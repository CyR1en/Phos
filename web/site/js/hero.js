// Stepping back from the first photograph. Scroll timelines do it alone where a browser has them; elsewhere this writes --t
// and the same keyframes follow. It also lets the wall shift a little with the pointer, as it does when you move your head.
import photos from './photo.js'
import { relight } from './air.js'

const native = CSS.supports('animation-timeline: view()')
const still = matchMedia('(prefers-reduced-motion: reduce)')
const mouse = matchMedia('(hover: hover) and (pointer: fine)')
const LEAN = 11 // px at the edge of the window

export default function hero(root) {
  if (root.dataset.ready !== undefined) return
  root.dataset.ready = ''
  const stage = root.querySelector('.hero__stage'), sky = root.querySelector('.hero__sky'), steps = root.dataset.effect === 'step-back'
  if (steps && !still.matches) photos(root)
  let near = false, frame = 0, x = 0, y = 0, toX = 0, toY = 0

  const drive = () => {
    root.toggleAttribute('data-drive', !still.matches)
    // A first screen that is taller than the window scrolls to its end first.
    const way = root.offsetHeight - stage.offsetHeight, over = stage.offsetHeight - sky.offsetHeight
    if (way > 0) root.style.setProperty('--t', Math.min(1, Math.max(0, (-root.getBoundingClientRect().top - over) / way)).toFixed(4))
    relight()
  }
  const tick = () => {
    frame = 0
    if (!native && steps) drive()
    if (Math.abs(toX - x) + Math.abs(toY - y) > .04) {
      x += (toX - x) * .07; y += (toY - y) * .07
      stage.style.setProperty('--lx', x.toFixed(2)); stage.style.setProperty('--ly', y.toFixed(2))
      relight()
      wake()
    }
  }
  const wake = () => { if (near && !frame) frame = requestAnimationFrame(tick) }
  new IntersectionObserver(([e]) => { near = e.isIntersecting; wake() }, { rootMargin: '20%' }).observe(root)

  if (!native && steps) {
    drive()
    addEventListener('scroll', wake, { passive: true })
    addEventListener('resize', wake, { passive: true })
    still.addEventListener('change', drive)
  }
  if (document.documentElement.dataset.motion === 'full') {
    addEventListener('pointermove', e => {
      if (!near || !mouse.matches || still.matches) return
      root.dataset.lean = ''
      toX = (e.clientX / innerWidth - .5) * -2 * LEAN; toY = (e.clientY / innerHeight - .5) * -2 * LEAN
      wake()
    }, { passive: true })
  }
  // The other prints wait off screen. Fetch them once the first photograph is there, before anybody steps back.
  const fetchRest = () => root.querySelectorAll('.hero__other img').forEach(i => (i.loading = 'eager'))
  document.readyState === 'complete' ? fetchRest() : addEventListener('load', fetchRest, { once: true })
}
