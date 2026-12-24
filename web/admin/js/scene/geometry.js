// Geometry of a scene: no DOM, no state, only numbers in and out. Tested by geometry.test.mjs.
//
// Layers live in percent of the stage (see `Layer` in src/model.blood). A `frame` is the device's
// screen drawn on the editor's table: { x, y, w, h } in table pixels. `rectOf` maps one to the
// other exactly as the public page does while a scene is at rest.

export const RANGES = {
  x: [-50, 50], y: [-60, 60], w: [10, 100], h: [8, 100], z: [0, 100],
  radius: [0, 100], crop_x: [0, 100], crop_y: [0, 100], crop_zoom: [1, 3],
}
/** The public stage is drawn a little smaller than the window and a little low, to clear the dock. */
export const STAGE = { scale: 0.9, dy: 2.5 }
/** How many photos a device shows; the ones closest to the visitor win. */
export const CAP = { mobile: 6, desktop: 8 }
export const MAX_LAYERS = 24
export const GRID = 2
export const SCREENS = {
  desktop: { w: 1440, h: 810 }, large: { w: 1920, h: 1080 }, tablet: { w: 1024, h: 768 },
  mobile: { w: 390, h: 844 }, small: { w: 360, h: 640 },
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const round = v => Math.round(v * 1000) / 1000 || 0
const inRange = (key, v) => clamp(v, RANGES[key][0], RANGES[key][1])

/** A layer with `patch` applied, every value inside its range. */
export function patched(layer, patch) {
  const next = { ...layer }
  for (const [key, v] of Object.entries(patch)) {
    if (!(key in RANGES)) { next[key] = v; continue }
    if (!Number.isFinite(v)) continue
    next[key] = key === 'radius' || key === 'z' ? Math.round(inRange(key, v)) : round(inRange(key, v))
  }
  return next
}

// -- Table and stage ----------------------------------------------------------

/** Table pixels per percent, and the stage's centre on the table. */
export function units(frame) {
  return {
    sx: frame.w / 100 * STAGE.scale, sy: frame.h / 100 * STAGE.scale,
    cx: frame.x + frame.w / 2, cy: frame.y + frame.h / 2 + frame.h * STAGE.dy / 100,
  }
}
export function rectOf(layer, frame) {
  const u = units(frame), w = layer.w * u.sx, h = layer.h * u.sy
  return { left: u.cx + layer.x * u.sx - w / 2, top: u.cy + layer.y * u.sy - h / 2, width: w, height: h }
}
/** The inverse of `rectOf`: percentages for a rectangle on the table. Not clamped. */
export function layerOf(rect, frame) {
  const u = units(frame)
  return {
    x: (rect.left + rect.width / 2 - u.cx) / u.sx, y: (rect.top + rect.height / 2 - u.cy) / u.sy,
    w: rect.width / u.sx, h: rect.height / u.sy,
  }
}
/** The largest frame with a screen's proportions that fits an area. */
export function fit(screen, area) {
  const k = Math.max(0.05, Math.min(area.w / screen.w, area.h / screen.h))
  const w = screen.w * k, h = screen.h * k
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h }
}
/** Zooms a frame by `factor`, holding still the table point under the fingers. */
export function zoomed(frame, factor, px, py, base) {
  const f = clamp(frame.w * factor, base.w * 0.35, base.w * 5) / frame.w
  return { x: px - (px - frame.x) * f, y: py - (py - frame.y) * f, w: frame.w * f, h: frame.h * f }
}

export const edges = r => ({ l: r.left, r: r.left + r.width, t: r.top, b: r.top + r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 })
export function union(rects) {
  if (!rects.length) return null
  const l = Math.min(...rects.map(r => r.left)), t = Math.min(...rects.map(r => r.top))
  return { left: l, top: t, width: Math.max(...rects.map(r => r.left + r.width)) - l, height: Math.max(...rects.map(r => r.top + r.height)) - t }
}
export const overlaps = (a, b) => a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top
export const between = (x0, y0, x1, y1) => ({ left: Math.min(x0, x1), top: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) })
/** Indexes of the layers a marquee touches. */
export const caught = (box, rects) => rects.flatMap((r, i) => r && overlaps(box, r) ? [i] : [])

// -- Snapping -----------------------------------------------------------------

/** Lines a moving photo can align with. `strong` lines win over nearer weak ones, as centres did in 1.x. */
export function snapLines(frame, others) {
  const u = units(frame), x = [], y = []
  const span = { from: frame.y, to: frame.y + frame.h }, across = { from: frame.x, to: frame.x + frame.w }
  x.push({ at: u.cx, strong: true, kind: 'centre', ...span }, { at: frame.x, kind: 'edge', ...span }, { at: frame.x + frame.w, kind: 'edge', ...span })
  y.push({ at: u.cy, strong: true, kind: 'centre', ...across }, { at: frame.y, kind: 'edge', ...across }, { at: frame.y + frame.h, kind: 'edge', ...across })
  for (const r of others) {
    const e = edges(r), v = { from: e.t, to: e.b }, h = { from: e.l, to: e.r }
    x.push({ at: e.l, kind: 'photo', ...v }, { at: e.r, kind: 'photo', ...v }, { at: e.cx, strong: true, kind: 'photo', ...v })
    y.push({ at: e.t, kind: 'photo', ...h }, { at: e.b, kind: 'photo', ...h }, { at: e.cy, strong: true, kind: 'photo', ...h })
  }
  return { x, y }
}
/** The best line for any of `points`: { by, line } or null. */
export function nearest(points, lines, reach) {
  let best = null
  for (const line of lines) for (const p of points) {
    const by = line.at - p, d = Math.abs(by)
    if (d > reach) continue
    if (!best || (line.strong && !best.line.strong) || (!!line.strong === !!best.line.strong && d < best.d - 1e-6)) best = { by, d, line }
  }
  return best
}
const guide = (axis, hit, from, to) => ({ axis, at: hit.line.at, from: Math.min(from, hit.line.from), to: Math.max(to, hit.line.to), kind: hit.line.kind })
/** The nearest grid line to a table coordinate. */
const onGrid = (p, centre, unit) => centre + Math.round((p - centre) / unit / GRID) * GRID * unit

/**
 * Where a rectangle being moved comes to rest: { dx, dy, guides } to add to it. Alignment first,
 * then the grid (by the rectangle's centre) on an axis that found no line.
 */
export function snapMove(rect, frame, lines, { reach = 6, align = true, grid = false } = {}) {
  const e = edges(rect), u = units(frame), guides = []
  let dx = 0, dy = 0, hx = null, hy = null
  if (align) { hx = nearest([e.l, e.cx, e.r], lines.x, reach); hy = nearest([e.t, e.cy, e.b], lines.y, reach) }
  if (hx) dx = hx.by; else if (grid) dx = onGrid(e.cx, u.cx, u.sx) - e.cx
  if (hy) dy = hy.by; else if (grid) dy = onGrid(e.cy, u.cy, u.sy) - e.cy
  if (hx) guides.push(guide('x', hx, e.t + dy, e.b + dy))
  if (hy) guides.push(guide('y', hy, e.l + dx, e.r + dx))
  return { dx, dy, guides }
}

/**
 * A rectangle resized from `handle` ('n','ne',…) by a pointer that moved (dx, dy).
 * `lock` keeps its proportions, `centred` grows it both ways, `min` is the smallest [w, h].
 */
export function resize(rect, handle, dx, dy, { lock = false, centred = false, min = [8, 8], max = [Infinity, Infinity], frame, lines, reach = 6, align = false, grid = false } = {}) {
  const west = handle.includes('w'), east = handle.includes('e'), north = handle.includes('n'), south = handle.includes('s')
  const e = edges(rect), u = frame && units(frame), guides = [], ratio = rect.width / rect.height
  const horizontal = west || east, vertical = north || south, corner = horizontal && vertical
  let px = west ? e.l + dx : e.r + dx, py = north ? e.t + dy : e.b + dy, hx = null, hy = null
  if (align && lines) { if (horizontal) hx = nearest([px], lines.x, reach); if (vertical) hy = nearest([py], lines.y, reach) }
  if (hx) px += hx.by; else if (grid && horizontal) px = onGrid(px, u.cx, u.sx)
  if (hy) py += hy.by; else if (grid && vertical) py = onGrid(py, u.cy, u.sy)
  const ax = centred ? e.cx : west ? e.r : e.l, ay = centred ? e.cy : north ? e.b : e.t, k = centred ? 2 : 1
  let w = horizontal ? (west ? ax - px : px - ax) * k : rect.width, h = vertical ? (north ? ay - py : py - ay) * k : rect.height
  if (lock) {
    if (corner) {
      // The axis that snapped decides; otherwise the one the pointer pulled further.
      const byWidth = hx && !hy ? true : hy && !hx ? false : w / rect.width >= h / rect.height
      if (byWidth) { h = w / ratio; hy = null } else { w = h * ratio; hx = null }
    } else if (horizontal) h = w / ratio
    else w = h * ratio
    const low = Math.max(min[0] / w > 0 ? min[0] / w : Infinity, min[1] / h > 0 ? min[1] / h : Infinity)
    if (!(w > 0 && h > 0)) { h = Math.max(min[1], min[0] / ratio); w = h * ratio; hx = hy = null }
    else if (low > 1) { w *= low; h *= low; hx = hy = null }
    const high = Math.min(max[0] / w, max[1] / h)
    if (high < 1) { w *= high; h *= high; hx = hy = null }
  } else {
    const cw = clamp(w, min[0], max[0]), ch = clamp(h, min[1], max[1])
    if (cw !== w) hx = null
    if (ch !== h) hy = null
    w = cw; h = ch
  }
  const left = centred || !horizontal ? e.cx - w / 2 : west ? e.r - w : e.l
  const top = centred || !vertical ? e.cy - h / 2 : north ? e.b - h : e.t
  if (hx) guides.push(guide('x', hx, top, top + h))
  if (hy) guides.push(guide('y', hy, left, left + w))
  return { left, top, width: w, height: h, guides }
}
/** Carries `rect` along while the box around its group changes from `from` to `to`. */
export function carried(rect, from, to) {
  const kx = to.width / from.width, ky = to.height / from.height
  return { left: to.left + (rect.left - from.left) * kx, top: to.top + (rect.top - from.top) * ky, width: rect.width * kx, height: rect.height * ky }
}
/** Smallest and largest [w, h] for a group's box, so that every member stays inside its range. */
export function groupLimits(rects, box, frame) {
  const u = units(frame)
  const low = [0, 0], high = [Infinity, Infinity]
  for (const r of rects) {
    low[0] = Math.max(low[0], RANGES.w[0] * u.sx / r.width * box.width); low[1] = Math.max(low[1], RANGES.h[0] * u.sy / r.height * box.height)
    high[0] = Math.min(high[0], RANGES.w[1] * u.sx / r.width * box.width); high[1] = Math.min(high[1], RANGES.h[1] * u.sy / r.height * box.height)
  }
  return { min: low, max: high }
}

/** Moves the chosen layers by a percentage. A group keeps its shape: it stops where its first member would. */
export function nudge(layers, chosen, dx, dy) {
  for (const i of chosen) {
    const l = layers[i]; if (!l) continue
    dx = clamp(dx, Math.min(0, RANGES.x[0] - l.x), Math.max(0, RANGES.x[1] - l.x))
    dy = clamp(dy, Math.min(0, RANGES.y[0] - l.y), Math.max(0, RANGES.y[1] - l.y))
  }
  return layers.map((l, i) => chosen.includes(i) ? patched(l, { x: l.x + dx, y: l.y + dy }) : l)
}

// -- Proportions and cropping ---------------------------------------------------

/** Percent sizes that give a frame the photo's own proportions, keeping the area it had. */
export function photoShape(layer, aspect, screen) {
  const w = layer.w * screen.w, h = layer.h * screen.h, area = w * h
  let nw = Math.sqrt(area * aspect) / screen.w, nh = Math.sqrt(area / aspect) / screen.h
  const k = Math.min(1, RANGES.w[1] / nw, RANGES.h[1] / nh), g = Math.max(1, RANGES.w[0] / (nw * k), RANGES.h[0] / (nh * k))
  return { w: round(nw * k * g), h: round(nh * k * g) }
}
/** The whole photo, placed so that the crop shows through a `box` [w, h]: { left, top, width, height } from the box's corner. */
export function cropRect(box, aspect, layer) {
  const cover = Math.max(box[0] / aspect, box[1]), z = clamp(layer.crop_zoom || 1, 1, 3)
  const width = cover * aspect * z, height = cover * z
  return { left: (box[0] - width) * layer.crop_x / 100, top: (box[1] - height) * layer.crop_y / 100, width, height }
}
const share = (offset, room) => Math.abs(room) < 0.01 ? null : clamp(offset / room * 100, 0, 100)
/** The crop after its photo was dragged by (dx, dy) under a still frame. */
export function panCrop(box, aspect, layer, dx, dy) {
  const r = cropRect(box, aspect, layer)
  return { crop_x: round(share(r.left + dx, box[0] - r.width) ?? layer.crop_x), crop_y: round(share(r.top + dy, box[1] - r.height) ?? layer.crop_y) }
}
/** The crop at another zoom, holding still the point (px, py) of the box. */
export function zoomCrop(box, aspect, layer, zoom, px = box[0] / 2, py = box[1] / 2) {
  const a = cropRect(box, aspect, layer), z = clamp(zoom, 1, 3), b = cropRect(box, aspect, { ...layer, crop_zoom: z })
  const left = px - (px - a.left) / a.width * b.width, top = py - (py - a.top) / a.height * b.height
  return { crop_zoom: round(z), crop_x: round(share(left, box[0] - b.width) ?? layer.crop_x), crop_y: round(share(top, box[1] - b.height) ?? layer.crop_y) }
}
/** CSS for a cropped photo, the same transform the public page uses. */
export function cropStyle(layer) {
  const z = clamp(layer.crop_zoom || 1, 1, 3)
  return { objectPosition: `${layer.crop_x}% ${layer.crop_y}%`, transform: z === 1 ? 'none' : `translate(${round((50 - layer.crop_x) * (z - 1))}%,${round((50 - layer.crop_y) * (z - 1))}%) scale(${z})` }
}

// -- Depth ----------------------------------------------------------------------

/** Indexes from closest to furthest, the order in which photos cover each other. */
export const frontFirst = layers => layers.map((_, i) => i).sort((a, b) => layers[b].z - layers[a].z || b - a)
/** Indexes a device really shows. Hidden layers, and those `there` says no to, never take a place. */
export function shown(layers, device, there = () => true) {
  return new Set(layers.map((l, i) => i).filter(i => !layers[i].hidden && there(layers[i])).sort((a, b) => layers[b].z - layers[a].z || a - b).slice(0, CAP[device]))
}
/** One step closer (+1) or further (-1): just past the next photo, taking the whole selection along. */
export function stepDepth(layers, chosen, dir) {
  if (!chosen.length) return layers
  const others = layers.map((_, i) => i).filter(i => !chosen.includes(i) && !layers[i].hidden)
  const own = chosen.map(i => layers[i].z), from = dir > 0 ? Math.max(...own) : Math.min(...own)
  const beyond = [...new Set(others.map(i => layers[i].z))].filter(z => dir * (z - from) >= 0).sort((a, b) => dir * (a - b))
  const [next, after] = beyond
  if (next === undefined && !others.length) return layers
  const target = next === undefined ? from + dir * 5 : after === undefined ? next + dir * 5 : Math.round((next + after) / 2)
  const by = clamp(target - from, RANGES.z[0] - Math.min(...own), RANGES.z[1] - Math.max(...own))
  if (dir * by > 0 && (next === undefined || dir * (from + by - next) > 0) && from + by !== after) return layers.map((l, i) => chosen.includes(i) ? patched(l, { z: l.z + by }) : l)
  if (next === undefined) return layers
  // No whole number left between the neighbours: spread everybody, keeping their order.
  const order = frontFirst(layers).reverse(), rest = order.filter(i => !chosen.includes(i))
  const at = rest.filter(i => dir > 0 ? layers[i].z <= next : layers[i].z < next).length
  return respaced(layers, [...rest.slice(0, at), ...order.filter(i => chosen.includes(i)), ...rest.slice(at)])
}
/** Gives the layers depths in the given order, furthest first, spread over the axis. */
export function respaced(layers, backToFront) {
  const n = backToFront.length, next = layers.slice()
  backToFront.forEach((i, k) => { next[i] = patched(layers[i], { z: n < 2 ? layers[i].z : 10 + k * 80 / (n - 1) }) })
  return next
}
/**
 * Puts one layer at a place in the front-first list. The others keep their depths when there is
 * room between the new neighbours, and are spread again when there is not.
 */
export function placeDepth(layers, index, to) {
  const rest = frontFirst(layers).filter(i => i !== index)
  to = clamp(to, 0, rest.length)
  const above = rest[to - 1], below = rest[to]
  const hi = above === undefined ? null : layers[above].z, lo = below === undefined ? null : layers[below].z
  let z
  if (hi === null && lo === null) return layers
  if (hi === null) z = lo + 5
  else if (lo === null) z = hi - 5
  else z = Math.round((hi + lo) / 2)
  if (z >= RANGES.z[0] && z <= RANGES.z[1] && (hi === null || z < hi) && (lo === null || z > lo)) return layers.map((l, i) => i === index ? patched(l, { z }) : l)
  rest.splice(to, 0, index)
  return respaced(layers, rest.reverse())
}
/** The stretch of depth worth drawing. Only the order and the proportions of depths matter to visitors, so it follows the photos. */
export function depthRange(layers) {
  const z = layers.filter(l => !l.hidden).map(l => l.z); if (!z.length) return [0, 100]
  const low = Math.min(...z), high = Math.max(...z), pad = Math.max(8, (high - low) * 0.3)
  return [Math.max(0, low - pad), Math.min(100, high + pad)]
}
/** Where each print sits on a depth axis of `length` px (0 far), nudged apart so that ties can be told apart. */
export function lanes(layers, spans, length, gap = 7, [low, high] = [0, 100]) {
  const order = layers.map((_, i) => i).filter(i => spans[i]).sort((a, b) => layers[a].z - layers[b].z || a - b), out = []
  for (const i of order) {
    let p = (layers[i].z - low) / (high - low) * length
    for (let guard = 0; guard < 30; guard++) {
      const hit = order.find(j => out[j] !== undefined && Math.abs(out[j] - p) < gap - 0.01 && spans[j][0] < spans[i][1] && spans[j][1] > spans[i][0])
      if (hit === undefined) break
      p = out[hit] + gap
    }
    out[i] = p
  }
  return out
}

// -- Orbit ----------------------------------------------------------------------

/** How far a unit of depth moves on screen when the stage is turned by yaw and tilted by pitch (degrees). */
export function depthOnScreen(yaw, pitch) {
  const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180
  return { x: Math.sin(y), y: -Math.sin(p) * Math.cos(y) }
}

// -- Between devices ------------------------------------------------------------

/** One device's arrangement on another: photos keep their proportions and their place from the centre. */
export function converted(layers, from, to) {
  return layers.map(l => {
    const pw = l.w * from.w, ph = l.h * from.h, aspect = pw / ph
    // Same share of the screen's area, so that a photo stays as important as it was.
    const area = l.w * l.h * to.w * to.h
    let w = Math.sqrt(area * aspect) / to.w, h = Math.sqrt(area / aspect) / to.h
    const k = Math.min(1, RANGES.w[1] / w, RANGES.h[1] / h), g = Math.max(1, RANGES.w[0] / (w * k), RANGES.h[0] / (h * k))
    return patched(l, { w: w * k * g, h: h * k * g })
  })
}
