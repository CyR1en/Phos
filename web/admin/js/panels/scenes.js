// Scenes with places but no photos: a new site starts with one. Places are filled in the shape they have.
import { store } from '../lib/store.js'
import { arranged } from '../scene/layouts.js'

/** Whether a layer has a photo that visitors can see, now or as soon as it is developed. */
export const hangs = l => { const p = l.photo && store.photo(l.photo); return !!p && !p.problem }
/** How many photos of a scene visitors can see. */
export const filled = scene => (scene?.desktop ?? []).filter(l => !l.hidden && hangs(l)).length

// How wide the window is for its height, which turns a place's per cent into a shape.
const SHAPE = { desktop: 16 / 10, mobile: 9 / 19.5 }

/** Fills the empty places of a scene as one edit. */
export const fillScene = id => {
  const rows = store.library.peek().categories.map(c => c.photos.filter(p => p.key))
  return store.edit('Fill the scene with photos', s => fill(store.one(s.home.scenes, id), rows), rows.flat())
}

/**
 * Gives every empty place the photo that fits it best, taking turns between categories. When all places were empty,
 * nobody has arranged anything yet, and the photos hang whole, as a wall. Changes `scene`.
 */
function fill(scene, rows) {
  const all = []
  for (let i = 0; rows.some(r => r[i]); i++) for (const r of rows) if (r[i]) all.push(r[i])
  for (const device of ['desktop', 'mobile']) {
    const places = scene[device], fresh = places.every(l => !l.photo)
    const used = new Set(places.map(l => l.photo))
    const pool = all.filter(p => !used.has(p.id)).slice(0, places.filter(l => !l.photo).length)
    for (const l of places) {
      if (l.photo || !pool.length) continue
      const shape = Math.log(l.w / l.h * SHAPE[device])
      const far = p => Math.abs(Math.log(p.width / p.height) - shape)
      const [p] = pool.splice(pool.reduce((best, q, i) => (far(q) < far(pool[best]) ? i : best), 0), 1)
      Object.assign(l, { photo: p.id, crop_x: p.focus_x, crop_y: p.focus_y, crop_zoom: 1 })
    }
    const kept = places.filter(l => l.photo)
    scene[device] = fresh ? arranged(kept, 'wall', device, id => { const p = all.find(p => p.id === id); return p.width / p.height }) : kept
  }
}
