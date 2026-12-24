import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { server, wait } from './stub.test.mjs'
import { fresh } from './phos.test.mjs'
const { store } = await import('./store.js')
const { saver, merged, shown } = await import('./saver.js')
const { api } = await import('./api.js')

const P = 'photos/a/x.jpg', Q = 'photos/b/x.jpg'
const patches = () => server.asked.filter(r => r.method === 'PATCH')
/** What a request wants, without what the window had seen before. */
const wish = ({ body: { over, ...values } }) => values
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
  assert.deepEqual(patches().map(wish), [{ title: 'First' }, { title: 'Last', description: 'Words' }])
  assert.equal(store.unsaved(), false)
  assert.equal(saver.state(P), 'saved')
})

test('store.flush() sends what still waits for its moment', async () => {
  saver.change(P, { title: 'Just typed' })
  assert.equal(patches().length, 0)
  await store.flush()
  assert.deepEqual(patches().map(r => r.body.title), ['Just typed'])
})

test('a save without an answer is kept, says so, and goes out again as it was before anything else does', async () => {
  server.on = r => r.answer(0)
  saver.change(P, { title: 'Kept' }, { wait: 0 })
  assert.equal(await saver.flush(P), false)
  assert.equal(saver.state(P), 'failed')
  assert.match(store.trouble(), /^x\.jpg: Phos cannot be reached/)
  assert.equal(store.unsaved(), true)
  server.on = fine
  saver.change(P, { description: 'More' }, { wait: 0 })
  assert.equal(await saver.flush(P), true)
  assert.deepEqual(patches().map(wish), [{ title: 'Kept' }, { title: 'Kept' }, { description: 'More' }])
  const [first, again, next] = patches().map(r => r.id)
  assert.ok(first === again && again !== next)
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

// -- Two windows ---------------------------------------------------------------------------------------------------------------

/** Loses the answer to the next change of a photo or a category. */
const lose = phos => { const held = phos.hold(r => r.method === 'PATCH'); return held.came.then(() => held.lose()) }
const lost = () => { const all = store.lost().map(l => [l.name, l.values]); for (const { key } of store.lost()) store.letGo(key); return all }

test('a save whose answer got lost is not done again over what another window has written since', async () => {
  const phos = await load({ photos: ['a/x.jpg'] }), { who } = phos.photos[0]
  lose(phos)
  saver.change(P, { title: 'First' }, { wait: 0 })
  assert.equal(await saver.flush(), false)
  assert.equal(phos.title(who), 'First')
  phos.write('a/x.jpg', { title: 'Newer, from another window' })
  assert.equal(await saver.flush(), true)
  assert.equal(phos.title(who), 'Newer, from another window')
  assert.deepEqual(lost(), [], 'the words were saved, and somebody changed them after that')
  // The server has started again and forgotten what it answered.
  lose(phos)
  saver.change(P, { title: 'Second' }, { wait: 0 })
  await saver.flush()
  phos.write('a/x.jpg', { title: 'Newest' }); phos.restart()
  assert.equal(await saver.flush(), false)
  assert.equal(phos.title(who), 'Newest')
  assert.deepEqual(lost(), [['x.jpg', { title: 'Second' }]])
  assert.equal(saver.state(P), 'failed')
})

test('nor over what somebody has put back, and the field shows that', async () => {
  const phos = await load({ photos: ['a/x.jpg'], categories: ['a', 'b', 'c'] }), { who } = phos.photos[0]
  phos.write('a/x.jpg', { title: 'Old' }); await store.refresh()
  const title = shown(P, 'title', () => store.photo('a/x.jpg')), type = value => { title.set(value); saver.change(P, { title: value }, { wait: 0 }) }
  for (const more of ['', ', and more']) {
    lose(phos)
    type('Mine'); await saver.flush()
    assert.equal(phos.title(who), 'Mine')
    phos.write('a/x.jpg', { title: 'Old' }); phos.restart()
    if (more) type(`Mine${more}`)
    await saver.flush()
    assert.equal(phos.title(who), 'Old')
    assert.deepEqual(lost(), [['x.jpg', { title: `Mine${more}` }]])
    assert.equal(title(), 'Old')
  }
  // Whoever goes on from there means it.
  type('Mine all the same')
  assert.equal(await saver.flush(), true)
  assert.deepEqual([phos.title(who), title()], ['Mine all the same', 'Mine all the same'])
  // The same with an order that somebody has put back.
  const held = phos.hold(r => r.path === 'categories/order'), turn = slugs => saver.change('/api/categories/order', { slugs }, { wait: 0, method: 'put', was: { slugs: ['a', 'b', 'c'] } })
  held.came.then(() => held.lose())
  turn(['c', 'b', 'a']); await saver.flush()
  assert.equal(String(phos.categories.map(c => c.slug)), 'c,b,a')
  phos.categories.reverse(); phos.n++; phos.restart()
  await saver.flush()
  assert.equal(String(phos.categories.map(c => c.slug)), 'a,b,c')
  turn(['c', 'b', 'a'])
  assert.equal(await saver.flush(), true)
  assert.equal(String(phos.categories.map(c => c.slug)), 'c,b,a')
})

test('nor is what was typed after it', async () => {
  const phos = await load({ photos: ['a/x.jpg'] }), { who } = phos.photos[0]
  lose(phos)
  saver.change(P, { title: 'First' }, { wait: 0 })
  await saver.flush()
  saver.change(P, { title: 'First, and more' })
  phos.write('a/x.jpg', { title: 'Newer' })
  await saver.flush()
  assert.equal(phos.title(who), 'Newer')
  assert.deepEqual(lost(), [['x.jpg', { title: 'First, and more' }]])
  // Without another window everything arrives, whether the first request did or not.
  for (const what of ['lose', 'drop']) {
    const held = phos.hold(r => r.method === 'PATCH')
    held.came.then(() => held[what]())
    saver.change(P, { title: `${what} 1` }, { wait: 0 })
    await saver.flush()
    saver.change(P, { title: `${what} 2` })
    assert.equal(await saver.flush(), true)
    assert.equal(phos.title(who), `${what} 2`)
  }
  assert.deepEqual(lost(), [])
})

test('words are not saved over some that this window has never shown, and what else was changed is', async () => {
  const phos = await load({ photos: ['a/x.jpg'] }), { who } = phos.photos[0]
  phos.write('a/x.jpg', { title: 'From another window' })
  saver.change(P, { title: 'Mine', description: 'Also mine' }, { wait: 0 })
  assert.equal(await saver.flush(), false)
  assert.deepEqual([phos.title(who), phos.photos[0].description], ['From another window', 'Also mine'])
  assert.deepEqual(lost(), [['x.jpg', { title: 'Mine' }]])
  // It is shown now. Whoever goes on from there means it.
  assert.equal(store.photo('a/x.jpg').title, 'From another window')
  saver.change(P, { title: 'Mine all the same' }, { wait: 0 })
  assert.equal(await saver.flush(), true)
  assert.equal(phos.title(who), 'Mine all the same')
})

test('typing on while the first words are on their way is no reason to save over somebody else', async () => {
  const phos = await load({ photos: ['a/x.jpg'] })
  const held = phos.hold(r => r.method === 'PATCH')
  saver.change(P, { title: 'Title' }, { wait: 0 })
  await held.came
  saver.change(P, { title: 'Title, longer', description: 'Mine' })
  phos.write('a/x.jpg', { description: 'Theirs' })
  held.go()
  await saver.flush()
  assert.deepEqual([phos.photos[0].title, phos.photos[0].description], ['Title, longer', 'Theirs'])
  assert.deepEqual(lost(), [['x.jpg', { description: 'Mine' }]])
})

test('a cover, a name and an order that somebody else has changed since are left as they are', async () => {
  const phos = await load({ categories: ['a', 'b', 'c'] }), C = 'categories/a', cover = id => ({ cover: id, cover_print: store.photo(id).print })
  phos.write('a', { cover: 'a/y.jpg' })
  saver.change(C, { ...cover('a/x.jpg'), name: 'Animals' }, { wait: 0 })
  await saver.flush()
  assert.deepEqual([phos.categories[0].cover, phos.categories[0].name], ['a/y.jpg', 'Animals'])
  assert.deepEqual(lost(), [], 'a cover is no words that anybody could copy')
  saver.change(C, cover('a/x.jpg'), { wait: 0 })
  await saver.flush()
  assert.equal(phos.categories[0].cover, 'a/x.jpg')
  // The one that this window has seen goes along when it gets another name.
  saver.change(C, { cover: '' })
  phos.move('a/x.jpg', 'b'); phos.move('b/x.jpg', 'a'); phos.write('a', { cover: 'a/x.jpg' })
  await store.refresh(); await saver.flush()
  assert.equal(phos.categories[0].cover, '')
  const order = slugs => saver.change('/api/categories/order', { slugs }, { wait: 0, method: 'put', was: { slugs: store.library.peek().categories.map(c => c.slug) } }), now = () => phos.categories.map(c => c.slug).join('')
  phos.categories.reverse(); phos.n++
  order(['b', 'a', 'c']); await saver.flush(); await store.refresh()
  assert.equal(now(), 'cba', 'nobody here has seen that')
  order(['b', 'a', 'c']); await saver.flush()
  assert.equal(now(), 'bac')
})

test('an open field shows what another window writes, and never takes anything from under the cursor', async () => {
  const phos = await load({ photos: ['a/x.jpg'] })
  const title = shown(P, 'title', () => store.photo('a/x.jpg')), type = value => { title.set(value); saver.change(P, { title: value }, { wait: 0 }) }
  type('Dawn ')
  phos.write('a/x.jpg', { description: 'By hand' })
  await saver.flush(); await store.refresh()
  phos.photos[0].title = 'Dawn'; phos.n++; await store.refresh()
  assert.equal(title(), 'Dawn ', 'the server has taken the space away, and the owner is about to type the next word')
  phos.write('a/x.jpg', { title: 'Theirs' }); await store.refresh()
  assert.equal(title(), 'Theirs')
  type('Theirs, and mine'); await saver.flush()
  assert.equal(phos.photos[0].title, 'Theirs, and mine')
  // While something of ours waits, that stays. When it could not be saved, the field shows what is there.
  type('Mine')
  phos.write('a/x.jpg', { title: 'Theirs again' }); await store.refreshLibrary()
  assert.equal(title(), 'Mine')
  await saver.flush()
  assert.equal(title(), 'Theirs again')
  assert.deepEqual(lost(), [['x.jpg', { title: 'Mine' }]])
})

test('a point of the owner and leaving it to Phos rule each other out', () => {
  assert.deepEqual(merged({ focus_x: 1, focus_y: 2, title: 'a' }, { focus_auto: true }), { title: 'a', focus_auto: true })
  assert.deepEqual(merged({ focus_auto: true }, { focus_x: 1, focus_y: 2 }), { focus_x: 1, focus_y: 2 })
})
