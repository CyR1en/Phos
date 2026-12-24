import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { server, wait, changes } from './stub.test.mjs'
const { store } = await import('./store.js')

// A small Phos: one draft, one live site, revisions, and photos that move.
let db, count = 0
const photo = id => ({ id, file: id.split('/')[1], category: id.split('/')[0], title: '', key: 'k', problem: '', widths: [800] })
const site = (heading, more) => ({ version: 1, moved: 0, published: '', home: { hero: { heading, photos: ['a/x.jpg'] } }, galleries: [], ...more })
const library = () => ({ recipe: 1, categories: [{ slug: 'a', name: 'A', description: '', cover: '', photos: db.photos.map(photo) }] })
const state = lost => ({ site: db.draft ?? db.live, live: db.draft ? db.live : null, has_draft: !!db.draft, revision: String(db.revision), edited: String(db.edited), published_at: 1, library: library(), moved: db.moved, seen: seenAt(), settings: { smtp: {} }, unread: 0, developing: { done: 1, total: 1 }, name: 'Phos', lost: lost ?? 0 })
const seenAt = () => ({ run: 'run', n: db.n })
const catchUp = doc => { const next = structuredClone(doc); if ((next.moved ?? 0) < db.moved) { next.home.hero.photos = next.home.hero.photos.map(p => (p === 'a/x.jpg' ? 'b/x.jpg' : p)); next.moved = db.moved } return next }
function handle(r) {
  const guarded = r.path === 'draft' || r.path === 'publish' || /restore$/.test(r.path)
  if (guarded && !r.revision) return r.answer(428, { error: 'no revision' })
  if (guarded && (+r.revision < db.edited || +r.revision > db.revision)) return r.answer(409, { error: 'This site was changed in another window.' })
  if (r.method === 'GET' && r.path === 'state') return r.answer(200, state())
  if (r.method === 'GET' && r.path === 'library') return r.answer(200, { library: library(), moved: db.moved, seen: seenAt(), developing: { done: 1, total: 1 } })
  if (r.method === 'PUT') { db.draft = catchUp(r.body); edited(); return r.answer(200, { revision: String(db.revision), has_draft: true, site: db.draft }) }
  if (r.method === 'DELETE') { db.draft = null; edited(); return r.answer(200, state()) }
  if (r.path === 'publish') { db.live = db.draft ?? db.live; db.draft = null; edited(); return r.answer(200, { revision: String(db.revision), published_at: 2, version: { id: '1', at: 2 }, site: db.live }) }
  if (r.path === 'uses') return r.answer(200, { photos: r.body.photos.map(p => (p === 'a/x.jpg' && +r.moved < db.moved ? 'b/x.jpg' : p)), moved: db.moved })
  if (/restore$/.test(r.path)) { db.draft = site('From before', { moved: db.moved }); edited(); return r.answer(200, state(2)) }
}
const edited = () => { db.edited = ++db.revision }
const move = () => { db.photos = ['b/x.jpg']; db.moved++; db.live = catchUp(db.live); if (db.draft) db.draft = catchUp(db.draft); db.revision++ }
const heading = (text, label = 'Heading') => store.edit(label, s => { s.home.hero.heading = text })
const seen = () => store.site.peek().home.hero.heading

beforeEach(async () => {
  server.on = handle
  if (store.conflict.peek()) await store.resolve('theirs')
  db = { live: site('Live'), draft: null, revision: 10, edited: 10, moved: 0, n: ++count, photos: ['a/x.jpg'] }
  await store.load()
  server.asked = []
})

test('publish, discard and restore send the revision this window has seen', async () => {
  heading('One')
  await store.publish()
  assert.deepEqual(server.asked.map(r => [r.method, r.path, r.revision]), [['PUT', 'draft', '10'], ['POST', 'publish', '11']])
  server.asked = []
  heading('Two'); await store.flush()
  await store.discard()
  const back = await store.restore('7')
  assert.deepEqual(server.asked.map(r => [r.path, r.revision]), [['draft', '12'], ['draft', '13'], ['versions/7/restore', '14']])
  assert.equal(back.lost, 2)
  assert.equal(seen(), 'From before')
})

test('live() is what visitors see: the site itself, then the published one', async () => {
  assert.equal(store.live.peek().home.hero.heading, 'Live')
  heading('Mine'); await store.flush()
  assert.equal(store.live.peek().home.hero.heading, 'Live')
  await store.publish()
  assert.equal(store.live.peek().home.hero.heading, 'Mine')
})

for (const [what, act] of [['publish', () => store.publish()], ['discard', () => store.discard()], ['restore', () => store.restore('7')]]) {
  test(`${what} from a window that is out of date changes nothing and asks`, async () => {
    db.draft = site('Somebody else is writing'); edited()
    assert.equal(await act(), null)
    assert.equal(store.conflict.peek(), true)
    assert.equal(db.draft.home.hero.heading, 'Somebody else is writing')
    assert.equal(db.live.home.hero.heading, 'Live')
    assert.equal(seen(), 'Live')
    // Theirs: the other version is loaded, and nothing was sent.
    await store.resolve('theirs')
    assert.equal(seen(), 'Somebody else is writing')
    assert.equal(changes().filter(c => c.startsWith('PUT')).length, 0)
  })
}

test('keeping mine after a refused publish saves mine and still publishes nothing', async () => {
  heading('Mine'); await store.flush()
  db.draft = site('Theirs'); edited()
  assert.equal(await store.publish(), null)
  await store.resolve('mine')
  assert.equal(db.draft.home.hero.heading, 'Mine')
  assert.equal(db.live.home.hero.heading, 'Live')
  assert.equal(store.save.peek(), 'saved')
})

test('a restarted server counts revisions anew: no conflict, and publishing goes on', async () => {
  heading('Mine'); await store.flush()
  db.revision = db.edited = 500
  assert.ok(await store.publish())
  assert.equal(db.live.home.hero.heading, 'Mine')
  assert.equal(store.conflict.peek(), false)
})

test('typing while a publish is under way is kept and saved afterwards', async () => {
  heading('First'); await store.flush()
  server.on = r => { if (r.path === 'publish') { server.on = handle; heading('Second'); setTimeout(() => handle(r), 20) } else handle(r) }
  await store.publish()
  await store.flush()
  assert.equal(db.live.home.hero.heading, 'First')
  assert.equal(db.draft.home.hero.heading, 'Second')
  assert.equal(seen(), 'Second')
  assert.equal(store.conflict.peek(), false)
})

test('what is typed while changes are discarded is typed into the site that comes', async () => {
  heading('Draft'); await store.flush()
  server.on = r => { if (r.method === 'DELETE') { server.on = handle; store.edit('Text', s => { s.home.hero.text = 'And more' }); setTimeout(() => handle(r), 20) } else handle(r) }
  await store.discard()
  assert.equal(seen(), 'Live')
  assert.equal(store.site.peek().home.hero.text, 'And more')
  await store.flush()
  assert.deepEqual([db.draft.home.hero.heading, db.draft.home.hero.text], ['Live', 'And more'])
  assert.deepEqual(store.changes.peek(), ['Text'])
  // One step goes back to what was discarded, as it was in the click.
  assert.equal(store.undo(), 'Text')
  assert.equal(store.undo(), 'Discard changes')
  assert.deepEqual([seen(), store.site.peek().home.hero.text], ['Draft', ''])
})

test('undo steps keep their `moved`, and the server brings them up to date', async () => {
  heading('Before'); await store.flush()
  heading('After', 'Another heading'); await store.flush()
  await store.follow(async () => move())
  assert.deepEqual(store.site.peek().home.hero.photos, ['b/x.jpg'])
  server.asked = []
  store.undo()
  assert.equal(store.site.peek().moved, 0)
  await store.flush()
  assert.equal(server.asked.find(r => r.method === 'PUT').body.moved, 0)
  assert.equal(seen(), 'Before')
  assert.deepEqual(store.site.peek().home.hero.photos, ['b/x.jpg'])
  assert.equal(store.site.peek().moved, 1)
})

test('a library that knows of newer moves brings the site along, with unsaved words', async () => {
  move()
  heading('Typed')
  await store.setLibrary({ library: library(), moved: 1 })
  assert.deepEqual(store.site.peek().home.hero.photos, ['b/x.jpg'])
  assert.ok(store.photo('b/x.jpg'))
  assert.equal(seen(), 'Typed')
  assert.equal(db.draft.home.hero.heading, 'Typed')
  assert.equal(store.conflict.peek(), false)
})

test('typing while a photo moves is no conflict, and nothing of it is lost', async () => {
  await store.follow(async () => { move(); heading('While it moved') })
  await store.flush()
  assert.equal(db.draft.home.hero.heading, 'While it moved')
  assert.deepEqual(db.draft.home.hero.photos, ['b/x.jpg'])
  assert.equal(store.conflict.peek(), false)
})

test('somebody rearranged photos before one moved: that is a conflict, not only a move', async () => {
  db.draft = structuredClone(db.live); db.draft.home.hero.photos = []; edited()
  move()
  heading('Typed in the older window')
  await store.flush()
  assert.equal(store.conflict.peek(), true)
  assert.deepEqual(db.draft.home.hero.photos, [])
  assert.equal(db.draft.home.hero.heading, 'Live')
})

test('what another window changed is an undo step of its own', async () => {
  heading('Mine'); await store.flush()
  db.draft = site('Theirs'); edited()
  await store.refresh()
  assert.equal(seen(), 'Theirs')
  assert.equal(store.undoLabel.peek(), 'Changes from another window')
  store.undo()
  assert.equal(seen(), 'Mine')
  store.redo()
  assert.equal(seen(), 'Theirs')
  await store.flush()
  assert.equal(db.draft.home.hero.heading, 'Theirs')
  // A photo that moved is no such step, whoever moved it.
  heading('Mine again', 'Words'); await store.flush()
  move()
  await store.refresh()
  assert.equal(store.undoLabel.peek(), 'Words')
})

test('an older answer never replaces a newer library', async () => {
  let late = null
  server.on = r => { if (r.path === 'library' && !late) late = r; else handle(r) }
  const asked = store.refreshLibrary()
  await wait()
  const old = { library: library(), moved: 0, seen: seenAt() }
  db.photos = ['a/x.jpg', 'a/new.jpg']; db.n = ++count
  store.setLibrary({ library: library(), moved: 0, seen: seenAt() })
  late.answer(200, old)
  await asked
  assert.ok(store.photo('a/new.jpg'))
})

const known = () => store.library.peek().categories.map(c => `${c.name}: ${c.photos.map(p => p.file + (p.title && ' ' + p.title)).join(', ')}`)

test('an answer about one photo changes that photo, or puts it in its place', async () => {
  db.photos = ['a/x.jpg', 'a/z.jpg']
  await store.refreshLibrary()
  store.setLibrary({ photo: { ...photo('a/x.jpg'), title: 'Dawn' }, at: 0, moved: 0 })
  assert.deepEqual(known(), ['A: x.jpg Dawn, z.jpg'])
  store.setLibrary({ photo: photo('a/y.jpg'), at: 1, moved: 0 })
  assert.deepEqual(known(), ['A: x.jpg Dawn, y.jpg, z.jpg'])
  assert.equal(store.photo('a/x.jpg').title, 'Dawn')
  assert.deepEqual(server.asked.map(r => r.path), ['library'])
})

test('an answer about a category changes its words and keeps its photos, or adds it', () => {
  store.setLibrary({ category: { slug: 'a', name: 'Animals', photos: [] }, moved: 0 })
  store.setLibrary({ category: { slug: 'b', name: 'Boats', photos: [] }, moved: 0 })
  assert.deepEqual(known(), ['Animals: x.jpg', 'Boats: '])
})

test('a photo in a category that this window does not know brings the whole library', async () => {
  store.setLibrary({ photo: photo('new/x.jpg'), at: 0, moved: 0 })
  await wait()
  assert.deepEqual(server.asked.map(r => r.path), ['library'])
  assert.deepEqual(known(), ['A: x.jpg'])
})

test('a refused save says why, keeps the words and does not publish', async () => {
  server.on = r => (r.method === 'PUT' ? r.answer(422, { error: 'The heading is too long.' }) : handle(r))
  heading('Much too long')
  await assert.rejects(store.publish(), /The heading is too long/)
  assert.equal(store.trouble(), 'The heading is too long.')
  assert.equal(seen(), 'Much too long')
  assert.equal(store.unsaved(), true)
  assert.ok(!changes().includes('POST publish'))
  server.on = handle
  heading('Short')
  await store.flush()
  assert.equal(store.trouble(), '')
  assert.equal(db.draft.home.hero.heading, 'Short')
})
