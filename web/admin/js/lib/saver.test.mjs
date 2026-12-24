import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { server, wait } from './stub.test.mjs'
import { fresh } from './phos.test.mjs'
const { store } = await import('./store.js')
const { saver, merged } = await import('./saver.js')
const { api } = await import('./api.js')

const P = 'photos/a/x.jpg', Q = 'photos/b/x.jpg'
const patches = () => server.asked.filter(r => r.method === 'PATCH')
const library = title => ({ library: { categories: [{ slug: 'a', name: 'A', photos: [{ id: 'a/x.jpg', file: 'x.jpg', title, key: 'k', problem: '' }] }] } })
const fine = r => r.answer(200, { photo: { id: 'a/x.jpg', category: 'a', file: 'x.jpg', title: r.body.title, key: 'k', problem: '' }, at: 0, moved: 0 })
let n = 0
beforeEach(() => { server.asked = []; server.on = r => (r.method === 'PATCH' ? fine(r) : r.answer(200, library(''))) })

test('one request at a time, and what was typed last wins', async () => {
  server.on = null
  saver.change(P, { title: 'First' }, { wait: 0 })
  await wait(5)
  saver.change(P, { title: 'Second' }, { wait: 0 })
  saver.change(P, { title: 'Last', description: 'Words' }, { wait: 0 })
  await wait(5)
  assert.equal(patches().length, 1, 'the second waits for the first')
  assert.equal(store.unsaved(), true)
  assert.equal(saver.view(P, { title: '' }).title, 'Last')
  server.on = fine
  fine(patches()[0])
  assert.equal(await saver.flush(P), true)
  assert.deepEqual(patches().map(r => r.body), [{ title: 'First' }, { title: 'Last', description: 'Words' }])
  assert.equal(store.unsaved(), false)
  assert.equal(saver.state(P), 'saved')
})

test('store.flush() sends what still waits for its moment', async () => {
  saver.change(P, { title: 'Just typed' })
  assert.equal(patches().length, 0)
  await store.flush()
  assert.deepEqual(patches().map(r => r.body.title), ['Just typed'])
})

test('a failed save is kept, says so, and goes along with the next one', async () => {
  server.on = r => r.answer(0)
  saver.change(P, { title: 'Kept' }, { wait: 0 })
  assert.equal(await saver.flush(P), false)
  assert.equal(saver.state(P), 'failed')
  assert.match(store.trouble(), /^x\.jpg: Phos cannot be reached/)
  assert.equal(store.unsaved(), true)
  server.on = fine
  saver.change(P, { description: 'More' }, { wait: 0 })
  assert.equal(await saver.flush(P), true)
  assert.deepEqual(patches().at(-1).body, { title: 'Kept', description: 'More' })
  assert.equal(store.trouble(), '')
})

test('what is too long stays until it is shorter; words for a photo that is gone stay until they are let go', async () => {
  server.on = r => r.answer(422, { error: 'The title is too long.' })
  saver.change(P, { title: 'x'.repeat(501) }, { wait: 0 })
  await saver.flush(P)
  assert.equal(store.unsaved(), true)
  server.on = r => (r.method === 'PATCH' ? r.answer(404, { error: 'That photo no longer exists.' }) : r.answer(200, library('')))
  saver.change(P, { title: 'short' }, { wait: 0 })
  assert.equal(await saver.flush(P), false)
  assert.deepEqual(store.lost().map(l => [l.name, l.why, l.values]), [['x.jpg', 'That photo no longer exists.', { title: 'short' }]])
  assert.equal(store.unsaved(), true)
  assert.match(store.trouble(), /^x\.jpg: That photo no longer exists\./)
  await assert.rejects(store.publish(), /That photo no longer exists/)
  store.letGo(store.lost()[0].key)
  assert.equal(store.unsaved(), false)
  assert.equal(store.trouble(), '')
})

const load = async options => { const phos = fresh(options); await store.load(); server.asked = []; return phos }
const sent = () => server.asked.filter(r => r.method !== 'GET' && r.path !== 'uses').map(r => `${r.method} ${r.path} ${r.body?.title ?? ''}`.trim())

test('moving waits for the words, and words typed meanwhile follow the photo', async () => {
  const phos = await load({ photos: ['a/x.jpg'] }), { who } = phos.photos[0]
  saver.change(P, { title: 'Before' })
  await saver.hold([P], () => store.follow(async () => {
    const held = phos.hold(r => /move$/.test(r.path)), moving = api.post(`${P}/move`, { to: 'b' })
    await held.came
    saver.change(P, { title: 'During' }, { wait: 0 })
    await wait(20)
    held.go()
    await moving
  }))
  assert.equal(await saver.flush(), true)
  assert.deepEqual(sent(), [`PATCH ${P} Before`, `POST ${P}/move`, `PATCH ${Q} During`])
  assert.equal(phos.title(who), 'During')
})

test('words never land on another photo that has got the name, whatever the window has heard of', async () => {
  const phos = await load({ photos: ['a/x.jpg'] }), { who } = phos.photos[0]
  const held = phos.hold(r => r.method === 'PATCH')
  saver.change(P, { title: 'Private title for original' }, { wait: 0 })
  const patch = await held.came
  phos.move('a/x.jpg', 'b'); const other = phos.add('a/x.jpg').who
  held.go()
  await saver.flush()
  assert.equal(patch.moved, '0', 'the name is meant as of the library on screen')
  assert.equal(phos.title(who), 'Private title for original')
  assert.equal(phos.title(other), '')
  // Typed before the window reads about the move, sent after it.
  saver.change(P, { title: 'More' })
  await store.refresh()
  assert.equal(saver.view(Q, store.photo('b/x.jpg')).title, 'More')
  assert.equal(await saver.flush(), true)
  assert.equal(phos.title(who), 'More')
  assert.equal(phos.title(other), '')
})

test('a line that is saved ends when its photo leaves the name', async () => {
  const phos = await load({ photos: ['a/x.jpg'] }), { who } = phos.photos[0]
  saver.change(P, { title: 'Anna by the window' }); await saver.flush()
  assert.equal(saver.state(P), 'saved')
  phos.move('a/x.jpg', 'b'); const other = phos.add('a/x.jpg').who
  await store.refresh()
  assert.equal(saver.state(P), '', 'nothing was said about the one that has the name now')
  assert.equal(saver.view(P, store.photo('a/x.jpg')).title, '')
  saver.change(P, { title: 'Tom at the lake' })
  assert.equal(await saver.flush(), true)
  assert.deepEqual([phos.title(who), phos.title(other)], ['Anna by the window', 'Tom at the lake'])
  assert.deepEqual(store.lost.peek(), [])
})

test('words for a photo that another window deleted are kept, also while they are on their way', async () => {
  const phos = await load({ photos: ['a/x.jpg', 'a/y.jpg'] })
  const held = phos.hold(r => r.method === 'PATCH')
  saver.change(P, { title: 'On its way' }, { wait: 0 })
  await held.came
  saver.change(P, { description: 'Typed after' })
  saver.change('photos/a/y.jpg', { title: 'Waiting' })
  phos.remove('a/x.jpg'); phos.remove('a/y.jpg')
  await store.refresh()
  assert.equal(store.unsaved(), true)
  held.go()
  await saver.flush(); await wait(5)
  assert.deepEqual(store.lost().map(l => [l.name, l.values]).sort(), [['x.jpg', { title: 'On its way', description: 'Typed after' }], ['y.jpg', { title: 'Waiting' }]])
  assert.equal(store.unsaved(), true)
  for (const { key } of store.lost()) store.letGo(key)
  assert.equal(store.unsaved(), false)
})

test('words typed while a photo is being deleted are kept when it is gone, and saved when it is still there', async () => {
  const phos = await load({ photos: ['a/x.jpg', 'a/y.jpg'] }), R = 'photos/a/y.jpg'
  // The deletion goes only part of the way.
  await saver.hold([P, R], () => store.follow(async () => {
    saver.change(P, { title: 'About the one that went' }, { wait: 0 })
    saver.change(R, { title: 'About the one that stayed' }, { wait: 0 })
    phos.remove('a/x.jpg')
  }))
  assert.equal(await saver.flush(), true)
  assert.deepEqual(sent(), [`PATCH ${R} About the one that stayed`])
  assert.deepEqual(store.lost().map(l => [l.name, l.values]), [['x.jpg', { title: 'About the one that went' }]])
  assert.equal(store.unsaved(), true)
  store.letGo(store.lost()[0].key)
})

test('a point of the owner and leaving it to Phos rule each other out', () => {
  assert.deepEqual(merged({ focus_x: 1, focus_y: 2, title: 'a' }, { focus_auto: true }), { title: 'a', focus_auto: true })
  assert.deepEqual(merged({ focus_auto: true }, { focus_x: 1, focus_y: 2 }), { focus_x: 1, focus_y: 2 })
})
