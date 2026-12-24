// The light table: photos in justified rows, at a height the owner chooses.
// The library, the picker, galleries and photo list fields all lay their photos on this one.
import { h, signal, effect, untrack, scope } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { toast } from '../lib/ui.js'

const TICK = 'M5 12.5 10 17.5 19 7'
const CROSS = 'M6 6 18 18 M18 6 6 18'

function glyph(path, size = 16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', size)
  svg.setAttribute('height', size)
  svg.setAttribute('aria-hidden', 'true')
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  line.setAttribute('d', path)
  line.setAttribute('fill', 'none')
  line.setAttribute('stroke', 'currentColor')
  line.setAttribute('stroke-width', '2')
  line.setAttribute('stroke-linecap', 'round')
  line.setAttribute('stroke-linejoin', 'round')
  svg.append(line)
  return svg
}
const cross = size => glyph(CROSS, size)

/// What people read when a photo has no title: its file name without the ending.
export const photoName = photo => photo.title || photo.file.replace(/\.[^.]+$/, '')

export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

/// An item the table can show, made from a photo of the library.
export const photoItem = (photo, key = photo.id) => ({
  key, id: photo.id, photo,
  ratio: photo.width && photo.height ? photo.width / photo.height : 1.5,
  name: photoName(photo),
  state: photo.problem ? 'problem' : photo.key ? 'ready' : 'developing',
})

/// What the owner has chosen on a table: a signal of ids, in the order they were chosen. `photos()` has them as { id, print },
/// each as the picture it was at that moment. One whose file is replaced later is not what they chose any more, so it is let go,
/// but for those that `stays(id)` is true for, because they do not come from the table.
export function picks(start = [], stays = () => false) {
  const ids = signal([]), seen = new Map(), look = id => { const p = store.photo.peek(id); return { print: p?.print, key: p?.key } }
  const chosen = () => ids()
  chosen.peek = ids.peek
  chosen.set = next => {
    for (const id of seen.keys()) if (!next.includes(id)) seen.delete(id)
    for (const id of next) if (!seen.has(id)) seen.set(id, look(id))
    ids.set(next)
  }
  chosen.print = id => seen.get(id)?.print
  chosen.photos = () => ids.peek().map(id => ({ id, print: chosen.print(id) }))
  /// The photos have other names from now on.
  chosen.follow = names => {
    const now = [...seen].map(([id, was]) => [names.get(id), was]).filter(([id]) => id)
    seen.clear()
    for (const [id, was] of now) seen.set(id, was)
    ids.set(ids.peek().map(id => names.get(id)).filter(Boolean))
  }
  chosen.check = () => {
    const other = []
    for (const [id, was] of seen) {
      const now = look(id)
      if (!now.print || now.print === was.print) continue
      if (stays(id) || now.print === store.print(id, was.print)) seen.set(id, now)
      // Which file it had before it was developed, only the server knows.
      else if (was.key) other.push(id)
    }
    if (!other.length) return
    chosen.set(ids.peek().filter(id => !other.includes(id)))
    toast(`${other.length === 1 ? `${other[0].split('/')[1]} is not chosen any more, because its file was` : `${other.length} photos are not chosen any more, because their files were`} replaced just now. Choose again if you still want ${other.length === 1 ? 'it' : 'them'}.`, { kind: 'error', time: 9000 })
  }
  chosen.set(start)
  return chosen
}

/// Places photos in rows of equal height that fill the width. The last row keeps its own size.
export function justify(ratios, width, target, gap) {
  const boxes = []
  let y = 0
  for (let start = 0; start < ratios.length;) {
    let sum = 0, end = start, height = Infinity, without = Infinity
    while (end < ratios.length) {
      without = height
      sum += ratios[end++]
      height = (width - gap * (end - start - 1)) / sum
      if (height <= target) break
    }
    // Full: is the row closer to the wanted height with or without its last photo?
    if (height < target && end - start > 1 && without - target < target - height) { height = without; end-- }
    if (height > target * 1.3 && end === ratios.length) height = target
    let x = 0
    for (let i = start; i < end; i++) {
      const w = height * ratios[i], left = Math.round(x), right = Math.round(x + w)
      boxes.push({ x: left, y, w: Math.max(24, right - left), h: Math.round(height) })
      x += w + gap
    }
    y += Math.round(height) + gap
    start = end
  }
  return { boxes, height: Math.max(0, y - gap) }
}

const spread = (list, from, to) => list.slice(Math.min(from, to), Math.max(from, to) + 1)

/**
 * options:
 *   label        what the table holds, for screen readers
 *   size         signal: wanted row height in px
 *   gap          px between photos
 *   selection    see picks
 *   press        what a plain click does: 'open' (toggles while something is selected) or 'toggle'
 *   usable(item) whether a photo can be chosen at all
 *   numbered     show the order of choosing instead of a tick
 *   onOpen(item), onRemove(items, photos), onReorder(keys, index), onDrop(target, photos, as)
 *                photos: [{ id, print }], as they were on screen. `as`: as of when they are meant
 *   canDrop(target) -> bool      targets carry `data-drop`
 *   removable    a button on each photo that calls onRemove
 *   stage        element whose empty space starts a marquee, scroller: element that scrolls
 */
export function lightTable(options) {
  const { selection, size, gap = 8, numbered = false, press = 'open' } = options
  const el = h('div', { class: 'lib-table', role: 'listbox', tabindex: '-1', 'aria-label': options.label })
  if (selection) el.setAttribute('aria-multiselectable', 'true')
  const caret = h('div', { class: 'lib-table__caret', 'aria-hidden': 'true' })
  const cells = new Map()          // key -> cell
  const stops = []
  let groups = [], order = [], active = null, anchor = null, width = 0, dragged = false

  const chosen = () => (selection ? selection() : [])
  const scroller = () => {
    let at = options.scroller || el.parentElement
    while (at && !(at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY))) at = at.parentElement
    return at || document.scrollingElement
  }
  const cellOf = id => order.find(cell => cell.item.id === id)

  // -- Cells ----------------------------------------------------------------

  function makeCell(item) {
    const paper = h('span', { class: 'lib-frame__paper' })
    const check = h('span', { class: 'lib-frame__check', 'aria-hidden': 'true' })
    const note = h('span', { class: 'lib-frame__note' })
    const node = h('div', { class: 'lib-frame', role: 'option', tabindex: '-1' }, paper, note)
    if (selection) node.append(check)
    const cell = { item, node, paper, check, note, box: null, img: null, local: null, wanted: 0, stop: null }
    if (options.removable) {
      const button = h('button', { class: 'lib-frame__remove', type: 'button', tabindex: '-1', on: { click: e => { e.stopPropagation(); options.onRemove([cell.item]) } } }, cross(14))
      cell.remove = button
      node.append(button)
    }
    node._cell = cell
    return cell
  }

  /// `among` is the name over its group. Only photos can stand in the list, so each of them says it.
  function paint(cell, item, among) {
    const { node, note } = cell, before = cell.item
    cell.item = item
    // Another file: the picture of the one before must not stay for as long as the new one takes to come.
    if (before.photo && item.photo && before.photo.print !== item.photo.print && (cell.img || cell.local)) {
      cell.img?.remove(); cell.local?.remove()
      cell.img = cell.local = null
      cell.wanted = 0
      cell.paper.style.backgroundImage = ''
    }
    node.dataset.state = item.state
    if (options.usable) node.setAttribute('aria-disabled', !options.usable(item))
    const label = item.state === 'problem' ? `${item.name}, could not be developed` : item.state === 'ready' ? item.name : `${item.name}, ${item.state === 'failed' ? 'not added' : 'being added'}`
    node.setAttribute('aria-label', among ? `${label}, ${among}` : label)
    node.title = item.name
    if (cell.remove) cell.remove.setAttribute('aria-label', `Remove ${item.name}`)
    note.textContent = { problem: 'Could not be developed', failed: 'Not added', waiting: 'Waiting', developing: 'Developing' }[item.state] || ''
    const photo = item.photo
    if (photo) {
      node.style.setProperty('--tone', photo.tone || '#808080')
      if (photo.blur && !cell.local) cell.paper.style.backgroundImage = `url("${photo.blur}")`
    }
    if (item.job && !cell.stop) {
      cell.stop = scope(() => effect(() => node.style.setProperty('--sent', item.job.sent().toFixed(3)))).stop
    }
    if (item.preview && !cell.local && !cell.img) {
      cell.local = h('img', { class: 'lib-frame__local', src: item.preview, alt: '', draggable: 'false' })
      cell.paper.prepend(cell.local)
    }
    if (before !== item && before.photo?.key !== photo?.key) cell.wanted = 0
    if (cell.box) picture(cell)
  }

  /// Loads the developed photo at the size it is shown, and again only when it grows.
  function picture(cell) {
    const photo = cell.item.photo
    if (!photo?.key) return
    const need = Math.ceil(cell.box.w * Math.min(devicePixelRatio || 1, 2))
    if (need <= cell.wanted) return
    cell.wanted = Math.max(need, 320)
    const src = photoUrl(photo, cell.wanted)
    if (!cell.img) {
      cell.img = h('img', { class: 'lib-frame__img', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' })
      cell.paper.append(cell.img)
      if (cell.local) {
        // The print is finished: let the real photo come up over the local one.
        const local = cell.local
        cell.img.loading = 'eager'
        cell.img.classList.add('lib-frame__img--develop')
        cell.img.addEventListener('animationend', () => { local.remove(); cell.local = null; cell.img.classList.remove('lib-frame__img--develop', 'is-in') }, { once: true })
        cell.img.addEventListener('load', () => cell.img.classList.add('is-in'), { once: true })
      }
    }
    if (cell.img.getAttribute('src') !== src) cell.img.src = src
  }

  // -- Layout ---------------------------------------------------------------

  function layout(moving) {
    width = el.clientWidth
    if (!width) return
    el.classList.toggle('lib-table--moving', !!moving)
    const target = Math.min(size ? size() : 220, Math.max(140, width * 1.1))
    let y = 0
    for (const group of groups) {
      if (group.head) {
        group.head.style.translate = `0 ${y}px`
        y += group.head.offsetHeight + 12
      }
      const { boxes, height } = justify(group.cells.map(cell => cell.item.ratio), width, target, gap)
      group.top = y
      group.cells.forEach((cell, i) => {
        const box = boxes[i]
        cell.box = { ...box, y: box.y + y }
        cell.node.style.translate = `${box.x}px ${box.y + y}px`
        cell.node.style.width = `${box.w}px`
        cell.node.style.height = `${box.h}px`
        cell.node.classList.toggle('lib-frame--small', box.w < 110 || box.h < 90)
        picture(cell)
      })
      y += height + (group.cells.length ? (options.groupGap ?? 48) : 24)
    }
    const last = groups.at(-1)
    el.style.height = `${Math.max(0, y - (last?.cells.length ? (options.groupGap ?? 48) : 0))}px`
  }

  /// groups: [{ key, name, head?: Node, items: [...] }]
  const update = next => untrack(() => lay(next))
  function lay(next) {
    const seen = new Set(), had = cells.size > 0
    order = []
    const keep = new Set()
    groups = next.map(group => {
      const list = group.items.map(item => {
        let cell = cells.get(item.key), fresh = !cell
        if (fresh) cells.set(item.key, cell = makeCell(item))
        paint(cell, item, group.head && group.name)
        if (fresh) cell.node.classList.add('lib-frame--new')
        else cell.node.classList.remove('lib-frame--new')
        seen.add(item.key)
        order.push(cell)
        return cell
      })
      if (group.head) keep.add(group.head)
      return { ...group, cells: list }
    })
    for (const [key, cell] of cells) if (!seen.has(key)) { cell.stop?.(); cell.node.remove(); cells.delete(key) }
    // Keep the document in reading order without touching what is already in place.
    let at = el.firstChild
    const place = node => { if (node === at) at = at.nextSibling; else el.insertBefore(node, at) }
    for (const child of [...el.children]) if (child.classList.contains('lib-table__head') && !keep.has(child)) { if (child === at) at = at.nextSibling; child.remove() }
    for (const group of groups) { if (group.head) place(group.head); group.cells.forEach(cell => place(cell.node)) }
    if (active && !cells.has(active)) active = null
    rove()
    mark()
    layout(had)
  }

  function rove(cell = active ? cells.get(active) : order[0]) {
    for (const other of order) other.node.tabIndex = other === cell ? 0 : -1
  }

  function focus(cell, scroll = true) {
    if (!cell) return
    active = cell.item.key
    rove(cell)
    cell.node.focus({ preventScroll: true })
    if (scroll) cell.node.scrollIntoView({ block: 'nearest' })
  }

  // -- Selection ------------------------------------------------------------

  function mark() {
    if (!selection) return
    const ids = selection()
    el.toggleAttribute('data-picking', ids.length > 0)
    for (const cell of order) {
      const at = cell.item.id ? ids.indexOf(cell.item.id) : -1
      cell.node.setAttribute('aria-selected', at >= 0)
      const text = at >= 0 && numbered ? String(at + 1) : ''
      if (cell.check.dataset.n !== text || !cell.check.firstChild) {
        cell.check.dataset.n = text
        cell.check.replaceChildren(text ? document.createTextNode(text) : glyph(TICK, 14))
      }
    }
  }
  /// What the owner had in front of them: the picture they chose, or the one that is there now.
  const seenAs = items => items.filter(i => i.id).map(({ id, photo }) => ({ id, print: selection?.print(id) ?? photo?.print }))
  const can = cell => !!cell?.item.id && (options.usable?.(cell.item) ?? true)
  function toggle(cell) {
    if (!selection || !can(cell)) return
    const id = cell.item.id, now = selection()
    if (options.single) selection.set(now[0] === id ? [] : [id])
    else selection.set(now.includes(id) ? now.filter(x => x !== id) : [...now, id])
    anchor = cell.item.key
  }
  function reach(cell) {
    const from = order.findIndex(c => c.item.key === anchor), to = order.indexOf(cell)
    if (from < 0 || options.single) return toggle(cell)
    const ids = spread(order, from, to).filter(can).map(c => c.item.id)
    if (from > to) ids.reverse()
    selection.set([...new Set([...selection(), ...ids])])
  }

  function click(e) {
    const node = e.target.closest('.lib-frame')
    if (!node || e.target.closest('button')) return
    if (dragged) { dragged = false; return }
    const cell = node._cell
    active = cell.item.key
    rove(cell)
    const wants = selection && (e.target.closest('.lib-frame__check') || press === 'toggle' || e.metaKey || e.ctrlKey || (press === 'open' && chosen().length > 0))
    if (selection && e.shiftKey) reach(cell)
    else if (wants) toggle(cell)
    else options.onOpen?.(cell.item)
  }

  function nearest(cell, way) {
    // Up and down: the photo in the next row whose middle is closest.
    const { box } = cell, middle = box.x + box.w / 2
    let best = null, score = Infinity
    for (const other of order) {
      const gapY = way > 0 ? other.box.y - (box.y + box.h) : box.y - (other.box.y + other.box.h)
      if (gapY < -1) continue
      const s = gapY * 1000 + Math.abs(other.box.x + other.box.w / 2 - middle)
      if (s < score) { score = s; best = other }
    }
    return best
  }

  function keys(e) {
    const cell = e.target.closest('.lib-frame')?._cell
    if (!cell || e.target.closest('button')) return
    const at = order.indexOf(cell)
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (e.altKey && options.onReorder && (step || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const by = step || (e.key === 'ArrowUp' ? -1 : 1), to = at + (by > 0 ? 2 : -1)
      if (to < 0 || to > order.length) return
      const key = cell.item.key
      options.onReorder([key], to)
      requestAnimationFrame(() => focus(cells.get(key)))
      return
    }
    let next
    if (step) next = order[at + step]
    else if (e.key === 'ArrowUp') next = nearest(cell, -1)
    else if (e.key === 'ArrowDown') next = nearest(cell, 1)
    else if (e.key === 'Home') next = order[0]
    else if (e.key === 'End') next = order.at(-1)
    else if (e.key === ' ' && selection) { e.preventDefault(); return e.shiftKey ? reach(cell) : toggle(cell) }
    else if (e.key === 'Enter') { e.preventDefault(); return press === 'toggle' && !options.onOpen ? toggle(cell) : options.onOpen?.(cell.item) }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && selection && !options.single) {
      e.preventDefault()
      return selection.set([...new Set([...selection(), ...order.filter(can).map(c => c.item.id)])])
    } else if (e.key === 'Escape' && chosen().length) { e.preventDefault(); e.stopPropagation(); return selection.set([]) }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && options.onRemove) {
      e.preventDefault()
      const ids = chosen(), items = ids.length ? order.filter(c => ids.includes(c.item.id)).map(c => c.item) : [cell.item]
      return options.onRemove(items, seenAs(items))
    } else return
    e.preventDefault()
    if (!next) return
    if (e.shiftKey && selection && !options.single) {
      if (!anchor || !chosen().includes(cell.item.id)) { anchor = cell.item.key; if (!chosen().includes(cell.item.id)) toggle(cell) }
      focus(next)
      if (!chosen().includes(next.item.id)) toggle(next)
      return
    }
    focus(next)
  }

  // -- Dragging: photos to a target or to a new place, and the marquee --------

  let stopDrag = null
  /// Follows one pointer. Scrolls when it nears the edge, and always cleans up.
  function follow(e, { move, done }) {
    let x = e.clientX, y = e.clientY, frame = 0, live = true
    const tick = () => {
      if (!live) return
      const s = scroller(), r = s === document.scrollingElement ? { top: 0, bottom: innerHeight } : s.getBoundingClientRect()
      const near = y < r.top + 56 ? y - (r.top + 56) : y > r.bottom - 56 ? y - (r.bottom - 56) : 0
      if (near && y > r.top - 40 && y < r.bottom + 40) { const was = s.scrollTop; s.scrollTop += near / 4; if (s.scrollTop !== was) move(x, y) }
      frame = requestAnimationFrame(tick)
    }
    const onMove = ev => { if (ev.pointerId !== e.pointerId) return; x = ev.clientX; y = ev.clientY; move(x, y, ev) }
    const hold = ev => ev.preventDefault()
    const end = (ok) => {
      if (!live) return
      live = false
      cancelAnimationFrame(frame)
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel)
      removeEventListener('keydown', esc, true); removeEventListener('touchmove', hold); removeEventListener('selectstart', hold)
      stopDrag = null
      done(ok, x, y)
    }
    const up = ev => { if (ev.pointerId === e.pointerId) end(true) }
    const cancel = ev => { if (ev.pointerId === e.pointerId) end(false) }
    const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false) } }
    addEventListener('pointermove', onMove); addEventListener('pointerup', up); addEventListener('pointercancel', cancel)
    addEventListener('keydown', esc, true); addEventListener('touchmove', hold, { passive: false }); addEventListener('selectstart', hold)
    stopDrag = () => end(false)
    tick()
  }

  /// Where a photo dropped at this point would go: before or after which other one.
  function slotAt(x, y) {
    const r = el.getBoundingClientRect(), px = x - r.left, py = y - r.top
    let best = null, score = Infinity
    order.forEach((cell, i) => {
      const { box } = cell
      const dy = py < box.y ? box.y - py : py > box.y + box.h ? py - box.y - box.h : 0
      const middle = box.x + box.w / 2, dx = Math.abs(px - middle)
      const s = dy * 1000 + dx
      if (s < score) { score = s; best = { key: cell.item.key, box, after: px >= middle } }
    })
    return best
  }

  function carry(cell, e) {
    const ids = chosen(), as = store.moved.peek()
    const items = ids.includes(cell.item.id) ? order.filter(c => ids.includes(c.item.id)).map(c => c.item) : [cell.item]
    const ghost = h('div', { class: 'lib-table__ghost', 'aria-hidden': 'true' })
    const face = cell.node.querySelector('.lib-frame__img, .lib-frame__local')?.cloneNode()
    const scale = Math.min(.8, 120 / cell.box.h, 170 / cell.box.w)
    ghost.style.width = `${cell.box.w * scale}px`
    ghost.style.height = `${cell.box.h * scale}px`
    if (face) { face.className = ''; ghost.append(face) }
    if (items.length > 1) ghost.append(h('span', { class: 'lib-table__count mark' }, String(items.length)))
    // Inside an open dialog the ghost has to live in the same layer.
    ;(el.closest('dialog') || document.body).append(ghost)
    const keysMoving = items.map(i => i.key), photos = seenAs(items)
    keysMoving.forEach(k => cells.get(k)?.node.classList.add('lib-frame--lifted'))
    let target = null, slot = null
    const move = (x, y) => {
      // Beside the pointer, above a finger, and never outside the window.
      const gw = cell.box.w * scale, gh = cell.box.h * scale, finger = e.pointerType === 'touch'
      ghost.style.translate = `${finger ? Math.max(8, Math.min(innerWidth - gw - 8, x - gw / 2)) : x + 16 + gw > innerWidth ? x - gw - 16 : x + 16}px ${finger ? y - gh - 28 : y + 20}px`
      const over = options.onDrop ? document.elementFromPoint(x, y)?.closest('[data-drop]') : null
      if (over !== target) {
        target?.classList.remove('is-over')
        target = over && (options.canDrop?.(over, items) ?? true) ? over : null
        target?.classList.add('is-over')
      }
      if (options.onReorder) {
        slot = slotAt(x, y)
        if (slot) {
          caret.style.translate = `${slot.after ? slot.box.x + slot.box.w + gap / 2 - 1.5 : slot.box.x - gap / 2 - 1.5}px ${slot.box.y}px`
          caret.style.height = `${slot.box.h}px`
          if (!caret.isConnected) el.append(caret)
        }
      }
    }
    move(e.clientX, e.clientY)
    follow(e, {
      move,
      done(ok) {
        ghost.remove(); caret.remove()
        target?.classList.remove('is-over')
        keysMoving.forEach(k => cells.get(k)?.node.classList.remove('lib-frame--lifted'))
        setTimeout(() => { dragged = false })
        if (!ok) return
        if (target) options.onDrop(target, photos, as)
        // Photos moved in another window while these hung in the air: the places here are other ones now.
        else if (slot && options.onReorder && as === store.moved.peek()) {
          // Others may have come or gone meanwhile, but it still goes beside the one it was held to.
          const at = order.findIndex(c => c.item.key === slot.key)
          if (at >= 0) options.onReorder(keysMoving, slot.after ? at + 1 : at)
        }
      },
    })
  }

  function down(e) {
    const node = e.target.closest('.lib-frame')
    if (!node || e.button || e.target.closest('button') || stopDrag) return
    const cell = node._cell, sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch'
    dragged = false
    const drags = options.onReorder || (options.onDrop && !touch)
    let timer = 0
    const off = () => { clearTimeout(timer); removeEventListener('pointermove', move); removeEventListener('pointerup', off); removeEventListener('pointercancel', off) }
    const move = ev => {
      if (ev.pointerId !== e.pointerId || Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return
      off()
      if (touch || !drags || !can(cell)) return
      dragged = true
      carry(cell, ev)
    }
    if (touch) timer = setTimeout(() => {
      off()
      dragged = true
      navigator.vibrate?.(8)
      if (options.onReorder) carry(cell, e)
      else { if (selection) toggle(cell); addEventListener('pointerup', () => setTimeout(() => { dragged = false }), { once: true }) }
    }, 380)
    addEventListener('pointermove', move); addEventListener('pointerup', off); addEventListener('pointercancel', off)
  }

  function marquee(e) {
    if (!selection || options.single || e.button || e.pointerType === 'touch' || stopDrag) return
    if (e.target.closest('.lib-frame, button, input, textarea, select, a, label, [data-drop], dialog dialog')) return
    const s = scroller()
    if (e.target === s && e.offsetX >= s.clientWidth) return          // the scrollbar
    const base = e.shiftKey || e.metaKey || e.ctrlKey ? selection() : []
    const r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top
    const box = h('div', { class: 'lib-table__marquee', 'aria-hidden': 'true' })
    let drawn = false
    document.activeElement?.blur?.()
    follow(e, {
      move(x, y) {
        const now = el.getBoundingClientRect(), px = x - now.left, py = y - now.top
        const left = Math.min(ox, px), top = Math.min(oy, py), w = Math.abs(px - ox), t = Math.abs(py - oy)
        if (!drawn && Math.hypot(w, t) < 5) return
        if (!drawn) { drawn = true; el.append(box) }
        box.style.translate = `${left}px ${top}px`
        box.style.width = `${w}px`
        box.style.height = `${t}px`
        const hit = order.filter(c => can(c) && c.box.x < left + w && c.box.x + c.box.w > left && c.box.y < top + t && c.box.y + c.box.h > top).map(c => c.item.id)
        const next = [...new Set([...base, ...hit])], old = selection()
        if (next.length !== old.length || next.some((id, i) => id !== old[i])) selection.set(next)
      },
      done() { box.remove(); if (!drawn && !base.length && selection().length) selection.set([]) },
    })
  }

  el.addEventListener('click', click)
  el.addEventListener('keydown', keys)
  el.addEventListener('pointerdown', down)
  el.addEventListener('dragstart', e => e.preventDefault())
  el.addEventListener('contextmenu', e => { if (dragged) e.preventDefault() })
  el.addEventListener('focusin', e => { const cell = e.target.closest('.lib-frame')?._cell; if (cell) { active = cell.item.key; rove(cell) } })
  options.stage?.addEventListener('pointerdown', marquee)
  const watch = new ResizeObserver(() => requestAnimationFrame(() => { if (el.isConnected && el.clientWidth !== width) layout() }))
  watch.observe(el)
  // Chosen photos stay chosen when they are moved, here or in another window.
  if (selection) stops.push(effect(mark), store.keep({ names: selection.peek, follow: selection.follow }), effect(() => { store.library(); untrack(selection.check) }))
  if (size) stops.push(effect(() => { size(); if (order.length) untrack(() => layout()) }))

  return {
    el, update,
    items: () => order.map(cell => cell.item),
    focus: id => focus(id ? cellOf(id) : order[0]),
    layout,
    destroy() {
      stopDrag?.()
      watch.disconnect()
      options.stage?.removeEventListener('pointerdown', marquee)
      stops.forEach(stop => stop())
      for (const cell of cells.values()) cell.stop?.()
      cells.clear()
      el.remove()
    },
  }
}
