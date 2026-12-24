import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as G from './geometry.js'

const L = (o = {}) => ({ photo: 'a/b.jpg', x: 0, y: 0, w: 20, h: 20, z: 10, radius: 0, crop_x: 50, crop_y: 50, crop_zoom: 1, hidden: false, ...o })
const frame = { x: 100, y: 50, w: 1000, h: 500 }
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`)

test('a rectangle on the table and its percentages are inverses', () => {
  for (const l of [L(), L({ x: -32, y: 28.75, w: 36, h: 22.5 }), L({ x: 50, y: -60, w: 100, h: 8 })]) {
    const back = G.layerOf(G.rectOf(l, frame), frame)
    for (const k of ['x', 'y', 'w', 'h']) near(back[k], l[k])
  }
  const r = G.rectOf(L(), frame)
  near(r.left + r.width / 2, 600); near(r.top + r.height / 2, 300 + 500 * G.STAGE.dy / 100); near(r.width, 200 * G.STAGE.scale)
})

test('patched keeps every value inside its range and leaves its input alone', () => {
  const l = L(), p = G.patched(l, { x: 99, y: -99, w: 1, h: 400, z: 12.6, radius: -4, crop_zoom: 9, crop_x: NaN })
  assert.deepEqual([p.x, p.y, p.w, p.h, p.z, p.radius, p.crop_zoom, p.crop_x], [50, -60, 10, 100, 13, 0, 3, 50])
  assert.equal(l.x, 0)
})

test('a frame fits its area with true proportions', () => {
  const f = G.fit({ w: 390, h: 844 }, { x: 10, y: 10, w: 800, h: 422 })
  near(f.w, 195); near(f.h, 422); near(f.x, 10 + (800 - 195) / 2)
})

test('zooming holds the point under the fingers', () => {
  const z = G.zoomed(frame, 1.5, 350, 175, frame)
  near(z.w, 1500); near((350 - z.x) / z.w, (350 - frame.x) / frame.w); near((175 - z.y) / z.h, (175 - frame.y) / frame.h)
  near(G.zoomed(frame, 100, 0, 0, frame).w, 5000)
})

test('moving snaps to the centre before a nearer edge, and reports one guide per axis', () => {
  const lines = G.snapLines(frame, [{ left: 200, top: 100, width: 80, height: 60 }])
  const s = G.snapMove({ left: 197, top: 200, width: 50, height: 40 }, frame, lines)
  near(s.dx, 3); near(s.dy, 0); assert.equal(s.guides.length, 1); assert.equal(s.guides[0].axis, 'x')
  const cy = 300 + 12.5
  const c = G.snapMove({ left: 600 - 25 + 4, top: cy - 20 - 5, width: 50, height: 40 }, frame, lines)
  near(c.dx, -4); near(c.dy, 5); assert.deepEqual(c.guides.map(g => g.kind), ['centre', 'centre'])
  assert.deepEqual(G.snapMove({ left: 300, top: 350, width: 50, height: 20 }, frame, lines), { dx: 0, dy: 0, guides: [] })
})

test('the grid catches what alignment does not', () => {
  const lines = G.snapLines(frame, [])
  const rect = G.rectOf(L({ x: 13.3, y: 20.8 }), frame), s = G.snapMove(rect, frame, lines, { grid: true })
  const l = G.layerOf({ ...rect, left: rect.left + s.dx, top: rect.top + s.dy }, frame)
  near(l.x, 14); near(l.y, 20)
})

test('resizing holds the opposite side, and the centre when asked', () => {
  const r = { left: 100, top: 100, width: 200, height: 100 }
  const se = G.resize(r, 'se', 50, 10); assert.deepEqual([se.left, se.top, se.width, se.height], [100, 100, 250, 110])
  const nw = G.resize(r, 'nw', 50, 10); assert.deepEqual([nw.left, nw.top, nw.width, nw.height], [150, 110, 150, 90])
  const e = G.resize(r, 'e', 40, 99); assert.deepEqual([e.width, e.height, e.top], [240, 100, 100])
  const c = G.resize(r, 'e', 40, 0, { centred: true }); assert.deepEqual([c.left, c.width], [60, 280])
})

test('locked proportions survive every handle, the limits and a pointer that crosses over', () => {
  const r = { left: 100, top: 100, width: 200, height: 100 }
  for (const h of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) for (const [dx, dy] of [[30, 10], [-70, 40], [900, 900], [-900, -900], [900, -900]]) {
    const o = G.resize(r, h, dx, dy, { lock: true, min: [20, 20], max: [600, 500] })
    near(o.width / o.height, 2, 1e-6); assert.ok(o.width >= 20 - 1e-6 && o.height >= 20 - 1e-6 && o.width <= 600 + 1e-6, `${h} ${dx},${dy}: ${o.width}×${o.height}`)
  }
  const nw = G.resize(r, 'nw', -40, 0, { lock: true }); near(nw.left + nw.width, 300); near(nw.top + nw.height, 200)
})

test('a dragged edge snaps to another photo', () => {
  const lines = G.snapLines(frame, [{ left: 400, top: 100, width: 80, height: 60 }])
  const r = G.resize({ left: 200, top: 200, width: 100, height: 50 }, 'e', 97, 0, { frame, lines, align: true })
  near(r.left + r.width, 400); assert.equal(r.guides.length, 1)
})

test('a group scales as one box and stops at the first member to reach a limit', () => {
  const a = { left: 0, top: 0, width: 100, height: 100 }, b = { left: 100, top: 50, width: 200, height: 50 }, box = G.union([a, b])
  assert.deepEqual(box, { left: 0, top: 0, width: 300, height: 100 })
  assert.deepEqual(G.carried(b, box, { left: 10, top: 0, width: 600, height: 200 }), { left: 210, top: 100, width: 400, height: 100 })
  const { min } = G.groupLimits([a, b], box, frame); near(min[0], 90 / 100 * 300)
})

test('a nudged group keeps its shape at the border', () => {
  const layers = [L({ x: 40 }), L({ x: 10 }), L({ x: 0 })], moved = G.nudge(layers, [0, 1], 20, 0)
  assert.deepEqual(moved.map(l => l.x), [50, 20, 0]); assert.equal(layers[0].x, 40)
})

test('marquee', () => {
  const rects = [{ left: 0, top: 0, width: 10, height: 10 }, null, { left: 50, top: 50, width: 10, height: 10 }]
  assert.deepEqual(G.caught(G.between(60, 60, 5, 5), rects), [0, 2]); assert.deepEqual(G.caught(G.between(20, 20, 30, 30), rects), [])
})

test('crop: panning and zooming follow the finger and never uncover the frame', () => {
  const box = [200, 100], aspect = 2 / 3, l = L({ crop_zoom: 2 })
  const a = G.cropRect(box, aspect, l), moved = { ...l, ...G.panCrop(box, aspect, l, 12, -30) }, b = G.cropRect(box, aspect, moved)
  near(b.left - a.left, 12, 0.02); near(b.top - a.top, -30, 0.02)
  const z = { ...l, ...G.zoomCrop(box, aspect, l, 2.6, 40, 30) }, c = G.cropRect(box, aspect, z)
  near((40 - a.left) / a.width, (40 - c.left) / c.width, 1e-3); near((30 - a.top) / a.height, (30 - c.top) / c.height, 1e-3)
  for (const [dx, dy] of [[9999, 9999], [-9999, -9999]]) {
    const r = G.cropRect(box, aspect, { ...l, ...G.panCrop(box, aspect, l, dx, dy) })
    assert.ok(r.left <= 1e-6 && r.top <= 1e-6 && r.left + r.width >= 200 - 1e-6 && r.top + r.height >= 100 - 1e-6)
  }
})

test('depth: one step passes exactly one neighbour and breaks ties', () => {
  const at = (...z) => z.map(v => L({ z: v }))
  const order = layers => G.frontFirst(layers).join('')
  assert.equal(order(G.stepDepth(at(10, 20, 30), [0], 1)), '201')
  assert.equal(order(G.stepDepth(at(10, 20, 30), [2], -1)), '120')
  const tie = G.stepDepth(at(20, 20, 40), [0], 1); assert.ok(tie[0].z > tie[1].z && tie[0].z < tie[2].z)
  const packed = G.stepDepth(at(20, 21, 22), [0], 1); assert.ok(packed[1].z < packed[0].z && packed[0].z < packed[2].z)
  const full = G.stepDepth(at(99, 100), [0], 1); assert.ok(full[0].z > full[1].z)
  const group = G.stepDepth(at(10, 14, 30), [0, 1], 1); assert.ok(group[0].z > 30 && group[1].z - group[0].z === 4)
})

test('depth: placing in the list leaves the others alone when there is room', () => {
  const layers = [10, 20, 30, 40].map(z => L({ z }))
  const p = G.placeDepth(layers, 0, 1); assert.deepEqual(p.map(l => l.z), [35, 20, 30, 40]); assert.deepEqual(G.frontFirst(p), [3, 0, 2, 1])
  assert.deepEqual(G.frontFirst(G.placeDepth(layers, 3, 3)), [2, 1, 0, 3])
  assert.deepEqual(G.frontFirst(G.placeDepth([5, 6, 7].map(z => L({ z })), 0, 1)), [2, 0, 1])
  assert.deepEqual(G.frontFirst(G.placeDepth([98, 99, 100].map(z => L({ z })), 0, 0)), [0, 2, 1])
})

test('only the closest photos are shown, and hidden ones take no place', () => {
  const layers = Array.from({ length: 9 }, (_, i) => L({ z: i, hidden: i === 8 }))
  assert.deepEqual([...G.shown(layers, 'mobile')].sort(), [2, 3, 4, 5, 6, 7])
  // A place without its photo takes none either: the page leaves it out before it counts.
  assert.deepEqual([...G.shown(layers, 'mobile', l => l.z !== 7)].sort(), [1, 2, 3, 4, 5, 6])
})

test('prints that share a depth stand apart only when they would cover each other', () => {
  const layers = [L({ z: 50 }), L({ z: 50 }), L({ z: 50 })], p = G.lanes(layers, [[0, 10], [5, 15], [40, 50]], 200, 7)
  assert.deepEqual(p, [100, 107, 100])
})

test('copying to another device keeps proportions on screen', () => {
  const from = G.SCREENS.mobile, to = G.SCREENS.desktop, l = L({ w: 44, h: 22 }), [c] = G.converted([l], from, to)
  near(c.w * to.w / (c.h * to.h), l.w * from.w / (l.h * from.h), 0.01)
})
test('a frame takes the shape of its photo', () => {
  const s = G.SCREENS.desktop, p = G.photoShape(L({ w: 30, h: 22.5 }), 2 / 3, s); near(p.w * s.w / (p.h * s.h), 2 / 3, 0.001)
})
test('the depth axis follows the photos and stays inside the allowed range', () => {
  const [a, b] = G.depthRange([L({ z: 10 }), L({ z: 30 }), L({ z: 95, hidden: true })]); assert.ok(a < 10 && a >= 0 && b > 30 && b < 60)
  assert.deepEqual(G.depthRange([]), [0, 100]); assert.deepEqual(G.depthRange([L({ z: 0 }), L({ z: 100 })]), [0, 100])
})
