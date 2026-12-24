// Saves what is not part of the site and has no Publish: the words of a photo, its focal point, the name of a category.
//
//   saver.change('photos/a/b.jpg', { title: 'Dawn' })     saved a moment later, with whatever else changed there
//   saver.view('photos/a/b.jpg', photo)                   the photo with everything the owner changed so far; reactive
//   saver.state('photos/a/b.jpg')                         '' | 'saving' | 'saved' | 'failed'; reactive
//   await saver.flush(path?)                              sends what waits now; true when all of it arrived
//   saver.hold(paths, async then => { ... })              nothing about these is sent while the photo itself moves;
//                                                         then.gone(paths) forgets words the owner deleted along with it
//   saver.lost()                                          words that can never be saved, because what they are about is gone:
//                                                         [{ key, name, why, values }]; reactive. saver.letGo(key) drops them
//
// One request at a time for each address, so none can overtake another, and what the owner typed last wins. What could
// not be saved stays here, is tried again, and counts as unsaved (`store.unsaved()`) wherever the owner is meanwhile.
//
// Words are about the photo that was on screen while they were typed. Each line knows as of when its address is meant, and
// follows its photo, so they never land on another one that has got the same name.

import { signal, batch } from './dom.js'
import { api, named, photoPath } from './api.js'
import { store } from './store.js'
import { toast } from './ui.js'

const lines = new Map()      // address -> what is known about saving it
const strays = new Set()     // lines whose photo is gone, while their last request is still under way
const lost = signal([])
const turn = signal(0)       // goes up whenever any of them changed
const tell = () => turn.update(n => n + 1)
let serial = 0

const some = o => Object.keys(o).length > 0
function lineOf(path) {
  let line = lines.get(path)
  if (!line) {
    const { kind, id } = named(path), about = kind === 'photos' || kind === 'categories'
    const name = kind === 'photos' ? id.split('/')[1] : store.library.peek().categories.find(c => c.slug === id)?.name ?? id
    lines.set(path, line = { path, kind, name, moved: about ? store.moved.peek() : undefined, want: {}, sent: {}, state: '', error: null, timer: 0, running: null, held: 0, method: 'patch', took: null })
  }
  return line
}

/** Two sets of changes as one. Choosing the focal point and leaving it to Phos rule each other out. */
export function merged(old, more) {
  const next = { ...old, ...more }
  if (more.focus_auto) { delete next.focus_x; delete next.focus_y } else if ('focus_x' in more || 'focus_y' in more) delete next.focus_auto
  return next
}

/** `wait` in ms. `took(answer, more)` replaces taking the library from the answer; `more` says that newer words still wait. */
function change(path, values, { wait = 500, method = 'patch', took, refused } = {}) {
  const line = lineOf(path)
  // A cover is a photo as it is called now, whatever else still waits here.
  if (values.cover) line.moved = store.moved.peek()
  Object.assign(line, { want: merged(line.want, values), state: 'saving', error: null, method, took, refused })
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
    const answer = await api[line.method](line.path, line.sent, { moved: line.moved })
    batch(() => {
      if (line.took) line.took(answer, some(line.want))
      else store.setLibrary(answer)
      Object.assign(line, { sent: {}, running: null, error: null, state: some(line.want) ? 'saving' : 'saved' })
      if (strays.has(line)) giveUp(line, GONE)
      tell()
    })
  } catch (error) {
    Object.assign(line, { want: merged(line.sent, line.want), sent: {}, running: null, error, state: 'failed' })
    const later = error.status === 0 || error.status === 429 || error.status >= 500
    if (strays.has(line)) giveUp(line, GONE)
    else if (later) line.timer = setTimeout(() => push(line), 4000)
    // Too long can be made shorter. Anything else the server will never take, such as words for a photo that is gone.
    else if (error.status !== 422 && error.status !== 413) {
      if (line.moved === undefined) { Object.assign(line, { want: {}, error: null }); toast(error.message, { kind: 'error' }) } else giveUp(line, error.message)
      line.refused?.()
      store.refresh().catch(() => {})
    }
    tell()
  }
}

const GONE = 'That photo no longer exists.', FORGOTTEN = 'Phos no longer knows which photo this was about.'
/** Nothing can take these words any more. They stay until the owner has copied them or let them go. */
function giveUp(line, why) {
  clearTimeout(line.timer)
  strays.delete(line)
  if (lines.get(line.path) === line) lines.delete(line.path)
  if (some(line.want)) lost.update(all => [...all, { key: ++serial, kind: line.kind, name: line.name, why, values: line.want }])
  Object.assign(line, { want: {}, error: null, state: 'failed' })
  tell()
}
const letGo = key => { lost.update(all => all.filter(x => x.key !== key)); tell() }

// Photos moved, here or in another window. Every line goes along with its own photo, under the name that has now. What is
// said about a category keeps its address: the server knows as of when that is meant.
const idle = line => !waits(line) && !line.held
store.keep({
  names: () => [...lines.values()].flatMap(line => (idle(line) ? [] : [line.kind === 'photos' && named(line.path).id, line.want.cover])).filter(Boolean),
  follow(names) {
    const all = [...lines.values()]
    lines.clear()
    for (const line of all) {
      const to = line.kind === 'photos' ? names.get(named(line.path).id) : undefined
      if (to) Object.assign(line, { path: photoPath(to), name: to.split('/')[1], moved: store.moved.peek() })
      else if (to === '') { if (line.running) strays.add(line); else giveUp(line, names.forgotten ? FORGOTTEN : GONE); continue }
      else if (idle(line) && line.moved !== undefined) continue
      else if (line.want.cover) {
        const { cover, ...rest } = line.want, now = names.get(cover)
        Object.assign(line, { want: now ? { ...rest, cover: now } : rest, moved: store.moved.peek() })
      }
      lines.set(line.path, line)
    }
    tell()
  },
})

const waits = line => some(line.want) || !!line.running
const picked = path => (path === undefined ? [...lines.values()] : [lines.get(path)].filter(Boolean))

async function flush(path) {
  const sent = picked(path)
  await Promise.all(sent.map(push))
  return ![...sent, ...picked(path)].some(line => waits(line) || line.state === 'failed')
}

async function hold(paths, ask) {
  const held = paths.map(lineOf)
  for (const line of held) { await push(line); line.held++ }
  // Another one may have started between the two, and must be over before the photo moves.
  for (const line of held) while (line.running) await line.running
  try {
    return await ask({ gone: deleted => held.forEach((line, i) => { if (deleted.includes(paths[i])) line.want = {} }) })
  } finally {
    for (const line of held) line.held--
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

/** Why something is not saved, with its name, or ''. */
function trouble() {
  turn()
  const line = [...lines.values()].find(l => l.error && some(l.want)), [gone] = lost()
  if (line) return (line.moved === undefined ? '' : `${line.name}: `) + line.error.message
  return gone ? `${gone.name}: ${gone.why} What you changed there is kept until you let it go.` : ''
}

export const saver = {
  change, forget, flush, hold, view, trouble, lost, letGo,
  state: path => { turn(); return lines.get(path)?.state ?? '' },
  error: path => { turn(); return lines.get(path)?.error ?? null },
}

store.join({ unsaved: () => [...lines.values(), ...strays].some(waits) || lost.peek().length > 0, flush: () => flush(), trouble, lost })
addEventListener('online', () => flush())
