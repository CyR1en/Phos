// Takes the blurred stand-in away once the photo itself is there.
//
// A browser paints whatever grows on screen at the largest size it will reach: 30 to 80 MB of graphics memory on a large
// display. The one exception is a layer that holds a single picture. It stays as large as its file. Anything else in the
// same layer ends that: a stand-in or a plain colour under the photo, a hairline around it, a clipped edge.
export default function photos(root) {
  for (const img of root.querySelectorAll('img')) {
    const own = img.style.backgroundImage, print = img.parentNode, lent = print.style.getPropertyValue('--soft')
    if (img.dataset.soft || !(own || lent)) continue
    img.dataset.soft = own || lent // the viewer opens on it
    const gone = () => { img.dataset.alone = ''; img.style.removeProperty('background-image'); print.classList.add('is-in') }
    const there = () => img.decode().catch(() => {}).then(() => requestAnimationFrame(() => requestAnimationFrame(gone)))
    if (img.complete && img.naturalWidth) there()
    else img.addEventListener('load', there, { once: true })
  }
}

/** For what is soft and enlarged. With eight bits for a colour every step shows as a stripe, so it asks for sixteen. */
export const brush = canvas => canvas.getContext('2d', { colorType: 'float16' })

/** The same photo far out of focus and in the dark. Nothing in it is sharp, so a tiny canvas holds it. */
export async function faraway(canvas, img) {
  const soft = new Image()
  soft.src = (img.dataset.soft || '').slice(5, -2) // url("...")
  if (!await soft.decode().then(() => true, () => false)) return
  canvas.width = 120; canvas.height = Math.round(120 * soft.height / soft.width)
  canvas.style.setProperty('--focus', img.style.getPropertyValue('--focus'))
  const g = brush(canvas)
  if (!g) return
  g.imageSmoothingQuality = 'high'
  g.drawImage(soft, 0, 0, canvas.width, canvas.height)
  g.fillStyle = 'rgb(0 0 0/.58)'
  g.fillRect(0, 0, canvas.width, canvas.height)
}
