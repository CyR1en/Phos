// The table: the screen in the middle, the prints on it, and everything done to them by hand.
// While something is dragged only styles are written, from numbers taken when the drag began. When the scene changes under
// the hand, they are taken again from the scene as it is now, so that letting go changes nothing but what was dragged.

import { h, effect, onStop } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { filled } from '../panels/scenes.js'
import * as G from './geometry.js'

const HANDLES = ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw']
const f = v => Math.round(v * 100) / 100

export function createStage(ed, preview) {
  const el = (cls, ...kids) => h('div', { class: cls }, ...kids)
  const screenEl = el('sc-screen', preview.frame), space = el('sc-space', screenEl), world = el('sc-world', space)
  const grid = el('sc-grid'), mask = el('sc-mask'), outlines = el('sc-layerbox'), guidesEl = el('sc-layerbox')
  const read = el('sc-read'), box = el('sc-box', HANDLES.map(d => h('i', { class: `sc-handle sc-handle--${d.length > 1 ? 'corner' : 'side'} sc-handle--${d}`, dataset: { handle: d } })))
  const thirds = el('sc-thirds'), marquee = el('sc-marquee'), ghost = h('img', { class: 'sc-ghost', alt: '', draggable: 'false' })
  const strip = el('sc-depth', h('span', { class: 'sc-depth__far' }, 'Far'), h('span', { class: 'sc-depth__near' }, 'Close'))
  const drop = el('sc-drop', 'Drop photos to add them here')
  // An empty screen, or only empty places on it: one obvious thing to do.
  const bare = () => !ed.layers().length, unfilled = () => !bare() && !filled(ed.scene())
  const anyPhotos = () => store.library().categories.some(c => c.photos.length)
  const empty = h('div', { class: 'sc-empty', dataset: { places: () => unfilled() || null }, hidden: () => !(bare() || unfilled()) || preview.at() !== null || ed.mode() !== 'edit' },
    h('p', { hidden: () => !bare() }, () => ed.device() === 'mobile' ? 'No photos on phones yet' : 'No photos on larger screens yet'),
    h('button', { type: 'button', class: 'ui-button', on: { click: () => { if (!anyPhotos()) location.hash = '#/photos'; else if (bare()) ed.add(); else ed.fill() } } },
      h('span', null, () => anyPhotos() && !bare() ? 'Fill it with my photos' : 'Add photos')))
  const table = h('div', { class: 'sc-table', role: 'group', 'aria-label': 'Stage' }, world, grid, mask, guidesEl, outlines, strip, thirds, box, read, marquee, empty, drop)

  // `known` is the scene, `list` what is on the table: the same, but for what is in the hand or tried on.
  let list = [], known = list, prints = [], sticks = [], rects = [], frame = { x: 0, y: 0, w: 1, h: 1 }, base = frame, home = null
  let zoom = null, gesture = null, hover = null, size = { w: 0, h: 0 }, side = false, stripLong = 96, stripAt = 0
  let axis = [0, 100], spans = [], lanes = [], yaw = -30, pitch = 14, turnTimer = 0, settleTimer = 0
  const coarse = matchMedia('(pointer:coarse)'), still = matchMedia('(prefers-reduced-motion:reduce)')
  const css = (node, key, value) => { const c = node.sc ??= {}; if (c[key] !== value) { c[key] = value; key.startsWith('--') ? node.style.setProperty(key, value) : node.style[key] = value } }
  const attr = (node, key, value) => { const c = node.sc ??= {}; if (c['@' + key] !== value) { c['@' + key] = value; value === null ? node.removeAttribute(key) : node.setAttribute(key, value) } }
  const screen = () => G.SCREENS[ed.screen.peek()]
  const at = (node, r, z) => { css(node, 'transform', `translate3d(${f(r.left)}px,${f(r.top)}px,${z || 0}px)`); css(node, 'width', f(r.width) + 'px'); css(node, 'height', f(r.height) + 'px') }

  // -- Where the screen lies on the table -----------------------------------------------------

  function layout() {
    size = { w: table.clientWidth, h: table.clientHeight }
    if (!size.w || !size.h) return
    const s = screen(), room = ed.room(size)
    side = s.h > s.w
    stripLong = side ? Math.min(120, size.w * 0.18) : Math.min(104, size.h * 0.14)
    const lane = room.strip ? stripLong + 34 : 0
    const area = { x: room.left, y: room.top, w: size.w - room.left - room.right - (side ? lane : 0), h: size.h - room.top - room.bottom - (side ? 0 : lane) }
    base = G.fit(s, area)
    // What hangs outside needs a little table round the screen.
    const breathe = 0.97
    base = { x: base.x + base.w * (1 - breathe) / 2, y: base.y + base.h * (1 - breathe) / 2, w: base.w * breathe, h: base.h * breathe }
    home = area
    frame = zoom ? { x: base.x + zoom.dx, y: base.y + zoom.dy, w: base.w * zoom.k, h: base.h * zoom.k } : base
    strip.hidden = !room.strip
    draw()
  }
  function look(next) {
    frame = next
    zoom = Math.abs(next.w / base.w - 1) < 0.01 && Math.hypot(next.x - base.x, next.y - base.y) < 2 ? null : { k: next.w / base.w, dx: next.x - base.x, dy: next.y - base.y }
    ed.zoomed.set(!!zoom)
    draw()
  }

  // -- Prints ---------------------------------------------------------------------------------

  const placeOf = id => list.findIndex(l => l.id === id)
  function makePrint(id) {
    const img = h('img', { alt: '', draggable: 'false', decoding: 'async' }), note = h('span', { class: 'sc-print__note' })
    const node = h('div', { class: 'sc-print', role: 'button', tabindex: '0' }, img, note), stick = h('i', { class: 'sc-stick' })
    node.addEventListener('focus', () => { const i = placeOf(id); if (!byHand && node.matches(':focus-visible') && !ed.chosen.peek().includes(i)) ed.choose([i], true) })
    return { id, node, img, note, stick }
  }
  /** Every layer keeps its print, and the focus on it, wherever it comes to stand in the list. */
  function sync(layers) {
    list = layers
    const had = new Map(prints.map(p => [p.id, p]))
    prints = list.map(l => { const p = had.get(l.id) ?? makePrint(l.id); had.delete(l.id); return p })
    for (const p of had.values()) { p.node.remove(); p.stick.remove() }
    sticks = prints.map(p => p.stick)
    prints.forEach((p, i) => {
      p.node.dataset.i = p.stick.dataset.stick = i
      const [node, stick] = i ? [prints[i - 1].node, sticks[i - 1]] : [ghost, strip.children[1]]
      if (node.nextSibling !== p.node) node.after(p.node)
      if (stick.nextSibling !== p.stick) stick.after(p.stick)
    })
    dress()
  }
  /** Pictures and words, which only change with the document. */
  function dress() {
    const order = G.frontFirst(list), chosen = ed.chosen.peek()
    list.forEach((l, i) => {
      const { node, img, note } = prints[i], photo = store.photo(l.photo), want = G.rectOf(l, frame).width * Math.min(2, devicePixelRatio)
      const aspect = photo?.width ? photo.width / photo.height : 1.5, cover = Math.max(l.w * screen().w, l.h * screen().h * aspect) / (l.w * screen().w)
      // Small files on the stage: eight prints have to move at 60 fps.
      const src = photo ? photoUrl(photo, want * cover * l.crop_zoom > 620 ? 800 : 480) : ''
      if (img.sc?.src !== src) { (img.sc ??= {}).src = src; if (src) img.src = src; else img.removeAttribute('src') }
      css(node, '--tone', photo?.tone ?? '#808080'); css(sticks[i], '--tone', photo?.tone ?? '#808080')
      css(img, 'backgroundImage', photo?.blur ? `url(${photo.blur})` : 'none')
      const off = ed.off(i, list, ed.device.peek()) || null
      attr(node, 'data-off', off); attr(sticks[i], 'data-off', off)
      note.textContent = off === 'gone' ? 'This photo is no longer in the library' : off === 'broken' ? 'This photo could not be developed' : off === 'empty' ? 'Choose a photo' : ''
      attr(node, 'aria-pressed', String(chosen.includes(i)))
      attr(node, 'aria-label', `${ed.name(i)}, ${order.indexOf(i) + 1} of ${list.length} from the front${off === 'empty' ? ', press Enter to choose a photo' : off === 'gone' ? ', no longer in the library' : off === 'broken' ? ', could not be developed' : off === 'hidden' ? ', hidden' : off === 'over' ? ', not shown because closer photos fill the scene' : ''}`)
    })
  }

  /** How far apart the turned scene hangs, in table pixels per unit of depth. */
  const deep = () => frame.h * 0.72 / (axis[1] - axis[0])

  function draw() {
    if (frame.w < 2) return
    // The axis keeps still under the hand and follows the photos afterwards.
    if (!gesture?.moved) axis = G.depthRange(list)
    const s = screen(), k = frame.w / s.w, mode = ed.mode.peek(), chosen = ed.chosen.peek(), orbit = mode === 'orbit', device = ed.device.peek()
    const crop = mode === 'crop' ? chosen[0] : -1
    at(screenEl, { left: frame.x, top: frame.y, width: frame.w, height: frame.h })
    css(preview.frame, 'width', s.w + 'px'); css(preview.frame, 'height', s.h + 'px'); css(preview.frame, 'transform', `scale(${k})`)
    at(mask, { left: frame.x, top: frame.y, width: frame.w, height: frame.h }); at(empty, { left: frame.x, top: frame.y, width: frame.w, height: frame.h })
    const u = G.units(frame), mid = `${f(frame.x + frame.w / 2)}px ${f(frame.y + frame.h / 2)}px`
    at(grid, { left: 0, top: 0, width: size.w, height: size.h })
    css(grid, 'backgroundSize', `${f(u.sx * G.GRID)}px ${f(u.sy * G.GRID)}px`); css(grid, 'backgroundPosition', `${f(u.cx)}px ${f(u.cy)}px`)
    css(world, 'perspectiveOrigin', mid); css(space, 'transformOrigin', `${mid} ${f(frame.h * 0.36)}px`)
    css(space, 'transform', orbit ? `scale(.8) rotateX(${f(pitch)}deg) rotateY(${f(yaw)}deg)` : 'none')
    list.forEach((l, i) => {
      const { node, img } = prints[i], r = rects[i] = G.rectOf(l, frame)
      at(node, r, orbit ? f((l.z - axis[0]) * deep()) : 0)
      css(node, 'zIndex', i === crop ? '300' : String(Math.round(l.z))); css(node, 'borderRadius', f(l.radius * k) + 'px')
      const c = G.cropStyle(l)
      css(img, 'objectPosition', c.objectPosition); css(img, 'transform', c.transform)
      attr(node, 'data-chosen', chosen.includes(i) ? '' : null)
    })
    // The strip shows the same prints from above (or from the side of a tall screen).
    const start = side ? frame.x + frame.w + 34 : frame.y + frame.h + 30, limit = side ? size.w - ed.room(size).right - stripLong - 8 : size.h - ed.room(size).bottom - stripLong - 4
    stripAt = Math.min(start, limit)
    // Zoomed in, there may be no table left beside the screen to lay it on.
    attr(strip, 'data-under', limit < start - 24 ? '' : null)
    spans = rects.slice(0, list.length).map(r => side ? [r.top, r.top + r.height] : [r.left, r.left + r.width])
    lanes = G.lanes(list, spans, stripLong, 7, axis)
    at(strip, side ? { left: stripAt, top: frame.y, width: stripLong, height: frame.h } : { left: frame.x, top: stripAt, width: frame.w, height: stripLong })
    attr(strip, 'data-side', side ? '' : null)
    list.forEach((l, i) => {
      const [a, b] = spans[i], stick = sticks[i], o = side ? frame.y : frame.x
      css(stick, 'transform', side ? `translate(${f(lanes[i])}px,${f(a - o)}px)` : `translate(${f(a - o)}px,${f(lanes[i])}px)`)
      css(stick, side ? 'height' : 'width', f(b - a) + 'px'); css(stick, side ? 'width' : 'height', '')
      attr(stick, 'data-chosen', chosen.includes(i) ? '' : null)
    })
    select(mode, chosen, crop)
    table.dataset.device = device
  }

  function select(mode, chosen, crop) {
    const live = chosen.filter(i => list[i]), editing = mode === 'edit' && preview.at.peek() === null, group = live.length > 1
    outlines.hidden = !editing || !group
    while (outlines.children.length < live.length) outlines.append(el('sc-outline'))
    if (group) [...outlines.children].forEach((o, k) => { o.hidden = k >= live.length; if (k < live.length) at(o, rects[live[k]]) })
    const r = live.length && (editing || crop >= 0) ? G.union(live.map(i => rects[i])) : null
    box.hidden = !r || crop >= 0
    if (r && crop < 0) {
      at(box, r)
      const tight = coarse.matches ? 92 : 44
      attr(box, 'data-thin', r.width < tight ? '' : null); attr(box, 'data-flat', r.height < tight ? '' : null)
    }
    ghost.hidden = thirds.hidden = crop < 0
    if (crop >= 0 && list[crop]) {
      const l = list[crop], rc = rects[crop], c = G.cropRect([rc.width, rc.height], ed.aspect(l.photo), l)
      at(ghost, { left: rc.left + c.left, top: rc.top + c.top, width: c.width, height: c.height }); at(thirds, rc)
    }
  }
  function showGuides(guides) {
    while (guidesEl.children.length < 2) guidesEl.append(el('sc-guide'))
    ;[...guidesEl.children].forEach((g, i) => {
      const line = guides[i]
      g.hidden = !line
      if (line) at(g, line.axis === 'x' ? { left: line.at - 0.5, top: line.from - 14, width: 1, height: line.to - line.from + 28 } : { left: line.from - 14, top: line.at - 0.5, width: line.to - line.from + 28, height: 1 })
    })
  }
  function tell(words, r) { read.hidden = !words; if (words) { read.textContent = words; css(read, 'transform', `translate(${f(r.left + r.width / 2)}px,${f(Math.min(size.h - 40, r.top + r.height + 12))}px) translateX(-50%)`) } }

  /** Lets the prints glide to where they belong instead of jumping. */
  function settle() {
    if (still.matches) return
    clearTimeout(settleTimer)
    table.dataset.settling = ''
    settleTimer = setTimeout(() => { delete table.dataset.settling }, 640)
  }

  // -- Gestures -------------------------------------------------------------------------------

  const pointers = new Map()
  let pinch = null, raf = 0, lastEvent = null, press = null, space_ = false, byHand = false, twice = { id: '', t: 0 }
  const point = e => { const r = home?.origin ?? { x: 0, y: 0 }; return { x: e.clientX - r.x, y: e.clientY - r.y } }
  const measure = () => { const r = table.getBoundingClientRect(); if (home) home.origin = { x: r.left, y: r.top } }
  /** A gesture with these layers. `again()` is the same one with the scene as it is now, or null when all of them are gone. */
  function held(make, chosen) {
    const ids = chosen.map(i => list[i].id)
    return { ...make(chosen), again: () => { const on = ids.map(placeOf).filter(i => i >= 0); return on.length ? make(on) : null } }
  }
  /** Writes down what was changed by hand, and nothing about the other layers. */
  function put(label) {
    const mine = new Map(list.flatMap((l, i) => l === known[i] ? [] : [[l.id, l]]))
    if (mine.size) ed.commit(label, all => all.map(l => mine.get(l.id) ?? l))
  }
  const mods = e => ({ shift: e.shiftKey, alt: e.altKey, free: e.metaKey || e.ctrlKey })

  function moving(chosen) {
    const before = list, u = G.units(frame), from = G.union(chosen.map(i => rects[i])), lines = G.snapLines(frame, rects.filter((r, i) => r && list[i] && !chosen.includes(i) && !list[i].hidden))
    return {
      label: `Move ${ed.name(chosen[0], chosen.length)}`,
      move(dx, dy, m) {
        const flat = m.shift && Math.abs(dx) >= Math.abs(dy), upright = m.shift && !flat
        if (flat) dy = 0; if (upright) dx = 0
        const s = G.snapMove({ ...from, left: from.left + dx, top: from.top + dy }, frame, lines, { reach: coarse.matches ? 9 : 6, align: ed.snap.peek() && !m.free, grid: ed.grid.peek() && !m.free })
        if (upright) s.dx = 0; if (flat) s.dy = 0
        list = G.nudge(before, chosen, (dx + s.dx) / u.sx, (dy + s.dy) / u.sy)
        showGuides(s.guides.filter(g => !(upright && g.axis === 'x') && !(flat && g.axis === 'y')))
        draw()
        const l = list[chosen[0]]
        if (chosen.length === 1) tell(`${f1(l.x)}, ${f1(l.y)}`, rects[chosen[0]])
      },
    }
  }
  const f1 = v => String(Math.round(v * 10) / 10).replace('-', '−')

  function resizing(handle, chosen) {
    const before = list, start = chosen.map(i => rects[i]), from = G.union(start), limits = G.groupLimits(start, from, frame)
    const lines = G.snapLines(frame, rects.filter((r, i) => r && list[i] && !chosen.includes(i) && !list[i].hidden))
    return {
      label: `Resize ${ed.name(chosen[0], chosen.length)}`,
      move(dx, dy, m) {
        const corner = handle.length > 1, to = G.resize(from, handle, dx, dy, { lock: corner && ed.lock.peek() !== m.shift, centred: m.alt, ...limits, frame, lines, reach: coarse.matches ? 9 : 6, align: ed.snap.peek() && !m.free, grid: ed.grid.peek() && !m.free })
        list = before.slice()
        chosen.forEach((i, k) => { list[i] = G.patched(before[i], G.layerOf(G.carried(start[k], from, to), frame)) })
        showGuides(to.guides); draw()
        const l = list[chosen[0]]
        if (chosen.length === 1) tell(`${f1(l.w)} × ${f1(l.h)}`, rects[chosen[0]])
      },
    }
  }
  function sliding(chosen, perUnit, along) {
    const before = list, own = chosen.map(i => before[i].z), low = -Math.min(...own), high = 100 - Math.max(...own)
    return {
      glide: true, label: `Depth of ${ed.name(chosen[0], chosen.length)}`,
      move(dx, dy) {
        const by = G.clamp(Math.round((dx * along.x + dy * along.y) / perUnit), low, high)
        list = before.map((l, i) => chosen.includes(i) ? G.patched(l, { z: l.z + by }) : l)
        draw()
        tell(`Depth ${list[chosen[0]].z}`, side ? { left: stripAt, width: stripLong, top: frame.y + frame.h - 6, height: 0 } : { left: frame.x, width: frame.w, top: stripAt + stripLong - 4, height: 0 })
      },
    }
  }
  function catching(x0, y0, chosen) {
    const keep = chosen.map(i => list[i].id)
    return {
      quiet: true,
      move(dx, dy) {
        const area = G.between(x0, y0, x0 + dx, y0 + dy)
        marquee.hidden = false; at(marquee, area)
        const hit = G.caught(area, list.map((l, i) => l.hidden ? null : rects[i]))
        ed.choose([...new Set([...keep.map(placeOf).filter(i => i >= 0), ...hit])], true, true)
      },
      end() { marquee.hidden = true },
    }
  }
  function panning() { const from = frame; return { quiet: true, move(dx, dy) { look({ ...from, x: from.x + dx, y: from.y + dy }) } } }
  function turning() {
    const a = yaw, b = pitch
    return { quiet: true, move(dx, dy) { yaw = G.clamp(a + dx * 0.32, -80, 80); pitch = G.clamp(b - dy * 0.28, -70, 70); draw() } }
  }
  function cropping(i) {
    const before = list, l = list[i], r = rects[i], size = [r.width, r.height], aspect = ed.aspect(l.photo)
    return {
      label: `Crop ${ed.name(i)}`,
      move(dx, dy) { list = before.slice(); list[i] = G.patched(l, G.panCrop(size, aspect, l, dx, dy)); draw() },
      zoom(k, cx, cy, dx, dy) {
        const pan = { ...l, ...G.panCrop(size, aspect, l, dx, dy) }
        list = before.slice(); list[i] = G.patched(l, G.zoomCrop(size, aspect, pan, l.crop_zoom * k, cx - r.left, cy - r.top)); draw()
      },
    }
  }

  /** Prints in the strip can lie closer together than a finger is wide. */
  function nearestStick(x, y) {
    const along = side ? y : x, across = (side ? x : y) - stripAt - 1.5
    return list.map((_, i) => i).filter(i => spans[i][0] <= along && spans[i][1] >= along).sort((a, b) => Math.abs(lanes[a] - across) - Math.abs(lanes[b] - across))[0]
  }

  function begin(e, x, y, target) {
    const mode = ed.mode.peek(), chosen = ed.chosen.peek()
    if (e.button === 1 || space_) return panning()
    const handle = target.closest?.('[data-handle]')?.dataset.handle
    if (handle && chosen.length) return held(on => resizing(handle, on), chosen)
    const stick = target.closest?.('[data-stick]'), print = target.closest?.('[data-i]')
    const i = stick ? nearestStick(x, y) ?? +stick.dataset.stick : print ? +print.dataset.i : -1
    if (mode === 'crop') { if (i !== chosen[0]) { ed.mode.set('edit'); return null } return held(([i]) => cropping(i), [i]) }
    if (i < 0) return mode === 'orbit' ? turning() : catching(x, y, e.shiftKey || e.metaKey || e.ctrlKey ? chosen : [])
    // A press on a chosen print may start to move the whole group, so it only narrows the choice when let go.
    const add = e.metaKey || e.ctrlKey || e.shiftKey
    press = { id: list[i].id, was: chosen.includes(i), add }
    if (!press.was) ed.choose(add ? [...chosen, i] : [i])
    const now = ed.chosen.peek()
    if (stick) return held(on => sliding(on, stripLong / (axis[1] - axis[0]), side ? { x: 1, y: 0 } : { x: 0, y: 1 }), now)
    if (mode === 'orbit') {
      const d = G.depthOnScreen(yaw, pitch), n = d.x * d.x + d.y * d.y
      return n < 0.02 ? null : held(on => sliding(on, deep() * 0.8, { x: d.x / n, y: d.y / n }), now)
    }
    return held(moving, now)
  }

  function down(e) {
    if (e.target.closest?.('.sc-empty')) return
    if (e.button === 2) return
    if (preview.at.peek() !== null) { preview.leave(); e.preventDefault(); return }
    measure()
    const p = point(e)
    pointers.set(e.pointerId, p)
    try { table.setPointerCapture(e.pointerId) } catch {}
    if (e.pointerType !== 'touch') e.preventDefault()
    if (pointers.size === 2) return startPinch()
    if (pointers.size > 2) return
    // Focus follows the hand, so that the arrow keys go on from here.
    const print = e.target.closest?.('[data-i]')
    byHand = true
    ;(print ?? table).focus({ preventScroll: true })
    byHand = false
    const g = begin(e, p.x, p.y, e.target)
    gesture = g && { ...g, id: e.pointerId, x: p.x, y: p.y, moved: false }
  }
  function startPinch() {
    cancel()
    const [a, b] = [...pointers.values()], chosen = ed.chosen.peek()
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, frame, crop: ed.mode.peek() === 'crop' ? held(([i]) => cropping(i), chosen) : null }
  }
  function move(e) {
    if (!pointers.has(e.pointerId)) return
    pointers.set(e.pointerId, point(e))
    lastEvent = { id: e.pointerId, ...mods(e) }
    if (!raf) raf = requestAnimationFrame(step)
  }
  function step() {
    raf = 0
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2
      if (pinch.crop) return pinch.crop.zoom(d / pinch.d, x, y, x - pinch.x, y - pinch.y)
      const z = G.zoomed(pinch.frame, d / pinch.d, pinch.x, pinch.y, base)
      return look({ ...z, x: z.x + x - pinch.x, y: z.y + y - pinch.y })
    }
    if (!gesture) return
    const p = pointers.get(gesture.id); if (!p) return
    const dx = p.x - gesture.x, dy = p.y - gesture.y
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < (coarse.matches ? 7 : 4)) return
      gesture.moved = true
      ed.busy.set(true)
    }
    Object.assign(gesture, { dx, dy })
    gesture.move(dx, dy, lastEvent)
  }
  function finish() { showGuides([]); tell(''); marquee.hidden = true; ed.busy.set(false) }
  function up(e) {
    if (!pointers.has(e.pointerId)) return
    if (raf) { cancelAnimationFrame(raf); step() }
    pointers.delete(e.pointerId)
    if (pinch) {
      if (pointers.size < 2) { if (pinch.crop) put(pinch.crop.label); pinch = null; pointers.clear() }
      return
    }
    const g = gesture; gesture = null
    if (!g) { press = null; return }
    if (e.type === 'pointercancel') { list = ed.layers.peek(); finish(); draw(); press = null; return }
    finish()
    if (g.moved) { g.end?.(); if (!g.quiet) { put(g.label); if (g.glide) { settle(); draw() } } press = null; return }
    const i = press ? placeOf(press.id) : -1
    if (press?.was && press.add) ed.choose(ed.chosen.peek().filter(c => c !== i))
    else if (press?.was && ed.chosen.peek().length > 1) ed.choose([i])
    // The table holds the pointer, so a double click has to be told from two presses.
    const now = performance.now()
    if (i >= 0 && twice.id === press.id && now - twice.t < 420 && ed.mode.peek() === 'edit') { twice = { id: '', t: 0 }; press = null; return ed.crop(i) }
    twice = { id: press?.id ?? '', t: now }
    if (i >= 0 && !press.add && ed.mode.peek() === 'edit' && !ed.layers.peek()[i]?.photo) { press = null; ed.choose([i]); return ed.replace() }
    if (g.quiet && ed.mode.peek() === 'edit' && !space_) ed.choose([])
    press = null
  }
  /** Drops what is being dragged and puts everything back. */
  function cancel() {
    if (!gesture) return false
    gesture = null; press = null; list = ed.layers.peek(); finish(); draw()
    return true
  }

  let gathered = 0, wheelTimer = 0
  function wheel(e) {
    e.preventDefault()
    if (gesture || pinch) return
    measure()
    const p = point(e), unit = e.deltaMode === 1 ? 16 : 1, dy = e.deltaY * unit, dx = e.deltaX * unit
    const chosen = ed.chosen.peek()
    if (ed.mode.peek() === 'crop') {
      const g = cropping(chosen[0])
      g.zoom(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y, 0, 0)
      return put(g.label)
    }
    if (e.ctrlKey || e.metaKey) return look(G.zoomed(frame, Math.exp(-dy * 0.01), p.x, p.y, base))
    if (ed.mode.peek() === 'orbit') { yaw = G.clamp(yaw + dx * 0.12, -80, 80); pitch = G.clamp(pitch - dy * 0.12, -70, 70); return draw() }
    if (zoom) return look({ ...frame, x: frame.x - dx, y: frame.y - dy })
    // Scrolling over the table scrolls the page underneath, as it will for a visitor.
    clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { gathered = 0 }, 220)
    if (preview.at.peek() === null && Math.abs(gathered += dy) < 40) return
    preview.scroll(dy * 1.6)
  }
  // Safari reports a trackpad pinch with events of its own.
  let pinched = null
  const gestureStart = e => { e.preventDefault(); measure(); pinched = { frame, p: point(e) } }
  const gestureChange = e => { e.preventDefault(); if (pinched && !pinch && !coarse.matches) look(G.zoomed(pinched.frame, e.scale, pinched.p.x, pinched.p.y, base)) }

  // Files from the desktop.
  const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files')
  table.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; table.dataset.dropping = '' } })
  table.addEventListener('dragleave', e => { if (!table.contains(e.relatedTarget)) delete table.dataset.dropping })
  table.addEventListener('drop', e => {
    if (!hasFiles(e)) return
    e.preventDefault(); delete table.dataset.dropping; measure()
    const p = point(e), l = G.layerOf({ left: p.x, top: p.y, width: 0, height: 0 }, frame)
    ed.receive([...e.dataTransfer.files], { x: l.x, y: l.y })
  })

  table.addEventListener('pointerdown', down)
  table.addEventListener('pointermove', move)
  table.addEventListener('pointerup', up)
  table.addEventListener('pointercancel', up)
  table.addEventListener('wheel', wheel, { passive: false })
  table.addEventListener('gesturestart', gestureStart)
  table.addEventListener('gesturechange', gestureChange)
  table.tabIndex = -1
  space.append(ghost)
  marquee.hidden = read.hidden = true
  showGuides([])

  // -- Following the document -----------------------------------------------------------------

  effect(() => {
    const layers = ed.layers(), hand = gesture ?? pinch?.crop; store.library()
    // A save or a photo that finished developing changes nothing for the hand.
    if (hand && JSON.stringify(layers) === JSON.stringify(known)) { dress(); draw(); return }
    if (!ed.ours && !gesture?.moved) settle()
    ed.ours = false
    known = layers
    sync(layers); draw()
    if (!hand?.again) return
    const now = hand.again()
    if (!now) { cancel(); pinch = null } else Object.assign(hand, now)
    if (gesture?.moved) gesture.move(gesture.dx, gesture.dy, lastEvent)
  })
  effect(() => { ed.chosen(); dress(); draw() })
  let before = 'edit'
  effect(() => {
    const mode = ed.mode()
    table.dataset.mode = mode
    if ((mode === 'orbit') !== (before === 'orbit') && !still.matches) {
      clearTimeout(turnTimer)
      table.dataset.turning = ''
      space.getBoundingClientRect()   // The browser has to see the old pose before it can travel from it.
      turnTimer = setTimeout(() => { delete table.dataset.turning }, 820)
    }
    before = mode
    if (mode === 'crop') { const photo = store.photo(list[ed.chosen.peek()[0]]?.photo); ghost.src = photoUrl(photo, 800) || '' }
    draw()
  })
  effect(() => { const on = preview.at() !== null; table.toggleAttribute('data-playing', on); draw() })
  effect(() => { grid.hidden = !ed.grid() })
  effect(() => { ed.device(); ed.screen(); ed.paneOpen(); zoom = null; ed.zoomed.set(false); layout(); preview.place() })
  const watch = new ResizeObserver(() => { layout(); preview.place() })
  watch.observe(table)
  onStop(() => { watch.disconnect(); cancelAnimationFrame(raf); clearTimeout(settleTimer); clearTimeout(turnTimer) })

  return {
    table, cancel, settle,
    fit() { settle(); look(base) },
    zoomBy(k) { settle(); look(G.zoomed(frame, k, frame.x + frame.w / 2, frame.y + frame.h / 2, base)) },
    turn(dx, dy) { yaw = G.clamp(yaw + dx, -80, 80); pitch = G.clamp(pitch + dy, -70, 70); draw() },
    holdSpace(on) { space_ = on; table.toggleAttribute('data-panning', on) },
    /** Shows an arrangement without choosing it. `null` goes back. */
    tryOn(layers) { if (gesture) return; settle(); list = layers ?? ed.layers.peek(); draw() },
    focus(i) { (prints[i]?.node ?? table).focus({ preventScroll: true }) },
    get zoom() { return frame.w / base.w },
  }
}
