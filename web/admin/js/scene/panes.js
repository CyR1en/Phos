// The glass over the table: what the scene is, what is selected, and the passage of scrolling.

import { h, effect, each, signal, scope, onStop } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { area, number, segmented, text, toggle, button, iconButton, icon, menu, sheet, sortable } from '../lib/ui.js'
import { CAP, SCREENS, frontFirst, rectOf, shown } from './geometry.js'
import { LAYOUTS, arranged } from './layouts.js'
import { hangs } from '../panels/scenes.js'
import { bind } from '../panels/parts.js'

const DEVICES = { desktop: 'larger screens', mobile: 'phones' }
const SCREEN_NAMES = { desktop: 'Laptop', large: 'Large monitor', tablet: 'Tablet on its side', mobile: 'Phone', small: 'Small phone' }

// -- Top ------------------------------------------------------------------------------------------

/** The scenes of the page: go to another, or add one. */
function scenePicker(ed) {
  const scenes = () => store.site()?.home.scenes ?? []
  const name = h('button', { type: 'button', class: 'sc-name', 'aria-haspopup': 'menu', title: 'Scenes' }, h('span', null, () => ed.scene()?.name || 'Scene'), icon('down'))
  name.addEventListener('click', () => menu(name, [
    ...scenes().map(s => ({ label: s.name || 'Scene', checked: s.id === ed.id, onClick: () => { location.hash = '#/scene/' + encodeURIComponent(s.id) } })), '-',
    { label: 'Add a scene', icon: 'plus', onClick: ed.addScene },
  ]))
  return name
}

export function topBar(ed, stage) {
  const name = scenePicker(ed)
  onStop(() => arrange.closePane?.())
  const screens = h('button', { type: 'button', class: 'sc-screenpick', 'aria-haspopup': 'menu' }, h('span', null, () => SCREEN_NAMES[ed.screen()]), icon('down'))
  screens.addEventListener('click', () => menu(screens, (ed.device() === 'mobile' ? ['mobile', 'small'] : ['desktop', 'large', 'tablet'])
    .map(id => ({ label: SCREEN_NAMES[id], checked: ed.screen() === id, onClick: () => ed.screen.set(id) }))))
  const arrange = h('button', { type: 'button', class: 'ui-button sc-arrange', 'aria-expanded': 'false', on: { click: () => arrangements(ed, stage, arrange) } }, icon('grid'), h('span', null, 'Arrange'))
  return h('div', { class: 'sc-top' },
    h('div', { class: 'glass sc-pill' }, name),
    h('div', { class: 'glass sc-pill' },
      segmented({ label: 'Arrangement for', hideLabel: true, value: ed.device, onInput: ed.setDevice, options: [{ value: 'desktop', label: 'Desktop' }, { value: 'mobile', label: 'Phone' }] }), screens),
    h('div', { class: 'glass sc-pill' },
      h('span', { class: 'sc-only-zoomed', hidden: () => !ed.zoomed() }, iconButton({ label: 'Fit the screen on the table', icon: 'fit', keys: '0', onClick: stage.fit })),
      iconButton({ label: 'Snap to photos and centre', icon: 'snap', keys: 'S', pressed: ed.snap, onClick: () => ed.snap.update(v => !v) }),
      iconButton({ label: 'Snap to a grid', icon: 'list', keys: 'G', pressed: ed.grid, onClick: () => ed.grid.update(v => !v), class: 'sc-gridbutton' }),
      iconButton({ label: 'Turn the scene to see its depth', icon: 'layers', keys: 'O', pressed: () => ed.mode() === 'orbit', onClick: ed.orbit }),
      iconButton({ label: 'Keyboard and gestures', icon: 'keyboard', keys: '?', onClick: ed.help, class: 'sc-wide' }),
      arrange))
}

/** Ready-made arrangements, drawn with the scene's own photos. Pointing at one tries it on. */
function arrangements(ed, stage, anchor) {
  if (anchor.getAttribute('aria-expanded') === 'true') return anchor.closePane?.()
  const device = ed.device.peek(), other = device === 'mobile' ? 'desktop' : 'mobile', S = SCREENS[device], frame = { x: 0, y: 0, w: S.w, h: S.h }
  const { value: pane, stop } = scope(() => {
    const options = [...LAYOUTS, { id: 'original', name: 'Original', text: 'The first arrangement every scene had' }].map(o => {
      const made = all => arranged(all, o.id, device, ed.aspect, hangs)
      const drawing = () => {
        const next = made(ed.layers()), seen = shown(ed.layers(), device, hangs)
        return `<svg viewBox="0 0 ${S.w} ${S.h}" aria-hidden="true">${frontFirst(next).reverse().filter(i => seen.has(i)).map(i => { const r = rectOf(next[i], frame), p = store.photo(next[i].photo); return `<rect x="${r.left | 0}" y="${r.top | 0}" width="${r.width | 0}" height="${r.height | 0}" fill="${/^#[0-9a-f]{6}$/i.test(p?.tone) ? p.tone : '#808080'}" stroke="#000" stroke-width="${S.w / 160}"/>` }).join('')}</svg>`
      }
      return h('button', { type: 'button', class: 'sc-option', title: o.text, disabled: () => !shown(ed.layers(), device, hangs).size, on: {
        pointerenter: e => { if (e.pointerType === 'mouse') stage.tryOn(made(ed.layers.peek())) }, pointerleave: () => stage.tryOn(null),
        click: () => { stage.tryOn(null); ed.commit(`Arrange as “${o.name}”`, made, { settle: true }); close() },
      } }, h('span', { class: 'sc-option__screen', innerHTML: drawing }), h('span', null, o.name))
    })
    const act = (label, name, onClick, off) => h('button', { type: 'button', class: 'ui-menu__item', disabled: off, on: { click: () => { close(); onClick() } } }, icon(name), label), bare = () => !ed.layers().length
    return h('div', { class: 'glass glass--pane sc-pop', role: 'dialog', 'aria-label': 'Arrange', dataset: { device } },
      h('div', { class: 'sc-options' }, options),
      h('hr'),
      act(`Bring over the arrangement from ${DEVICES[other]}`, 'duplicate', () => ed.copyFrom(other), () => !ed.scene()?.[other].length),
      act('Clear all crops and rounded corners', 'crop', ed.resetLook, bare),
      act(`Remove every photo from ${DEVICES[device]}`, 'trash', ed.clear, bare))
  })
  const away = e => { if (!pane.contains(e.target) && !anchor.contains(e.target)) close() }
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus() } }
  function close() { stop(); stage.tryOn(null); pane.remove(); anchor.setAttribute('aria-expanded', 'false'); removeEventListener('pointerdown', away, true); pane.removeEventListener('keydown', key) }
  anchor.closePane = close
  anchor.setAttribute('aria-expanded', 'true')
  anchor.closest('.sc').append(pane)
  addEventListener('pointerdown', away, true)
  pane.addEventListener('keydown', key)
  pane.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
}

// -- The prints, closest first --------------------------------------------------------------------

export function film(ed) {
  const order = () => frontFirst(ed.layers())
  const row = item => {
    const { id } = item.peek(), at = () => ed.layers().findIndex(l => l.id === id), layer = () => ed.layers()[at()], photo = () => store.photo(layer()?.photo), state = () => ed.off(at())
    const said = { empty: ', choose a photo', gone: ', no longer in the library', broken: ', could not be developed', hidden: ', hidden', over: ', not shown', '': '' }
    return h('li', { class: 'sc-film__item' }, h('button', {
      type: 'button', class: 'sc-film__print', dataset: { handle: '', off: () => state() || null }, title: () => ed.name(at()) + said[state()], 'aria-label': () => ed.name(at()) + said[state()],
      'aria-pressed': () => String(ed.chosen().includes(at())), style: { '--tone': () => photo()?.tone ?? '#808080' },
      on: {
        click: e => { const k = at(); if (state() === 'empty' && !e.metaKey && !e.ctrlKey && !e.shiftKey) return ed.crop(k); ed.choose(e.metaKey || e.ctrlKey ? (ed.chosen.peek().includes(k) ? ed.chosen.peek().filter(c => c !== k) : [...ed.chosen.peek(), k]) : e.shiftKey ? ed.range(k) : [k]) },
        dblclick: () => { if (layer()?.hidden) ed.hide([at()], false); else ed.crop(at()) },
      },
    }, h('img', { src: () => photoUrl(photo(), 200) || null, alt: '', draggable: 'false', style: { objectPosition: () => `${layer()?.crop_x ?? 50}% ${layer()?.crop_y ?? 50}%` } }), () => state() === 'hidden' ? icon('eye-off') : state() === 'empty' && icon('plus')))
  }
  const list = h('ol', { class: 'sc-film__list', 'aria-label': 'Photos from the closest to the furthest. Drag, or use the arrow keys, to change their order.' }, each(() => order().map(i => ed.layers()[i]), l => l.id, row))
  sortable(list, { onMove: (from, to) => ed.place(order()[from], to) })
  return h('div', { class: 'glass glass--pane sc-film' }, list,
    iconButton({ label: 'Add photos', icon: 'plus', onClick: () => ed.add(), class: 'sc-film__add' }))
}

// -- What is selected, or the scene ----------------------------------------------------------------

export function inspector(ed) {
  const one = () => ed.chosen().length === 1 ? ed.layers()[ed.chosen()[0]] : null
  const all = () => ed.chosen().map(i => ed.layers()[i]).filter(Boolean)
  const shared = key => { const v = all().map(l => l[key]); return v.length && v.every(x => x === v[0]) ? v[0] : NaN }
  const num = (label, key, unit, o = {}) => number({ label, unit, value: () => shared(key), onInput: v => ed.patch({ [key]: v }, o.edit ?? label), ...o })
  // A slider to feel it out and a number to be exact.
  const dial = (label, { min, max, step, unit, value, say, onInput }) => {
    const now = () => value() || min
    return h('div', { class: 'sc-dial' }, number({ label, min, max, step, unit, value, onInput }),
      h('input', { type: 'range', class: 'ui-slider', min, max, step, 'aria-label': label, 'aria-valuetext': () => say?.(now()) ?? now() + (unit ? ' ' + unit : ''),
        style: { '--at': () => (now() - min) / (max - min) }, value: () => String(now()), on: { input: e => onInput(e.target.valueAsNumber) } }))
  }
  const aligns = [['align-left', 'Align left edges', 'left'], ['align-center', 'Align centres', 'centre'], ['align-right', 'Align right edges', 'right'], ['align-top', 'Align top edges', 'top'], ['align-middle', 'Align middles', 'middle'], ['align-bottom', 'Align bottom edges', 'bottom']]

  const forPhotos = () => [
    h('div', { class: 'sc-pane__head' },
      h('h2', { class: 'sc-pane__title' }, () => ed.chosen().length > 1 ? `${ed.chosen().length} photos` : one()?.photo === '' ? 'Empty place' : ed.name(ed.chosen()[0] ?? 0)),
      iconButton({ label: 'Back to the scene', icon: 'close', onClick: () => ed.choose([]) })),
    h('p', { class: 'ui-hint sc-pane__note', hidden: () => !note() }, note),
    h('div', { class: 'sc-actions' },
      h('span', { hidden: () => !store.photo(one()?.photo) }, iconButton({ label: 'Crop', icon: 'crop', keys: 'Enter', pressed: () => ed.mode() === 'crop', onClick: () => ed.crop(ed.chosen.peek()[0]) })),
      iconButton({ label: 'Give the frame the shape of the whole photo', icon: 'fit', keys: 'W', onClick: ed.whole }),
      h('span', { hidden: () => !one() }, iconButton({ label: () => one()?.photo === '' ? 'Choose a photo' : 'Swap for another photo', icon: 'refresh', keys: 'R', onClick: ed.replace })),
      iconButton({ label: 'Duplicate', icon: 'duplicate', keys: 'D', onClick: ed.duplicate }),
      iconButton({ label: () => all().every(l => l.hidden) ? 'Show on ' + DEVICES[ed.device()] : 'Hide on ' + DEVICES[ed.device()], icon: () => all().every(l => l.hidden) ? 'eye' : 'eye-off', keys: 'H', onClick: () => ed.hide() }),
      iconButton({ label: 'Remove from the scene', icon: 'trash', keys: 'Delete', onClick: ed.remove })),
    h('div', { class: 'sc-actions', hidden: () => ed.chosen().length < 2 }, aligns.map(([name, label, how]) => iconButton({ label, icon: name, onClick: () => ed.align(how) }))),
    h('div', { class: 'sc-numbers', hidden: () => !one() },
      num('Across', 'x', '%', { min: -50, max: 50, step: 0.5, edit: 'Move' }), num('Down', 'y', '%', { min: -60, max: 60, step: 0.5, edit: 'Move' }),
      num('Width', 'w', '%', { min: 10, max: 100, step: 0.5, edit: 'Resize' }), num('Height', 'h', '%', { min: 8, max: 100, step: 0.5, edit: 'Resize' })),
    toggle({ label: 'Corners keep the shape', value: ed.lock, onInput: v => ed.lock.set(v) }),
    dial('Depth', { min: 0, max: 100, step: 1, value: () => Number.isNaN(shared('z')) ? Math.max(0, ...all().map(l => l.z)) : shared('z'), say: v => v >= 100 ? 'closest' : v <= 0 ? 'furthest' : String(v), onInput: ed.depth }),
    dial('Rounded corners', { min: 0, max: 100, step: 1, unit: 'px', value: () => shared('radius'), onInput: v => ed.patch({ radius: v }, 'Rounded corners') }),
    dial('Zoom', { min: 1, max: 3, step: 0.05, unit: '×', value: () => shared('crop_zoom'), onInput: v => ed.patch({ crop_zoom: v }, 'Zoom') }),
  ]
  const note = () => {
    const i = ed.chosen()[0], l = one(); if (!l) return ''
    const off = ed.off(i)
    if (off === 'empty') return 'Nothing hangs here yet. Choose a photo, or remove the place.'
    if (off === 'gone') return 'This photo is no longer in the library. Swap it for another, or remove it.'
    if (off === 'broken') return 'This photo could not be developed, so visitors do not see it. Swap it for another, or replace its file under Photos.'
    if (l.hidden) return `Hidden on ${DEVICES[ed.device()]}.`
    return !off ? '' : `Not shown: ${DEVICES[ed.device()]} show the ${CAP[ed.device()]} closest photos. Bring it closer to include it.`
  }
  const own = (key, label) => bind(label, s => s.home.scenes.find(x => x.id === ed.id), key)
  const forScene = () => [
    h('div', { class: 'sc-pane__head' }, h('h2', { class: 'sc-pane__title' }, 'Scene'), h('span', { class: 'sc-only-phone' }, scenePicker(ed))),
    area({ label: 'Words after the last photo', rows: 2, ...own('text', 'Scene words') }),
    text({ label: 'Smaller line below', ...own('caption', 'Scene caption') }),
    segmented({ label: 'Flight', ...own('intensity', 'Scene flight'), options: [{ value: 'subtle', label: 'Subtle' }, { value: 'balanced', label: 'Even' }, { value: 'dramatic', label: 'Full' }] }),
    segmented({ label: 'Length', ...own('length', 'Scene length'), options: [{ value: 'short', label: 'Short' }, { value: 'standard', label: 'Medium' }, { value: 'long', label: 'Long' }] }),
    segmented({ label: 'In the air', ...own('atmosphere', 'Scene air'), options: [{ value: 'none', label: 'Clear' }, { value: 'stars', label: 'Dust' }, { value: 'vignette', label: 'Dusk' }] }),
    text({ label: 'Name, only for you', ...own('name', 'Scene name') }),
  ]
  const photos = h('div', { class: 'sc-pane__part', hidden: () => !ed.chosen().length }, forPhotos()), scene = h('div', { class: 'sc-pane__part', hidden: () => ed.chosen().length > 0 }, forScene())
  return h('aside', { class: 'glass glass--pane sc-pane', 'aria-label': 'Details', hidden: () => !ed.paneOpen() }, h('div', { class: 'sc-pane__scroll' }, photos, scene))
}

// -- Scrolling through ------------------------------------------------------------------------------

export function scrubber(ed, preview) {
  const still = matchMedia('(prefers-reduced-motion:reduce)'), calm = signal(still.matches), hear = () => calm.set(still.matches)
  still.addEventListener('change', hear); onStop(() => still.removeEventListener('change', hear))
  const value = () => preview.at() ?? preview.rest()
  const range = h('input', {
    type: 'range', min: 0, max: 1, step: 0.001, class: 'sc-range', 'aria-label': 'Scroll through the scene as a visitor', value: () => String(value()),
    'aria-valuetext': () => preview.at() === null ? 'At rest, as you arranged it' : `${Math.round(value() * 100)} percent of the way through`,
    style: { '--at': value, '--rest': preview.rest }, on: { input: e => { ed.toEdit(); preview.scrub(e.target.valueAsNumber) } },
  })
  return h('div', { class: 'glass sc-scrub' },
    h('span', { hidden: calm }, iconButton({ label: () => preview.playing() ? 'Stop' : 'Play it through', icon: () => preview.playing() ? 'pause' : 'play', keys: 'P', onClick: () => { ed.toEdit(); preview.play() } })),
    range,
    h('button', { type: 'button', class: 'ui-button sc-scrub__back', disabled: () => preview.at() === null, on: { click: () => preview.leave() } }, h('span', null, 'Edit')),
    h('p', { class: 'sc-scrub__note', role: 'status', hidden: () => !preview.failed() && !(calm() && preview.at() !== null) }, () => preview.failed() || 'Your device asks for less motion, so the page keeps still for you.'))
}

export function help() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform), cmd = mac ? '⌘' : 'Ctrl'
  const keys = [
    ['Tab', 'Go from photo to photo'], ['Arrows', 'Move. With Shift further, with Alt less'], ['+ and −', 'Closer or further away'], ['] and [', 'With Shift: to the front or the back'],
    ['Enter', 'Crop. Drag the photo inside its frame, + and − zoom'], ['W', 'Show the whole photo'], ['R', 'Swap for another photo'], ['D', 'Duplicate'], ['H', 'Hide or show on this kind of screen'], ['Delete', 'Remove from the scene'],
    [`${cmd} A`, 'Select every photo'], [`${cmd} Z`, 'Undo. With Shift: redo'], ['Escape', 'Step back: crop, selection'], ['P', 'Play the scene through'], ['O', 'Turn the scene to see its depth'], ['0', 'Fit the screen on the table'],
  ]
  const hands = [
    ['Drag a corner', 'Resize. Shift switches keeping the shape, Alt resizes from the centre'], ['Drag a side', 'Change one side only'], [`Hold ${cmd}`, 'Drag without snapping'], ['Drag on empty table', 'Select several'], ['Shift and click', 'Add to the selection'],
    ['Pinch', 'Zoom the table, or the photo while cropping'], ['Scroll', 'Go through the scene as a visitor'], ['Space and drag', 'Move the table'],
  ]
  const rows = list => h('dl', { class: 'sc-keys' }, list.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))))
  sheet({ title: 'Keyboard and gestures', wide: true, content: h('div', { class: 'sc-help' }, rows(keys), rows(hands)) })
}
