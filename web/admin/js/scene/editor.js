// The scene editor: takes the whole window at #/scene/ID.
//
//   geometry.js  numbers          layouts.js  ready-made arrangements      stage.js  the table and the hands
//   preview.js   the real page    panes.js    the glass around the table   frame.js  runs inside the page
//
// `ed` below is what they share: signals for what is on show, and the commands. Every command that
// changes the scene goes through store.edit, so it can be undone.

import { h, signal, computed, effect, batch, mount, onStop } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { toast, say } from '../lib/ui.js'
import { pickPhotos, following } from '../library/picker.js'
import * as G from './geometry.js'
import { addFiles, arrived, jobs, notAdded } from '../library/upload.js'
import { fillScene, hangs } from '../panels/scenes.js'
import { joined, original } from './layouts.js'
import { createStage } from './stage.js'
import { createPreview } from './preview.js'
import { topBar, film, inspector, scrubber, help } from './panes.js'

const LARGE = { desktop: 'larger screens', mobile: 'phones' }
const several = (n, one = 'photo') => `${n} ${one}${n === 1 ? '' : 's'}`

function sceneEditor(id) {
  const device = signal(matchMedia('(max-width:48rem)').matches ? 'mobile' : 'desktop'), chosen = signal([]), mode = signal('edit')
  const screens = { desktop: 'desktop', mobile: 'mobile' }, picks = { desktop: [], mobile: [] }, screen = signal(device.peek())
  const narrow = matchMedia('(max-width:60rem)'), paneOpen = signal(!narrow.matches)
  const scene = computed(() => store.site()?.home.scenes.find(s => s.id === id)), layers = computed(() => scene()?.[device()] ?? [])
  let stage, preview

  const ed = {
    id, scene, device, layers, chosen, mode, screen, paneOpen, ours: false,
    snap: signal(true), grid: signal(false), lock: signal(true), zoomed: signal(false), busy: signal(false), help,

    // -- Words and numbers about photos
    name(i, count = 1) {
      if (count > 1) return several(count)
      const l = layers.peek()[i], photo = l && store.photo(l.photo)
      if (l && !l.photo) return 'empty place'
      return photo?.title || l?.photo.split('/').pop().replace(/\.[^.]+$/, '') || 'photo'
    },
    /** What keeps photo `i` from the page, if anything. Photos that cannot be shown do not count towards the closest ones. */
    off(i, list = layers(), d = device()) {
      const l = list[i]; if (!l) return ''
      return !l.photo ? 'empty' : !store.photo(l.photo) ? 'gone' : !hangs(l) ? 'broken' : l.hidden ? 'hidden' : G.shown(list, d, hangs).has(i) ? '' : 'over'
    },
    aspect(photoId) { const p = store.photo(photoId); return p?.width && p.height ? p.width / p.height : 1.5 },
    room(size) {
      const small = matchMedia('(max-width:48rem)').matches, px = v => parseFloat(getComputedStyle(document.documentElement).fontSize) * v
      if (small) return { left: 14, right: 14, top: px(4), bottom: px(4.75) + px(8.75), strip: false }
      return { left: px(6.75), right: paneOpen.peek() ? px(19.5) : px(2), top: px(4.5), bottom: px(6) + px(3.25), strip: size.h > 520 }
    },

    // -- Selection
    choose(next, quiet, live) {
      if (mode.peek() === 'crop' && next[0] !== chosen.peek()[0]) mode.set('edit')
      const now = chosen.peek()
      if (next.length === now.length && next.every((v, i) => v === now[i])) return
      chosen.set(next)
      if (!quiet && !live && next.length) say(next.length === 1 ? `${ed.name(next[0])} selected` : `${several(next.length)} selected`)
    },
    range(k) { const order = G.frontFirst(layers.peek()), a = order.indexOf(chosen.peek()[0] ?? k), b = order.indexOf(k); return order.slice(Math.min(a, b), Math.max(a, b) + 1) },
    setDevice(next) {
      if (next === device.peek()) return
      batch(() => {
        picks[device.peek()] = chosen.peek(); screens[device.peek()] = screen.peek()
        mode.set('edit'); preview.leave()
        ed.ours = true
        chosen.set([]); device.set(next); screen.set(screens[next]); chosen.set(picks[next].filter(i => layers.peek()[i]))
      })
      say(`Arrangement for ${LARGE[next]}`)
    },

    // -- Changing the scene
    // `photos` that the owner chose for it, and `by` which uploads they came: see store.edit.
    edit(label, fn, photos, by) { store.edit(label, site => { const s = site.home.scenes.find(s => s.id === id); if (s) fn(s) }, photos, by) },
    commit(label, next, { settle, photos } = {}) {
      ed.ours = !settle
      const d = device.peek()
      ed.edit(label, s => { s[d] = next }, photos)
      ed.ours = false
    },
    patch(change, label) {
      const on = chosen.peek(); if (!on.length) return
      ed.commit(`${label} ${ed.name(on[0], on.length)}`, layers.peek().map((l, i) => on.includes(i) ? G.patched(l, change) : l))
    },
    /** The depth slider moves a group together, by its closest photo. */
    depth(z) {
      const on = chosen.peek(), all = layers.peek(); if (!on.length) return
      const own = on.map(i => all[i].z), by = G.clamp(z - Math.max(...own), -Math.min(...own), 100 - Math.max(...own))
      ed.commit(`Depth of ${ed.name(on[0], on.length)}`, all.map((l, i) => on.includes(i) ? G.patched(l, { z: l.z + by }) : l))
    },
    step(dir) {
      const on = chosen.peek(); if (!on.length) return
      ed.commit(`Depth of ${ed.name(on[0], on.length)}`, G.stepDepth(layers.peek(), on, dir))
      say(`${G.frontFirst(layers.peek()).indexOf(on[0]) + 1} of ${layers.peek().length} from the front`)
    },
    end(dir) {
      const on = chosen.peek(), all = layers.peek(), order = G.frontFirst(all).reverse(), rest = order.filter(i => !on.includes(i)), own = order.filter(i => on.includes(i))
      if (on.length) { ed.commit(`Depth of ${ed.name(on[0], on.length)}`, G.respaced(all, dir > 0 ? [...rest, ...own] : [...own, ...rest])); say(dir > 0 ? 'Brought to the front' : 'Sent to the back') }
    },
    place(i, to) { ed.commit(`Depth of ${ed.name(i)}`, G.placeDepth(layers.peek(), i, to), { settle: true }) },
    nudge(dx, dy) {
      const on = chosen.peek(); if (!on.length) return
      ed.commit(`Move ${ed.name(on[0], on.length)}`, G.nudge(layers.peek(), on, dx, dy))
      const l = layers.peek()[on[0]]
      say(`${Math.round(l.x * 10) / 10} across, ${Math.round(l.y * 10) / 10} down`)
    },
    align(how) {
      const on = chosen.peek(), all = layers.peek(), rects = on.map(i => ({ left: all[i].x - all[i].w / 2, top: all[i].y - all[i].h / 2, width: all[i].w, height: all[i].h })), b = G.union(rects)
      const to = { left: r => ({ x: b.left + r.width / 2 }), right: r => ({ x: b.left + b.width - r.width / 2 }), centre: () => ({ x: b.left + b.width / 2 }), top: r => ({ y: b.top + r.height / 2 }), bottom: r => ({ y: b.top + b.height - r.height / 2 }), middle: () => ({ y: b.top + b.height / 2 }) }[how]
      ed.commit(`Align ${several(on.length)}`, all.map((l, i) => on.includes(i) ? G.patched(l, to(rects[on.indexOf(i)])) : l), { settle: true })
    },
    whole() {
      const on = chosen.peek(), s = G.SCREENS[device.peek()]
      ed.commit(`Whole photo for ${ed.name(on[0], on.length)}`, layers.peek().map((l, i) => on.includes(i) ? G.patched(l, { ...G.photoShape(l, ed.aspect(l.photo), s), crop_x: 50, crop_y: 50, crop_zoom: 1 }) : l), { settle: true })
    },
    hide(on = chosen.peek(), hidden = !on.every(i => layers.peek()[i].hidden)) {
      if (!on.length) return
      const all = layers.peek()
      ed.commit(`${hidden ? 'Hide' : 'Show'} ${ed.name(on[0], on.length)}`, all.map((l, i) => on.includes(i) ? { ...l, hidden, w: Math.max(l.w, G.RANGES.w[0]), h: Math.max(l.h, G.RANGES.h[0]) } : l))
      say(`${hidden ? 'Hidden' : 'Shown'} on ${LARGE[device.peek()]}`)
    },
    remove() {
      const on = chosen.peek(); if (!on.length) return
      const name = ed.name(on[0], on.length), next = layers.peek().filter((_, i) => !on.includes(i))
      batch(() => { mode.set('edit'); chosen.set([]); ed.commit(`Remove ${name}`, next) })
      toast(`Removed ${name}`, { action: { label: 'Undo', onClick: () => store.undo() } })
      stage.focus(-1)
    },
    clear() { batch(() => { chosen.set([]); ed.commit(`Remove every photo from ${LARGE[device.peek()]}`, []) }); toast('Removed every photo', { action: { label: 'Undo', onClick: () => store.undo() } }) },
    resetLook() { ed.commit('Clear crops and corners', layers.peek().map(l => ({ ...l, radius: 0, crop_x: 50, crop_y: 50, crop_zoom: 1 }))) },
    duplicate() {
      const on = chosen.peek(), all = layers.peek(); if (!on.length || all.length + on.length > G.MAX_LAYERS) return
      const copies = on.map(i => G.patched(all[i], { x: all[i].x + 4, y: all[i].y + 4, z: all[i].z + 3 }))
      batch(() => { ed.commit(`Duplicate ${ed.name(on[0], on.length)}`, [...all, ...copies]); chosen.set(copies.map((_, k) => all.length + k)) })
    },
    copyFrom(other) {
      const all = scene.peek()[other]
      batch(() => { chosen.set([]); ed.commit(`Copy the arrangement from ${LARGE[other]}`, G.converted(all, G.SCREENS[other], G.SCREENS[device.peek()]), { settle: true }) })
      toast(`Copied from ${LARGE[other]}`, { action: { label: 'Undo', onClick: () => store.undo() } })
    },

    // -- Photos in and out
    /** A new layer for a photo, whole, where the original arrangement has a place left, or as large as an empty `place` was. */
    layer(photoId, i, d, at, place = original(i, d)) {
      const p = store.photo(photoId)
      const l = { photo: photoId, x: 0, y: 0, w: 30, h: 30, z: 10, radius: 0, crop_x: 50, crop_y: 50, crop_zoom: 1, hidden: false, ...place }
      return G.patched(l, { ...G.photoShape(l, ed.aspect(photoId), G.SCREENS[d]), crop_x: p?.focus_x ?? 50, crop_y: p?.focus_y ?? 50, ...at })
    },
    insert(photos, at, d = device.peek(), by) {
      // Read from the site and not from the table: files can arrive after the owner left, or turned to the other screen.
      const ids = photos.map(p => p.id), had = store.site.peek().home.scenes.find(s => s.id === id)?.[d]; if (!had || !ids.length) return
      const put = list => joined(list, ids, d, { layer: ed.layer, aspect: ed.aspect, at }), next = put(had)
      const count = Math.min(ids.length, had.filter(l => !l.photo).length + G.MAX_LAYERS - had.length)
      if (count < ids.length) toast(`A scene holds ${G.MAX_LAYERS} photos. ${count ? `${several(count)} of ${ids.length} fitted.` : 'Remove some before you add others.'}`, { kind: 'error' })
      if (!count) return
      batch(() => {
        const here = d === device.peek()
        if (here) { mode.set('edit'); preview.leave() }
        ed.edit(`Add ${several(count)}`, s => { s[d] = put(s[d]) }, photos, by)
        if (here) chosen.set(next.flatMap((l, i) => l.photo === had[i]?.photo ? [] : [i]))
      })
      const other = d === 'mobile' ? 'desktop' : 'mobile', as = store.moved.peek()
      if (count === ids.length) toast(`Added ${several(count)} for ${LARGE[d]}`, { action: { label: `Add for ${LARGE[other]} too`, onClick: () => store.still(photos, as, now => ed.edit(`Add ${several(count)} for ${LARGE[other]}`, s => { s[other] = joined(s[other], now.map(p => p.id), other, { layer: ed.layer, aspect: ed.aspect }) }, now)) } })
    },
    /** Hangs the owner's photos in the empty places, on both devices. */
    fill() { store.edit('Fill the scene with photos', s => fillScene(s.home.scenes.find(x => x.id === id), store.library.peek())); say('Filled with your photos'); stage.focus(-1) },
    async add() {
      const photos = await pickPhotos({ title: `Add photos for ${LARGE[device.peek()]}`, multiple: true, selected: [] })
      if (photos?.length) ed.insert(photos)
    },
    async replace() {
      const i = chosen.peek()[0], l = layers.peek()[i]; if (!l) return
      const name = ed.name(i), old = following([l.photo]), photos = await pickPhotos({ title: l.photo ? `Swap ${name} for` : 'Choose a photo for this place', multiple: false, selected: [l.photo] }), next = photos?.[0]?.id, [was] = old.now()
      old.stop()
      if (!next || next === was) return
      // Another window may have changed the scene meanwhile. Only the place that was meant gets the photo.
      if (layers.peek()[i]?.photo !== was) return toast('The scene was changed in another window meanwhile, so nothing was replaced. Choose the place again.', { kind: 'error' })
      const p = store.photo(next)
      ed.commit(l.photo ? `Swap ${name}` : 'Choose a photo', layers.peek().map((x, k) => k === i ? { ...x, photo: next, crop_x: p?.focus_x ?? 50, crop_y: p?.focus_y ?? 50, crop_zoom: 1 } : x), { photos })
    },
    /** Files dropped on the table go to the library first, into the category the scene draws from. */
    async receive(files, at) {
      const images = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|avif|tiff?)$/i.test(f.name))
      if (!images.length) return toast('Only photos can be dropped here. Use JPEG or PNG files.', { kind: 'error' })
      const all = store.library.peek().categories, slug = store.photo(layers.peek()[0]?.photo)?.category ?? all[0]?.slug
      if (!slug) return toast('Make a category under Photos first, then drop the files again.', { kind: 'error' })
      const d = device.peek(), done = toast(`Adding ${several(images.length)} to ${all.find(c => c.slug === slug)?.name || slug}`, { time: 60000 })
      // Through the same queue as everywhere else, which asks before the page closes and shows under Photos what did not arrive.
      const keys = addFiles(images.map(file => ({ file })), slug, { scene: true })
      await arrived(keys, photos => {
        done()
        const lost = keys.map(key => jobs.peek().find(j => j.key === key)).find(j => j?.phase === 'failed')
        if (lost) toast(notAdded(lost), { kind: 'error' })
        ed.insert(photos, at, d, keys)
      })
    },
    addScene() {
      const taken = new Set([...(store.site.peek().home.scenes ?? []), ...store.site.peek().home.sections].map(s => s.id)); let n = 1
      while (taken.has(`scene-${n}`)) n++
      const next = `scene-${n}`
      store.edit('Add a scene', s => {
        s.home.scenes.push({ id: next, name: `Scene ${n}`, caption: '', text: '', intensity: 'dramatic', length: 'standard', atmosphere: 'stars', mobile: [], desktop: [] })
        const last = s.home.sections.map(x => x.kind).lastIndexOf('scene')
        s.home.sections.splice(last < 0 ? s.home.sections.length : last + 1, 0, { id: next, kind: 'scene', enabled: true })
      })
      location.hash = '#/scene/' + next
    },

    // -- Ways of looking
    toEdit() { if (mode.peek() !== 'edit') mode.set('edit') },
    crop(i) {
      if (mode.peek() === 'crop') { mode.set('edit'); return }
      const l = layers.peek()[i]; if (!l || l.hidden && l.photo) return
      // There is nothing to crop in an empty place: it wants a photo first.
      if (!store.photo(l.photo)) { chosen.set([i]); return ed.replace() }
      batch(() => { preview.leave(); chosen.set([i]); mode.set('crop') })
      say('Cropping. Arrow keys move the photo, plus and minus zoom, Enter finishes.')
    },
    orbit() { preview.leave(); mode.set(mode.peek() === 'orbit' ? 'edit' : 'orbit'); say(mode.peek() === 'orbit' ? 'The scene is turned. Drag the table to look around.' : 'Facing the screen') },
  }

  // Undo can take photos away that are still selected.
  effect(() => { const n = layers().length, on = chosen.peek(); if (on.some(i => i >= n)) chosen.set(on.filter(i => i < n)) })

  preview = createPreview(ed)
  stage = createStage(ed, preview)

  // -- Keyboard ------------------------------------------------------------------------------------

  const typing = t => t?.closest?.('input:not([type=range],[type=checkbox],[type=radio]), textarea, select, [contenteditable]')
  function cropKey(e) {
    const i = chosen.peek()[0], l = layers.peek()[i], step = e.shiftKey ? 5 : 1
    const go = { ArrowLeft: { crop_x: l.crop_x + step }, ArrowRight: { crop_x: l.crop_x - step }, ArrowUp: { crop_y: l.crop_y + step }, ArrowDown: { crop_y: l.crop_y - step }, '+': { crop_zoom: l.crop_zoom + 0.05 }, '=': { crop_zoom: l.crop_zoom + 0.05 }, '-': { crop_zoom: l.crop_zoom - 0.05 }, _: { crop_zoom: l.crop_zoom - 0.05 } }[e.key]
    if (go) { ed.patch(go, 'Crop'); return true }
    if (e.key === 'Enter' || e.key === 'Escape') { mode.set('edit'); stage.focus(i); say('Crop finished'); return true }
    return false
  }
  function key(e) {
    if (e.defaultPrevented || document.querySelector('dialog[open], .ui-menu:popover-open')) return
    const cmd = e.metaKey || e.ctrlKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, on = chosen.peek(), done = () => e.preventDefault()
    if (e.key === 'Escape') {
      if (stage.cancel()) return done()
      if (typing(e.target)) { e.target.blur(); return done() }
      if (preview.at.peek() !== null) { preview.leave(); return done() }
      if (mode.peek() !== 'edit') { mode.set('edit'); if (on.length) stage.focus(on[0]); return done() }
      if (on.length) { ed.choose([]); say('Nothing selected'); return done() }
      return
    }
    if (typing(e.target)) return
    if (cmd && k === 'z') { done(); const label = e.shiftKey ? store.redo() : store.undo(); if (label) say(`${e.shiftKey ? 'Redone' : 'Undone'}: ${label}`); return }
    if (cmd && k === 'a') { done(); ed.choose(layers.peek().map((_, i) => i)); return }
    if (cmd && k === 'd') { done(); ed.duplicate(); return }
    if (cmd) return
    if (e.target.matches?.('input[type=range],input[type=radio]') && /^(Arrow|Home|End|Page)/.test(e.key)) return
    if (mode.peek() === 'crop' && layers.peek()[on[0]]) { if (cropKey(e)) done(); return }
    const button = e.target.closest?.('button, a, input, summary')
    if ((k === 'Enter' || k === ' ') && button) return
    if (k === ' ') { done(); const i = e.target.closest?.('[data-i]')?.dataset.i; if (i !== undefined && !e.repeat) ed.choose(on.includes(+i) ? on : [+i]); stage.holdSpace(true); return }
    const once = { p: () => { ed.toEdit(); preview.play() }, o: ed.orbit, s: () => ed.snap.update(v => !v), g: () => ed.grid.update(v => !v), 0: stage.fit, '?': help }[k]
    if (once && !e.altKey) { done(); once(); return }
    if (preview.at.peek() !== null) return
    if (mode.peek() === 'orbit' && !on.length && k.startsWith('Arrow')) { done(); stage.turn({ ArrowLeft: -6, ArrowRight: 6 }[k] ?? 0, { ArrowUp: 6, ArrowDown: -6 }[k] ?? 0); return }
    if (!on.length) return
    const far = e.shiftKey ? 5 : e.altKey ? 0.1 : 1, go = { ArrowLeft: [-far, 0], ArrowRight: [far, 0], ArrowUp: [0, -far], ArrowDown: [0, far] }[k]
    if (go) { done(); ed.nudge(...go); return }
    const act = { '+': () => ed.step(1), '=': () => ed.step(1), '-': () => ed.step(-1), _: () => ed.step(-1), ']': () => ed.step(1), '[': () => ed.step(-1), '}': () => ed.end(1), '{': () => ed.end(-1),
      Enter: () => ed.crop(on[0]), Delete: ed.remove, Backspace: ed.remove, d: ed.duplicate, h: () => ed.hide(), w: ed.whole, r: ed.replace }[k]
    if (act) { done(); act() }
  }
  const release = e => { if (e.key === ' ') stage.holdSpace(false) }
  // The admin has a list of its own keys behind the same key; here the scene's is the useful one.
  const ask = e => { if (e.key === '?' && !typing(e.target) && !document.querySelector('dialog[open]')) { e.preventDefault(); help() } }
  addEventListener('keydown', key); addEventListener('keyup', release); addEventListener('keydown', ask, true)
  onStop(() => { removeEventListener('keydown', key); removeEventListener('keyup', release); removeEventListener('keydown', ask, true) })

  const details = h('button', { type: 'button', class: 'glass sc-details', 'aria-expanded': () => String(paneOpen()), on: { click: () => paneOpen.update(v => !v) } }, h('span', null, () => paneOpen() ? 'Close' : chosen().length ? 'Adjust' : 'Scene'))
  return h('div', { class: 'sc on-photo', dataset: { busy: () => ed.busy() || null, play: () => preview.at() !== null || null, pane: () => paneOpen() || null } },
    stage.table, topBar(ed, stage), film(ed), inspector(ed), details, scrubber(ed, preview))
}

export default {
  title: 'Scene',
  mount(root, params) {
    const site = store.site.peek(), scenes = site?.home.scenes ?? [], found = scenes.find(s => s.id === params.id) ?? scenes[0]
    if (found) return mount(root, () => sceneEditor(found.id))
    return mount(root, () => h('div', { class: 'soon' }, h('h1', { class: 'head' }, 'No scene yet'), h('p', { class: 'quiet' }, 'A scene is a collage of photos that visitors fly through as they scroll.'),
      h('button', { type: 'button', class: 'ui-button ui-button--primary', style: { justifySelf: 'start', marginTop: '.75rem' }, on: { click: () => {
        store.edit('Add a scene', s => { s.home.scenes.push({ id: 'scene-1', name: 'Scene 1', caption: '', text: '', intensity: 'dramatic', length: 'standard', atmosphere: 'stars', mobile: [], desktop: [] }); if (!s.home.sections.some(x => x.id === 'scene-1')) s.home.sections.push({ id: 'scene-1', kind: 'scene', enabled: true }) })
        root.replaceChildren(); mount(root, () => sceneEditor('scene-1'))
      } } }, 'Make a scene')))
  },
}
