// Ready-made arrangements. Pure like geometry.js: photos' proportions in, layers' x y w h z out.
// They are made for up to eight photos, the most that any screen shows.

import { RANGES, SCREENS, patched, round, clamp, shown, MAX_LAYERS } from './geometry.js'

/** The arrangement every 1.x site started with, for up to seven photos. */
const ORIGINAL = {
  desktop: [[-1.5, 4, 30, 22.5, 30], [5, -23, 42, 27, 20], [-32, -9.5, 24, 49.5, 10], [32, 4, 30, 22.5, 30], [5, 31, 24, 27, 20], [-29, 28.75, 36, 22.5, 10], [29, 24.25, 18, 13.5, 40], [-34, -36, 18, 16, 40]],
  mobile: [[-22, -28, 44, 22, 20], [20, -16, 40, 20, 10], [-26, -6, 46, 24, 30], [22, 6, 42, 22, 20], [-20, 16, 44, 22, 10], [18, 28, 40, 20, 30], [0, 42, 36, 16, 40], [4, -42, 34, 15, 40]],
}
/** Where photo number `i` goes when nobody has said otherwise. */
export function original(i, device) {
  const list = ORIGINAL[device], [x, y, w, h, z] = list[i % list.length], lap = Math.floor(i / list.length)
  return { x: x + lap * 4, y: y + lap * 4, w, h, z: Math.min(100, z + lap * 5) }
}

// The arrangements below work in units of the stage's height, where a photo's shape is its real shape.
const screenOf = device => SCREENS[device === 'mobile' ? 'mobile' : 'desktop']
const sized = (aspect, area) => ({ w: Math.sqrt(area * aspect), h: Math.sqrt(area / aspect) })

/** Pushes photos apart until none hides more than `allowed` of another, and keeps them near the screen. */
function settle(boxes, W, allowed, rounds = 60) {
  for (let r = 0; r < rounds; r++) {
    let moved = false
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y)
      if (ox <= 0 || oy <= 0 || ox * oy <= allowed * Math.min(a.w * a.h, b.w * b.h)) continue
      const wa = a.still ? 0 : b.still ? 1 : 0.5, wb = b.still ? 0 : a.still ? 1 : 0.5, step = 0.35
      if (ox < oy) { const s = a.x <= b.x ? -1 : 1; a.x += s * ox * step * wa; b.x -= s * ox * step * wb } else { const s = a.y <= b.y ? -1 : 1; a.y += s * oy * step * wa; b.y -= s * oy * step * wb }
      moved = true
    }
    // The visible screen is 1/0.9 of the stage; let a fifth of a photo hang outside it at most.
    for (const b of boxes) {
      const mx = Math.max(0, W * 0.555 - b.w * 0.3), my = Math.max(0, 0.53 - b.h * 0.4)
      b.x = clamp(b.x, -mx, mx); b.y = clamp(b.y, -my, my)
    }
    if (!moved) break
  }
  return boxes
}
/** Puts the widest photos in the places that suit wide photos best. */
function matched(aspects, places) {
  const photos = aspects.map((_, i) => i).sort((a, b) => aspects[b] - aspects[a] || a - b)
  const order = places.map((_, i) => i).sort((a, b) => places[b].wide - places[a].wide || a - b), out = []
  photos.forEach((p, k) => { out[p] = places[order[k]] })
  return out
}

/** Photos around an open centre: the visitor flies through the middle. */
function around(aspects, W) {
  const n = aspects.length, tall = W < 1, start = n % 2 ? -90 : -90 + 180 / n
  const total = tall ? 0.36 : 0.62, weights = [1.25, 0.8, 1, 0.7, 1.15, 0.85, 1.05, 0.75].slice(0, n), sum = weights.reduce((a, b) => a + b, 0)
  const places = weights.map((weight, i) => {
    const a = (start + i * 360 / n) * Math.PI / 180
    return { x: Math.cos(a) * W * (tall ? 0.27 : 0.34), y: Math.sin(a) * (tall ? 0.34 : 0.3), wide: Math.abs(Math.sin(a)) + weight * 0.01, area: Math.min(0.2, total / sum * weight * (tall ? W * 1.6 : W * 0.62)), z: [70, 25, 50, 90, 15, 60, 35, 80][i] }
  })
  return settle(matched(aspects, places).map((p, i) => ({ ...p, ...sized(aspects[i], p.area) })), W, 0.06)
}

/** Small and far at one corner, large and close at the other. */
function procession(aspects, W) {
  const n = aspects.length, tall = W < 1
  const boxes = aspects.map((aspect, i) => {
    const t = n < 2 ? 0.5 : i / (n - 1), sway = Math.sin(t * Math.PI * (tall ? 3 : 2)), area = (tall ? 0.022 + 0.075 * t : 0.045 + 0.17 * t) * (n > 5 ? 0.8 : 1)
    return { ...sized(aspect, area), z: 10 + 80 * t, x: tall ? sway * W * 0.22 : (-0.38 + 0.68 * t) * W, y: tall ? -0.4 + 0.7 * t : -0.24 + 0.4 * t - sway * 0.15 }
  })
  return settle(boxes, W, 0.12)
}

/** Rows hung edge to edge like a gallery wall. Every photo is whole. The import of a 1.x site makes the same one in src/wall.blood. */
function wall(aspects, W) {
  const n = aspects.length, gap = W < 1 ? 0.014 : 0.022, width = W * (W < 1 ? 1 : 0.94), target = W < 1 ? 0.86 : 0.88
  let best = null
  for (let mask = 0; mask < 1 << Math.min(n - 1, 11); mask++) {
    const rows = [[]]
    for (let i = 0; i < n; i++) { rows.at(-1).push(i); if (i < n - 1 && mask >> i & 1) rows.push([]) }
    const heights = rows.map(r => (width - gap * (r.length - 1)) / r.reduce((a, i) => a + aspects[i], 0))
    const total = heights.reduce((a, b) => a + b, 0) + gap * (rows.length - 1), mean = total / rows.length
    const cost = Math.abs(Math.log(total / target)) * 2 + Math.max(...heights.map(h => Math.abs(Math.log(h / mean)))) * 1.5
    if (!best || cost < best.cost) best = { cost, rows, heights, total }
  }
  const k = Math.min(1, target / best.total), out = [], deep = [30, 70, 50, 85, 15, 60, 40, 75]
  let y = -best.total * k / 2
  best.rows.forEach((row, r) => {
    const h = best.heights[r] * k
    let x = -width * k / 2
    for (const i of row) { const w = h * aspects[i]; out[i] = { x: x + w / 2, y: y + h / 2, w, h, z: deep[i % deep.length] }; x += w + gap * k }
    y += h + gap * k
  })
  return out
}

/** One large photo at the back, the others floating in front of its edges. */
function lead(aspects, W) {
  const tall = W < 1, main = aspects.reduce((b, a, i) => tall ? (a < aspects[b] ? i : b) : (a > aspects[b] ? i : b), 0)
  const spots = [[0.36, 0.27, 1], [-0.37, -0.25, 0.9], [0.35, -0.29, 0.7], [-0.36, 0.28, 1.05], [0.02, 0.38, 0.75], [0.03, -0.38, 0.65], [0.47, -0.01, 0.6], [-0.47, 0.02, 0.6]]
  let k = 0
  const boxes = aspects.map((aspect, i) => {
    if (i === main) return { x: 0, y: 0, z: 8, still: true, ...sized(aspect, tall ? W * 0.42 : W * 0.3) }
    const [x, y, s] = spots[k % spots.length], z = [90, 55, 40, 75, 65, 30, 48, 82][k % 8]; k++
    return { x: x * W * (tall ? 0.85 : 1), y: y * (tall ? 1.15 : 1), z, ...sized(aspect, s * (tall ? W * 0.115 : W * 0.075)) }
  })
  return settle(boxes, W, 0.2)
}

export const LAYOUTS = [
  { id: 'wall', name: 'Wall', text: 'Rows hung edge to edge, nothing cropped', make: wall },
  { id: 'around', name: 'Around you', text: 'Photos circle an open centre', make: around },
  { id: 'lead', name: 'One leads', text: 'A large photo behind the others', make: lead },
  { id: 'procession', name: 'Procession', text: 'From small and far to large and close', make: procession },
]

/**
 * The layers that visitors see, arranged by a layout in the photos' own proportions. `aspectOf(id)` gives width / height,
 * `there(layer)` whether it has a photo to show. All others stay where they are: hidden ones, empty places, and those
 * that closer photos leave no room for.
 */
export function arranged(layers, id, device, aspectOf, there = () => true) {
  const seen = shown(layers, device, there), on = layers.map((_, i) => i).filter(i => seen.has(i)), next = layers.slice()
  // The arrangement gives new depths. A photo that waited behind the others must not come between them now.
  const behind = () => {
    const low = Math.min(...on.map(i => next[i].z))
    layers.forEach((l, i) => { if (!l.hidden && !seen.has(i) && there(l) && l.z >= low) next[i] = patched(l, { z: low - 1 }) })
    return next
  }
  if (id === 'original') { on.forEach((i, k) => { next[i] = patched(layers[i], original(k, device)) }); return behind() }
  const layout = LAYOUTS.find(l => l.id === id)
  if (!layout || !on.length) return layers
  const { w: sw, h: sh } = screenOf(device), W = sw / sh, aspects = on.map(i => clamp(aspectOf(layers[i].photo) || 1.5, 0.3, 3.5))
  const boxes = layout.make(aspects, W)
  on.forEach((i, k) => {
    const b = boxes[k], w = b.w / W * 100, h = b.h * 100
    // Never leave the allowed sizes, but keep the shape when a limit is reached.
    const f = clamp(1, Math.max(RANGES.w[0] / w, RANGES.h[0] / h), Math.min(RANGES.w[1] / w, RANGES.h[1] / h))
    next[i] = patched(layers[i], { x: round(b.x / W * 100), y: round(b.y * 100), w: w * f, h: h * f, z: b.z, crop_x: 50, crop_y: 50, crop_zoom: 1 })
  })
  return behind()
}

/**
 * A scene with more photos. They take the empty places first, in order, and hang behind each other after that. The first
 * photos of a scene are arranged by their shapes; later ones leave what is there alone.
 * `layer(photo, i, device, place)` makes a layer, `names` are ids for the new ones, `at` is where the owner dropped the photos.
 */
export function joined(had, ids, device, { layer, aspect, at, names = [] }) {
  const next = had.slice(), empty = had.flatMap((l, i) => l.photo ? [] : [i]), top = Math.max(0, ...had.map(l => l.z))
  ids.forEach((id, k) => {
    // Dropped somewhere means there and nowhere else, but an empty place is given up for it.
    const place = at ? { x: at.x + k * 4, y: at.y + k * 4, z: Math.min(100, top + 5 + k * 3) } : undefined, i = empty.shift()
    if (i !== undefined) { const { x, y, w, h, z, radius } = had[i]; next[i] = { ...layer(id, i, device, { x, y, z, radius, ...place }, { w, h }), id: had[i].id } }
    else if (next.length < MAX_LAYERS) next.push({ ...layer(id, next.length, device, place), id: names[k] })
  })
  const bare = had.every(l => !l.photo), full = next.every(l => l.photo)
  return bare && full && !(at && ids.length === 1) ? arranged(next, 'wall', device, aspect) : next
}
