import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LAYOUTS, arranged, joined, original } from './layouts.js'
import { readFileSync } from 'node:fs'
import { CAP, RANGES, SCREENS, MAX_LAYERS, shown, rectOf, edges, overlaps } from './geometry.js'

const shapes = { land: 1.5, port: 2 / 3, four: 0.75, wide: 2.2 }
const sets = { mixed: ['port', 'land', 'four', 'land', 'port', 'land', 'four', 'wide'], tall: Array(8).fill('port'), wide: Array(8).fill('land') }
const layer = photo => ({ photo, x: 0, y: 0, w: 30, h: 30, z: 10, radius: 4, crop_x: 20, crop_y: 50, crop_zoom: 2, hidden: false })

for (const { id } of LAYOUTS) for (const device of ['desktop', 'mobile']) test(`${id} on ${device}: whole photos, inside the limits, nobody buried`, () => {
  const screen = SCREENS[device], frame = { x: 0, y: 0, ...screen }
  for (const [name, set] of Object.entries(sets)) for (let n = 1; n <= CAP[device]; n++) {
    const layers = arranged(set.slice(0, n).map(layer), id, device, p => shapes[p]), what = `${name} ${n}`
    assert.equal(new Set(layers.map(l => l.z)).size, n, what + ': every photo has its own depth')
    const rects = layers.map(l => rectOf(l, frame))
    layers.forEach((l, i) => {
      for (const k of ['x', 'y', 'w', 'h', 'z']) assert.ok(l[k] >= RANGES[k][0] && l[k] <= RANGES[k][1], `${what} ${k}=${l[k]}`)
      assert.ok(Math.abs(Math.log(l.w * screen.w / (l.h * screen.h) / shapes[l.photo])) < 0.01, `${what}: ${l.photo} keeps its shape`)
      assert.equal(l.radius, 4)
      const e = edges(rects[i]), seen = Math.max(0, Math.min(e.r, screen.w) - Math.max(e.l, 0)) * Math.max(0, Math.min(e.b, screen.h) - Math.max(e.t, 0)) / (rects[i].width * rects[i].height)
      assert.ok(seen > 0.55, `${what}: photo ${i} is ${Math.round(seen * 100)}% on screen`)
      rects.forEach((r, j) => {
        if (layers[j].z <= l.z || !overlaps(r, rects[i])) return
        const o = edges(r), cover = (Math.min(e.r, o.r) - Math.max(e.l, o.l)) * (Math.min(e.b, o.b) - Math.max(e.t, o.t)) / (rects[i].width * rects[i].height)
        assert.ok(cover < 0.5, `${what}: photo ${j} covers ${Math.round(cover * 100)}% of ${i}`)
      })
    })
  }
})
// The server hangs the same wall when it imports a 1.x site. src/legacy_tests.blood reads the same file.
test('wall: the same numbers as on the server', () => {
  for (const { desktop, ratios, places } of JSON.parse(readFileSync(new URL('../../../../tests/fixtures/walls.json', import.meta.url)))) {
    const layers = arranged(ratios.map((_, i) => layer(String(i))), 'wall', desktop ? 'desktop' : 'mobile', p => ratios[p])
    assert.deepEqual(layers.map(l => [l.x, l.y, l.w, l.h, l.z]), places)
  }
})
test('hidden layers stay as they are, and the original arrangement returns', () => {
  const layers = [layer('land'), { ...layer('port'), hidden: true }, layer('land')], out = arranged(layers, 'original', 'desktop', () => 1)
  assert.deepEqual(out[1], layers[1]); assert.equal(out[2].x, original(1, 'desktop').x); assert.equal(out[0].crop_zoom, 2)
})

// A scene as it gets while somebody works on it: places without a photo, hidden ones, photos that are gone.
const kinds = [l => l, l => ({ ...l, photo: '' }), l => ({ ...l, hidden: true }), l => l, l => ({ ...l, photo: 'gone' }), l => l, l => l]
const there = l => l.photo in shapes
for (const { id } of [...LAYOUTS, { id: 'original' }]) for (const device of ['desktop', 'mobile']) test(`${id} on ${device}: 1 to 24 layers with empty, hidden and missing photos`, () => {
  for (const mixed of [false, true]) for (let n = 1; n <= MAX_LAYERS; n++) {
    const before = Array.from({ length: n }, (_, i) => { const l = { ...layer(sets.mixed[i % 8]), x: i, y: -i, z: (i * 37) % 101 }; return mixed ? kinds[i % kinds.length](l) : l })
    const seen = shown(before, device, there), after = arranged(before, id, device, p => shapes[p], there), what = `${n} layers${mixed ? ', mixed' : ''}`
    assert.equal(after.length, n)
    assert.deepEqual([...shown(after, device, there)].sort(), [...seen].sort(), `${what}: visitors see the same photos as before`)
    after.forEach((l, i) => {
      for (const k of ['x', 'y', 'w', 'h', 'z']) assert.ok(Number.isFinite(l[k]) && l[k] >= RANGES[k][0] && l[k] <= RANGES[k][1], `${what}: layer ${i} ${k}=${l[k]}`)
      assert.equal(l.photo, before[i].photo)
      if (seen.has(i)) return
      const { z, ...rest } = l, { z: old, ...were } = before[i]
      assert.deepEqual(rest, were, `${what}: layer ${i} is not shown, so it stays where it is`)
      assert.ok(z <= old)
      if (l.hidden || !there(l)) assert.equal(z, old)
    })
  }
})

const made = (photo, i, device, at, size = original(i, device)) => ({ ...layer(photo), ...size, ...at })
const add = (had, ids, at, device = 'desktop') => joined(had, ids, device, { layer: made, aspect: p => shapes[p] ?? 1.5, at })
test('photos that are added take the empty places first, in order', () => {
  const seven = Array.from({ length: 7 }, (_, i) => ({ ...layer(''), ...original(i, 'desktop') })), two = add(seven, ['land', 'port'])
  assert.deepEqual(two.map(l => l.photo), ['land', 'port', '', '', '', '', ''])
  assert.deepEqual(two.map(l => [l.x, l.y, l.z]), seven.map(l => [l.x, l.y, l.z]), 'and hang where the places were')
  const more = add(two, ['four', 'wide', 'land', 'port', 'four', 'wide', 'land'])
  assert.deepEqual(more.map(l => l.photo), ['land', 'port', 'four', 'wide', 'land', 'port', 'four', 'wide', 'land'])
})
test('an empty place that is filled is still the same layer, and a new one gets the id it is given', () => {
  const had = [{ ...layer(''), ...original(0, 'desktop'), id: 'place' }], out = joined(had, ['land', 'port'], 'desktop', { layer: made, aspect: p => shapes[p], names: ['one', 'two'] })
  assert.deepEqual(out.map(l => [l.id, l.photo]), [['place', 'land'], ['two', 'port']])
})
test('nothing more fits than a scene holds, and what was there stays', () => {
  const full = Array.from({ length: MAX_LAYERS - 1 }, (_, i) => ({ ...layer('land'), ...original(i, 'desktop') })), out = add(full, ['port', 'four'])
  assert.equal(out.length, MAX_LAYERS)
  assert.deepEqual(out.slice(0, -1), full)
  assert.equal(add([], ['land', 'port', 'four']).length, 3)
})
test('a photo dropped on an empty scene hangs where it was dropped', () => {
  assert.deepEqual(add([], ['land'], { x: 7, y: 8 }).map(l => [l.x, l.y]), [[7, 8]])
})
