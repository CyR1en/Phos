// Elements and signals: the whole "framework" of the admin.
//
//   const n = signal(1);  n() reads,  n.set(2),  n.update(v => v + 1),  n.peek() reads without tracking
//   effect(() => { ... })       runs now and again when a signal it read changes; may return a cleanup
//   h('p', { class: 'x', hidden: () => n() > 3 }, 'Count: ', () => n())
//
// h(tag, props?, ...children). Props: class (string, array or function), style (string or object),
// dataset, on: { click: fn }, ref: el => {}, anything else is a property or attribute. A function as a
// prop or a child is live: it runs again when its signals change. Children may be nodes, strings,
// arrays, null or false. A live child is rebuilt when it changes, so give inputs a live `value`
// instead of rebuilding them, and use each() for lists.
//
// each(() => items, item => key, (item, index) => node) keeps a node per key. `item` and `index` are
// signals. Pass the result as a child.
//
// mount(root, node or () => node) -> unmount. Prefer the function form: every effect created while it
// runs is stopped by unmount. Panels are mounted that way, so an effect() in a panel needs no cleanup.

let active = null      // the effect being run
let owner = null       // list that collects things to stop
let depth = 0
let ids = 0
const queue = new Set()
const attached = new WeakMap()   // node -> stops

export function signal(value) {
  const subs = new Set()
  const s = () => {
    if (active) { subs.add(active); active.deps.add(subs) }
    return value
  }
  s.peek = () => value
  s.set = next => {
    if (Object.is(next, value)) return next
    value = next
    for (const e of subs) queue.add(e)
    flush()
    return next
  }
  s.update = fn => s.set(fn(value))
  return s
}

function flush() {
  if (depth) return
  depth++
  let guard = 0
  try {
    while (queue.size) {
      // Oldest first: a parent rebuilds before the children it is about to throw away.
      let next = null
      for (const e of queue) if (!next || e.id < next.id) next = e
      queue.delete(next)
      if (++guard > 5000) { queue.clear(); throw new Error('Effects keep triggering each other') }
      try { next.run() } catch (error) { console.error(error) }
    }
  } finally { depth-- }
}

export function batch(fn) {
  depth++
  try { return fn() } finally { depth--; flush() }
}

export function untrack(fn) {
  const before = active
  active = null
  try { return fn() } finally { active = before }
}

export function effect(fn) {
  const e = { id: ++ids, deps: new Set(), inner: [], cleanup: null, stopped: false }
  const clear = () => {
    for (const d of e.deps) d.delete(e)
    e.deps.clear()
    const inner = e.inner
    e.inner = []
    for (const stop of inner) stop()
    if (typeof e.cleanup === 'function') { const c = e.cleanup; e.cleanup = null; untrack(c) }
  }
  e.run = () => {
    if (e.stopped) return
    clear()
    const [a, o] = [active, owner]
    active = e
    owner = e.inner
    try { e.cleanup = fn() } finally { active = a; owner = o }
  }
  const stop = () => { if (!e.stopped) { e.stopped = true; queue.delete(e); clear() } }
  if (owner) owner.push(stop)
  e.run()
  return stop
}

export function computed(fn) {
  const s = signal(undefined)
  effect(() => { s.set(fn()) })
  const read = () => s()
  read.peek = s.peek
  return read
}

/** Runs fn and collects what it starts: { value, stop }. */
export function scope(fn) {
  const stops = []
  const [a, o] = [active, owner]
  active = null
  owner = stops
  try {
    return { value: fn(), stop: () => { for (const s of stops.splice(0)) s() } }
  } finally { active = a; owner = o }
}

/** Runs fn when the surrounding panel, effect or mount ends. */
export function onStop(fn) { if (owner) owner.push(fn) }

const attach = (node, stop) => {
  const list = attached.get(node)
  if (list) list.push(stop)
  else attached.set(node, [stop])
}

function release(node) {
  for (const stop of attached.get(node) ?? []) stop()
  attached.delete(node)
  for (const child of node.childNodes) release(child)
}

export function mount(root, node) {
  const { value, stop } = scope(() => (typeof node === 'function' ? node() : node))
  const nodes = flat(value)
  root.append(...nodes)
  return () => { stop(); for (const n of nodes) { release(n); n.remove() } }
}

function flat(value, out = []) {
  if (value == null || value === false || value === true) return out
  if (Array.isArray(value)) { for (const v of value) flat(v, out); return out }
  if (typeof value === 'function') {
    const box = document.createDocumentFragment()
    add(box, value)
    out.push(...box.childNodes)
    return out
  }
  out.push(value instanceof Node ? value : document.createTextNode(String(value)))
  return out
}

function add(parent, child) {
  if (typeof child !== 'function') { parent.append(...flat(child)); return }
  const end = document.createComment('')
  let shown = []
  parent.append(end)
  attach(end, effect(() => {
    const next = flat(child())
    const focused = document.activeElement
    for (const n of shown) if (!next.includes(n)) n.remove()
    let ref = end
    for (let i = next.length - 1; i >= 0; i--) {
      if (next[i].nextSibling !== ref) ref.before(next[i])
      ref = next[i]
    }
    shown = next
    if (focused && focused !== document.activeElement && focused.isConnected) focused.focus({ preventScroll: true })
  }))
}

export function each(items, key, render) {
  const kept = new Map()
  onStop(() => { for (const k of kept.values()) k.stop(); kept.clear() })
  return () => {
    const seen = new Set()
    const nodes = items().map((item, i) => {
      const k = key(item, i)
      seen.add(k)
      let row = kept.get(k)
      if (row) { row.item.set(item); row.index.set(i) } else {
        const sig = signal(item)
        const index = signal(i)
        const { value, stop } = scope(() => render(sig, index))
        row = { item: sig, index, node: value, stop }
        kept.set(k, row)
      }
      return row.node
    })
    for (const [k, row] of kept) if (!seen.has(k)) { row.stop(); kept.delete(k) }
    return nodes
  }
}

const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'selected', 'indeterminate', 'textContent', 'innerHTML', 'inert', 'open'])

function set(el, name, value) {
  if (name === 'class') el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value || ''
  else if (name === 'style') {
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (typeof v === 'function') attach(el, effect(() => el.style.setProperty(css(k), v() ?? '')))
        else el.style.setProperty(css(k), v ?? '')
      }
    } else el.style.cssText = value || ''
  } else if (name === 'dataset') {
    for (const [k, v] of Object.entries(value)) {
      const put = x => { if (x == null || x === false) delete el.dataset[k]; else el.dataset[k] = x === true ? '' : x }
      if (typeof v === 'function') attach(el, effect(() => put(v())))
      else put(v)
    }
  } else if (PROPS.has(name) && name in el) {
    if (el[name] !== value) el[name] = value ?? (typeof el[name] === 'boolean' ? false : '')
  } else if (value == null || value === false) el.removeAttribute(name)
  else el.setAttribute(name, value === true ? '' : value)
}

const css = k => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()))

export function h(tag, props, ...children) {
  if (props != null && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props)
    props = null
  }
  const el = document.createElement(tag)
  const late = []
  for (const [name, value] of Object.entries(props ?? {})) {
    if (name === 'on') { for (const [type, fn] of Object.entries(value)) if (fn) el.addEventListener(type, fn) }
    else if (name === 'ref') late.push(value)
    else if (typeof value === 'function') late.push(() => attach(el, effect(() => set(el, name, value()))))
    // A <select> can only take its value once its options exist.
    else if (name === 'value') late.push(() => set(el, name, value))
    else set(el, name, value)
  }
  for (const child of children) add(el, child)
  for (const fn of late) fn(el)
  return el
}
