// The only entry. Everything here enhances a page that already works.
import glass from './glass.js'
import dock from './dock.js'
import air from './air.js'

const features = [
  ['[data-hero]', () => import('./hero.js')],
  ['[data-scene]', () => import('./scene.js')],
  ['[data-home]', () => import('./home.js')],
  ['[data-gallery]', () => import('./gallery.js')],
  ['[data-pages]', () => import('./pages.js')],
]
const report = e => console.error(e)

export function start() {
  glass(document)
  dock(document)
  air(document)
  for (const [hook, load] of features) {
    const found = document.querySelectorAll(hook)
    if (found.length) load().then(m => found.forEach(el => m.default(el))).catch(report)
  }
  // An empty wall may get photos from another category.
  if (document.querySelector('[data-view], [data-gallery=wall]')) import('./viewer.js').then(m => m.default(document)).catch(report)
}

// A page that comes back from the browser's cache has lost its scroll timelines in Safari 27: nothing on it follows
// the scroll any more. base.css takes them away for a moment, and the browser makes new ones. Others keep theirs.
addEventListener('pageshow', e => {
  if (!e.persisted || !('GestureEvent' in window)) return
  const root = document.documentElement
  root.toggleAttribute('data-back', true)
  root.getBoundingClientRect()
  root.toggleAttribute('data-back', false)
})

start()
