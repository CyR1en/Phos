// Turns the light on the edge of `.glass` towards the pointer, or lets it drift as you scroll. The glass itself is CSS.
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const seen = new WeakSet(), near = new Set()
const visible = new IntersectionObserver(all => { for (const e of all) e.isIntersecting ? near.add(e.target) : near.delete(e.target) }, { rootMargin: '120px' })

let queued = false, pointer = null, listening = false
function turn() {
  queued = false
  const aims = [...near].map(el => { const b = el.getBoundingClientRect(); return [el, b, pointer ? Math.atan2(pointer.x - b.x - b.width / 2, b.y + b.height / 2 - pointer.y) * 57.2958 : -42 + scrollY * .06] })
  for (const [el, b, a] of aims) {
    el.style.setProperty('--light', a.toFixed(1) + 'deg')
    if (pointer && el.classList.contains('btn')) { el.style.setProperty('--mx', (pointer.x - b.x).toFixed(0) + 'px'); el.style.setProperty('--my', (pointer.y - b.y).toFixed(0) + 'px') }
  }
}
const ask = () => { if (!queued && near.size && !calm.matches) { queued = true; requestAnimationFrame(turn) } }

export default function glass(root) {
  if (!listening) {
    listening = true
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { pointer = { x: e.clientX, y: e.clientY }; ask() } }, { passive: true })
    addEventListener('scroll', ask, { passive: true })
  }
  if (document.documentElement.dataset.glass === 'solid') return
  root.querySelectorAll('.glass').forEach(el => { if (!seen.has(el)) { seen.add(el); visible.observe(el) } })
}
