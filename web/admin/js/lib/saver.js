// Saves what is not part of the site and has no Publish: the words of a photo, its focal point, the name of a category.
//
//   saver.change('photos/a/b.jpg', { title: 'Dawn' })     saved a moment later, with whatever else changed there
//   saver.view('photos/a/b.jpg', photo)                   the photo with everything the owner changed so far; reactive
//   saver.state('photos/a/b.jpg')                         '' | 'saving' | 'saved' | 'failed'; reactive
//   await saver.flush(path?)                              sends what waits now; true when all of it arrived
//   saver.hold(paths, async then => { ... })              nothing about these is sent while the photo itself moves;
//                                                         then.renamed(from, to) and then.gone(path) say what became of it
//
// One request at a time for each address, so none can overtake another, and what the owner typed last wins. What could
// not be saved stays here, is tried again, and counts as unsaved (`store.unsaved()`) wherever the owner is meanwhile.

import { signal, batch } from './dom.js'
import { api } from './api.js'
import { store } from './store.js'
import { toast } from './ui.js'

const lines = new Map()      // address -> what is known about saving it
const turn = signal(0)       // goes up whenever any of them changed
const tell = () => turn.update(n => n + 1)

const some = o => Object.keys(o).length > 0
function lineOf(path) {
  let line = lines.get(path)
  if (!line) lines.set(path, line = { path, want: {}, sent: {}, state: '', error: null, timer: 0, running: null, held: 0, method: 'patch', took: null })
  return line
}

/** Two sets of changes as one. Choosing the focal point and leaving it to Phos rule each other out. */
export function merged(old, more) {
  const next = { ...old, ...more }
  if (more.focus_auto) { delete next.focus_x; delete next.focus_y } else if ('focus_x' in more || 'focus_y' in more) delete next.focus_auto
  return next
}

/** `wait` in ms. `took(answer)` replaces taking the library from the answer. */
function change(path, values, { wait = 500, method = 'patch', took } = {}) {
  const line = lineOf(path)
  Object.assign(line, { want: merged(line.want, values), state: 'saving', error: null, method, took })
  clearTimeout(line.timer)
  line.timer = setTimeout(() => push(line), wait)
  tell()
}

/** Forgets some changes that were not sent yet. */
function forget(path, ...keys) {
  const line = lines.get(path)
  if (!line) return
  for (const key of keys) delete line.want[key]
  if (!some(line.want) && !line.running) { clearTimeout(line.timer); line.state = ''; line.error = null }
  tell()
}

async function push(line) {
  clearTimeout(line.timer)
  while (line.running) await line.running
  if (line.held || !some(line.want)) return
  line.running = send(line)
  await line.running
  // Typed while the last request was under way.
  if (!line.error && some(line.want)) return push(line)
}

async function send(line) {
  line.sent = line.want
  line.want = {}
  line.state = 'saving'
  tell()
  try {
    const answer = await api[line.method](line.path, line.sent)
    batch(() => {
      if (line.took) line.took(answer)
      else store.setLibrary(answer)
      Object.assign(line, { sent: {}, running: null, error: null, state: some(line.want) ? 'saving' : 'saved' })
      tell()
    })
  } catch (error) {
    Object.assign(line, { want: merged(line.sent, line.want), sent: {}, running: null, error, state: 'failed' })
    if (error.status === 0 || error.status === 429 || error.status >= 500) line.timer = setTimeout(() => push(line), 4000)
    // Too long can be made shorter. Anything else the server will never take, such as words for a photo that is gone.
    else if (error.status !== 422 && error.status !== 413) {
      Object.assign(line, { want: {}, error: null })
      toast(error.message, { kind: 'error' })
      store.refreshLibrary().catch(() => {})
    }
    tell()
  }
}

const waits = line => some(line.want) || !!line.running
const picked = path => (path === undefined ? [...lines.values()] : [lines.get(path)].filter(Boolean))

async function flush(path) {
  await Promise.all(picked(path).map(push))
  return !picked(path).some(line => waits(line) || line.state === 'failed')
}

async function hold(paths, ask) {
  const held = paths.map(lineOf), became = []
  for (const line of held) { await push(line); line.held++ }
  // Another one may have started between the two, and must be over before the photo moves.
  for (const line of held) while (line.running) await line.running
  try {
    return await ask({ renamed: (from, to) => became.push([from, to]), gone: path => became.push([path, '']) })
  } finally {
    for (const line of held) line.held--
    for (const [from, to] of became) {
      const line = lines.get(from)
      if (!line) continue
      lines.delete(from)
      clearTimeout(line.timer)
      // What was typed while the photo moved belongs to it at its new address.
      if (to && some(line.want)) change(to, line.want, { wait: 0 })
    }
    for (const line of held) {
      if (line.held || lines.get(line.path) !== line) continue
      if (some(line.want)) push(line)
      else if (!line.state) lines.delete(line.path)
    }
    tell()
  }
}

function view(path, thing) {
  turn()
  const line = lines.get(path)
  if (!thing || !line || !waits(line)) return thing
  const mine = merged(line.sent, line.want), next = { ...thing, ...mine }
  if (mine.focus_auto) next.focus_own = false
  else if ('focus_x' in mine) next.focus_own = true
  return next
}

/** Why the last save of something failed, with its name, or ''. */
function trouble() {
  turn()
  const line = [...lines.values()].find(l => l.error && some(l.want))
  if (!line) return ''
  const [kind, slug, file] = line.path.split('/').map(decodeURIComponent)
  const name = kind === 'photos' ? file : kind === 'categories' && store.library.peek().categories.find(c => c.slug === slug)?.name
  return (name ? name + ': ' : '') + line.error.message
}

export const saver = {
  change, forget, flush, hold, view, trouble,
  state: path => { turn(); return lines.get(path)?.state ?? '' },
  error: path => { turn(); return lines.get(path)?.error ?? null },
}

store.join({ unsaved: () => [...lines.values()].some(waits), flush: () => flush(), trouble })
addEventListener('online', () => flush())
