// What the owner does is about the picture that was on screen, what is published is what they decided on, and an answer that
// never came is not taken for a no.
import { test, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { server, wait, changes, said } from './stub.test.mjs'
import { fresh, text } from './phos.test.mjs'
const { store } = await import('./store.js')
const { saver } = await import('./saver.js')
const { api } = await import('./api.js')

let phos
const start = async options => {
  if (store.conflict.peek()) await store.resolve('theirs')
  phos = fresh(options)
  await store.load()
  server.asked = []
}
const heading = (words, label = 'Heading') => store.edit(label, s => { s.home.hero.heading = words })
const hero = () => store.site.peek().home.hero
const choose = (id, photos = [store.photo.peek(id)].filter(Boolean)) => store.edit('First screen', s => { s.home.hero.photos = [id] }, photos)
const drafts = () => server.asked.filter(r => r.method === 'PUT' && r.path === 'draft')
/** Lets everything happen that does not wait for a clock. */
const settled = async () => { for (let i = 0; i < 30; i++) await new Promise(done => setImmediate(done)) }
const scene = photo => ({ id: 's1', name: 'Scene', mobile: [], desktop: [{ id: 'l1', photo, x: 1, y: 2, w: 3, h: 4, z: 5 }] })
beforeEach(() => start())

// The first one here, because its clock must not find a real one that another test has started.
test('what could not be read is read again until that works, also when other answers come in meanwhile', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const answer = await api.patch('photos/a/x.jpg', { title: 'Dawn' }, { print: phos.photos[0].print }), handle = server.on
    phos.photos[1].title = 'By hand'; phos.n++
    let broken = 3
    server.on = r => (r.method === 'GET' && broken-- > 0 ? r.answer(0) : handle(r))
    await store.setLibrary({ ...answer, stale: true })
    for (let i = 0; i < 2; i++) {
      mock.timers.tick(3000)
      store.setLibrary(await api.patch('photos/a/x.jpg', { title: `Dawn ${i}` }, { print: phos.photos[0].print }))
      mock.timers.tick(1000); await settled()
      assert.equal(store.photo('a/y.jpg').title, '')
    }
    mock.timers.tick(4000); await settled()
    assert.equal(store.photo('a/y.jpg').title, 'By hand')
    server.asked = []
    mock.timers.tick(60000); await settled()
    assert.deepEqual(server.asked, [], 'and then it rests')
  } finally { mock.timers.reset() }
})

test('a photo that is another picture by the time it is saved does not get into the site, and nothing is published for it', async () => {
  const seen = store.photo('a/x.jpg')
  phos.swap('a/x.jpg')
  heading('Mine'); choose('a/x.jpg', [seen])
  await assert.rejects(store.publish(), /Nothing was published\. A photo you chose was replaced or deleted/)
  assert.equal(drafts().at(-1).body.chosen['a/x.jpg'], seen.print)
  assert.deepEqual(phos.draft.home.hero.photos, [])
  assert.equal(phos.live.home.hero.heading, 'Live')
  await store.flush(); await wait(5)
  assert.deepEqual(hero(), { ...hero(), heading: 'Mine', photos: [] }, 'everything else is kept')
  assert.equal(store.photo('a/x.jpg').print, phos.photos[0].print, 'and the owner sees the picture that is there now')
  // Chosen again, with that in view.
  choose('a/x.jpg', [store.photo('a/x.jpg')])
  assert.ok(await store.publish())
  assert.deepEqual(phos.live.home.hero.photos, ['a/x.jpg'])
})

test('a choice stays the picture it was, however long it waits and whatever this window shows by then', async () => {
  const held = phos.hold(r => r.path === 'draft')
  choose('a/x.jpg')
  held.came.then(() => held.drop())
  await store.flush()
  phos.swap('a/x.jpg')
  await store.refreshLibrary()
  heading('Typed after'); await store.flush()
  assert.deepEqual(phos.draft.home.hero.photos, [])
  assert.equal(phos.draft.home.hero.heading, 'Typed after')
})

test('undo does not bring a picture back that the owner has never seen', async () => {
  choose('a/x.jpg'); await store.flush()
  store.edit('Take it out', s => { s.home.hero.photos = [] }); await store.flush()
  phos.swap('a/x.jpg')
  await store.refresh()
  heading('Words'); await store.flush()
  store.undo(); store.undo(); await store.flush()
  assert.deepEqual(phos.draft.home.hero.photos, [])
  assert.deepEqual(hero().photos, [])
})

test('places that show the photo already go on showing it, and a scene keeps the frame of one that is left out', async () => {
  await start({ live: text('Live', { home: { scenes: [scene('a/x.jpg')] } }) })
  const seen = store.photo('a/x.jpg'), y = store.photo('a/y.jpg')
  phos.swap('a/x.jpg'); phos.swap('a/y.jpg')
  store.edit('Both', s => { s.home.scenes[0].desktop.push({ id: 'l2', photo: 'a/y.jpg', x: 9 }); s.home.hero.photos = ['a/x.jpg'] }, [seen, y])
  await store.flush(); await wait(5)
  for (const site of [phos.draft, store.site.peek()]) {
    assert.deepEqual(site.home.scenes[0].desktop.map(l => [l.photo, l.x]), [['a/x.jpg', 1], ['', 9]])
    assert.deepEqual(site.home.hero.photos, [])
  }
})

test('a photo that one quote or one frame shows is not chosen for the one beside it', async () => {
  const quote = (id, photo = '') => ({ id, quote: id, author: '', role: '', photo })
  const show = s => [...s.home.words.items, ...s.home.scenes[0].desktop, ...s.home.scenes[0].mobile].map(at => `${at.id} ${at.photo}`).join(', ')
  const before = 'q1 a/x.jpg, q2 , l1 a/x.jpg'
  for (const [put, after] of [
    [s => { s.home.words.items[1].photo = 'a/x.jpg' }, before],
    [s => { s.home.scenes[0].desktop.push({ id: 'l2', photo: 'a/x.jpg' }) }, `${before}, l2 `],
    [s => { s.home.scenes[0].mobile.push({ id: 'l1', photo: 'a/x.jpg' }) }, `${before}, l1 `],
  ]) {
    await start({ live: text('Live', { home: { scenes: [scene('a/x.jpg')], words: { items: [quote('q1', 'a/x.jpg'), quote('q2')] } } }) })
    const seen = store.photo('a/x.jpg')
    phos.swap('a/x.jpg')
    store.edit('Put it there', put, [seen]); await store.flush(); await wait(5)
    assert.deepEqual([show(phos.draft), show(store.site.peek())], [after, after])
    // Now that the owner has seen it, it goes there.
    store.edit('Again', s => { for (const at of [...s.home.words.items, ...s.home.scenes[0].desktop, ...s.home.scenes[0].mobile]) at.photo = 'a/x.jpg' }, [store.photo('a/x.jpg')])
    await store.flush()
    assert.ok(!/ (,|$)/.test(show(phos.draft)))
  }
})

test('a photo that finishes developing in between is still the one that was chosen', async () => {
  phos.add('a/raw.jpg', true); await store.refresh()
  choose('a/raw.jpg')
  phos.develop('a/raw.jpg')
  await store.flush()
  assert.deepEqual(phos.draft.home.hero.photos, ['a/raw.jpg'])
})

test('what was chosen and typed goes on with the file this window has put in its place, and only with that one', async () => {
  const seen = store.photo('a/x.jpg'), P = 'photos/a/x.jpg'
  store.edit('Take it', s => { s.about.photo = 'a/x.jpg' }, [seen]); await store.flush()
  store.edit('Take it out', s => { s.about.photo = '' }); await store.flush()
  const answer = await api.upload_(P, seen.print)
  store.inherit('a/x.jpg', seen.print, answer.photo.print); await store.setLibrary(answer)
  choose('a/x.jpg', [seen])
  saver.change(P, { title: 'Dawn' }, { wait: 0 })
  await store.flush()
  assert.deepEqual(phos.draft.home.hero.photos, ['a/x.jpg'])
  assert.equal(phos.photos[0].title, 'Dawn')
  store.undo(); store.undo(); await store.flush()
  assert.equal(phos.draft.about.photo, 'a/x.jpg')
  // Another window puts a third one there. Nobody here has seen that.
  phos.swap('a/x.jpg')
  store.undo(); await store.flush()
  store.edit('Again', s => { s.about.photo = 'a/x.jpg' }, [seen]); await store.flush()
  assert.equal(phos.draft.about.photo, '')
})
// A replacement as the server sees it. How the admin sends one is tested with the uploads.
api.upload_ = (path, print) => api.put(`${path}?replace=1`, undefined, { print })

test('words for a picture that another file has replaced are kept, and those typed for the new one are saved', async () => {
  const P = 'photos/a/x.jpg'
  phos.swap('a/x.jpg')
  saver.change(P, { title: 'About the first' }, { wait: 0 })
  await saver.flush(); await wait(5)
  assert.equal(phos.photos[0].title, '')
  assert.deepEqual(store.lost().map(l => [l.name, l.values, l.why]), [['x.jpg', { title: 'About the first' }, 'Another file has taken the place of that photo.']])
  assert.equal(store.photo('a/x.jpg').print, phos.photos[0].print, 'the library was read again')
  // Still waiting here when this window hears of the other file.
  saver.change(P, { title: 'About the second' })
  phos.swap('a/x.jpg'); await store.refresh()
  assert.equal(saver.view(P, store.photo('a/x.jpg')).title, '')
  saver.change(P, { title: 'About the third' }, { wait: 0 })
  assert.equal(await saver.flush(P), true)
  assert.equal(phos.photos[0].title, 'About the third')
  assert.deepEqual(store.lost().map(l => l.values.title), ['About the first', 'About the second'])
  for (const { key } of store.lost()) store.letGo(key)
  assert.deepEqual(phos.bare, [])
})

test('a cover that is another picture by now is not taken, and the words beside it are saved', async () => {
  const { id, print } = store.photo('a/x.jpg')
  phos.swap('a/x.jpg')
  saver.change('categories/a', { name: 'Animals' })
  saver.change('categories/a', { cover: id, cover_print: print }, { wait: 0 })
  await saver.flush()
  assert.deepEqual(phos.categories[0], { slug: 'a', name: 'Animals', description: '', cover: '' })
  assert.equal(server.asked.find(r => r.method === 'PATCH').body.cover_print, undefined)
  assert.deepEqual(store.lost(), [])
})

test('a new order of categories is meant as of the moment it was chosen', async () => {
  const as = store.moved.peek()
  phos.move('a/x.jpg', 'b'); await store.refresh()
  saver.change('/api/categories/order', { slugs: ['b', 'a'] }, { wait: 0, method: 'put', moved: as })
  await saver.flush()
  assert.equal(server.asked.find(r => r.path.endsWith('order')).moved, String(as))
})

// -- What is published ------------------------------------------------------------------------------------------------------

test('what is typed, undone or added after the decision waits for the next draft, and is not lost', async () => {
  heading('Decided', 'One')
  const what = store.decide()
  heading('Typed after', 'Two')
  await store.publish(store.shown(), what)
  assert.equal(phos.live.home.hero.heading, 'Decided')
  await store.flush()
  assert.equal(phos.draft.home.hero.heading, 'Typed after')
  assert.equal(hero().heading, 'Typed after')
  assert.deepEqual(store.changes.peek(), ['Two'])
  assert.equal(store.hasDraft.peek(), true)
})

test('also when it was saved before the decision got its turn, and when it is typed while the server publishes', async () => {
  heading('Decided', 'One'); await store.flush()
  const what = store.decide(), saving = phos.hold(r => r.path === 'draft')
  heading('Saved first', 'Two')
  const flushed = store.flush()
  await saving.came
  const held = phos.hold(r => r.path === 'publish'), done = store.publish(store.shown(), what)
  saving.go(); await held.came
  heading('While it publishes', 'Three')
  held.go(); await done; await flushed; await store.flush()
  assert.equal(phos.live.home.hero.heading, 'Decided')
  assert.equal(phos.draft.home.hero.heading, 'While it publishes')
})

test('a photo that the owner publishes without stays in the draft', async () => {
  choose('a/x.jpg'); heading('Mine')
  await store.publish(store.shown(), store.decide({ without: ['a/x.jpg'] }))
  await store.flush()
  assert.deepEqual([phos.live.home.hero.photos, phos.live.home.hero.heading], [[], 'Mine'])
  assert.deepEqual(phos.draft.home.hero.photos, ['a/x.jpg'])
})

test('a photo that the decision waits for goes into it, and nothing else does', async () => {
  const put = id => s => { s.home.hero.photos.push(id) }
  heading('Decided')
  const what = store.decide({ waits: ['job:1'] })
  heading('Typed while it waits', 'Two')
  store.edit('Arrived', put('a/y.jpg'), [store.photo('a/y.jpg')], ['job:2'])
  store.edit('Arrived', put('a/x.jpg'), [store.photo('a/x.jpg')], ['job:1'])
  await store.publish(store.shown(), what); await store.flush()
  assert.deepEqual([phos.live.home.hero.heading, phos.live.home.hero.photos], ['Decided', ['a/x.jpg']])
  assert.deepEqual([phos.draft.home.hero.heading, phos.draft.home.hero.photos], ['Typed while it waits', ['a/y.jpg', 'a/x.jpg']])
})

test('a decision that is older than a move of its photos does not mix names of two times', async () => {
  choose('a/x.jpg')
  const what = store.decide({ waits: ['job:1'] })
  await store.flush()
  phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); await store.refresh()
  store.edit('Arrived', s => { s.home.hero.photos.push('a/x.jpg') }, [store.photo('a/x.jpg')], ['job:1'])
  await assert.rejects(store.publish(store.shown(), what), /Nothing was published\. Photos were moved/)
  assert.deepEqual(phos.live.home.hero.photos, [])
})

// -- No answer ----------------------------------------------------------------------------------------------------------------

for (const [what, before] of [['', () => {}], [', also after photos moved', () => phos.move('b/z.jpg', 'a')], [', also after a restart of the server', () => { phos.restart(); phos.revision += 50; phos.edited += 50 }]]) {
  test(`a draft that arrived without an answer is not from another window${what}`, async () => {
    const held = phos.hold(r => r.path === 'draft')
    store.edit('Mine', s => { s.home.hero.heading = 'Mine'; s.home.hero.photos = ['a/x.jpg', 'b/z.jpg'] })
    held.came.then(() => held.lose())
    await store.flush()
    assert.equal(store.save.peek(), 'failed')
    before()
    heading('Mine, longer', 'Two'); await store.flush()
    assert.equal(store.conflict.peek(), false)
    assert.equal(phos.draft.home.hero.heading, 'Mine, longer')
    // What another window did after that is still not saved over.
    phos.edit(d => { d.home.hero.text = 'Theirs' })
    heading('Mine again'); await store.flush()
    assert.equal(store.conflict.peek(), true)
    assert.equal(phos.draft.home.hero.text, 'Theirs')
  })
}

test('nor is one from which the server has left out a photo', async () => {
  const seen = store.photo('a/x.jpg'), held = phos.hold(r => r.path === 'draft')
  phos.swap('a/x.jpg')
  heading('Mine'); choose('a/x.jpg', [seen])
  held.came.then(() => held.lose())
  await store.flush()
  heading('More', 'Two'); await store.flush(); await wait(5)
  assert.equal(store.conflict.peek(), false)
  assert.deepEqual([phos.draft.home.hero.heading, phos.draft.home.hero.photos, hero().photos], ['More', [], []])
})

test('publishing without an answer says that nobody knows, and then finds out', async () => {
  heading('Mine')
  const held = phos.hold(r => r.path === 'publish')
  held.came.then(() => held.lose())
  await assert.rejects(store.publish(), /It may have got this all the same/)
  assert.equal(phos.live.home.hero.heading, 'Mine')
  await store.refresh()
  assert.equal(store.hasDraft.peek(), false)
  assert.equal(store.live.peek().home.hero.heading, 'Mine')
  assert.deepEqual(store.changes.peek(), [])
  assert.equal(store.decide().news, false)
})

test('going back to what visitors see without an answer is not blamed on another window, and undo has everything', async () => {
  heading('Saved'); await store.flush()
  heading('Typed just before', 'Two')
  const held = phos.hold(r => r.path === 'draft' && r.method === 'DELETE')
  held.came.then(() => held.lose())
  await assert.rejects(store.discard(), /It may have got this/)
  await store.refresh(); await store.flush()
  assert.equal(store.conflict.peek(), false)
  assert.equal(hero().heading, 'Live')
  assert.equal(store.undoLabel.peek(), 'Discard changes')
  store.undo(); await store.flush()
  assert.equal(phos.draft.home.hero.heading, 'Typed just before')
})

test('a version that was not restored after all is not taken for the changes of another window', async () => {
  heading('Mine'); await store.flush()
  const held = phos.hold(r => /restore$/.test(r.path))
  held.came.then(() => held.drop())
  await assert.rejects(store.restore('7'), /It may have got this/)
  phos.edit(d => { d.home.hero.heading = 'From another window' })
  await store.refresh()
  assert.equal(hero().heading, 'From another window')
  assert.equal(store.unseen.peek(), true, 'nobody publishes that without having seen it')
  assert.equal(store.undoLabel.peek(), 'Changes from another window')
  assert.deepEqual([store.changes.peek()[0], store.changes.peek().includes('Restored version')], ['Changes from another window', false])
  store.undo(); await store.flush()
  assert.equal(phos.draft.home.hero.heading, 'Mine')
})

test('one that was restored without an answer says so, and is an entry in the list of changes', async () => {
  heading('Mine'); await store.flush(); store.saw()
  const held = phos.hold(r => /restore$/.test(r.path))
  held.came.then(() => held.lose())
  await assert.rejects(store.restore('7'), /It may have got this/)
  phos.move('a/y.jpg', 'b')
  await store.refresh()
  assert.deepEqual([hero().heading, store.unseen.peek(), store.undoLabel.peek(), store.changes.peek()[0]], ['From before', false, 'Restore a version', 'Restored version'])
  assert.ok(said.includes('“Restore a version” was done after all.'))
})

test('one that is restored long after this window has given up on it is not taken in silence', async () => {
  heading('Mine'); await store.flush()
  const held = phos.hold(r => /restore$/.test(r.path)), asked = assert.rejects(store.restore('7'))
  const request = await held.came
  const { answer } = request
  answer(0); await asked
  await store.refresh()
  assert.equal(hero().heading, 'Mine', 'nothing has happened so far')
  request.answer = () => {}
  held.go()
  await store.refresh()
  assert.deepEqual([hero().heading, store.undoLabel.peek()], ['From before', 'Restore a version'])
})

test('when the server has started again meanwhile, nobody can say what it was, and this says so', async () => {
  for (const what of ['restored', 'another window']) {
    await start()
    heading('Mine'); await store.flush(); store.saw(); said.length = 0
    const held = phos.hold(r => /restore$/.test(r.path))
    held.came.then(() => (what === 'restored' ? held.lose() : held.drop()))
    await assert.rejects(store.restore('7'))
    heading('Typed since', 'Words')
    if (what !== 'restored') phos.edit(d => { d.home.hero.text = 'Theirs' })
    phos.restart(); phos.revision += 50; phos.edited += 50
    await store.refresh()
    assert.equal(store.unseen.peek(), true)
    assert.match(said.join(' '), /Either that was done, or another window changed your site/)
    assert.deepEqual([hero().heading, hero().text], ['Typed since', what === 'restored' ? '' : 'Theirs'], 'and nothing is lost')
    store.undo(); store.undo(); await store.flush()
    assert.equal(phos.draft.home.hero.heading, 'Mine')
  }
})

test('a save that arrives long after this window has given up on it is not from another window', async () => {
  const held = phos.hold(r => r.path === 'draft')
  heading('Mine')
  const request = await held.came
  request.answer(0); await store.refresh()
  request.answer = () => {}
  held.go()
  phos.move('a/x.jpg', 'b')
  heading('Mine, longer', 'Two'); await store.flush()
  assert.deepEqual([store.conflict.peek(), phos.draft.home.hero.heading], [false, 'Mine, longer'])
})

test('when that did not arrive, everything is as it was and is saved', async () => {
  heading('Saved'); await store.flush()
  heading('Typed just before', 'Two')
  const held = phos.hold(r => r.path === 'draft' && r.method === 'DELETE')
  held.came.then(() => held.drop())
  await assert.rejects(store.discard())
  await store.refresh(); await store.flush()
  assert.equal(hero().heading, 'Typed just before')
  assert.equal(phos.draft.home.hero.heading, 'Typed just before')
})
