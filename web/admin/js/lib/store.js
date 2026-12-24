// What the admin knows: the site being edited, the library, and how saving is going.
//
//   store.site()                         the Site as it is now. Never change it in place.
//   store.edit('Hero heading', s => { s.home.hero.heading = 'Hello' })
//       `s` is a copy you may change. The label is shown in Undo and in the publish summary, so write
//       it for the owner. Edits with the same label within 800 ms become one undo step.
//       An edit is made in the site of this moment. So keep ids and what is wished for them, never a list or a copy from
//       before, and look up what it is about in `fn`: store.one(s.home.scenes, id), or store.there(anything) when it has no id.
//       When that is gone, nothing is changed, the owner is told, and the answer is false.
//   store.edit('First screen', fn, [{ id, print }])     with the photos the owner chose for it, each as they saw it. The server
//       leaves out what comes into the site in any other way.
//   store.undo(), store.redo(), store.canUndo(), store.canRedo()
//   const step = store.act('Delete a quote', fn); store.takeBack(step)
//       for a message with its own Undo: takes back just that step, whatever came after it, or says why it cannot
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
//   store.decide(), store.publish(as, decision)          what is published is what the owner decided on, see `decide`
//   store.unseen()                       another window's changes have come in that the owner has not had in the list of changes
//                                        yet. Nothing is published until store.saw(), which says that they have
//   store.giveUp({ name, why, values })  what was typed about something that is gone. It counts as unsaved and is offered to be
//                                        copied, until the owner lets it go
//
//   store.moved()                        as of when the library here names photos. Remember it beside a name that is kept
//   store.keep({ names, follow })        for ids that stay around: `follow(names)` gets a Map from each to what it is called
//                                        now, '' when it is gone, at the moment the library changes. `names.forgotten`: nobody
//                                        knows any more what became of them. Answers with a way to stop
//   store.today(ids, moved, use)         calls use(ids) with today's names, while site and library are as of the same moment
//   store.still(photos, moved, use)      the same for [{ id, print }], without those that are gone
//
// The file in a place can be another one later, too. `photo.print` stands for the picture itself. Take it at the moment
// the owner sees and clicks, and hand it to whatever acts on the photo then: `X-Phos-Print` in a request, the third
// argument of store.edit. The server leaves out what is another picture by now, and this window says so.
//
//   store.print(id, print)               what to send for a photo that the owner saw as `print`: the same, or the file that
//                                        this window itself has put in its place since, see store.inherit
//
// `site.moved` and `site.published` belong to the server and are sent back as they came, also in undo steps:
// that is how the server knows which moves of photos an older document has not heard of yet.

import { signal, computed, effect, batch } from './dom.js'
import { api, namesAsOf, onNoAnswer, slow } from './api.js'
import { newId } from './ids.js'
import { alike, merge, words } from './merge.js'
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
const unseen = signal(false)       // another window changed the site, and the owner has not had the list of changes open since
const doubt = signal(false)        // the owner asked for another site, and nobody knows yet whether that was done, see `asks`
const lost = signal([])            // what can never be saved: [{ key, name, why, values }]

let revision = ''
let known = null    // what the server's draft was when we last heard of it
const tried = new Set()  // sites that were sent since then: any of them can be the draft by now
const saves = new Set()  // requests that sent or published this site and got no answer, by their ids
const asks = new Map()   // the same for those that asked for another site: id -> { label, clicked, note }
// Which picture each photo of the site was when the owner put it there. `mine` has what they chose, `saw` how the library
// looked at the last edit, for the rest. A step of undo has both as well, because going back can put photos into the site.
let mine = new Map()
let saw = new Map()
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
let turned = ''     // who did that: the 'other' window, the owner, who took another version ('own'), or nobody: a photo was 'left' out
let decided = null  // the site that the owner wants to publish, see `decide`
let since = []      // labels since the owner last decided to publish
let age = { run: '', n: -1 }  // how new the library is: which start of the server, and the changes it had counted
let wish = null     // the order of categories the owner just chose, until the server has it
let timer = 0
let retry = 0
let poll = 0
let again = 0
let pace = 1200     // ms between two looks at the library while photos are developing
let owed = 0        // goes up whenever something has to be read again
let paid = 0        // how much of that has worked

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

/** The same site, whoever wrote it down: in any order, and with an empty field or without it. Which version it comes from does not count. */
const same = (a, b) => alike({ ...complete(a, SHAPE), published: '' }, { ...complete(b, SHAPE), published: '' })

const runs = new Set()       // starts of the server that are over: what still comes from them is late
const later = new Map()      // photos and categories by name -> an answer about just them that is newer than the library
let ahead = []               // the same, with names that the library here does not have yet
const keepers = new Set()    // who holds on to names, see `keep`

namesAsOf(() => (site.peek() ? moved.peek() : undefined))
const held = () => [...new Set([...keepers].flatMap(k => k.names()))]
function keep(keeper) { keepers.add(keeper); return () => keepers.delete(keeper) }

/** Every place of a site that shows photos, [name, holder, key], named as `each_place` does it in src/moves.blood: none has a photo twice. */
const places = s => [
  ['share', s.identity, 'share_photo'], ['invite', s.home.invite, 'photo'], ['about', s.about, 'photo'], ['hero', s.home.hero, 'photos'], ['work', s.home.work, 'photos'],
  ...Object.entries({ home: s.home, services: s.home.services, galleries: s.galleries_page, about: s.about, contact: s.contact }).map(([page, at]) => [`${page} share`, at.seo, 'photo']),
  ...s.home.words.items.map(q => [`words ${q.id}`, q, 'photo']),
  ...s.home.scenes.flatMap(x => ['mobile', 'desktop'].flatMap(d => x[d].map(l => [`scene ${x.id} ${d} ${l.id}`, l, 'photo']))),
  ...s.galleries.flatMap(g => [[`cover ${g.id}`, g, 'cover'], [`gallery ${g.id}`, g, 'photos']]),
].filter(([, at, key]) => at?.[key]?.length)
/** What is in one of them: a photo, or a list of photos. */
const shows = ([, at, key]) => [at[key]].flat()
const photosIn = s => [...new Set(places(s).flatMap(shows))].filter(Boolean)
/** Every photo and category that a site names. */
const namesIn = s => new Set([...photosIn(s), ...s.home.collections.items.map(i => i.kind === 'category' && i.slug)].filter(Boolean))
/** The photos that `next` shows where `before` does not: [place, id]. */
function added(before, next) {
  const had = new Map()
  for (const p of places(before)) had.set(p[0], [...(had.get(p[0]) ?? []), ...shows(p)])
  return places(next).flatMap(p => {
    const old = had.get(p[0]) ?? [], now = shows(p)
    if (now.length === old.length && now.every((id, i) => id === old[i])) return []
    const there = new Set(old)
    return now.filter(id => id && !there.has(id)).map(id => [p[0], id])
  })
}
/** The site with other names for its photos. `name(id, place)` is '' for one that goes. Its frame in a scene stays, and waits for another. */
function renamed(s, name) {
  const next = structuredClone(s)
  for (const [place, at, key] of places(next)) {
    const now = id => (id && name(id, place)) || ''
    at[key] = Array.isArray(at[key]) ? at[key].map(now).filter(Boolean) : now(at[key])
  }
  return next
}

let shelf = { of: null, prints: new Map() }
/** Which picture each photo is, as this window shows it. The same map while nothing about that changes, so that steps of undo share it. */
function pictures() {
  const now = library.peek()
  if (now !== shelf.of) {
    const prints = new Map(now.categories.flatMap(c => c.photos.map(p => [p.id, p.print]))), old = shelf.prints
    shelf = { of: now, prints: prints.size === old.size && [...prints].every(([id, print]) => old.get(id) === print) ? old : prints }
  }
  return shelf.prints
}
/** What of a site here the draft of the server does not have: the photos the owner chose, each as it looked then. */
function chosen({ site: s, mine, saw }) {
  const out = new Map()
  // The same name in a step from before some photos moved can be another photo. The server knows which of them the draft has.
  for (const [, id] of added(complete(known?.moved === s.moved ? known : {}, SHAPE), s)) { const seen = mine.get(id) ?? saw.get(id); if (seen !== undefined) out.set(id, printOf(id, seen)) }
  return out
}
/** The site as the owner has it in front of them, with what its photos look like. */
const here = () => ({ site: site.peek(), mine: chosen({ site: site.peek(), mine, saw }), saw: inStep() ? pictures() : saw })

// The files this window has put in the place of others: from one picture to the next. The owner knows about those.
const heirs = new Map()
/** What was chosen and written about the picture `from` goes on with `to`. `id` is what the photo is called here. */
const inherit = (id, from, to) => { if (from && to && from !== to) heirs.set(from, { to, id }) }
effect(() => { library(); for (const h of heirs.values()) h.id = '' })
function printOf(id, seen) {
  // Until the library here has the new file, it shows the old one.
  const all = pictures(), now = heirs.get(seen)?.id === id ? '' : all.get(id)
  // Two photos can be the same picture. Only one of them has got another file.
  if (now === undefined && [...all.values()].includes(seen)) return seen
  for (const been = new Set(); seen !== now && heirs.has(seen) && !been.has(seen);) { been.add(seen); seen = heirs.get(seen).to }
  return seen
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

function noted(label) {
  const first = list => [label, ...list.filter(l => l !== label)].slice(0, 12)
  since = first(since)
  changes.update(first)
}

class Gone extends Error {}
/** What an edit is about. Without it there is nothing to change. */
const there = it => { if (!it) throw new Gone(); return it }
const one = (list, id) => there(list.find(x => x.id === id))
/** The site after `fn`, or null when what that is about is not there. */
function after(before, fn) {
  const next = structuredClone(before)
  try { fn(next); return next } catch (error) { if (error instanceof Gone) return null; throw error }
}

/**
 * `photos` are those that the owner has chosen for this, [{ id, print }], as they looked at that moment. `by` are the keys of the
 * uploads that this puts in their place, see `decide`. The answer is the step, null when this changed nothing, and false when
 * what it is about is gone. `own`: a step that nothing else joins, for `takeBack`.
 */
function edit(label, fn, photos = [], by = [], own = false) {
  const before = site.peek(), next = after(before, fn)
  const given = new Map(photos.map(p => [p.id, p.print])), had = namesIn(before)
  if (next && !inStep()) {
    // Chosen from the library, and the site is still a step that names photos the way they were called before.
    if ([...namesIn(next)].some(name => !had.has(name))) return void afterwards(label, fn, moved.peek(), photos, by, own)
  }
  if (by.some(key => decided?.waits.has(key))) include(fn, given)
  if (!next) { toast('Nothing was changed. That is not in your site any more.', { kind: 'error' }); return false }
  if (JSON.stringify(next) === JSON.stringify(before)) return null
  const was = here(), prints = new Map(was.mine)
  // One that waits to be saved elsewhere in the site keeps what it was there: the server is told only one picture for each.
  // Nobody has seen a photo that comes in without being named, so nothing is vouched for.
  for (const [, id] of added(before, next)) if (!prints.has(id)) prints.set(id, given.has(id) ? given.get(id) : had.has(id) ? was.saw.get(id) : '')
  const now = Date.now()
  let last = undos.at(-1)
  batch(() => {
    if (last && !own && !last.own && last.label === label && now - last.at < 800 && !redos.length && last.site.moved === before.moved) Object.assign(last, { at: now, next })
    else { undos.push(last = { label, at: now, own, next, ...was }); if (undos.length > 200) undos.shift() }
    mine = prints
    saw = was.saw
    redos = []
    site.set(next)
    noted(label)
    steps()
  })
  schedule()
  return last
}
const act = (label, fn, photos) => edit(label, fn, photos, [], true)

/** Waits until names mean the same in the site and in the library. False when that is not possible now. */
async function together() {
  if (!inStep()) await flushSite()
  if (!inStep()) await refresh().catch(() => {})
  return inStep()
}
async function afterwards(label, fn, as, ...more) {
  if (await together() && moved.peek() === as) return edit(label, fn, ...more)
  toast(`Nothing was changed. ${trouble() || 'Photos were moved in another window just now, so choose again.'}`, { kind: 'error' })
}

function step(from, to) {
  const last = from.pop()
  if (!last) return ''
  batch(() => {
    to.push({ label: last.label, at: 0, first: last.first ?? last, next: last.site, ...here() })
    mine = last.mine
    saw = last.saw
    site.set(last.site)
    steps()
  })
  schedule(0)
  return last.label
}
const undo = () => step(undos, redos)
const redo = () => step(redos, undos)

/**
 * Takes back the step that a message is about, and nothing else. What came after it stays, but when something of that builds on
 * the step, it stays too, and the message says so.
 */
async function takeBack(what) {
  const is = s => (s.first ?? s) === what
  if (undos.length && is(undos.at(-1))) return void undo()
  const told = text => toast(text, { kind: 'error', time: 12000 })
  try {
    for (let tries = 0; tries < 6; tries++) {
      if (!await together()) break
      const s = undos.find(is) ?? what, names = await namesFor(s.site, moved.peek()), old = await namesFor(s.next, moved.peek())
      if (!names || !old || !inStep()) continue
      const now = site.peek(), { moved: as, published } = now
      const next = merge({ ...renamed(s.next, old), moved: as, published }, { ...renamed(s.site, names), moved: as, published }, now)
      if (!next) return told(`“${s.label}” was not undone. Something there was changed since, and that would be lost. Undo at the bottom of the window goes back one step after the other.`)
      if (alike(next, now)) return void toast('That is undone already.')
      return void edit(`${s.label}, taken back`, d => Object.assign(d, structuredClone(next)), photosIn(s.site).map(id => ({ id: names(id), print: s.mine.get(id) ?? s.saw.get(id) })))
    }
    told(trouble() || 'Nothing was undone. Photos are being moved in another window right now. Try again in a moment.')
  } catch (error) { told(error.message) }
}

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
  // While nobody knows which draft the server has, nothing is saved over it.
  if (!dirty || conflict.peek() || doubt.peek()) return
  await alone(send)
  if (dirty && save.peek() !== 'failed') return flushSite()
}
/** Saves everything that waits, wherever it was typed. Resolves when that is done or has failed. */
async function flush() {
  if (doubt.peek()) await refresh().catch(() => {})
  await Promise.all([flushSite(), ...others.peek().map(o => o.flush())])
}

async function send() {
  if (!dirty || conflict.peek()) return
  dirty = false
  save.set('saving')
  try { if (!await put({ site: site.peek(), mine, saw })) dirty = true } catch (error) { notSaved(error) }
}

/** Makes a site the draft, what is shown here or what it was before. Null when somebody else changed the draft. */
async function put(doc) {
  const photos = chosen(doc), fresh = photos.size ? added(complete(known, SHAPE), doc.site) : []
  tried.add(doc.site)
  const r = await asked(options => api.put('draft', photos.size ? { ...doc.site, chosen: Object.fromEntries(photos) } : doc.site, options)).catch(unsure)
  if (!r) return null
  // Whatever may still arrive from before this has come too late.
  for (const late of [tried, saves, asks]) late.clear()
  revision = r.revision
  known = r.site
  const newest = site.peek() === doc.site
  dirty = !newest
  if (r.left_out?.length) leaveOut(r.left_out, fresh)
  batch(() => {
    hasDraft.set(r.has_draft)
    problem.set('')
    save.set(dirty ? 'unsaved' : 'saved')
    savedTick.update(n => n + 1)
  })
  settle(newest ? site.peek() : doc.site, r.site)
  return r
}
/** The server may have done it all the same. */
function unsure(error) {
  if (error.id && (error.status === 0 || error.status >= 500)) saves.add(error.id)
  throw error
}
function notSaved(error) {
  dirty = true
  dirtySince = Date.now()
  if (error.status === 410) return ask(error.message, true)
  batch(() => { save.set('failed'); problem.set(error.message) })
  if (error.status === 0 || error.status === 429 || error.status >= 500) retry = setTimeout(flushSite, 4000)
}

/**
 * The owner chose photos that are another picture by now, or gone, and the server did not take them. They go out here too, and
 * what the owner said about the site before does not count for what is left of it.
 */
function leaveOut(ids, fresh) {
  const out = new Set(fresh.filter(([, id]) => ids.includes(id)).map(use => use.join(' '))), names = ids.map(id => id.split('/').pop())
  site.set(renamed(site.peek(), (id, place) => (out.has(`${place} ${id}`) ? '' : id)))
  turn('left')
  toast(names.length === 1
    ? `${names[0]} was not put into your site. Its file was replaced or deleted since you chose it. Look at what is there now, then choose again.`
    : `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} were not put into your site. Their files were replaced or deleted since you chose them. Look at what is there now, then choose again.`, { kind: 'error', time: 20000 })
  refresh().catch(() => {})
}

/** Nothing of the site is saved any more until the owner has decided. Asks again when they put the question away. */
function ask(why, tooOld = false) {
  conflict.set(false)
  batch(() => { conflict.set(true); outdated.set(tooOld); save.set('failed'); problem.set(why) })
}

/**
 * Asks for a change to the draft this window knows. When somebody else changed it nothing happens, the owner is asked what to do,
 * and the answer is null. When there is none, `error.id` is the id of the request.
 */
async function asked(request) {
  for (;;) {
    const id = newId()
    try { return await request({ id, headers: { 'If-Match': revision } }) } catch (error) {
      if (error.status !== 409) throw Object.assign(error, { id })
      if (await stillOurs()) continue
      ask(error.message)
      return null
    }
  }
}
// Another revision is no conflict as long as nobody else edited the site: photos that moved were moved in the draft too, and
// the server does the same to what this window sends. When an answer got lost, the server still says whose edit was the last. A
// restarted one counts anew and has forgotten that, and then the draft itself decides: what this window has sent is its own.
async function ours(state) {
  if ((+state.edited <= +revision && +revision <= +state.revision) || saves.has(state.by) || same(state.site, known)) return true
  for (const sent of tried) if (same(state.site, await arrived(sent, state))) return true
  return false
}
/** What the server has made of a site that was sent to it: photos have today's names, and what it leaves out is not there. */
async function arrived(sent, { site: there, library: lib }) {
  let now = sent
  const photos = chosen({ site: sent, mine, saw }), today = new Map([...photos].map(([id]) => [id, id]))
  if (sent.moved !== there.moved) {
    const { moved: as, names } = await lookUp(photosIn(sent), sent.moved).catch(error => { if (error.status === 410) return {}; throw error })
    if (!names || (as !== undefined && as !== there.moved)) return {}
    now = { ...renamed(sent, id => names.get(id)), moved: there.moved }
    for (const id of photos.keys()) today.set(id, names.get(id))
  }
  const looks = new Map(lib.categories.flatMap(c => c.photos.map(p => [p.id, p.print])))
  const other = new Set([...photos].filter(([id, print]) => looks.get(today.get(id)) !== print).map(([id]) => today.get(id)))
  const missing = new Set(added(complete(there, SHAPE), now).filter(([, id]) => other.has(id)).map(use => use.join(' ')))
  return missing.size ? renamed(now, (id, place) => (missing.has(`${place} ${id}`) ? '' : id)) : now
}
// When that cannot be read, nobody knows yet, and this fails like the request itself, which has done nothing.
async function stillOurs() {
  const state = await api.get('state')
  if (state.revision === revision || !await ours(state)) return false
  revision = state.revision
  known = state.site
  return true
}
addEventListener('online', () => { if (owed > paid) refresh().catch(() => {}); else if (dirty) flush() })
// A photo that was replaced or deleted in another window has no picture any more where this window looks for it. Then it reads
// everything again, but only once for each address, because a picture can fail to load for another reason.
const missed = new Set()
let looking = false
addEventListener('error', async ({ target }) => {
  const key = target.localName === 'img' && target.getAttribute('src')?.match(/^\/p\/([^/]+)/)?.[1]
  if (!key || missed.has(key) || !site.peek()) return
  missed.add(key)
  if (looking) return
  looking = true
  await refresh().catch(() => {})
  looking = false
}, true)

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
  if (part && (!next || stale)) return refreshLibrary().catch(readLater)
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

// The server has something this window could not read. Until it can, nothing here is up to date, so this has a clock of its
// own that no other answer stops.
function readLater() {
  owed++
  again ||= setTimeout(() => { again = 0; if (owed > paid) refresh().catch(() => {}) }, 4000)
}
onNoAnswer(() => { if (site.peek()) readLater() })

async function refreshLibrary() {
  const began = performance.now(), r = await api.get('library')
  // A large library on a slow line takes a while. Looking may take a tenth of the time, not all of it.
  pace = Math.max(1200, (performance.now() - began) * 9)
  await setLibrary(r)
  return library.peek()
}

/** Takes a state. When names in it mean other photos than before, `names` says what those that are held here are called now. */
function take(state, { names, keep: own } = {}) {
  tried.clear()
  batch(() => {
    revision = state.revision
    known = state.site
    siteAt = state.site.moved
    if (!own) site.set(complete(state.site, SHAPE))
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
    if (!own) { mine = new Map(); saw = pictures() }
    // Published, and the answer to that got lost.
    if (!own && !state.has_draft) { changes.set([]); earlierDraft.set(false) }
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

/** What the photos of `doc` are called as of `as`, as a function: '' for one that is gone. Null when they were moved again by now. */
async function namesFor(doc, as) {
  if (doc.moved === as) return id => id
  const r = await lookUp(photosIn(doc), doc.moved)
  return r.moved === undefined || r.moved === as ? id => r.names.get(id) ?? '' : null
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
const still = (photos, as, use = x => x) => today(photos.map(p => p.id), as, ids => use(photos.map(({ print }, i) => ({ id: ids[i], print })).filter(p => p.id)))

async function load() {
  const state = await api.get('state')
  take(state)
  earlierDraft.set(state.has_draft)
  unseen.set(state.has_draft)
  return state
}

/** Reads everything again. Unsaved edits are saved first and never lost. False when the window could not take what it read. */
async function refresh() {
  try {
    for (let tries = 0; tries < 10; tries++) {
      await flushSite()
      if (await alone(reread, false)) return true
      if (save.peek() === 'failed') break
      // Typed meanwhile. That has the old names of photos, and saving it brings them up to date.
    }
  } catch (error) { readLater(); throw error }
  if (!conflict.peek()) readLater()
  return false
}
async function reread() {
  const until = owed, [state, names] = await withNames(await api.get('state')), own = await ours(state), was = here()
  paid = Math.max(paid, until)
  // The other site that the owner asked for, however late. A server that has started again meanwhile cannot say whose it is.
  const done = asks.get(state.by), perhaps = !done && !own && !state.by && doubt.peek() && [...asks.values()].at(-1)
  if (done && !conflict.peek()) {
    await exchange(state, names, done)
    toast(`“${done.label}” was done after all.`)
    return true
  }
  if (perhaps && !conflict.peek()) {
    const label = 'Changes from before the restart'
    await exchange(state, names, { ...perhaps, label, note: label })
    unseen.set(true)
    toast(`Phos has started again since you chose “${perhaps.label}”. Either that was done, or another window changed your site. You see it here as it is now.`, { kind: 'error', time: 20000 })
    return true
  }
  doubt.set(false)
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
  if (JSON.stringify(was.site) !== JSON.stringify(site.peek())) {
    turn('other')
    // Undo steps are whole documents. What another window changed is a step of its own, or undo would drop it unseen.
    noted('Changes from another window')
    stepped('Changes from another window', was)
    toast('Another window changed your site. You see it here now.', { about: 'other' })
  }
  return true
}
/** Another site is shown here from now on. What the owner said about the one before does not hold for it. */
function turn(who) { turns++; turned = who; if (who === 'other') unseen.set(true) }
function stepped(label, was) {
  const step = { label, at: 0, own: true, next: site.peek(), ...was }
  undos.push(step)
  redos = []
  steps()
  return step
}

/** Brings the window to where the server is, without a word when that has to wait. `to` is the `moved` of an answer. */
function catchUp(to = 0) {
  wanted = Math.max(wanted, to)
  return (catching ??= (async () => {
    try {
      for (let tries = 0; tries < 3; tries++) if (!(await refresh()) || moved.peek() >= wanted) break
    } catch { /* it is read again until that works */ } finally { catching = null; wanted = 0 }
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

/**
 * Which site this window shows. Ask when the owner clicks or is asked, and hand it to publish, discard or restore: they
 * do nothing when another site has come in its place while they waited. Moves of photos and edits made here do not count.
 */
const shown = () => turns
function agreed(as, what) {
  if (as === turns && !(unseen.peek() && what === 'published')) return
  const why = { other: 'The site was changed in another window in the meantime, and you see those changes here now.', own: 'Another version was loaded here in the meantime.', left: 'A photo you chose was replaced or deleted in the meantime, so it was left out.' }[turned]
  throw new Error(`Nothing was ${what}. ${why} Have a look, then decide again.`)
}

/**
 * The site as it is right now, for publish(). Call it in the very click that says yes: whatever is typed, undone or arrives
 * after that belongs to the next draft. Only photos that the owner wants to wait for still come into it: `waits` are the keys
 * of their uploads. `without` are photos to leave out. `news` says whether there is anything that visitors do not have yet.
 */
function decide({ without = [], waits = [] } = {}) {
  since = []
  const now = here()
  return (decided = {
    ...now, waits: new Set(waits), late: false, news: waits.length > 0 || hasDraft.peek() || !same(now.site, known),
    site: without.length ? renamed(now.site, id => (without.includes(id) ? '' : id)) : now.site,
  })
}
/** A photo that such a decision waits for has arrived, and gets the same place there as in the site here. */
function include(fn, given) {
  // Its name is one of today. Names of before and of today cannot stand in one site.
  if (decided.site.moved !== siteAt) return void (decided.late = true)
  const next = structuredClone(decided.site)
  fn(next)
  for (const [, id] of added(decided.site, next)) if (!decided.mine.has(id)) decided.mine.set(id, given.get(id))
  decided.site = next
}

/** Shows visitors the site that was decided on, exactly that. Null when somebody else changed the draft: then nothing is published. */
async function publish(as = shown(), what = site.peek() && decide()) {
  if (doubt.peek()) await refresh()
  await Promise.all(others.peek().map(o => o.flush()))
  const wrong = others.peek().map(o => o.trouble()).find(Boolean) || gone()
  if (wrong) throw new Error(wrong)
  try {
    return await alone(async () => {
      agreed(as, 'published')
      if (what.late) throw new Error('Nothing was published. Photos were moved or deleted while you waited. Have a look, then decide again.')
      // The server publishes its draft. That can be older than what was decided, newer, or unknown when an answer got lost.
      if (tried.size || !same(what.site, known)) {
        if (!await put(what).catch(error => { notSaved(error); throw error })) return null
        agreed(as, 'published')
      }
      const r = await asked(options => api.post('publish', undefined, options)).catch(unsure)
      if (!r) return null
      const newer = site.peek() !== what.site && !same(site.peek(), known)
      revision = r.revision
      known = r.site
      batch(() => {
        live.set(complete(known, SHAPE))
        hasDraft.set(false)
        earlierDraft.set(false)
        publishedAt.set(r.published_at)
        changes.set(newer ? since : [])
      })
      dirty = newer
      if (!newer) { batch(() => { save.set('saved'); problem.set('') }); settle(site.peek(), r.site) }
      return r
    })
  } finally { if (dirty && save.peek() !== 'failed') schedule(0) }
}

// A whole new site from the server, as one step that can be undone. Null when somebody else changed the draft. `note` is what
// the list of changes says about it.
async function replace(label, as, what, request, note = '') {
  const clicked = { ...here(), steps: undos.slice() }
  if (doubt.peek()) await refresh()
  clearTimeout(timer)
  try {
    return await alone(async () => {
      agreed(as, what)
      const answer = await asked(request).catch(error => { if (error.status === 0 && error.id) { asks.set(error.id, { label, clicked, note }); doubt.set(true) } throw error })
      if (!answer) return null
      const [state, names] = await withNames(answer).catch(error => { readLater(); throw error })
      return await exchange(state, names, { label, clicked, note })
    })
  } finally { if (dirty) schedule() }
}
/**
 * The other site that the owner asked for takes the place of this one. Undo goes back to the site as it was in that click. What
 * they did here since then, while the answer was on its way, is done in the new one too. Answers with the state and the step.
 */
async function exchange(state, names, { label, clicked, note }) {
  let typed, called
  do {
    typed = site.peek()
    called = await Promise.all([clicked.site, typed].map(doc => namesFor(doc, state.moved).catch(error => { if (error.status !== 410) throw error; return () => '' })))
  } while (typed !== site.peek())
  const { mine: prints, saw: looks } = here(), last = undos.at(-1), [then, now] = [clicked.site, typed].map((doc, i) => renamed(doc, called[i] ?? (() => ''))), stuck = []
  asks.clear()
  doubt.set(false)
  dirty = false
  take(state, { names })
  turn('own')
  undos = undos.filter(s => clicked.steps.includes(s))
  const { steps: _, ...was } = clicked, step = JSON.stringify(was.site) === JSON.stringify(site.peek()) ? null : stepped(label, was)
  batch(() => { redos = []; steps(); save.set('saved'); problem.set(''); if (note) noted(note) })
  if (typed !== clicked.site) {
    const { moved: as, published } = site.peek(), what = clicked.steps.includes(last) || !last ? 'Words typed meanwhile' : last.label
    const next = merge({ ...then, moved: as, published }, { ...now, moved: as, published }, site.peek(), stuck)
    edit(what, d => Object.assign(d, structuredClone(next)), photosIn(typed).map(id => ({ id: called[1]?.(id) ?? '', print: prints.get(id) ?? looks.get(id) })))
    for (const text of stuck.flatMap(words)) giveUp({ name: what, why: 'What this was about is not in the site that you went back to.', values: { text } })
  }
  return { ...state, step }
}

/** Goes back to what visitors see. Undo brings the changes back. */
const discard = (as = shown()) => replace('Discard changes', as, 'discarded', options => api.del('draft', options))
/** Makes an earlier version the draft. The answer's `lost` says which of its photos are not there. */
const restore = (id, as = shown()) => replace('Restore a version', as, 'changed', options => api.post(`versions/${id}/restore`, undefined, options), 'Restored version')

/** After a 409: 'theirs' loads the other version, 'mine' saves this one over it. */
async function resolve(which) {
  await alone(async () => {
    const read = await api.get('state')
    if (which === 'theirs') {
      const [state, names] = await withNames(read), was = here()
      dirty = false
      take(state, { names })
      turn('other')
      // Redo would bring back whole documents from before, without what the other window did.
      stepped('Load the other version', was)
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

let serial = 0
const giveUp = item => lost.update(all => [...all, { key: ++serial, ...item }])
const letGo = key => lost.update(all => all.filter(x => x.key !== key))
const gone = () => { const [first] = lost(); return first ? `${first.name}: ${first.why} What you typed there is kept until you let it go.` : '' }

const unsaved = () => dirty || writing || lost.peek().length > 0 || others.peek().some(o => o.unsaved())
/** Why the latest changes are not saved, or ''. Reactive. */
const trouble = () => (save() === 'failed' && problem()) || (doubt() && 'Phos cannot be reached. What you type now is kept here, and saved as soon as it can be.')
  || others().map(o => o.trouble()).find(Boolean) || gone() || (slow() > 0 && 'Phos has not answered yet. What you typed is kept here, so leave this window open.') || ''

export const store = {
  site, live, edit, one, there, act, takeBack, undo, redo, canUndo, canRedo, undoLabel, redoLabel,
  save, hasDraft, publishedAt, shown, decide, publish, discard, restore, unseen, saw: () => unseen.set(false),
  library, settings, unread, developing, refreshLibrary, setLibrary, arrange, refresh, follow,
  moved, keep, today, still, together, print: printOf, inherit,
  photo: Object.assign(id => photos().get(id), { peek: id => photos.peek().get(id) }),
  /**
   * Something that saves itself besides the site: { unsaved() -> bool, flush() -> Promise, trouble() -> why not, or '' }, and
   * where it applies { coming(asked) -> [...] } what still becomes part of the site. `asked` is a set of keys the owner waits
   * for: those are coming until visitors can see them. And { apart() -> words } what waits for a button of its own, or ''.
   */
  join: other => { others.update(list => [...list, other]) },
  coming: asked => others().flatMap(o => o.coming?.(asked) ?? []), apart: () => others().map(o => o.apart?.()).find(Boolean) ?? '',
  lost, giveUp, letGo,
  // For app.js
  load, flush, resolve, problem, trouble, conflict, outdated, savedTick, changes, earlierDraft, unsaved,
}

export function photoUrl(photo, width = 800) {
  if (!photo) return ''
  if (!photo.key || !photo.widths?.length) return photo.blur || ''
  const w = photo.widths.find(w => w >= width) ?? photo.widths.at(-1)
  return `/p/${photo.key}/${w}.jpg`
}
