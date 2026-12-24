import { test } from 'node:test'
import assert from 'node:assert/strict'
import '../lib/stub.test.mjs'
import { server } from '../lib/stub.test.mjs'
import { fresh, text } from '../lib/phos.test.mjs'
const { store } = await import('../lib/store.js')
const { slugFor, missedIn, movePhotos, deletePhotos, createGallery, orderCategories } = await import('./actions.js')
const { picks } = await import('./table.js')
const { placeOf } = await import('./uses.js')

test('addresses are free, and never empty', () => {
  assert.equal(slugFor('Été à la mer', []), 'ete-a-la-mer')
  assert.equal(slugFor('写真', ['gallery']), 'gallery-2')
})
test('addresses follow the rules of the server: cut before their ends are trimmed, and kept when they are one already', () => {
  const typed = { typed: true }, valid = s => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)
  const edge = `${'a'.repeat(79)}-b`
  assert.equal(slugFor(edge, [], typed), edge)
  assert.equal(slugFor(edge, []), edge)
  const long = 'The wedding of Andrea and Nicholas in the courtyard at sunset near the mountains of Colorado surrounded by their friends and family'
  const cut = slugFor(long, [])
  assert.ok(cut.length <= 120 && valid(cut), cut)
  // Where the cut leaves a dash, it goes too, and a number still fits.
  const dash = `${'a'.repeat(119)} b`
  assert.equal(slugFor(dash, []), 'a'.repeat(119))
  assert.equal(slugFor(dash, ['a'.repeat(119)]), `${'a'.repeat(118)}-2`)
  const old = 'word-'.repeat(60) + 'end'
  assert.equal(slugFor(old, [], typed), old, 'one that visitors know already stays as it is')
  assert.ok(slugFor('x'.repeat(501), [], typed).length <= 120)
  assert.equal(slugFor('My Address--', [], typed), 'my-address')
})

test('the question before deleting names what Phos picked itself as such', () => {
  const name = p => ({ label: p.place })
  const say = (live, draft = live, one = true) => missedIn({ live, draft }, one, name).trim()
  const at = (place, auto = false) => ({ place, auto })
  assert.equal(say([]), '')
  assert.equal(say([at('hero'), at('about')]), 'Visitors see it now in hero and about, and will miss it there at once.')
  assert.equal(say([at('hero', true)]), 'Visitors see it now in hero, where nothing was chosen and Phos picked it. It picks something else there.')
  assert.equal(say([at('about')], [at('about'), at('work')]), 'Visitors see it now in about, and will miss it there at once. Your draft also shows it in work.')
  assert.equal(say([], [at('work', true)], false), 'In your draft, Phos picked them for work, and picks something else there.')
})

test('every place the server can name has words and a way to it', () => {
  const site = { home: { hero: {}, scenes: [{ id: 'scene-1', name: 'Dawn' }], work: { heading: '' }, collections: { heading: 'Sets' }, services: {}, words: {}, invite: {} }, galleries_page: {}, galleries: [{ slug: 'proof', name: 'Proof' }] }
  const words = place => { const { label, href } = placeOf({ place }, site, { categories: [{ slug: 'a', name: 'Animals' }] }); assert.match(href, /^#\//); return label }
  assert.deepEqual(['hero', 'scene:scene-1', 'work', 'collections', 'services', 'words', 'invite', 'about', 'contact', 'missing', 'galleries', 'gallery:proof', 'cover:a', 'share'].map(words),
    ['First screen', 'Scene “Dawn”', 'Selected work', 'Sets', 'Services', 'Kind words', 'Invitation', 'About', 'Contact', 'Page not found', 'Galleries', 'Gallery “Proof”', 'Cover of Animals', 'The picture shown when a link is shared'])
  assert.equal(words('gallery:gone'), 'Gallery “gone”')
})

const start = async options => { const phos = fresh(options); await store.load(); server.asked = []; return phos }
test('what was chosen before another window moved it is still the photo that moves', async () => {
  const phos = await start({ photos: ['a/x.jpg', 'a/y.jpg'], categories: ['a', 'b', 'c'] }), { who } = phos.photos[0], as = store.moved.peek(), chosen = [store.photo('a/x.jpg')]
  phos.move('a/x.jpg', 'b'); const other = phos.add('a/x.jpg').who
  await store.refresh()
  assert.equal(await movePhotos(chosen, 'c', as), true)
  assert.equal(phos.who('c/x.jpg'), who)
  assert.equal(phos.who('a/x.jpg'), other)
  assert.equal(store.photo('c/x.jpg').who, who)
})

test('a new gallery has an id that stays, whatever happens to its address', async () => {
  const phos = await start({ live: text('Live') })
  createGallery('Proof'); await store.flush()
  const [{ id, slug }] = phos.draft.galleries
  assert.equal(slug, 'proof')
  assert.match(id, /^[0-9a-f-]{32,36}$/)
})

test('a new order of categories is not taken back by an older library, and goes when it is refused', async () => {
  const phos = await start(), names = () => store.library.peek().categories.map(c => c.slug).join('')
  const held = phos.hold(r => r.path.endsWith('categories/order'))
  const old = phos.library()
  orderCategories(['b', 'a'])
  assert.equal(names(), 'ba')
  await held.came
  store.setLibrary(old)
  assert.equal(names(), 'ba')
  held.refuse(400, { error: 'No.' })
  await new Promise(done => setTimeout(done, 5))
  assert.equal(names(), 'ab')
})

test('only the picture that was on screen is moved, and the others go on', async () => {
  const phos = await start({ photos: ['a/x.jpg', 'a/y.jpg', 'a/z.jpg'] }), chosen = ['a/x.jpg', 'a/y.jpg', 'a/z.jpg'].map(id => store.photo(id))
  phos.swap('a/y.jpg')
  assert.equal(await movePhotos(chosen, 'b'), true)
  assert.deepEqual(phos.photos.map(p => p.id), ['b/x.jpg', 'a/y.jpg', 'b/z.jpg'])
  assert.equal(store.photo('a/y.jpg').print, phos.photos[1].print, 'and the owner sees what is there now')
  assert.deepEqual(server.asked.filter(r => /move$/.test(r.path)).map(r => r.print), chosen.map(p => p.print))
  assert.deepEqual(phos.bare, [])
})

test('a photo that became another picture is not deleted, and nobody is asked about it', async () => {
  const phos = await start({ photos: ['a/x.jpg'] }), photo = store.photo('a/x.jpg')
  phos.swap('a/x.jpg')
  assert.equal(await deletePhotos([photo]), false)
  assert.equal(phos.photos.length, 1)
  assert.deepEqual(server.asked.filter(r => r.path === 'delete'), [])
  assert.equal(store.photo('a/x.jpg').print, phos.photos[0].print)
})

test('what is chosen on a table is the picture it was then, follows its photo, and is let go when the file is replaced', async () => {
  const phos = await start({ photos: ['a/x.jpg', 'a/y.jpg', 'a/z.jpg'] }), { print } = store.photo('a/x.jpg')
  const chosen = picks(['a/x.jpg', 'a/y.jpg', 'a/z.jpg'], id => id === 'a/z.jpg'), stop = store.keep({ names: chosen.peek, follow: chosen.follow })
  phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); await store.refresh()
  assert.deepEqual(chosen.photos()[0], { id: 'b/x.jpg', print })
  phos.swap('a/y.jpg'); phos.swap('a/z.jpg'); await store.refresh(); chosen.check()
  assert.deepEqual(chosen(), ['b/x.jpg', 'a/z.jpg'])
  // Replaced by this window itself: the owner knows.
  const now = phos.swap('b/x.jpg').print
  store.inherit('b/x.jpg', print, now); await store.refresh(); chosen.check()
  assert.deepEqual(chosen.photos()[0], { id: 'b/x.jpg', print: now })
  stop()
})
