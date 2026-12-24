// Saves what is not part of the site and has no Publish: the words of a photo, its focal point, the name of a category.
//
//   saver.change('photos/a/b.jpg', { title: 'Dawn' })     saved a moment later, with whatever else changed there
//   saver.view('photos/a/b.jpg', photo)                   the photo with everything the owner changed so far; reactive
//   saver.state('photos/a/b.jpg')                         '' | 'saving' | 'saved' | 'failed'; reactive
//   await saver.flush(path?)                              sends what waits now; true when all of it arrived
//   saver.hold(paths, async () => { ... })                nothing about these is sent while the photo itself moves
//   saver.lost()                                          words that can never be saved, because what they are about is gone:
//                                                         [{ key, name, why, values }]; reactive. saver.letGo(key) drops them
//
// One request at a time for each address, so none can overtake another, and what the owner typed last wins. What could
// not be saved stays here, is tried again, and counts as unsaved (`store.unsaved()`) wherever the owner is meanwhile.
//
// Words are about the photo that was on screen while they were typed. Each line knows as of when its address is meant and
// which picture that was, and follows its photo, so they never land on another one that has got the same name, or on another
// file that has taken its place. A cover is a photo too: it is changed together with `cover_print`, the picture that was chosen.

import { signal, batch, effect, untrack } from './dom.js'
import { api, named, photoPath } from './api.js'
import { store } from './store.js'
import { toast } from './ui.js'

const lines = new Map()      // address -> what is known about saving it
const strays = new Map()     // lines whose photo is gone, while their last request is still under way -> why nothing more is sent
const lost = signal([])
const turn = signal(0)       // goes up whenever any of them changed
const tell = () => turn.update(n => n + 1)
let serial = 0

const some = o => Object.keys(o).length > 0
function lineOf(path) {
  let line = lines.get(path)
  if (!line) {
    const { kind, id } = named(path)
    const name = kind === 'photos' ? id.split('/')[1] : store.library.peek().categories.find(c => c.slug === id)?.name ?? id
    lines.set(path, line = { path, kind, name, moved: store.moved.peek(), print: '', final: false, want: {}, sent: {}, state: '', error: null, timer: 0, running: null, held: 0, method: 'patch', took: null })
  }
  return line
}

/** Two sets of changes as one. Choosing the focal point and leaving it to Phos rule each other out. */
export function merged(old, more) {
  const next = { ...old, ...more }
  if (more.focus_auto) { delete next.focus_x; delete next.focus_y } else if ('focus_x' in more || 'focus_y' in more) delete next.focus_auto
  return next
}

/**
 * `wait` in ms. `took(answer, more)` replaces taking the library from the answer; `more` says that newer words still wait.
 * `moved` is as of when the names in `values` are meant, when that was before now.
 */
function change(path, values, { wait = 500, method = 'patch', took, refused, moved } = {}) {
  const line = lineOf(path)
  // A cover is a photo as it is called now, whatever else still waits here.
  if (values.cover || moved !== undefined) line.moved = moved ?? store.moved.peek()
  // The page beside a photo is drawn again as soon as it is another picture, so what is typed now is about the one here.
  if (line.kind === 'photos' && !waits(line)) { const photo = photoOf(line); Object.assign(line, { print: photo?.print, final: !!photo?.key }) }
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

const photoOf = line => store.photo.peek(named(line.path).id)
/** The picture that a photo or a cover was, for the server to compare. */
const printOf = ({ kind, path, print }, { cover, cover_print }) => (kind === 'photos' ? store.print(named(path).id, print) : cover ? store.print(cover, cover_print) : undefined)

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
    const { cover_print, ...values } = line.sent
    const answer = await api[line.method](line.path, values, { moved: line.moved, print: printOf(line, line.sent) })
    batch(() => {
      if (line.took) line.took(answer, some(line.want))
      else store.setLibrary(answer)
      Object.assign(line, { sent: {}, running: null, error: null, state: some(line.want) ? 'saving' : 'saved' })
      if (strays.has(line)) giveUp(line, strays.get(line))
      tell()
    })
  } catch (error) {
    const covered = 'cover' in line.sent
    Object.assign(line, { want: merged(line.sent, line.want), sent: {}, running: null, error, state: 'failed' })
    const later = error.status === 0 || error.status === 429 || error.status >= 500
    if (strays.has(line)) giveUp(line, strays.get(line))
    else if (later) line.timer = setTimeout(() => push(line), 4000)
    // Too long can be made shorter. Anything else the server will never take, such as words for a photo that is gone.
    else if (error.status !== 422 && error.status !== 413) {
      // Without the cover, the words beside it can still be saved.
      if (covered && (error.status === 412 || error.status === 400)) { uncover(line); line.error = null }
      else if (line.kind !== 'photos' && line.kind !== 'categories') { Object.assign(line, { want: {}, error: null }); toast(error.message, { kind: 'error' }) }
      else giveUp(line, error.status === 412 ? OTHER : error.message)
      line.refused?.()
      store.refresh().catch(() => {})
    }
    tell()
  }
}

const GONE = 'That photo no longer exists.', FORGOTTEN = 'Phos no longer knows which photo this was about.', OTHER = 'Another file has taken the place of that photo.'
/** The photo that was chosen as a cover is gone, or another picture. Nothing else that was changed is lost with it. */
function uncover(line) {
  const { cover, cover_print, ...rest } = line.want
  Object.assign(line, { want: rest, state: some(rest) ? 'saving' : 'failed' })
  toast(`The cover of ${line.name} was not changed. ${cover.split('/').pop()} was replaced or deleted since you chose it. Look at what is there now, then choose again.`, { kind: 'error', time: 12000 })
}
/** These words have lost their photo. A request that is under way may still save them. */
function part(line, why) {
  if (lines.get(line.path) === line) lines.delete(line.path)
  if (line.running) strays.set(line, why)
  else giveUp(line, why)
}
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
      else if (to === '') { part(line, names.forgotten ? FORGOTTEN : GONE); continue }
      else if (idle(line) && line.kind === 'categories') continue
      else if (line.want.cover) {
        const now = names.get(line.want.cover)
        if (now) line.want.cover = now
        else uncover(line)
        line.moved = store.moved.peek()
      }
      lines.set(line.path, line)
    }
    tell()
  },
})

// Another file has come into the place of a photo while words about the one before still wait: they are not about this one, and
// what is typed from now on is. Which file a photo has that was not developed yet when they were typed, only the server knows.
// While words are held the new file may be the owner's own, on its way with an answer still to come: that shows when they are sent.
effect(() => {
  store.library()
  untrack(() => batch(() => {
    for (const line of [...lines.values()]) {
      const now = waits(line) && line.final && !line.held && photoOf(line)
      if (now && now.print !== store.print(now.id, line.print)) part(line, OTHER)
    }
  }))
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
  try { return await ask() } finally {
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
  if (line) return (line.kind === 'photos' || line.kind === 'categories' ? `${line.name}: ` : '') + line.error.message
  return gone ? `${gone.name}: ${gone.why} What you changed there is kept until you let it go.` : ''
}

export const saver = {
  change, forget, flush, hold, view, trouble, lost, letGo,
  state: path => { turn(); return lines.get(path)?.state ?? '' },
  error: path => { turn(); return lines.get(path)?.error ?? null },
}

store.join({ unsaved: () => [...lines.values(), ...strays.keys()].some(waits) || lost.peek().length > 0, flush: () => flush(), trouble, lost })
addEventListener('online', () => flush())
