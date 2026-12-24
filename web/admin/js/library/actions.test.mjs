import { test } from 'node:test'
import assert from 'node:assert/strict'
import '../lib/stub.test.mjs'
import { server } from '../lib/stub.test.mjs'
import { fresh, text } from '../lib/phos.test.mjs'
const { store } = await import('../lib/store.js')
const { slugFor, missedIn, movePhotos, createGallery, orderCategories } = await import('./actions.js')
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
  const phos = await start({ photos: ['a/x.jpg', 'a/y.jpg'], categories: ['a', 'b', 'c'] }), { who } = phos.photos[0], as = store.moved.peek()
  phos.move('a/x.jpg', 'b'); const other = phos.add('a/x.jpg').who
  await store.refresh()
  assert.equal(await movePhotos(['a/x.jpg'], 'c', as), true)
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
