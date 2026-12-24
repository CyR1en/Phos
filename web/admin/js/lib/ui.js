// Controls. Every field takes { label, hint?, value, onInput, disabled? } where `value` is a signal, a
// function or a plain value, and returns one element. onInput(value) is called while the owner edits.
//
//   text      + type, placeholder, limit, autocomplete              onInput(string)
//   area      + placeholder, rows, limit                            grows with its text
//       `limit` in characters, see limits.js. Nothing is ever cut: a text that is too long says so.
//   number    + min, max, step, unit                                onInput(number)
//   slider    + min, max, step, format(v) -> string                 onInput(number)
//   toggle    onInput(boolean)
//   segmented + options [{ value, label, icon? }]                   icon only: the label is still read aloud
//   select    + options [{ value, label }] (array or function)
//   tags      a list of short texts, one per row                    onInput(string[])
//   (any field) hideLabel: true keeps the label for screen readers only
//
//   button({ label, kind: 'primary' | 'plain' | 'danger', icon?, onClick, disabled?, title? })
//       label, disabled may be functions. An onClick that returns a promise shows the button as busy.
//   iconButton({ label, icon, onClick, pressed?, disabled?, keys? })     label becomes the tooltip
//   icon(name)          names: see ICONS below
//   sheet({ title, content, wide?, actions?, onClose? }) -> close
//       content: a node or close => node. actions: elements for the bottom row (or close => elements).
//   confirm({ title, text, action, danger? }) -> Promise<boolean>
//   toast(message, { action?: { label, onClick }, kind?: 'error', about?, time?, onClose? }) -> close
//       A newer message takes the place of the one before. Trouble stays beside it, and so does one that says what it is `about`,
//       until there is a newer one about the same. onClose(acted) is called once when the message goes, with whether its action
//       was used.
//   menu(anchor, items) -> close
//       anchor: an element or { x, y }. items: { label, icon?, onClick, danger?, disabled?, checked?, keys? } or '-'
//   sortable(list, { onMove(from, to), handle?, lift? }) -> stop
//       `list` is an element whose element children are the items. `handle` is a selector inside an item
//       (default '[data-handle]', or the whole item when there is none). Drag it, or focus it and press
//       the arrow keys. Works for rows and for wrapped grids. onMove should change the data; render with
//       each() so that nodes and focus survive. `from` and `to` are places in the list as it is when the item is let go,
//       so an item needs the same element for as long as it is in the list: give each() a key that is not its place.
//   finishTyping()      some fields count only once the owner leaves them (`data-late`). This lets the one they are in count now
//   group(title, ...children)      a titled part of a form

import { h, effect, onStop, mount } from './dom.js'
import { LINE, TEXT, tooLong, tooMany, MANY } from './limits.js'

let count = 0
const uid = () => 'f' + ++count
const read = v => (typeof v === 'function' ? v : () => v)

// Drawn on a 20 unit grid with one line weight.
const ICONS = {
  home: 'M3.5 9.2 10 3.8l6.5 5.4M5.2 8v8.2h9.6V8',
  scene: 'M3 6.5h6v7H3zM11 3.5h5.5v5H11zM11.5 11.5H17v5h-5.5z',
  photos: 'M3 4.5h14v11H3zM3 13l3.8-3.6 3 2.7 2.7-2.3L17 13.4M12.9 7.6h.01',
  galleries: 'M3.2 6.8h10v9.4h-10zM6.6 3.8h10.2v9.4',
  about: 'M10 10.2a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2ZM4 16.4c.7-2.5 3-4 6-4s5.300 1.500 6 4',
  contact: 'M3 5h14v10H3zM3.300 5.400 10 10.700l6.700-5.300',
  look: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM10 3v14M10 6h4.900M10 8.700h6.600M10 11.400h6.700M10 14.100h5.600',
  inbox: 'M3 11.500 5.200 4.500h9.600L17 11.500v4H3zM3 11.500h4.200c.2 1.500 1.300 2.400 2.800 2.400s2.600-.9 2.800-2.400H17',
  settings: 'M3 6.500h7.500M14.500 6.500H17M12.500 4.500v4M3 13.500h2.500M9.500 13.500H17M7.500 11.500v4',
  publish: 'M10 13V3.800M6.200 7.300 10 3.500l3.800 3.800M3.800 12.500v3.700h12.400v-3.700',
  undo: 'M7 4 3.500 7.500 7 11M3.800 7.500h7.700a4.200 4.200 0 0 1 0 8.500H8',
  redo: 'm13 4 3.500 3.500L13 11M16.200 7.500H8.500a4.200 4.200 0 0 0 0 8.500H12',
  plus: 'M10 4v12M4 10h12', minus: 'M4 10h12', close: 'm5 5 10 10M15 5 5 15', check: 'm4 10.500 4 4 8-9',
  up: 'm5 12.500 5-5 5 5', down: 'm5 7.500 5 5 5-5', left: 'm12.500 5-5 5 5 5', right: 'm7.500 5 5 5-5 5',
  drag: 'M4 7.500h12M4 12.500h12', more: 'M5.300 10a.700.700 0 1 1-1.400 0 .700.700 0 0 1 1.400 0ZM10.700 10a.700.700 0 1 1-1.400 0 .700.700 0 0 1 1.400 0ZM16.100 10a.700.700 0 1 1-1.400 0 .700.700 0 0 1 1.400 0Z',
  trash: 'M3.500 5.500h13M8 5.300V3.500h4v1.800M5.200 5.500l.7 11h8.200l.7-11M8.500 8.500v5M11.500 8.500v5',
  eye: 'M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5ZM10 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400Z',
  'eye-off': 'M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5ZM4 16 16 4',
  lock: 'M5 9h10v7.500H5zM7 9V6.500a3 3 0 0 1 6 0V9', unlock: 'M5 9h10v7.500H5zM7 9V6.500a3 3 0 0 1 5.700-1.300',
  duplicate: 'M7 7h9.500v9.500H7zM13 7V3.500H3.500V13H7',
  desktop: 'M2.500 4h15v9.500h-15zM7 16.500h6M10 13.500v3', tablet: 'M4.500 2.800h11v14.400h-11zM9 14.800h2', phone: 'M6 2.800h8v14.400H6zM9 14.800h2',
  upload: 'M10 13V3.800M6.200 7.300 10 3.500l3.800 3.800M3.500 16.500h13', download: 'M10 3.500V13M6.200 9.500 10 13.300l3.800-3.800M3.500 16.500h13',
  link: 'M8.300 11.700a3 3 0 0 0 4.300 0l3-3a3 3 0 0 0-4.300-4.300l-1 1M11.700 8.300a3 3 0 0 0-4.300 0l-3 3a3 3 0 0 0 4.300 4.300l1-1',
  external: 'M11.500 3.500h5v5M16.200 3.800 9.500 10.500M14 11.500v5H3.500V6h5',
  search: 'M8.800 14.100a5.300 5.300 0 1 0 0-10.600 5.300 5.300 0 0 0 0 10.600ZM12.700 12.700l4 4',
  star: 'm10 3.300 2.050 4.300 4.700.6-3.450 3.250.87 4.650L10 13.800l-4.170 2.300.87-4.650L3.250 8.200l4.700-.6z',
  edit: 'm4 16 .8-3.500L13 4.300l2.700 2.700-8.200 8.200zM11.200 6.100l2.700 2.700',
  history: 'M4 10a6.200 6.200 0 1 1 1.800 4.400M4 10l-1.600-1.800M4 10l2-1.500M10 6.500V10l2.500 1.500',
  grid: 'M3.500 3.500h5v5h-5zM11.500 3.500h5v5h-5zM3.500 11.500h5v5h-5zM11.500 11.500h5v5h-5z', list: 'M7 5h10M7 10h10M7 15h10M3.500 5h.01M3.500 10h.01M3.500 15h.01',
  layers: 'm10 3.500 7 3.700-7 3.700-7-3.700zM3.500 10.300 10 13.700l6.500-3.400M3.500 13.300 10 16.700l6.500-3.400',
  image: 'M3 4.500h14v11H3zM3 13l3.800-3.600 3 2.700 2.700-2.300L17 13.400M12.900 7.600h.01',
  crop: 'M6 2.500V14h11.500M2.500 6H14v11.500', move: 'M10 2.800v14.400M2.800 10h14.400M8 4.800l2-2 2 2M8 15.200l2 2 2-2M4.800 8l-2 2 2 2M15.200 8l2 2-2 2',
  front: 'M7 7h9.500v9.500H7zM4 11.500H3.500v-8h8V4', back: 'M3.500 3.500H13V13H3.500zM16 8.500h.5v8h-8V16',
  fit: 'M3.500 7V3.500H7M13 3.500h3.500V7M16.500 13v3.500H13M7 16.500H3.500V13', 'zoom-in': 'M8.800 14.100a5.300 5.300 0 1 0 0-10.600 5.300 5.300 0 0 0 0 10.600ZM12.700 12.700l4 4M8.800 6.500v4.600M6.500 8.800h4.600',
  'zoom-out': 'M8.800 14.100a5.300 5.300 0 1 0 0-10.600 5.300 5.300 0 0 0 0 10.600ZM12.700 12.700l4 4M6.500 8.800h4.600',
  snap: 'M4 3.500v7a6 6 0 0 0 12 0v-7h-3.500v7a2.500 2.500 0 0 1-5 0v-7zM4 7h3.500M12.500 7H16',
  play: 'M6.500 4v12l9.500-6z', pause: 'M7 4.500v11M13 4.500v11',
  'align-left': 'M3.500 3v14M6.500 5.500h10v3.500h-10zM6.500 11.500h6V15h-6z', 'align-center': 'M10 3v14M4.500 5.500h11v3.500h-11zM6.500 11.500h7V15h-7z', 'align-right': 'M16.500 3v14M3.500 5.500h10v3.500h-10zM7.500 11.500h6V15h-6z',
  'align-top': 'M3 3.500h14M5.500 6.500v10H9v-10zM11.500 6.500v6H15v-6z', 'align-middle': 'M3 10h14M5.500 4.500v11H9v-11zM11.500 6.500v7H15v-7z', 'align-bottom': 'M3 16.500h14M5.500 3.500v10H9v-10zM11.500 7.500v6H15v-6z',
  warning: 'M10 3.500 17.500 16.500h-15zM10 8.500v3.800M10 14.300h.01', info: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM10 9.200V14M10 6.500h.01',
  keyboard: 'M2.500 5.500h15v9h-15zM5.500 8.500h.01M8.500 8.500h.01M11.500 8.500h.01M14.500 8.500h.01M6.500 11.700h7',
  'sign-out': 'M12 6V3.500H3.500v13H12V14M8 10h9M14.300 7.300 17 10l-2.700 2.700', refresh: 'M16 10a6 6 0 1 1-1.700-4.200M16 3.500v3h-3',
  sun: 'M10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM10 2.500v1.500M10 16v1.500M2.500 10H4M16 10h1.500M4.700 4.700l1 1M14.300 14.300l1 1M4.700 15.300l1-1M14.300 5.700l1-1',
  moon: 'M15.800 11.800A6.300 6.300 0 0 1 8.200 4.200a6.300 6.300 0 1 0 7.600 7.600Z', auto: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM10 3v14a7 7 0 0 0 0-14Z',
  folder: 'M3 5h5l1.500 2H17v8.500H3z', tag: 'M3.500 3.500h6l7 7-6 6-7-7zM6.700 6.700h.01', focus: 'M10 6.800a3.200 3.200 0 1 0 0 6.400 3.200 3.200 0 0 0 0-6.400ZM10 2.500v3M10 14.500v3M2.500 10h3M14.500 10h3',
  sliders: 'M3 6.500h7.500M14.500 6.500H17M12.500 4.500v4M3 13.500h2.500M9.500 13.500H17M7.500 11.500v4', reply: 'M8 4.500 3.500 9 8 13.500M3.800 9H11a5.500 5.500 0 0 1 5.500 5.500V16',
}

export function icon(name) {
  const box = document.createElement('span')
  box.className = 'ui-icon'
  box.setAttribute('aria-hidden', 'true')
  box.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] ?? ICONS.info}"/></svg>`
  return box
}

// -- Fields --------------------------------------------------------------------------------------

function field(kind, { label, hint, hideLabel }, make) {
  const id = uid()
  const hintId = hint ? id + 'h' : null
  const { control, side, over } = make(id, hintId)
  return h('div', { class: ['ui-field', 'ui-field--' + kind] },
    h('div', { class: 'ui-field__top' },
      h('label', { class: hideLabel ? 'ui-hidden' : 'ui-label', for: id }, label),
      side),
    control,
    over && overNote(over, id + 'o'),
    hint && h('p', { class: 'ui-hint', id: hintId }, hint))
}

/** The line under a field or a list that says it holds too much. `words()` is '' while everything fits. */
export const overNote = (words, id) => h('p', { class: 'ui-over', id, role: 'status', hidden: () => !words() }, words)

/** What a control needs to say that its text is too long: attributes for the control, and `over` for the note. */
export function limited(value, limit, id, hint) {
  const over = () => tooLong(read(value)(), limit)
  return { over, props: { 'aria-invalid': () => (over() ? 'true' : null), 'aria-describedby': () => [over() && id + 'o', hint].filter(Boolean).join(' ') || null } }
}

export function text({ value, onInput, type = 'text', placeholder, limit = LINE, autocomplete = 'off', disabled, inputmode, spellcheck, ...rest }) {
  return field('text', rest, (id, hint) => {
    const { over, props } = limited(value, limit, id, hint)
    return { over, control: h('input', {
      id, type, placeholder, autocomplete, disabled, inputmode, spellcheck, class: 'ui-input', ...props,
      value: () => read(value)() ?? '', on: { input: e => onInput?.(e.target.value) },
    }) }
  })
}

export function area({ value, onInput, placeholder, rows = 3, limit = TEXT, disabled, ...rest }) {
  return field('area', rest, (id, hint) => {
    const { over, props } = limited(value, limit, id, hint)
    const el = h('textarea', {
      id, placeholder, rows, disabled, class: 'ui-input ui-area', ...props,
      value: () => read(value)() ?? '', on: { input: e => { onInput?.(e.target.value); fit() } },
    })
    const fit = () => {
      if (CSS.supports('field-sizing', 'content') || !el.isConnected) return
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 2 + 'px'
    }
    effect(() => { read(value)(); requestAnimationFrame(fit) })
    return { over, control: el }
  })
}

const clamp = (v, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, v))
const places = step => (String(step).split('.')[1] ?? '').length

export function number({ value, onInput, min, max, step = 1, unit, disabled, ...rest }) {
  return field('number', rest, (id, hint) => {
    const el = h('input', {
      id, type: 'text', inputmode: 'decimal', disabled, class: 'ui-input ui-number__input mark', 'aria-describedby': hint, autocomplete: 'off',
      on: {
        input: () => { const v = parseFloat(el.value.replace(',', '.')); if (Number.isFinite(v)) onInput?.(clamp(v, min, max)) },
        blur: () => { el.value = shown() },
        focus: () => el.select(),
        keydown: e => {
          const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]
          if (!by) return
          e.preventDefault()
          const now = Number(read(value)()) || 0
          const next = +clamp(now + by * step * (e.shiftKey ? 10 : 1), min, max).toFixed(places(step) + 1)
          el.value = next
          onInput?.(next)
        },
      },
    })
    const shown = () => { const v = Number(read(value)()); return Number.isFinite(v) ? String(+v.toFixed(Math.max(places(step), 1))) : '' }
    effect(() => { const v = shown(); if (document.activeElement !== el || parseFloat(el.value) !== parseFloat(v)) el.value = v })
    return { control: h('div', { class: 'ui-number' }, el, unit && h('span', { class: 'ui-number__unit mark' }, unit)) }
  })
}

export function slider({ value, onInput, min = 0, max = 1, step = 0.01, format, disabled, ...rest }) {
  const show = format ?? (v => String(+Number(v).toFixed(places(step))))
  const now = () => Number(read(value)()) || 0
  return field('slider', rest, (id, hint) => ({
    side: h('output', { class: 'ui-value mark', for: id }, () => show(now())),
    control: h('input', {
      id, type: 'range', min, max, step, disabled, class: 'ui-slider', 'aria-describedby': hint,
      'aria-valuetext': () => show(now()), style: { '--at': () => clamp((now() - min) / (max - min), 0, 1) },
      value: () => String(now()), on: { input: e => onInput?.(e.target.valueAsNumber) },
    }),
  }))
}

export function toggle({ label, hint, value, onInput, disabled, hideLabel }) {
  const id = uid()
  const el = h('input', {
    id, type: 'checkbox', role: 'switch', class: 'ui-switch', disabled, checked: () => !!read(value)(),
    'aria-describedby': hint ? id + 'h' : null, on: { change: e => onInput?.(e.target.checked) },
  })
  return h('div', { class: 'ui-field ui-field--toggle' },
    h('div', { class: 'ui-field__top' }, h('label', { for: id, class: hideLabel ? 'ui-hidden' : 'ui-label' }, label), el),
    hint && h('p', { class: 'ui-hint', id: id + 'h' }, hint))
}

export function segmented({ label, hint, value, onInput, options, disabled, hideLabel }) {
  const id = uid()
  return h('div', { class: 'ui-field ui-field--segmented', role: 'radiogroup', 'aria-labelledby': id, 'aria-describedby': hint ? id + 'h' : null },
    h('div', { class: 'ui-field__top' }, h('span', { id, class: hideLabel ? 'ui-hidden' : 'ui-label' }, label)),
    h('div', { class: 'ui-segments' }, options.map(o => h('label', { class: 'ui-segment', title: o.icon ? o.label : null },
      h('input', { type: 'radio', name: id, value: o.value, disabled, 'aria-label': o.icon ? o.label : null, checked: () => read(value)() === o.value, on: { change: () => onInput?.(o.value) } }),
      h('span', null, o.icon ? icon(o.icon) : o.label)))),
    hint && h('p', { class: 'ui-hint', id: id + 'h' }, hint))
}

export function select({ value, onInput, options, disabled, ...rest }) {
  return field('select', rest, (id, hint) => {
    const el = h('select', { id, disabled, class: 'ui-input ui-select__input', 'aria-describedby': hint, on: { change: e => onInput?.(e.target.value) } },
      () => read(options)().map(o => h('option', { value: o.value }, o.label)))
    effect(() => { read(options)(); el.value = read(value)() ?? '' })
    return { control: h('div', { class: 'ui-select' }, el, icon('down')) }
  })
}

export function tags({ label, hint, value, onInput, placeholder = 'Add another', hideLabel }) {
  const id = uid()
  const list = () => read(value)() ?? []
  const rows = h('div', { class: 'ui-tags__rows' })
  const adder = h('input', {
    id, class: 'ui-input', placeholder, autocomplete: 'off', 'aria-describedby': hint ? id + 'h' : null, 'data-late': true, 'data-native-undo': true,
    on: {
      keydown: e => { if (e.key === 'Enter') { e.preventDefault(); put() } },
      blur: () => put(), paste: e => {
        const lines = e.clipboardData.getData('text').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
        if (lines.length > 1) { e.preventDefault(); onInput?.([...list(), ...lines]) }
      },
    },
  })
  const put = () => { const v = adder.value.trim(); if (v) { adder.value = ''; onInput?.([...list(), v]) } }
  const without = row => list().filter((_, k) => k !== nodes.indexOf(row))
  const remove = row => { const i = nodes.indexOf(row); onInput?.(without(row)); (nodes[Math.min(i, nodes.length - 1)]?.querySelector('input') ?? adder).focus() }
  let nodes = []
  const make = () => {
    const input = h('input', { class: 'ui-input', autocomplete: 'off', on: {
      input: e => onInput?.(list().map((x, k) => (k === nodes.indexOf(row) ? e.target.value : x))),
      keydown: e => {
        if (e.key === 'Enter') { e.preventDefault(); (nodes[nodes.indexOf(row) + 1]?.querySelector('input') ?? adder).focus() }
        if (e.key === 'Backspace' && !e.target.value) { e.preventDefault(); remove(row) }
      },
      blur: e => { if (!e.target.value.trim() && nodes.includes(row)) onInput?.(without(row)) },
    } })
    const row = h('div', { class: 'ui-tags__row' }, h('button', { type: 'button', class: 'ui-handle', 'data-handle': true, 'aria-label': 'Reorder' }, icon('drag')), input,
      iconButton({ label: 'Remove', icon: 'close', onClick: () => remove(row) }))
    return row
  }
  effect(() => {
    const items = list(), free = [...nodes], take = row => { const at = free.indexOf(row); return at < 0 ? null : free.splice(at, 1)[0] }
    // A row goes with its words, so that a hand or a cursor in it stays with them. Only words that nobody had before take a row over.
    const says = v => row => row.querySelector('input').value === v
    const next = items.map((v, i) => nodes[i] && says(v)(nodes[i]) && take(nodes[i]))
    items.forEach((v, i) => { next[i] ||= take(free.find(says(v))) })
    items.forEach((v, i) => {
      const row = next[i] ||= (items.length === nodes.length && take(nodes[i])) || make(), input = row.querySelector('input')
      if (input.value !== v) input.value = v
      input.setAttribute('aria-label', `${label}, ${i + 1}`)
      if (tooLong(v, LINE)) input.setAttribute('aria-invalid', 'true')
      else input.removeAttribute('aria-invalid')
    })
    nodes = next
    for (const row of free) row.remove()
    next.forEach((row, i) => { if (rows.children[i] !== row) rows.insertBefore(row, rows.children[i] ?? null) })
  })
  sortable(rows, { onMove: (from, to) => onInput?.(moved(list(), from, to)) })
  const over = () => list().map(v => tooLong(v, LINE)).find(Boolean) || tooMany(list().length, MANY.gear, 'line')
  return h('div', { class: 'ui-field ui-field--tags' },
    h('div', { class: 'ui-field__top' }, h('label', { for: id, class: hideLabel ? 'ui-hidden' : 'ui-label' }, label)),
    rows, adder, overNote(over, id + 'o'), hint && h('p', { class: 'ui-hint', id: id + 'h' }, hint))
}

export function finishTyping() {
  const at = document.activeElement
  if (at?.matches?.('[data-late]')) { at.blur(); at.focus({ preventScroll: true }) }
}

/** A copy of the list with one item moved. */
export function moved(list, from, to) {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export const group = (title, ...children) =>
  h('section', { class: 'ui-group' }, title && h('h3', { class: 'ui-group__title' }, title), ...children)

// -- Buttons -------------------------------------------------------------------------------------

export function button({ label, kind = 'plain', icon: name, onClick, disabled, title, type = 'button', class: extra }) {
  const el = h('button', { type, class: ['ui-button', 'ui-button--' + kind, extra], title, disabled: () => !!read(disabled)() },
    name && icon(name), h('span', null, label))
  if (onClick) el.addEventListener('click', e => busy(el, () => onClick(e)))
  return el
}

export function iconButton({ label, icon: name, onClick, pressed, disabled, keys, class: extra }) {
  const el = h('button', {
    type: 'button', class: ['ui-icon-button', extra], disabled: () => !!read(disabled)(),
    'aria-label': label, title: () => [read(label)(), keys && `(${keys})`].filter(Boolean).join(' '),
    'aria-pressed': pressed === undefined ? null : () => String(!!read(pressed)()),
  }, typeof name === 'function' ? () => icon(name()) : icon(name))
  if (onClick) el.addEventListener('click', e => busy(el, () => onClick(e)))
  return el
}

function busy(el, run) {
  if (el.getAttribute('aria-busy') === 'true') return
  const result = run()
  if (!result?.then) return
  el.setAttribute('aria-busy', 'true')
  result.catch(error => { if (error?.name !== 'AbortError') toast(error.message, { kind: 'error' }) }).finally(() => el.removeAttribute('aria-busy'))
}

// -- Sheets, menus, toasts -----------------------------------------------------------------------

export function sheet({ title, content, wide, actions, onClose, class: extra }) {
  const titleId = uid()
  let unmount = null
  let closed = false
  const body = h('div', { class: 'ui-sheet__body' })
  const dialog = h('dialog', { class: ['ui-sheet glass glass--pane', wide && 'ui-sheet--wide', extra], 'aria-labelledby': titleId },
    h('header', { class: 'ui-sheet__top' }, h('h2', { id: titleId, class: 'ui-sheet__title' }, title), iconButton({ label: 'Close', icon: 'close', onClick: () => close() })),
    body)
  const close = () => {
    if (closed) return
    closed = true
    dialog.close()
    unmount?.()
    dialog.remove()
    onClose?.()
  }
  dialog.addEventListener('cancel', e => { if (e.target === dialog) { e.preventDefault(); close() } })
  dialog.addEventListener('close', () => close())
  let downOutside = false
  dialog.addEventListener('pointerdown', e => { downOutside = e.target === dialog && outside(dialog, e) })
  dialog.addEventListener('click', e => { if (downOutside && e.target === dialog && outside(dialog, e)) close() })
  document.body.append(dialog)
  unmount = mount(body, () => (typeof content === 'function' ? content(close) : content))
  const row = typeof actions === 'function' ? actions(close) : actions
  if (row) dialog.append(h('footer', { class: 'ui-sheet__actions' }, row))
  dialog.showModal()
  // Not even a question comes before signing in again: until then its answer could go nowhere.
  const door = document.querySelector('.door[open]')
  if (door) { door.close(); door.showModal(); return close }
  const first = body.querySelector('[autofocus], input:not([type=hidden]), textarea, select')
  ;(first ?? dialog.querySelector('.ui-sheet__actions .ui-button--primary') ?? dialog.querySelector('button')).focus({ preventScroll: true })
  return close
}

const outside = (el, e) => { const r = el.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom }

export function confirm({ title, text: words, action = 'Continue', cancel = 'Cancel', danger }) {
  return new Promise(resolve => {
    let answer = false
    const yes = button({ label: action, kind: danger ? 'danger' : 'primary', onClick: () => { answer = true; close() } })
    const close = sheet({ title, class: 'ui-sheet--small', content: h('p', { class: 'ui-sheet__text' }, words), onClose: () => resolve(answer), actions: close => [button({ label: cancel, onClick: close }), yes] })
    yes.focus()
  })
}

let toasts = null
const closers = new WeakMap()     // toast -> what closes it
export function toast(message, { action, kind, about = '', time, onClose } = {}) {
  if (!toasts) { toasts = h('div', { class: 'ui-toasts', popover: 'manual', role: 'status', 'aria-live': 'polite' }); document.body.append(toasts) }
  const el = h('div', { class: ['ui-toast glass', kind && 'ui-toast--' + kind], dataset: { about } }, kind === 'error' && icon('warning'), h('span', null, message),
    action && button({ label: action.label, kind: 'plain', onClick: () => { close(true); return action.onClick() } }))
  let timer = 0
  const close = acted => { clearTimeout(timer); if (!el.isConnected) return; el.remove(); if (!toasts.children.length) toasts.hidePopover?.(); onClose?.(acted === true) }
  closers.set(el, close)
  for (const old of [...toasts.children]) if (!old.classList.contains('ui-toast--error') && old.dataset.about === about) closers.get(old)()
  while (toasts.children.length > 2) closers.get(toasts.firstChild)()
  toasts.append(el)
  // Shown again each time so that it sits above any dialog opened since.
  if (toasts.matches(':popover-open')) toasts.hidePopover()
  toasts.showPopover?.()
  const start = () => { clearTimeout(timer); timer = setTimeout(close, time ?? (action || about || kind === 'error' ? 8000 : 3200)) }
  el.addEventListener('pointerenter', () => clearTimeout(timer))
  el.addEventListener('pointerleave', start)
  start()
  return close
}

export function menu(anchor, items) {
  const from = document.activeElement
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    el.remove()
    if (anchor.setAttribute) anchor.setAttribute('aria-expanded', 'false')
    if (from?.isConnected && (document.activeElement === document.body || !document.activeElement)) from.focus({ preventScroll: true })
  }
  const el = h('div', { class: 'ui-menu glass glass--pane', role: 'menu', popover: 'auto', tabindex: '-1' }, items.filter(Boolean).map(i => i === '-'
    ? h('hr', { class: 'ui-menu__line' })
    : h('button', {
      type: 'button', class: ['ui-menu__item', i.danger && 'ui-menu__item--danger'], role: i.checked === undefined ? 'menuitem' : 'menuitemcheckbox', disabled: !!i.disabled,
      'aria-checked': i.checked === undefined ? null : String(!!i.checked),
      on: { click: () => { close(); i.onClick?.() } },
    }, i.icon || i.checked ? icon(i.checked ? 'check' : i.icon) : h('span', { class: 'ui-icon' }), h('span', null, i.label), i.keys && h('kbd', null, i.keys))))
  if (items.every(i => !i || i === '-' || (!i.icon && i.checked === undefined))) el.classList.add('ui-menu--plain')
  el.addEventListener('toggle', e => { if (e.newState === 'closed') close() })
  el.addEventListener('keydown', e => {
    const all = [...el.querySelectorAll('button:not(:disabled)')]
    const at = all.indexOf(document.activeElement)
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? all.length - 1 : at - 1, Home: 0, End: all.length - 1 }[e.key]
    if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length]?.focus() }
    if (e.key === 'Tab') close()
    else if (e.key.length === 1) { const hit = all.find(b => b.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase())); hit?.focus() }
  })
  // Inside a dialog the menu has to live in it, or the dialog makes it inert.
  ;((anchor.closest && anchor.closest('dialog')) || document.body).append(el)
  el.showPopover?.()
  const a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }
  const r = el.getBoundingClientRect()
  const x = clamp(a.left + r.width > innerWidth - 12 ? a.right - r.width : a.left, 12, Math.max(12, innerWidth - r.width - 12))
  const below = a.bottom + 8 + r.height <= innerHeight - 12
  el.style.left = x + 'px'
  el.style.top = Math.max(12, below ? a.bottom + 8 : a.top - 8 - r.height) + 'px'
  if (anchor.setAttribute) { anchor.setAttribute('aria-haspopup', 'menu'); anchor.setAttribute('aria-expanded', 'true') }
  el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
  return close
}

// -- Reordering ----------------------------------------------------------------------------------

export function sortable(list, { onMove, handle = '[data-handle]', lift } = {}) {
  const items = () => [...list.children].filter(c => c.nodeType === 1)
  const itemOf = node => { while (node && node.parentElement !== list) node = node.parentElement; return node }
  const grip = target => {
    const item = itemOf(target)
    if (!item) return null
    const own = target.closest?.(handle)
    if (own && list.contains(own)) return item
    return item.querySelector(handle) || target.closest('button, input, textarea, select, a') ? null : item
  }

  function down(e) {
    if (e.button || !e.isPrimary) return
    const item = grip(e.target)
    if (!item) return
    const all = items()
    const from = all.indexOf(item)
    if (all.length < 2) return
    const start = { x: e.clientX, y: e.clientY }
    const scroller = scrollable(list)
    const scrollStart = scroller.scrollTop
    let rects = null
    let to = from
    let raf = 0
    let last = e
    if (e.pointerType !== 'touch') e.preventDefault()

    const begin = () => {
      rects = all.map(el => el.getBoundingClientRect())
      list.dataset.sorting = ''
      item.dataset.lifted = ''
      lift?.(item)
      try { list.setPointerCapture(e.pointerId) } catch {}
      tick()
    }
    const slots = target => {
      const order = moved(all.map((_, i) => i), from, target)
      const column = rects.every(r => Math.abs(r.left - rects[0].left) < 4)
      const spots = new Array(all.length)
      if (!column) order.forEach((i, place) => { spots[i] = [rects[place].left - rects[i].left, rects[place].top - rects[i].top] })
      else {
        const gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 0
        let y = rects[0].top
        for (const i of order) { spots[i] = [0, y - rects[i].top]; y += rects[i].height + gap }
      }
      return spots
    }
    const place = () => {
      const scrolled = scroller.scrollTop - scrollStart
      const dx = last.clientX - start.x
      const dy = last.clientY - start.y + scrolled
      item.style.transform = `translate(${dx}px, ${dy}px)`
      const cx = rects[from].left + rects[from].width / 2 + dx
      const cy = rects[from].top + rects[from].height / 2 + dy
      let best = Infinity
      rects.forEach((r, i) => { const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy); if (d < best) { best = d; to = i } })
      const spots = slots(to)
      all.forEach((el, i) => { if (el !== item) el.style.transform = spots[i][0] || spots[i][1] ? `translate(${spots[i][0]}px, ${spots[i][1]}px)` : '' })
    }
    const tick = () => {
      const box = scroller === document.scrollingElement ? { top: 0, bottom: innerHeight } : scroller.getBoundingClientRect()
      const edge = 44
      if (last.clientY < box.top + edge) scroller.scrollTop -= (box.top + edge - last.clientY) / 4
      else if (last.clientY > box.bottom - edge) scroller.scrollTop += (last.clientY - box.bottom + edge) / 4
      place()
      raf = requestAnimationFrame(tick)
    }
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return
      last = ev
      if (!rects && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 4) begin()
      if (rects) ev.preventDefault()
    }
    const end = ev => {
      if (ev.type !== 'keydown' && ev.pointerId !== e.pointerId) return
      if (ev.type === 'keydown') { if (ev.key !== 'Escape') return; ev.preventDefault(); ev.stopPropagation(); to = from }
      if (ev.type === 'pointercancel') to = from
      cancelAnimationFrame(raf)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      removeEventListener('keydown', end, true)
      if (!rects) return
      const stopClick = c => { c.preventDefault(); c.stopPropagation() }
      addEventListener('click', stopClick, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', stopClick, true), 60)
      const at = item.getBoundingClientRect()
      delete list.dataset.sorting
      delete item.dataset.lifted
      for (const el of all) el.style.transform = ''
      if (to !== from) drop(item, moved(all, from, to))
      // Settle from where it was let go.
      requestAnimationFrame(() => {
        if (!item.isConnected) return
        const now = item.getBoundingClientRect()
        item.animate([{ transform: `translate(${at.left - now.left}px, ${at.top - now.top}px)`, zIndex: 2 }, { transform: 'none', zIndex: 2 }], { duration: 220, easing: 'cubic-bezier(.2,.9,.2,1)' })
      })
    }
    addEventListener('pointermove', move, { passive: false })
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
    addEventListener('keydown', end, true)
  }

  /** `order` is the list as it was on screen in the hand. Others may have come or gone meanwhile, so the item goes beside its neighbour. */
  function drop(item, order) {
    const now = items(), from = now.indexOf(item), rest = now.filter(el => el !== item), place = order.indexOf(item)
    if (from < 0) return
    const left = order.slice(0, place).reverse().find(el => rest.includes(el)), right = order.slice(place + 1).find(el => rest.includes(el))
    const to = left ? rest.indexOf(left) + 1 : right ? rest.indexOf(right) : from
    if (to !== from) onMove?.(from, to)
  }

  function key(e) {
    const own = e.target.closest?.(handle)
    const item = own && list.contains(own) ? itemOf(own) : e.target.parentElement === list ? e.target : null
    if (!item || e.metaKey || e.ctrlKey) return
    const all = items()
    const from = all.indexOf(item)
    const to = { ArrowUp: from - 1, ArrowLeft: from - 1, ArrowDown: from + 1, ArrowRight: from + 1, Home: 0, End: all.length - 1 }[e.key]
    // Without a handle the arrows may mean something else to the item, so they need Alt.
    if (to === undefined || (!own && !e.altKey)) return
    e.preventDefault()
    e.stopPropagation()
    if (to < 0 || to >= all.length || to === from) return
    onMove?.(from, to)
    const target = items()[to]
    const focus = own ? target?.querySelector(handle) : target
    focus?.focus()
    say(`Moved to position ${to + 1} of ${all.length}`)
  }

  list.addEventListener('pointerdown', down)
  list.addEventListener('keydown', key)
  const stop = () => { list.removeEventListener('pointerdown', down); list.removeEventListener('keydown', key) }
  onStop(stop)
  return stop
}

function scrollable(el) {
  for (let p = el; p && p !== document.body; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  }
  return document.scrollingElement
}

let speaker = null
/** Tells screen readers something that only the eye would notice. */
export function say(words) {
  if (!speaker) { speaker = h('div', { class: 'ui-hidden', 'aria-live': 'assertive' }); document.body.append(speaker) }
  speaker.textContent = words
}
