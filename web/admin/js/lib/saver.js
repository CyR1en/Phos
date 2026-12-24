// Saves what is not part of the site and has no Publish: the words of a photo, its focal point, the name of a category.
//
//   saver.change('photos/a/b.jpg', { title: 'Dawn' })     saved a moment later, with whatever else changed there
//   saver.view('photos/a/b.jpg', photo)                   the photo with everything the owner changed so far; reactive
//   saver.state('photos/a/b.jpg')                         '' | 'saving' | 'saved' | 'failed'; reactive
//   await saver.flush(path?)                              sends what waits now; true when all of it arrived
//   saver.hold(paths, async () => { ... })                nothing about these is sent while the photo itself moves
//   shown(path, 'title', () => photo)                     a signal for a field: what is typed there, or what the library says
//
// One request at a time for each address, so none can overtake another, and what the owner typed last wins. What could
// not be saved stays here, is tried again, and counts as unsaved (`store.unsaved()`) wherever the owner is meanwhile.
//
// Nobody knows whether a request without an answer has done its work. So it goes out again just as it was and under the same id,
// until there is an answer, and what was typed since waits for that. Each request says what the owner saw there when they began.
// When somebody else has written there since, the server leaves that alone, and what was typed here is kept to be copied. So it
// does when a request comes again that it has done, however long ago that was.
//
// Words are about the photo that was on screen while they were typed. Each line knows as of when its address is meant and
// which picture that was, and follows its photo, so they never land on another one that has got the same name, or on another
// file that has taken its place. When nothing waits to be saved, a line ends with the name. A cover is a photo too: it is
// changed together with `cover_print`, the picture that was chosen.

import { signal, batch, effect, untrack } from './dom.js'
import { api, named, photoPath } from './api.js'
import { newId } from './ids.js'
import { store } from './store.js'
import { toast } from './ui.js'

const lines = new Map()      // address -> what is known about saving it
const strays = new Map()     // lines whose photo is gone, while their last request is still under way -> why nothing more is sent
const turn = signal(0)       // goes up whenever any of them changed
const tell = () => turn.update(n => n + 1)

const some = o => Object.keys(o).length > 0
function lineOf(path) {
  let line = lines.get(path)
  if (!line) {
    const { kind, id } = named(path)
    const name = kind === 'photos' ? id.split('/')[1] : store.library.peek().categories.find(c => c.slug === id)?.name ?? id
    // `sent` has gone out without an answer so far, `want` waits for its turn. `was` is what the owner saw, part by part.
    // `given` are the fields whose words were given up, because somebody else has written there.
    lines.set(path, line = { path, kind, name, moved: store.moved.peek(), print: '', final: false, want: {}, sent: {}, was: {}, given: [], heard: null, id: '', state: '', error: null, timer: 0, running: null, held: 0, method: 'patch', took: null })
  }
  return line
}

/** Two sets of changes as one. Choosing the focal point and leaving it to Phos rule each other out. */
export function merged(old, more) {
  const next = { ...old, ...more }
  if (more.focus_auto) { delete next.focus_x; delete next.focus_y } else if ('focus_x' in more || 'focus_y' in more) delete next.focus_auto
  return next
}

/** Everything that is not known to be saved. */
const all = line => merged(line.sent, line.want)

/** The part of a photo or a category that a change is about: `title`, `cover` with its print, or `focus` with everything about that. */
const part = key => key.split('_')[0]
const parts = values => [...new Set(Object.keys(values).map(part))]
const only = (values, chosen) => Object.fromEntries(Object.entries(values).filter(([key]) => chosen(part(key))))
/** How `thing` has it. An offer is yes or no, so nothing can come in between. */
const FIELDS = { focus: ['focus_own', 'focus_x', 'focus_y'], offer: [] }
const look = (thing, what) => Object.fromEntries((FIELDS[what] ?? [what]).filter(key => key in thing).map(key => [key, thing[key]]))

/**
 * `wait` in ms. `took(answer, more)` replaces taking the library from the answer; `more` says that newer words still wait.
 * `moved` is as of when the names in `values` are meant, when that was before now. `was` is what the owner saw, for anything
 * that is not a photo or a category.
 */
function change(path, values, { wait = 500, method = 'patch', took, refused, moved, was = {} } = {}) {
  const line = lineOf(path), photo = line.kind === 'photos' && photoOf(line)
  // The page beside a photo is drawn again as soon as it is another picture, so what is typed now is about the one here. The last
  // answer is news for as long as the library here could not take it, because photos had moved.
  if (!waits(line)) Object.assign(line, { moved: store.moved.peek(), print: photo?.print, final: !!photo?.key, was: line.heard === store.library.peek() ? line.was : {} })
  // A cover is a photo as it is called now, whatever else still waits here.
  if ('cover' in values || moved !== undefined) line.moved = moved ?? store.moved.peek()
  const thing = photo || (line.kind === 'categories' && categoryOf(line)) || was
  for (const what of parts(values)) line.was[what] ??= look(thing, what)
  Object.assign(line, { want: merged(line.want, values), given: line.given.filter(key => !(key in values)), state: 'saving', error: null, method, took, refused })
  clearTimeout(line.timer)
  line.timer = setTimeout(() => push(line), wait)
  tell()
}

/** Says no more that something was saved. */
function forget(path) {
  const line = lines.get(path)
  if (!line || waits(line)) return
  Object.assign(line, { state: '', error: null })
  tell()
}

const photoOf = line => store.photo.peek(named(line.path).id)
const categoryOf = line => store.library.peek().categories.find(c => c.slug === named(line.path).id)
/** The picture that a photo or a cover was, for the server to compare. */
const printOf = ({ kind, path, print }, { cover, cover_print }) => (kind === 'photos' ? store.print(named(path).id, print) : cover ? store.print(cover, cover_print) : undefined)

async function push(line) {
  clearTimeout(line.timer)
  while (line.running) await line.running
  if (line.held || !waits(line)) return
  line.running = send(line)
  await line.running
  // Typed while the last request was under way.
  if (!line.error && some(line.want)) return push(line)
}

async function send(line) {
  // Under another id it would be done again, and take back what somebody has written there since.
  if (!some(line.sent)) Object.assign(line, { sent: line.want, want: {}, id: newId() })
  line.state = 'saving'
  tell()
  const { cover_print, ...values } = line.sent, over = Object.assign({}, ...parts(values).map(what => line.was[what]))
  try {
    const answer = await api[line.method](line.path, some(over) ? { ...values, over } : values, { id: line.id, moved: line.moved, print: printOf(line, line.sent) })
    batch(() => {
      if (line.took) line.took(answer, some(line.want))
      else store.setLibrary(answer)
      const now = answer.photo ?? answer.category ?? line.sent, theirs = answer.left_out ?? [], lost = only(all(line), what => theirs.includes(what))
      // This is what everything that still waits is typed on.
      for (const what of parts(values)) line.was[what] = look(now, what)
      Object.assign(line, { want: only(line.want, what => !theirs.includes(what)), sent: {}, running: null, error: null, heard: store.library.peek() })
      line.state = some(line.want) ? 'saving' : some(lost) ? 'failed' : 'saved'
      if (some(lost)) overtaken(line, lost)
      if (strays.has(line)) giveUp(line, strays.get(line))
      tell()
    })
  } catch (error) {
    Object.assign(line, { running: null, error, state: 'failed' })
    const later = error.status === 0 || error.status === 429 || error.status >= 500
    if (strays.has(line)) giveUp(line, strays.get(line))
    else if (later) line.timer = setTimeout(() => push(line), 4000)
    else {
      // Without the cover, the words beside it can still be saved.
      const { cover, cover_print, ...rest } = line.sent, uncover = values.cover && (error.status === 412 || error.status === 400)
      Object.assign(line, { want: merged(uncover ? rest : line.sent, line.want), sent: {} })
      // Too long can be made shorter. Anything else the server will never take, such as words for a photo that is gone.
      if (error.status !== 422 && error.status !== 413) {
        if (uncover) uncovered(line, cover)
        else if (line.kind !== 'photos' && line.kind !== 'categories') { Object.assign(line, { want: {}, error: null }); toast(error.message, { kind: 'error' }) }
        else giveUp(line, error.status === 412 ? OTHER : error.message)
        line.refused?.()
        store.refresh().catch(() => {})
      }
    }
    tell()
  }
}

const GONE = 'That photo no longer exists.', FORGOTTEN = 'Phos no longer knows which photo this was about.', OTHER = 'Another file has taken the place of that photo.'
const SINCE = 'This was changed somewhere else after you began, so yours was not saved over it.'
/** The photo that was chosen as a cover is gone, or another picture. Nothing else that was changed is lost with it. */
function uncovered(line, cover) {
  Object.assign(line, { error: null, state: some(line.want) ? 'saving' : 'failed' })
  // Said already, or another one was chosen meanwhile.
  if (!cover || 'cover' in line.want) return
  toast(`The cover of ${line.name} was not changed. ${cover.split('/').pop()} was replaced or deleted since you chose it. Look at what is there now, then choose again.`, { kind: 'error', time: 12000 })
}
/** Somebody else has written there since the owner began, and that is what the library has now. */
function overtaken(line, { cover, cover_print, ...words }) {
  if (cover !== undefined) toast(`The cover of ${line.name} was changed somewhere else in the meantime, so yours was not taken. Look at the one it has now, then choose again if you still want to.`, { kind: 'error', time: 12000 })
  if (some(words)) store.giveUp({ name: line.name, why: SINCE, values: words })
  line.given = Object.keys(words)
}
/** These words have lost their photo. A request that is under way may still save them. */
function orphan(line, why) {
  if (lines.get(line.path) === line) lines.delete(line.path)
  if (line.running) strays.set(line, why)
  else giveUp(line, why)
}
/** Nothing can take these words any more. They stay until the owner has copied them or let them go. */
function giveUp(line, why) {
  clearTimeout(line.timer)
  strays.delete(line)
  if (lines.get(line.path) === line) lines.delete(line.path)
  if (some(all(line))) store.giveUp({ name: line.name, why, values: all(line) })
  Object.assign(line, { want: {}, sent: {}, error: null, state: 'failed' })
  tell()
}
/** The covers that a line speaks about go along with their photos. */
function follow(line, names) {
  const { cover } = all(line), now = id => id && (names.get(id) || '')
  const today = values => { const { cover, cover_print, ...rest } = values; return !cover || now(cover) ? { ...values, ...(cover && { cover: now(cover) }) } : rest }
  Object.assign(line, { want: today(line.want), sent: today(line.sent), was: { ...line.was, cover: { cover: now(line.was.cover.cover) } }, moved: store.moved.peek() })
  if (cover && !('cover' in all(line))) uncovered(line, cover)
}

// Photos moved, here or in another window. Every line goes along with its own photo, under the name that has now. What is
// said about a category keeps its address: the server knows as of when that is meant. A line that nothing waits in ends here,
// or it would speak for whatever gets the name next.
const idle = line => !waits(line) && !line.held
store.keep({
  names: () => [...lines.values()].filter(line => !idle(line)).flatMap(line => [line.kind === 'photos' && named(line.path).id, line.want.cover, line.sent.cover, line.was.cover?.cover]).filter(Boolean),
  follow(names) {
    const busy = [...lines.values()].filter(line => !idle(line))
    lines.clear()
    for (const line of busy) {
      const to = line.kind === 'photos' ? names.get(named(line.path).id) : undefined
      if (to) Object.assign(line, { path: photoPath(to), name: to.split('/')[1], moved: store.moved.peek() })
      else if (to === '') { orphan(line, names.forgotten ? FORGOTTEN : GONE); continue }
      else if (line.was.cover) follow(line, names)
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
      if (now && now.print !== store.print(now.id, line.print)) orphan(line, OTHER)
    }
  }))
})

const waits = line => some(line.want) || some(line.sent) || !!line.running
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
      if (waits(line)) push(line)
      else if (!line.state) lines.delete(line.path)
    }
    tell()
  }
}

function view(path, thing) {
  turn()
  const line = lines.get(path)
  if (!thing || !line || !waits(line)) return thing
  const mine = all(line), next = { ...thing, ...mine }
  if (mine.focus_auto) next.focus_own = false
  else if ('focus_x' in mine) next.focus_own = true
  return next
}

/** Why something is not saved, with its name, or ''. */
function trouble() {
  turn()
  const line = [...lines.values()].find(l => l.error && waits(l))
  return line ? (line.kind === 'photos' || line.kind === 'categories' ? `${line.name}: ` : '') + line.error.message : ''
}

/**
 * What a field shows, for `there()[key]`: what the owner types into it, or else what the library says. So whatever another window
 * writes appears in a page that is open here, and nobody types on words that are not there any more. What was just saved is no
 * news, and the space at its end stays under the cursor. What was given up is not there, even when nothing in the library changed.
 */
export function shown(path, key, there) {
  let known = untrack(there)?.[key]
  const value = signal(untrack(() => view(path, there()))?.[key])
  effect(() => {
    const now = there()?.[key], ours = key in view(path, {}), given = lines.get(path)?.given.includes(key)
    if (now === undefined || ours || (now === known && !given)) return
    known = now
    if (String(now).trim() !== String(value.peek()).trim()) value.set(now)
  })
  return value
}

export const saver = {
  change, forget, flush, hold, view, trouble,
  state: path => { turn(); return lines.get(path)?.state ?? '' },
  error: path => { turn(); return lines.get(path)?.error ?? null },
}

store.join({ unsaved: () => [...lines.values(), ...strays.keys()].some(waits), flush: () => flush(), trouble })
addEventListener('online', () => flush())
