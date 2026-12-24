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
// `site.moved` and `site.published` belong to the server and are sent back as they came, also in undo steps:
// that is how the server knows which moves of photos an older document has not heard of yet.

import { signal, computed, batch } from './dom.js'
import { api } from './api.js'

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
let libraries = 0   // how many libraries have been taken, to know an older answer when it comes late
let timer = 0
let retry = 0
let poll = 0
let pace = 1200     // ms between two looks at the library while photos are developing

// The server fills in every field, this makes older or partial documents just as safe to read.
const SEO = { title: '', description: '', photo: '' }
const SHAPE = {
  version: 1,
  identity: { name: 'Phos', description: '', language: 'en', share_photo: '' },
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
    known = r.site ?? sent
    batch(() => {
      hasDraft.set(r.has_draft)
      problem.set('')
      save.set(dirty ? 'unsaved' : 'saved')
      savedTick.update(n => n + 1)
    })
    adopt(sent, r.site)
  } catch (error) {
    dirty = true
    dirtySince = Date.now()
    batch(() => { save.set('failed'); problem.set(error.message) })
    if (error.status === 0 || error.status >= 500) retry = setTimeout(flushSite, 4000)
  }
}

/** Asks for a change to the draft this window knows. When somebody else changed it nothing happens, the owner is asked what to do, and the answer is null. */
async function asked(ask) {
  for (;;) {
    try { return await ask({ headers: { 'If-Match': revision } }) } catch (error) {
      if (error.status !== 409) throw error
      if (await stillOurs()) continue
      conflict.set(false)      // asks again when the owner put the question away
      batch(() => { conflict.set(true); save.set('failed'); problem.set(error.message) })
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
function adopt(sent, cleaned) {
  if (!cleaned) return
  cleaned = complete(cleaned, SHAPE)
  if (JSON.stringify(cleaned) === JSON.stringify(sent)) return
  const take = () => { if (site.peek() === sent) site.set(cleaned) }
  // Photos have moved since: that cannot wait, or the next choice is made from old addresses.
  if (cleaned.moved !== sent.moved) return take()
  if (document.activeElement?.matches?.('input, textarea, [contenteditable]')) document.activeElement.addEventListener('blur', take, { once: true })
  else take()
}

/**
 * Takes what an answer of the server says about the library: all of it, one photo and its place, or the words of one
 * category. When photos moved that the site does not know of, the site comes along.
 */
function setLibrary({ library: whole, photo, at, category, developing: state, moved } = {}) {
  const next = whole ?? (photo || category ? withNews(library.peek(), photo, at, category) : null)
  if (next && moved > (site.peek()?.moved ?? 0)) return refresh().catch(readLater)
  // A photo in a category that this window has never heard of.
  if (!next && photo) return refreshLibrary().catch(watch)
  batch(() => {
    if (next) { library.set(next); libraries++ }
    if (state) developing.set(state)
    savedTick.update(n => n + 1)
  })
  watch()
}

/** The library with one photo in its place, or with the words of one category, or null when it has no place for the photo. */
function withNews(lib, photo, at, category) {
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
  for (let tries = 0; ; tries++) {
    const had = libraries, began = performance.now(), r = await api.get('library')
    // A large library on a slow line takes a while. Looking may take a tenth of the time, not all of it.
    pace = Math.max(1200, (performance.now() - began) * 9)
    // A change was answered while this was on its way, so it may be older than what is shown.
    if (had !== libraries && tries < 3) continue
    await setLibrary(r)
    return library.peek()
  }
}

function take(state, { keep, had = libraries } = {}) {
  batch(() => {
    revision = state.revision
    known = state.site
    if (!keep) site.set(complete(state.site, SHAPE))
    aside(state, had)
    hasDraft.set(state.has_draft)
    publishedAt.set(state.published_at ?? 0)
    if (state.settings) settings.set(state.settings)
    unread.set(state.unread ?? 0)
  })
  watch()
}
// What a state says besides the draft.
function aside(state, had) {
  batch(() => {
    live.set(complete(state.live ?? state.site, SHAPE))
    if (state.library && had === libraries) { library.set(state.library); libraries++ }
    developing.set(state.developing ?? { done: 0, total: 0 })
    savedTick.update(n => n + 1)
  })
}

async function load() {
  const state = await api.get('state')
  take(state)
  earlierDraft.set(state.has_draft)
  return state
}

/** Reads everything again. Unsaved edits are saved first and never lost. */
async function refresh() {
  await flushSite()
  await alone(reread, false)
  // What was typed meanwhile still has the old addresses of photos. Saving it brings them up to date.
  if (dirty) await flushSite()
}
async function reread() {
  const had = libraries, state = await api.get('state')
  // Edits that wait here may only be saved over the draft they were made in.
  if (conflict.peek() || (dirty && !ours(state))) {
    aside(state, had)
    batch(() => { conflict.set(true); save.set('failed'); problem.set('This site was changed in another window.') })
    watch()
  } else {
    // Undo steps are whole documents. What another window changed is a step of its own, or undo would drop it unseen.
    const theirs = !ours(state), before = site.peek()
    take(state, { keep: dirty, had })
    if (theirs && JSON.stringify(before) !== JSON.stringify(site.peek())) {
      undos.push({ label: 'Changes from another window', site: before, at: 0 })
      redos = []
      steps()
    }
  }
}

/**
 * Runs requests that move, delete or replace photos. The server changes the site along with them, so it is saved
 * first, waits while they run, and is read again afterwards, also when something went wrong half way.
 */
async function follow(ask) {
  await flushSite()
  try {
    return await alone(async () => {
      try { return await ask() } finally { await reread().catch(readLater) }
    })
  } finally { if (dirty) flushSite() }
}

async function flushed() {
  await flush()
  if (dirty || others.peek().some(o => o.unsaved())) throw new Error(trouble() || 'The latest changes are not saved yet.')
}

/** Shows visitors the draft. Null when somebody else changed it: then nothing is published. */
async function publish() {
  await flushed()
  return alone(async () => {
    const sent = site.peek(), r = await asked(options => api.post('publish', undefined, options))
    if (!r) return null
    revision = r.revision
    known = r.site ?? sent
    batch(() => {
      live.set(complete(known, SHAPE))
      hasDraft.set(false)
      earlierDraft.set(false)
      publishedAt.set(r.published_at)
      changes.set([])
    })
    // Typed since the last save: that is newer than what was published, and is saved next.
    if (!dirty) adopt(sent, r.site)
    return r
  })
}

// A whole new site from the server, as one step that can be undone. Null when somebody else changed the draft.
async function replace(label, ask) {
  clearTimeout(timer)
  return alone(async () => {
    const had = libraries, state = await asked(ask)
    if (!state) return null
    // Everything typed until now, saved or not, is in the step that undo goes back to.
    const before = site.peek()
    dirty = false
    take(state, { had })
    batch(() => {
      if (JSON.stringify(before) !== JSON.stringify(site.peek())) undos.push({ label, site: before, at: 0 })
      redos = []
      steps()
      save.set('saved')
      problem.set('')
    })
    return state
  })
}

/** Goes back to what visitors see. Undo brings the changes back. */
async function discard() {
  const state = await replace('Discard changes', options => api.del('draft', options))
  if (state) batch(() => { changes.set([]); earlierDraft.set(false) })
  return state
}
/** Makes an earlier version the draft. The answer's `lost` counts its photos that are gone for good. */
async function restore(id) {
  const state = await replace('Restore a version', options => api.post(`versions/${id}/restore`, undefined, options))
  if (state) noted('Restored version')
  return state
}

/** After a 409: 'theirs' loads the other version, 'mine' saves this one over it. */
async function resolve(which) {
  await alone(async () => {
    const had = libraries, state = await api.get('state')
    if (which === 'theirs') {
      undos.push({ label: 'Load the other version', site: site.peek(), at: 0 })
      dirty = false
      take(state, { had })
      batch(() => { conflict.set(false); save.set('saved'); problem.set(''); steps() })
    } else {
      take(state, { keep: true, had })
      dirty = true
      batch(() => { conflict.set(false); save.set('unsaved') })
    }
  })
  await flushSite()
}

const unsaved = () => dirty || writing || others.peek().some(o => o.unsaved())
/** Why the latest changes are not saved, or ''. Reactive. */
const trouble = () => (save() === 'failed' && problem()) || others().map(o => o.trouble()).find(Boolean) || ''

export const store = {
  site, live, edit, undo, redo, canUndo, canRedo, undoLabel, redoLabel,
  save, hasDraft, publishedAt, publish, discard, restore,
  library, settings, unread, developing, refreshLibrary, setLibrary, refresh, follow,
  photo: id => photos().get(id),
  /** Something that saves itself besides the site: { unsaved() -> bool, flush() -> Promise, trouble() -> why not, or '' }. */
  join: other => { others.update(list => [...list, other]) },
  // For app.js
  load, flush, resolve, problem, trouble, conflict, savedTick, changes, earlierDraft, unsaved,
}

export function photoUrl(photo, width = 800) {
  if (!photo) return ''
  if (!photo.key || !photo.widths?.length) return photo.blur || ''
  const w = photo.widths.find(w => w >= width) ?? photo.widths.at(-1)
  return `/p/${photo.key}/${w}.jpg`
}
