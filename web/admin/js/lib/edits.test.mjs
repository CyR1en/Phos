// An edit is made in the site of that moment. The Undo in a message takes back what the message says. What another window did is
// said, and seen before it is published. And whatever was typed is saved, said to be not saved, or kept to be copied.
import { test, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { server, changes, said } from './stub.test.mjs'
import { fresh, text } from './phos.test.mjs'
const { store } = await import('./store.js')
const { api } = await import('./api.js')

let phos
const layer = (id, photo) => ({ id, photo, x: 1, y: 2, w: 3, h: 4, z: 5 })
const live = () => text('Live', {
  home: { scenes: [{ id: 's1', name: 'Scene', text: '', mobile: [], desktop: [layer('l1', 'a/x.jpg'), layer('l2', 'a/y.jpg')] }] },
  about: { bio: '' }, galleries: [{ id: 'g1', slug: 'proof', name: 'Proof', photos: ['a/x.jpg', 'a/y.jpg'], cover: '' }, { id: 'g2', slug: 'family', name: 'Family', photos: [], cover: '' }],
})
beforeEach(async () => {
  if (store.conflict.peek()) await store.resolve('theirs')
  for (const { key } of store.lost.peek()) store.letGo(key)
  phos = fresh({ live: live() })
  await store.load()
  server.asked = []; said.length = 0
})
const now = () => store.site.peek()
const heading = (words, label = 'Heading') => store.edit(label, s => { s.home.hero.heading = words })
const bio = words => store.edit('Your story', s => { s.about.bio = words })
const names = () => now().galleries.map(g => g.id)
const told = words => said.some(line => line.includes(words))
const settled = async () => { for (let i = 0; i < 30; i++) await new Promise(done => setImmediate(done)) }
/** A request of that kind works, and its answer gets lost. */
const loses = match => { const held = phos.hold(match); held.came.then(() => held.lose()) }
const discards = r => r.method === 'DELETE' && r.path === 'draft'

// The first one here, because its clock must not find a real one that another test has started.
test('a draft that came too soon after others is sent again by itself', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const held = phos.hold(r => r.method === 'PUT')
    heading('Mine'); mock.timers.tick(500); await held.came
    held.refuse(429, { error: 'Too many.' }); await settled()
    assert.equal(store.trouble(), 'Too many.')
    mock.timers.tick(4000); await settled()
    assert.equal(phos.draft.home.hero.heading, 'Mine')
    assert.equal(store.trouble(), '')
  } finally { mock.timers.reset() }
})

test('an edit of something that is not there any more changes nothing, and says so', async () => {
  phos.edit(d => { d.home.scenes = [] }); await store.refresh()
  const before = now()
  assert.equal(store.edit('Scene words', s => { store.one(s.home.scenes, 's1').text = 'For Ann' }), false)
  assert.equal(now(), before)
  assert.ok(told('Nothing was changed. That is not in your site any more.'))
  assert.equal(heading('Live'), null, 'and one that changes nothing is something else')
  assert.ok(heading('Mine'))
})

test('a photo that comes into the site without being named is not vouched for', async () => {
  // What an old copy of a scene does: the photo it means has moved, and another one has its name.
  phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); await store.refresh()
  const old = live().home.scenes[0].desktop
  store.edit('Arrange', s => { s.home.scenes[0].desktop = old }); await store.flush()
  assert.deepEqual(phos.draft.home.scenes[0].desktop.map(l => l.photo), ['', 'a/y.jpg'])
  assert.ok(told('x.jpg was not put into your site.'))
  store.edit('Swap', s => { s.home.scenes[0].desktop[0].photo = 'a/x.jpg' }, [store.photo.peek('a/x.jpg')]); await store.flush()
  assert.deepEqual(phos.draft.home.scenes[0].desktop.map(l => l.photo), ['a/x.jpg', 'a/y.jpg'])
})

const deleteProof = () => store.act('Delete Proof', s => { s.galleries = s.galleries.filter(g => g.id !== 'g1') })

test('the Undo in a message is the last step when nothing came after it', async () => {
  const step = deleteProof()
  await store.takeBack(step)
  assert.deepEqual(names(), ['g1', 'g2'])
  assert.equal(store.redoLabel.peek(), 'Delete Proof')
})

test('it leaves alone what came after it, here and in another window', async () => {
  const step = deleteProof()
  heading('Typed since'); await store.flush()
  phos.edit(d => { d.about.bio = 'From the other window' }); await store.refresh()
  await store.takeBack(step); await store.flush()
  assert.deepEqual(names(), ['g1', 'g2'])
  assert.equal(now().home.hero.heading, 'Typed since')
  assert.equal(now().about.bio, 'From the other window')
  assert.deepEqual(phos.draft.galleries[0].photos, ['a/x.jpg', 'a/y.jpg'])
  said.length = 0
  await store.takeBack(step)
  assert.ok(told('That is undone already.'))
})

test('it brings back the photos that were meant, whatever they are called now', async () => {
  const step = deleteProof(), was = phos.who('a/x.jpg'); await store.flush()
  phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); await store.refresh()
  heading('Typed since')
  await store.takeBack(step); await store.flush()
  assert.deepEqual(phos.draft.galleries[0].photos, ['b/x.jpg', 'a/y.jpg'])
  assert.equal(phos.who('b/x.jpg'), was)
})

test('it says so when something since builds on it, and changes nothing', async () => {
  const step = store.act('Rename', s => { s.galleries[0].name = 'Wedding' })
  store.edit('Name of the gallery', s => { s.galleries[0].name = 'Wedding of Ann' })
  const before = now()
  await store.takeBack(step)
  assert.equal(now(), before)
  assert.ok(told('“Rename” was not undone.'))
})

test('one message, one step: what follows under the same name is not part of it', async () => {
  const step = store.act('Add photos', s => { s.galleries[1].photos.push('a/x.jpg') }, [store.photo.peek('a/x.jpg')])
  store.act('Add photos', s => { s.galleries[1].photos.push('a/y.jpg') }, [store.photo.peek('a/y.jpg')])
  await store.takeBack(step)
  assert.deepEqual(now().galleries[1].photos, ['a/y.jpg'])
})

test('what another window changed is said when it arrives, and seen before it is published', async () => {
  heading('Mine'); await store.flush()
  phos.edit(d => { d.about.bio = 'Not yet' }); await store.refresh()
  assert.ok(told('Another window changed your site. You see it here now.'))
  assert.equal(store.unseen(), true)
  await assert.rejects(store.publish(), /Have a look, then decide again/)
  assert.equal(phos.live.about.bio, '')
  store.saw()
  await store.publish()
  assert.equal(phos.live.about.bio, 'Not yet')
})

test('photos that move are nothing to look at first', async () => {
  heading('Mine'); await store.flush()
  phos.move('a/x.jpg', 'b'); await store.refresh()
  assert.equal(store.unseen(), false)
  assert.ok(!told('Another window'))
  assert.ok(await store.publish())
})

test('a draft from an earlier visit is looked at first too', async () => {
  phos.edit(d => { d.about.bio = 'Half a story' }); await store.load()
  assert.equal(store.unseen(), true)
})

for (const [what, act, there] of [['a discard', () => store.discard(), 'Live'], ['an earlier version', () => store.restore('7'), 'From before']]) {
  test(`what is typed after ${what} without an answer is saved into the site that comes`, async () => {
    heading('Draft'); await store.flush()
    const step = store.undoLabel.peek()
    loses(r => discards(r) || /restore$/.test(r.path))
    await assert.rejects(act(), /It may have got this/)
    bio('Twenty lines')
    assert.equal(store.unsaved(), true)
    assert.match(store.trouble(), /^Phos cannot be reached/)
    await store.flush()
    assert.deepEqual([now().home.hero.heading, now().about.bio], [there, 'Twenty lines'])
    assert.equal(phos.draft.about.bio, 'Twenty lines')
    assert.equal(store.conflict.peek(), false)
    assert.equal(store.trouble(), '')
    store.undo(); store.undo(); await store.flush()
    assert.deepEqual([phos.draft.home.hero.heading, phos.draft.about.bio], ['Draft', ''])
    assert.equal(store.undoLabel.peek(), step)
  })
}

test('as long as nobody knows whether that was done, nothing is saved over it', async () => {
  heading('Draft'); await store.flush()
  loses(discards)
  await assert.rejects(store.discard())
  const handle = server.on
  server.on = r => (r.method === 'GET' ? r.answer(0) : handle(r))
  server.asked = []
  bio('Twenty lines'); await store.flush()
  assert.deepEqual(changes(), [])
  assert.match(store.trouble(), /^Phos cannot be reached/)
  server.on = handle
  await store.flush()
  assert.equal(phos.draft.about.bio, 'Twenty lines')
})

test('words about something that is not in the other site are kept to be copied', async () => {
  store.edit('Add a gallery', s => { s.galleries.push({ id: 'g3', slug: 'new', name: 'New', photos: [], cover: '', description: '' }) }); await store.flush()
  const held = phos.hold(discards), going = store.discard()
  await held.came
  store.edit('Words of New', s => { store.one(s.galleries, 'g3').description = 'For Ann and Tom' })
  held.go(); await going
  assert.deepEqual(names(), ['g1', 'g2'])
  assert.deepEqual(store.lost.peek().map(x => x.values), [{ text: 'For Ann and Tom' }])
  assert.equal(store.unsaved(), true)
  assert.match(store.trouble(), /What you typed there is kept until you let it go/)
  store.letGo(store.lost.peek()[0].key)
  assert.equal(store.unsaved(), false)
  assert.equal(store.trouble(), '')
})

test('a state that cannot be read says nothing about anybody else', async () => {
  heading('Mine'); await store.flush()
  phos.revision = phos.edited = 500
  const handle = server.on
  server.on = r => (r.method === 'GET' ? r.answer(503, { error: 'Busy.' }) : handle(r))
  heading('Mine too'); await store.flush()
  assert.equal(store.conflict.peek(), false)
  assert.equal(store.trouble(), 'Busy.')
  assert.equal(store.unsaved(), true)
  server.on = handle
  await store.flush()
  assert.equal(phos.draft.home.hero.heading, 'Mine too')
})

test('each request that changes something has an id of its own, and keeps it when it is sent again', async () => {
  await api.patch('photos/a/x.jpg', { title: 'One' }, { print: phos.photos[0].print })
  await api.patch('photos/a/x.jpg', { title: 'Two' }, { print: phos.photos[0].print })
  await api.get('library')
  const [one, two, read] = server.asked.map(r => r.id)
  assert.ok(one && two && one !== two)
  assert.equal(read, undefined)
  await api.post('publish', undefined, { headers: { 'If-Match': String(phos.revision) }, id: 'the same' })
  phos.edit(d => { d.about.bio = 'Since then' })
  await api.post('publish', undefined, { headers: { 'If-Match': '0' }, id: 'the same' })
  assert.equal(phos.live.about.bio, '', 'the second one got the answer of the first')
})
