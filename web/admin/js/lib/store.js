// What the admin knows: the site being edited, the library, and how saving is going.
//
//   store.site()                         the Site as it is now. Never change it in place.
//   store.edit('Hero heading', s => { s.home.hero.heading = 'Hello' })
//       `s` is a copy you may change. The label is shown in Undo and in the publish summary, so write
//       it for the owner. Edits with the same label within 800 ms become one undo step.
//   store.undo(), store.redo(), store.canUndo(), store.canRedo()
//   store.save()                         'saved' | 'saving' | 'unsaved' | 'failed'
//   store.live()                         the Site visitors see now
//   store.photo('wedding/a.jpg')         Photo or undefined; reactive
//   photoUrl(photo, 800)                 the smallest developed file at least that wide, or the largest
//
// Everything saves itself to the draft. Give every answer about photos or categories to store.setLibrary(answer).
// Requests that move, delete or replace photos go through store.follow(ask): the server changes the site
// along with them.
//
// A photo is named by its place, so a name can mean another photo later. `moved` says as of when names are meant. The
// site and the library here are always as of the same `moved`: a newer one is only taken from `state`, which has both.
//
//   store.moved()                        as of when the library here names photos. Remember it beside a name that is kept
//   store.keep({ names, follow })        for ids that stay around: `follow(names)` gets a Map from each to what it is called
//                                        now, '' when it is gone, at the moment the library changes. `names.forgotten`: nobody
//                                        knows any more what became of them. Answers with a way to stop
//   store.today(ids, moved, use)         calls use(ids) with today's names, while site and library are as of the same moment
//
// `site.moved` and `site.published` belong to the server and are sent back as they came, also in undo steps:
// that is how the server knows which moves of photos an older document has not heard of yet.

import { signal, computed, batch } from './dom.js'
import { api, namesAsOf } from './api.js'
import { toast } from './ui.js'

const site = signal(null)
const live = signal(null)
const library = signal({ recipe: 0, categories: [] })
const settings = signal({ smtp: {} })
const unread = signal(0)
const developing = signal({ done: 0, total: 0 })
const save = signal('saved')
const hasDraft = signal(false)
const publishedAt = signal(0)
const problem = signal('')         // why the last save failed
const conflict = signal(false)     // someone else saved this draft
const outdated = signal(false)     // it cannot be settled by keeping this one: its photos cannot be told apart any more
const moved = signal(0)            // as of when the library names photos
const savedTick = signal(0)        // goes up whenever the server's draft or library changed
const canUndo = signal(false)
const canRedo = signal(false)
const undoLabel = signal('')
const redoLabel = signal('')
const changes = signal([])         // labels since the last publish, newest first
const earlierDraft = signal(false) // the draft was there before this visit
const others = signal([])          // what else saves itself, see `join` below

let revision = ''
let known = null    // what the server's draft was when we last heard of it
const same = v => JSON.stringify(complete(v, SHAPE))
let undos = []
let redos = []
let dirty = false
let dirtySince = 0
let running = null  // the one request about the site that is under way
let writing = false // it changes something, so leaving now would lose it
let siteAt = 0      // the `moved` of a site whose names mean the photos of the library here
let wanted = 0      // the newest `moved` an answer has mentioned
let catching = null // the window is on its way there
let turns = 0       // goes up when another site takes the place of the one shown here, see `shown`
let turned = ''     // who did that: the 'other' window, or the owner, who took another version ('own')
let age = { run: '', n: -1 }  // how new the library is: which start of the server, and the changes it had counted
let wish = null     // the order of categories the owner just chose, until the server has it
let timer = 0
let retry = 0
let poll = 0
let pace = 1200     // ms between two looks at the library while photos are developing

// The server fills in every field, this makes older or partial documents just as safe to read.
const SEO = { title: '', description: '', photo: '' }
const SHAPE = {
  version: 1,
  identity: { name: 'Phos', description: '', language: 'en', share_photo: '', logo_look: 'auto' },
  look: { mode: 'auto', palette: 'phos', glass: 'clear', letterforms: 'flared', motion: 'full' },
  home: {
    seo: SEO,
    hero: { heading: '', text: '', primary: '', secondary: '', photos: [], effect: 'step-back', dim: 0.35 },
    sections: [], intro: '', scenes: [],
    work: { heading: 'Selected work', text: '', photos: [] },
    collections: { heading: 'Collections', items: [] },
    services: { heading: 'Services', text: '', seo: SEO },
    words: { heading: '', items: [] },
    invite: { heading: "Let's work together", text: '', button: 'Get in touch', photo: '' },
  },
  galleries_page: { heading: 'Galleries', text: '', seo: SEO },
  about: { name: '', email: '', intro: '', bio: '', photo: '', gear_heading: 'My gear', gear: [], invite_heading: "Let's work together", invite_button: 'Get in touch', seo: SEO },
  contact: { heading: 'Get in touch', text: '', button: 'Send message', sent: 'Thanks. Your message has arrived.', seo: SEO },
  not_found: { heading: 'Page not found', text: '', button: 'View galleries' },
  galleries: [], social: [],
}
function complete(value, shape) {
  if (Array.isArray(shape)) return Array.isArray(value) ? value : []
  if (shape && typeof shape === 'object') {
    const out = { ...(value && typeof value === 'object' ? value : {}) }
    for (const k of Object.keys(shape)) out[k] = complete(out[k], shape[k])
    return out
  }
  return value ?? shape
}

const runs = new Set()       // starts of the server that are over: what still comes from them is late
const later = new Map()      // photos and categories by name -> an answer about just them that is newer than the library
let ahead = []               // the same, with names that the library here does not have yet
const keepers = new Set()    // who holds on to names, see `keep`

namesAsOf(() => (site.peek() ? moved.peek() : undefined))
const held = () => [...new Set([...keepers].flatMap(k => k.names()))]
function keep(keeper) { keepers.add(keeper); return () => keepers.delete(keeper) }

/** Every photo and category that a site names: the places of `each_photo` in src/moves.blood. */
function namesIn(s) {
  const { home, about } = s
  return new Set([
    s.identity.share_photo, home.invite.photo, about.photo, home.hero.photos, home.work.photos, home.words.items.map(q => q.photo),
    home.scenes.map(x => [x.mobile, x.desktop].map(list => (list ?? []).map(l => l.photo))), s.galleries.map(g => [g.cover, g.photos]),
    [home, home.services, about, s.contact, s.galleries_page].map(x => x.seo?.photo), home.collections.items.map(i => i.kind === 'category' && i.slug),
  ].flat(Infinity).filter(Boolean))
}
// Not after undo, until the server has brought that older step up to date.
const inStep = () => site.peek().moved === siteAt

const photos = computed(() => {
  const all = new Map()
  for (const c of library().categories) for (const p of c.photos) all.set(p.id, p)
  return all
})

function steps() {
  canUndo.set(undos.length > 0)
  canRedo.set(redos.length > 0)
  undoLabel.set(undos.at(-1)?.label ?? '')
  redoLabel.set(redos.at(-1)?.label ?? '')
}

function noted(label) { changes.update(list => [label, ...list.filter(l => l !== label)].slice(0, 12)) }

function edit(label, fn) {
  const before = site.peek()
  const next = structuredClone(before)
  fn(next)
  if (JSON.stringify(next) === JSON.stringify(before)) return
  if (!inStep()) {
    // Chosen from the library, and the site is still a step that names photos the way they were called before.
    const had = namesIn(before)
    if ([...namesIn(next)].some(name => !had.has(name))) return void afterwards(label, fn, moved.peek())
  }
  const now = Date.now()
  const last = undos.at(-1)
  batch(() => {
    if (last && last.label === label && now - last.at < 800 && !redos.length) last.at = now
    else { undos.push({ label, site: before, at: now }); if (undos.length > 200) undos.shift() }
    redos = []
    site.set(next)
    noted(label)
    steps()
  })
  schedule()
}

/** Waits until names mean the same in the site and in the library. False when that is not possible now. */
async function together() {
  if (!inStep()) await flushSite()
  if (!inStep()) await refresh().catch(() => {})
  return inStep()
}
async function afterwards(label, fn, as) {
  if (await together() && moved.peek() === as) return edit(label, fn)
  toast(`Nothing was changed. ${trouble() || 'Photos were moved in another window just now, so choose again.'}`, { kind: 'error' })
}

function step(from, to) {
  const last = from.pop()
  if (!last) return ''
  batch(() => {
    to.push({ label: last.label, site: site.peek(), at: 0 })
    site.set(last.site)
    steps()
  })
  schedule(0)
  return last.label
}
const undo = () => step(undos, redos)
const redo = () => step(redos, undos)

// Saving: soon after the last keystroke, at least every 350 ms while typing, one request at a time.
function schedule(wait = 80) {
  if (!dirty) dirtySince = Date.now()
  dirty = true
  if (conflict.peek()) return
  if (save.peek() !== 'saving') save.set('unsaved')
  clearTimeout(timer)
  timer = setTimeout(flushSite, Math.max(0, Math.min(wait, dirtySince + 350 - Date.now())))
}

/** One request about the site at a time: each needs the revision that the one before it answers with. */
async function alone(ask, writes = true) {
  while (running) await running
  const mine = ask()
  writing = writes
  running = mine.then(() => {}, () => {})
  try { return await mine } finally { running = null; writing = false }
}

async function flushSite() {
  clearTimeout(timer)
  clearTimeout(retry)
  while (running) await running
  if (!dirty || conflict.peek()) return
  await alone(send)
  if (dirty && save.peek() !== 'failed') return flushSite()
}
/** Saves everything that waits, wherever it was typed. Resolves when that is done or has failed. */
const flush = () => Promise.all([flushSite(), ...others.peek().map(o => o.flush())]).then(() => {})

async function send() {
  if (!dirty || conflict.peek()) return
  dirty = false
  save.set('saving')
  const sent = site.peek()
  try {
    const r = await asked(options => api.put('draft', sent, options))
    if (!r) { dirty = true; return }
    revision = r.revision
    known = r.site
    batch(() => {
      hasDraft.set(r.has_draft)
      problem.set('')
      save.set(dirty ? 'unsaved' : 'saved')
      savedTick.update(n => n + 1)
    })
    settle(sent, r.site)
  } catch (error) {
    dirty = true
    dirtySince = Date.now()
    if (error.status === 410) return ask(error.message, true)
    batch(() => { save.set('failed'); problem.set(error.message) })
    if (error.status === 0 || error.status >= 500) retry = setTimeout(flushSite, 4000)
  }
}

/** Nothing of the site is saved any more until the owner has decided. Asks again when they put the question away. */
function ask(why, tooOld = false) {
  conflict.set(false)
  batch(() => { conflict.set(true); outdated.set(tooOld); save.set('failed'); problem.set(why) })
}

/** Asks for a change to the draft this window knows. When somebody else changed it nothing happens, the owner is asked what to do, and the answer is null. */
async function asked(request) {
  for (;;) {
    try { return await request({ headers: { 'If-Match': revision } }) } catch (error) {
      if (error.status !== 409) throw error
      if (await stillOurs()) continue
      ask(error.message)
      return null
    }
  }
}
// Another revision is no conflict as long as nobody else edited the site: photos that moved were moved in the draft too, and
// the server does the same to what this window sends. A restarted server counts anew, and then the draft itself decides.
const ours = state => (+state.edited <= +revision && +revision <= +state.revision) || same(state.site) === same(known)
async function stillOurs() {
  try {
    const state = await api.get('state')
    if (state.revision === revision || !ours(state)) return false
    revision = state.revision
    known = state.site
    return true
  } catch { return false }
}
addEventListener('online', () => { if (dirty) flush() })

// The server may tidy what it was sent. Take its version, but never under the owner's cursor.
function settle(sent, cleaned) {
  // Photos were moved that the library here does not know of yet. Until both are read together, the old names stay.
  if (cleaned.moved !== siteAt) return void catchUp(cleaned.moved)
  cleaned = complete(cleaned, SHAPE)
  if (JSON.stringify(cleaned) === JSON.stringify(sent)) return
  const take = () => { if (site.peek() === sent) site.set(cleaned) }
  // A step of undo has the names of before: that cannot wait, or the next choice is made from old addresses.
  if (cleaned.moved !== sent.moved) return take()
  if (document.activeElement?.matches?.('input, textarea, [contenteditable]')) document.activeElement.addEventListener('blur', take, { once: true })
  else take()
}

// Of two answers from one start of the server, the one that has counted fewer changes is older.
const late = (seen = age) => runs.has(seen.run) || (seen.run === age.run && seen.n < age.n)

/**
 * Takes what an answer of the server says about the library: all of it, one photo and its place, or the words of one
 * category. When photos moved that this window does not know of, the site and the library are read again together.
 */
function setLibrary({ library: whole, photo, at, category, developing: state, moved: as = moved.peek(), seen = age, stale } = {}) {
  if (late(seen)) return
  const part = photo || category
  if ((whole || part) && as !== moved.peek()) {
    if (part) ahead.push({ photo, at, category, seen, moved: as })
    return catchUp(as)
  }
  // Another start of the server counts anew, so a part cannot be compared with the library here.
  const next = part && seen.run === age.run ? withNews(library.peek(), { photo, at, category }) : null
  batch(() => {
    if (whole) takeWhole(whole, seen)
    else if (next && noteLater({ photo, at, category, seen })) library.set(next)
    if (state) developing.set(state)
    savedTick.update(n => n + 1)
  })
  // A photo in a category that this window has never heard of, or a folder that was changed by hand.
  if (part && (!next || stale)) return refreshLibrary().catch(watch)
  watch()
}

/** All of the library, without what is known better by now from answers about one photo or one category. */
function takeWhole(whole, seen = age) {
  if (seen.run !== age.run) { if (age.run) runs.add(age.run); later.clear() }
  age = seen
  for (const [name, part] of later) {
    if (part.seen.n <= seen.n) later.delete(name)
    else whole = withNews(whole, part) ?? whole
  }
  library.set(arranged(whole))
}
function noteLater(part) {
  const name = part.photo?.id ?? part.category.slug
  if (part.seen.n < (later.get(name)?.seen.n ?? 0)) return false
  return !!later.set(name, part)
}

/** The library with one photo in its place, or with the words of one category, or null when it has no place for the photo. */
function withNews(lib, { photo, at, category }) {
  const slug = photo ? photo.category : category.slug
  if (!lib.categories.some(c => c.slug === slug)) return photo ? null : { ...lib, categories: [...lib.categories, { ...category, photos: [] }] }
  return { ...lib, categories: lib.categories.map(c => {
    if (c.slug !== slug) return c
    if (!photo) return { ...c, ...category, photos: c.photos }
    const photos = c.photos.filter(p => p.id !== photo.id)
    photos.splice(at ?? photos.length, 0, photo)
    return { ...c, photos }
  }) }
}

/** Shows the categories in an order the server does not have yet, whatever else it answers meanwhile. null when it has it. */
function arrange(slugs) {
  wish = slugs
  library.set(arranged(library.peek()))
}
function arranged(lib) {
  if (!wish) return lib
  const place = c => { const i = wish.indexOf(c.slug); return i < 0 ? wish.length : i }
  return { ...lib, categories: [...lib.categories].sort((a, b) => place(a) - place(b)) }
}

// While photos are developing, ask again until they are done.
const undone = () => library.peek().categories.some(c => c.photos.some(p => !p.key && !p.problem))
function watch() {
  clearTimeout(poll)
  const { done, total } = developing.peek()
  if (done < total || undone()) poll = setTimeout(() => refreshLibrary().catch(watch), pace)
}

// The server changed something this window could not read: until it can, nothing here is up to date.
function readLater() { clearTimeout(poll); poll = setTimeout(() => refresh().catch(readLater), 4000) }

async function refreshLibrary() {
  const began = performance.now(), r = await api.get('library')
  // A large library on a slow line takes a while. Looking may take a tenth of the time, not all of it.
  pace = Math.max(1200, (performance.now() - began) * 9)
  await setLibrary(r)
  return library.peek()
}

/** Takes a state. When names in it mean other photos than before, `names` says what those that are held here are called now. */
function take(state, { names, keep: mine } = {}) {
  batch(() => {
    revision = state.revision
    known = state.site
    siteAt = state.site.moved
    if (!mine) site.set(complete(state.site, SHAPE))
    if (state.moved !== moved.peek()) {
      later.clear()
      moved.set(state.moved)
      // What was saved while this state was on its way is newer than what it says.
      for (const part of ahead) if (part.moved === state.moved && part.seen.run === state.seen.run) noteLater(part)
      ahead = ahead.filter(part => part.moved > state.moved)
      takeWhole(state.library, state.seen)
      for (const keeper of keepers) keeper.follow(names ?? new Map())
    }
    beside(state)
    hasDraft.set(state.has_draft)
    publishedAt.set(state.published_at ?? 0)
    if (state.settings) settings.set(state.settings)
    unread.set(state.unread ?? 0)
  })
  watch()
}
// What a state says besides the draft, as far as it goes with the site that is shown here.
function beside(state) {
  batch(() => {
    live.set(complete(state.live ?? state.site, SHAPE))
    if (state.moved === moved.peek() && !late(state.seen)) takeWhole(state.library, state.seen)
    developing.set(state.developing ?? { done: 0, total: 0 })
    savedTick.update(n => n + 1)
  })
}

/** What photos are called now that were called `ids` as of `as`: { moved, names }. */
async function lookUp(ids, as) {
  if (!ids.length) return { moved: undefined, names: new Map() }
  const r = await api.post('uses', { photos: ids, category: '' }, { moved: as })
  return { moved: r.moved, names: new Map(ids.map((id, i) => [id, r.photos[i] ?? ''])) }
}
/** A state with what the photos that are held here are called in it, both as of one moment. */
async function withNames(state) {
  for (let tries = 0; tries < 6; tries++) {
    if (state.moved === moved.peek()) return [state, new Map()]
    let now
    try { now = await lookUp(held(), moved.peek()) } catch (error) {
      if (error.status !== 410) throw error
      toast('So many photos were moved since this window was opened that Phos cannot tell which ones it was showing. Everything is up to date now, and what you typed is kept.', { kind: 'error', time: 20000 })
      return [state, Object.assign(new Map(held().map(id => [id, ''])), { forgotten: true })]
    }
    if (now.moved === undefined || now.moved === state.moved) return [state, now.names]
    state = { ...await api.get('state'), lost: state.lost }
    if (now.moved === state.moved) return [state, now.names]
  }
  throw new Error('Photos are being moved in another window right now.')
}

/** `ids` as of `as` in the words of today. `use` gets them while they mean the same in the site and in the library. */
async function today(ids, as, use = x => x) {
  for (let tries = 0; tries < 6; tries++) {
    if (as > moved.peek()) await refresh()
    await together()
    if (as === moved.peek() && inStep()) return use(ids)
    const { moved: next, names } = await lookUp([...new Set(ids.filter(Boolean))], as)
    ids = ids.map(id => names.get(id) ?? '')
    as = next ?? moved.peek()
  }
  throw new Error(trouble() || 'Photos are being moved in another window right now. Try again in a moment.')
}

async function load() {
  const state = await api.get('state')
  take(state)
  earlierDraft.set(state.has_draft)
  return state
}

/** Reads everything again. Unsaved edits are saved first and never lost. False when the window could not take what it read. */
async function refresh() {
  for (let tries = 0; tries < 10; tries++) {
    await flushSite()
    if (await alone(reread, false)) return true
    if (save.peek() === 'failed') break
    // Typed meanwhile. That has the old names of photos, and saving it brings them up to date.
  }
  if (!conflict.peek()) readLater()
  return false
}
async function reread() {
  const [state, names] = await withNames(await api.get('state')), own = ours(state), before = site.peek()
  // Edits that wait here may only be saved over the draft they were made in.
  if (conflict.peek() || (dirty && !own)) {
    beside(state)
    if (!conflict.peek()) ask('This site was changed in another window.')
    watch()
    return false
  }
  if (state.moved !== moved.peek() && (dirty || held().some(id => !names.has(id)))) return false
  take(state, { keep: dirty, names })
  if (own) return true
  if (JSON.stringify(before) !== JSON.stringify(site.peek())) {
    turn('other')
    // Undo steps are whole documents. What another window changed is a step of its own, or undo would drop it unseen.
    noted('Changes from another window')
    stepped('Changes from another window', before)
  }
  return true
}
/** Another site is shown here from now on. What the owner said about the one before does not hold for it. */
function turn(who) { turns++; turned = who }
function stepped(label, before) {
  undos.push({ label, site: before, at: 0 })
  redos = []
  steps()
}

/** Brings the window to where the server is, without a word when that has to wait. `to` is the `moved` of an answer. */
function catchUp(to = 0) {
  wanted = Math.max(wanted, to)
  return (catching ??= (async () => {
    try {
      for (let tries = 0; tries < 3; tries++) if (!(await refresh()) || moved.peek() >= wanted) break
    } catch { readLater() } finally { catching = null; wanted = 0 }
  })())
}

/**
 * Runs requests that move, delete or replace photos. The server changes the site along with them, so it is saved
 * first, waits while they run, and is read again afterwards, also when something went wrong half way.
 */
async function follow(request) {
  await flushSite()
  try { return await alone(request) } finally { await catchUp() }
}

async function flushed() {
  await flush()
  if (dirty || others.peek().some(o => o.unsaved())) throw new Error(trouble() || 'The latest changes are not saved yet.')
}

/**
 * Which site this window shows. Ask when the owner clicks or is asked, and hand it to publish, discard or restore: they
 * do nothing when another site has come in its place while they waited. Moves of photos and edits made here do not count.
 */
const shown = () => turns
function agreed(as, what) {
  if (as === turns) return
  throw new Error(`Nothing was ${what}. ${turned === 'other' ? 'The site was changed in another window in the meantime, and you see those changes here now.' : 'Another version was loaded here in the meantime.'} Have a look, then decide again.`)
}

/** Shows visitors the draft. Null when somebody else changed it: then nothing is published. */
async function publish(as = shown()) {
  await flushed()
  return alone(async () => {
    agreed(as, 'published')
    const sent = site.peek(), r = await asked(options => api.post('publish', undefined, options))
    if (!r) return null
    revision = r.revision
    known = r.site
    batch(() => {
      live.set(complete(known, SHAPE))
      hasDraft.set(false)
      earlierDraft.set(false)
      publishedAt.set(r.published_at)
      changes.set([])
    })
    // Typed since the last save: that is newer than what was published, and is saved next.
    if (!dirty) settle(sent, r.site)
    return r
  })
}

// A whole new site from the server, as one step that can be undone. Null when somebody else changed the draft.
async function replace(label, as, what, request) {
  clearTimeout(timer)
  try {
    return await alone(async () => {
      agreed(as, what)
      const answer = await asked(request)
      if (!answer) return null
      const [state, names] = await withNames(answer).catch(error => { readLater(); throw error })
      // Everything typed until now, saved or not, is in the step that undo goes back to.
      const before = site.peek()
      dirty = false
      take(state, { names })
      turn('own')
      batch(() => {
        if (JSON.stringify(before) !== JSON.stringify(site.peek())) stepped(label, before)
        redos = []
        steps()
        save.set('saved')
        problem.set('')
      })
      return state
    })
  } finally { if (dirty) schedule() }
}

/** Goes back to what visitors see. Undo brings the changes back. */
async function discard(as = shown()) {
  const state = await replace('Discard changes', as, 'discarded', options => api.del('draft', options))
  if (state) batch(() => { changes.set([]); earlierDraft.set(false) })
  return state
}
/** Makes an earlier version the draft. The answer's `lost` says which of its photos are not there. */
async function restore(id, as = shown()) {
  const state = await replace('Restore a version', as, 'changed', options => api.post(`versions/${id}/restore`, undefined, options))
  if (state) noted('Restored version')
  return state
}

/** After a 409: 'theirs' loads the other version, 'mine' saves this one over it. */
async function resolve(which) {
  await alone(async () => {
    const read = await api.get('state')
    if (which === 'theirs') {
      const [state, names] = await withNames(read), before = site.peek()
      dirty = false
      take(state, { names })
      turn('other')
      // Redo would bring back whole documents from before, without what the other window did.
      stepped('Load the other version', before)
      // No older step can be saved any more either.
      if (outdated.peek()) { undos = []; steps() }
      batch(() => { conflict.set(false); outdated.set(false); save.set('saved'); problem.set('') })
    } else {
      // Its photos are called as in the library here. Saving it brings both up to date.
      revision = read.revision
      known = read.site
      dirty = true
      beside(read)
      batch(() => { conflict.set(false); save.set('unsaved') })
    }
  })
  await flushSite()
}

const unsaved = () => dirty || writing || others.peek().some(o => o.unsaved())
/** Why the latest changes are not saved, or ''. Reactive. */
const trouble = () => (save() === 'failed' && problem()) || others().map(o => o.trouble()).find(Boolean) || ''
const all = what => others().flatMap(o => o[what]?.() ?? [])

export const store = {
  site, live, edit, undo, redo, canUndo, canRedo, undoLabel, redoLabel,
  save, hasDraft, publishedAt, shown, publish, discard, restore,
  library, settings, unread, developing, refreshLibrary, setLibrary, arrange, refresh, follow,
  moved, keep, today, together,
  photo: Object.assign(id => photos().get(id), { peek: id => photos.peek().get(id) }),
  /**
   * Something that saves itself besides the site: { unsaved() -> bool, flush() -> Promise, trouble() -> why not, or '' }, and
   * where it applies { lost() -> [...] } what can never be saved, and { coming() -> [...] } what still becomes part of the site.
   */
  join: other => { others.update(list => [...list, other]) },
  lost: () => all('lost'), coming: () => all('coming'),
  // For app.js
  load, flush, resolve, problem, trouble, conflict, outdated, savedTick, changes, earlierDraft, unsaved,
}

export function photoUrl(photo, width = 800) {
  if (!photo) return ''
  if (!photo.key || !photo.widths?.length) return photo.blur || ''
  const w = photo.widths.find(w => w >= width) ?? photo.widths.at(-1)
  return `/p/${photo.key}/${w}.jpg`
}
