// What the owner must be able to rely on: nothing unseen is published, discarded or restored, a name in this window always
// means the photo it shows, and nothing the owner did is quietly undone by an old answer.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { server, wait, changes, heard } from './stub.test.mjs'
import { fresh } from './phos.test.mjs'
const { store } = await import('./store.js')
const { api } = await import('./api.js')

let phos
const start = async options => { phos = fresh(options); if (store.conflict.peek()) await store.resolve('theirs'); await store.load(); server.asked = [] }
const heading = (words, label = 'Heading') => store.edit(label, s => { s.home.hero.heading = words })
const hero = () => store.site.peek().home.hero
const PRIVATE = 'PRIVATE, do not publish the couple names'
beforeEach(() => start())

const acts = [['publish', () => store.publish(store.shown())], ['discard', () => store.discard(store.shown())], ['restore', () => store.restore('7', store.shown())]]
for (const [what, act] of acts) {
  test(`${what} waits for a move, and does nothing when that brings another window's edit`, async () => {
    heading('Mine'); await store.flush()
    const held = phos.hold(r => /move$/.test(r.path))
    const move = store.follow(() => api.post('photos/a/x.jpg/move', { to: 'b' }))
    await held.came
    const acting = act()
    phos.edit(d => { d.home.hero.text = PRIVATE })
    held.go()
    await move
    // The move brings the edit of the other window here, while the owner's yes was still about the site before it.
    // Whoever is first: either that edit is here now and the act says so, or it is not yet and the owner is asked.
    const said = await acting.catch(error => error.message)
    if (said === null) { assert.equal(store.conflict.peek(), true); await store.resolve('theirs') } else assert.match(said, /^Nothing was (published|discarded|changed)\. The site was changed in another window/)
    assert.equal(phos.live.home.hero.text, '')
    assert.equal(phos.draft.home.hero.text, PRIVATE)
    assert.equal(hero().text, PRIVATE, 'and the owner sees it now')
    // Decided again, with that in view.
    store.saw()
    assert.ok(await act())
  })
}

test('a question that was opened before another window\'s edit arrived does not count for it', async () => {
  heading('Mine'); await store.flush()
  const asked = store.shown()
  phos.edit(d => { d.home.hero.text = PRIVATE })
  await store.refresh()
  await assert.rejects(store.publish(asked), /Nothing was published/)
  await assert.rejects(store.discard(asked), /Nothing was discarded/)
  await assert.rejects(store.restore('7', asked), /Nothing was changed/)
  assert.deepEqual(changes(), ['PUT draft'])
  assert.equal(phos.live.home.hero.text, '')
})

test('loading the other version, or one of the owner\'s earlier ones, needs a new yes too', async () => {
  heading('Mine'); await store.flush()
  let asked = store.shown()
  phos.edit(d => { d.home.hero.text = PRIVATE })
  assert.equal(await store.publish(asked), null)
  await store.resolve('theirs')
  await assert.rejects(store.publish(asked), /in another window/)
  asked = store.shown()
  await store.restore('7', asked)
  await assert.rejects(store.publish(asked), /Another version was loaded here/)
  assert.equal(phos.live.home.hero.heading, 'Live')
})

test('photos that move and what is typed here meanwhile do not need a new yes', async () => {
  heading('Mine'); await store.flush()
  const asked = store.shown()
  phos.move('a/x.jpg', 'b')
  await store.refresh()
  heading('Mine, better')
  assert.ok(await store.publish(asked))
  assert.equal(phos.live.home.hero.heading, 'Mine, better')
})

test('redo is over once the other version was loaded', async () => {
  heading('Mine'); await store.flush()
  store.undo(); await store.flush()
  assert.equal(store.canRedo.peek(), true)
  phos.edit(d => { d.home.hero.text = 'Do not lose this' })
  assert.equal(await store.publish(), null)
  await store.resolve('theirs')
  assert.equal(store.canRedo.peek(), false)
  store.redo(); await store.flush()
  assert.equal(phos.draft.home.hero.text, 'Do not lose this')
  store.undo()
  assert.equal(hero().text, '', 'undo still brings back what was here before')
})

const inHand = () => store.site.peek().moved === store.moved.peek()
const choose = id => store.edit('Photos on the first screen', s => { s.home.hero.photos = [id] }, [store.photo.peek(id)].filter(Boolean))

test('the site is never taken without the library its names belong to', async () => {
  const p = phos.photos[0].who
  phos.move('a/x.jpg', 'b')
  const other = phos.add('a/x.jpg').who
  const states = phos.hold(r => r.path === 'state')
  // A save brings the site as it is called now. Until the library is read as well, the old names stay, in both.
  heading('Unrelated'); await store.flush()
  await states.came
  assert.equal(store.photo('a/x.jpg').who, p)
  assert.ok(inHand())
  choose('a/x.jpg')
  states.go()
  await store.flush(); await store.refresh()
  assert.ok(inHand())
  assert.equal(phos.who(phos.draft.home.hero.photos[0]), p, 'the photo that was on screen')
  assert.equal(phos.who(hero().photos[0]), p)
  assert.equal(store.photo('a/x.jpg').who, other)
})

test('a name that was kept is followed, and is known to be gone', async () => {
  const [x] = phos.photos.map(p => p.who), as = store.moved.peek()
  phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); phos.remove('a/y.jpg')
  await store.refresh()
  await store.today(['a/x.jpg', '', 'a/y.jpg'], as, ids => {
    assert.ok(inHand())
    assert.deepEqual(ids.map(id => store.photo(id)?.who), [x, undefined, undefined])
  })
})

test('who keeps names is told in the same moment as the library changes', async () => {
  let id = 'a/x.jpg', at = null
  const { who } = phos.photos[0]
  const stop = store.keep({ names: () => [id], follow: names => { id = names.get(id); at = store.library.peek() } })
  phos.move('a/x.jpg', 'b')
  await store.refresh()
  assert.equal(store.photo(id).who, who)
  assert.equal(at, store.library.peek())
  phos.remove(id)
  await store.refresh()
  assert.equal(id, '')
  stop()
})

test('a window older than what Phos remembers reads everything again, and lets go of its names', async () => {
  let id = 'a/x.jpg'
  const stop = store.keep({ names: () => [id].filter(Boolean), follow: names => { id = names.get(id) ?? '' } })
  phos.move('a/x.jpg', 'b'); phos.move('a/y.jpg', 'b')
  phos.oldest = 1
  assert.equal(await store.refresh(), true)
  assert.equal(id, '')
  assert.ok(inHand())
  // What is typed in an even older document cannot be saved. The owner is asked, and nothing is sent over it.
  stop()
  phos.move('b/x.jpg', 'a'); phos.oldest = 3
  heading('Typed')
  await store.flush()
  assert.equal(store.conflict.peek(), true)
  assert.equal(store.outdated.peek(), true)
  assert.equal(hero().heading, 'Typed')
  await store.resolve('theirs')
  assert.equal(hero().heading, 'Live')
  assert.equal(store.outdated.peek(), false)
})

test('a window whose pictures are gone reads everything again, but only once for each', async () => {
  const { print } = store.photo('a/x.jpg'), states = () => server.asked.filter(r => r.path === 'state').length
  const failed = target => Promise.all(heard.error.map(fn => fn({ target }))), img = src => ({ localName: 'img', getAttribute: () => src })
  phos.swap('a/x.jpg'); phos.remove('a/y.jpg')
  // As the browser says it, for each picture and size on the page.
  await Promise.all(['/p/x/800.jpg', '/p/y/800.jpg', '/p/x/1500.jpg'].map(src => failed(img(src))))
  assert.notEqual(store.photo('a/x.jpg').print, print)
  assert.equal(store.photo('a/y.jpg'), undefined)
  assert.equal(states(), 1)
  // A picture that is missing for another reason, and what is none of Phos.
  for (const target of [img('/p/x/800.jpg'), img('data:image/jpeg;base64,/p/z/'), img(null), { localName: 'script' }, {}]) await failed(target)
  assert.equal(states(), 1)
})

test('a photo chosen right after undo is the one on screen, not the one that had its name before', async () => {
  heading('Before'); await store.flush()
  heading('After', 'Another heading'); await store.flush()
  phos.move('a/x.jpg', 'b'); const fresh = phos.add('a/x.jpg').who
  await store.refresh()
  store.undo()               // this step still means the old names
  choose('a/x.jpg')
  await store.flush(); await wait(5); await store.flush()
  assert.equal(phos.who(phos.draft.home.hero.photos[0]), fresh)
  assert.equal(phos.draft.home.hero.heading, 'Before')
})

test('an older library does not bring back what a later answer about one photo changed', async () => {
  const old = phos.library()
  store.setLibrary(await api.patch('photos/a/x.jpg', { title: 'Dawn' }))
  assert.equal(store.photo('a/x.jpg').title, 'Dawn')
  store.setLibrary(old)
  assert.equal(store.photo('a/x.jpg').title, 'Dawn')
  // Two answers about one photo that overtake each other.
  const first = await api.patch('photos/a/x.jpg', { title: 'One' }), second = await api.patch('photos/a/x.jpg', { title: 'Two' })
  store.setLibrary(second); store.setLibrary(first)
  assert.equal(store.photo('a/x.jpg').title, 'Two')
  // A new start of the server counts anew. What still comes from the one before is late.
  const late = phos.library()
  phos.restart()
  phos.photos[0].title = 'Three'
  await store.refreshLibrary()
  assert.equal(store.photo('a/x.jpg').title, 'Three')
  store.setLibrary(late)
  assert.equal(store.photo('a/x.jpg').title, 'Three')
})

test('what was saved while the window catches up with a move is not taken back by the older state', async () => {
  phos.move('a/x.jpg', 'b')
  const old = phos.state(), held = phos.hold(r => r.path === 'state')
  const reading = store.refresh(), request = await held.came
  store.setLibrary(await api.patch('photos/a/x.jpg', { title: 'Typed meanwhile' }))
  request.answer(200, old)
  await reading
  assert.equal(store.photo('b/x.jpg').title, 'Typed meanwhile')
})

test('a new order of categories stays while older libraries still come in', async () => {
  const names = () => store.library.peek().categories.map(c => c.slug).join('')
  store.arrange(['b', 'a'])
  assert.equal(names(), 'ba')
  await store.refreshLibrary()
  assert.equal(names(), 'ba')
  store.arrange(null)
  await store.refreshLibrary()
  assert.equal(names(), 'ab')
})

test('words of a category that were changed by hand are read again', async () => {
  const answer = await api.patch('photos/a/x.jpg', { title: 'Dawn' })
  phos.photos[1].title = 'By hand'
  await store.setLibrary({ ...answer, stale: true })
  assert.equal(store.photo('a/y.jpg').title, 'By hand')
})
