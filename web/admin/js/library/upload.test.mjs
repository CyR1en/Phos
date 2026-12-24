// Files on their way into a gallery: the right gallery, the right photo, the order they were chosen in, and nothing published
// behind the owner's back.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { server, wait } from '../lib/stub.test.mjs'
import { fresh, text } from '../lib/phos.test.mjs'

// Uploads go through XMLHttpRequest, because that one tells how far they are.
globalThis.XMLHttpRequest = class {
  constructor() { this.upload = {}; this.headers = {} }
  open(method, url) { this.method = method; this.url = url }
  setRequestHeader(name, value) { this.headers[name] = value }
  getResponseHeader() { return 'application/json' }
  send() { fetch(this.url, { method: this.method, headers: this.headers }).then(async r => { this.status = r.status; this.responseText = await r.text(); this.onload() }, () => this.onerror()) }
}
const { store } = await import('../lib/store.js')
const { jobs, addFiles, retry, dismiss, replacePhoto, replacing } = await import('./upload.js')

const file = name => ({ name, type: 'image/jpeg', size: 9, slice: () => ({ arrayBuffer: async () => { throw new Error('no') } }) })
const files = (...names) => names.map(name => ({ file: file(name) }))
const gallery = (id, slug, photos = []) => ({ id, slug, name: slug, description: '', cover: '', unlisted: false, photos })
const proof = () => store.site.peek().galleries.find(g => g.id === 'g1')
const quiet = async () => { for (let i = 0; i < 40 && (jobs.peek().some(j => !['done', 'failed'].includes(j.phase)) || store.coming().some(j => j.phase !== 'failed')); i++) await wait(2); await store.flush() }

let phos
beforeEach(async () => {
  dismiss()
  phos = fresh({ photos: ['a/p06.jpg', 'a/one.jpg'], live: text('Live', { galleries: [gallery('g1', 'proof', ['a/one.jpg']), gallery('g2', 'family', ['a/p06.jpg'])] }) })
  await store.load()
  server.asked = []
})

test('a new file with the name of a photo that was moved goes into the gallery, not the photo that had the name', async () => {
  const before = phos.who('a/p06.jpg')
  phos.move('a/p06.jpg', 'b')
  addFiles(files('p06.jpg'), 'a', { gallery: 'g1' })
  await quiet()
  const added = phos.who('a/p06.jpg')
  assert.notEqual(added, before)
  assert.deepEqual(phos.draft.galleries[0].photos.map(phos.who), [phos.who('a/one.jpg'), added])
  assert.deepEqual(phos.draft.galleries[1].photos.map(phos.who), [before])
  assert.equal(server.asked.find(r => r.path === 'photos/a/p06.jpg').moved, '0')
})

test('photos follow their gallery to a new address, and never go into another one that got the old address', async () => {
  const held = phos.hold(r => r.path === 'photos/a/new.jpg')
  addFiles(files('new.jpg'), 'a', { gallery: 'g1' })
  await held.came
  store.edit('Addresses', s => { s.galleries[0].slug = 'proof-2026'; s.galleries[1].slug = 'proof' })
  held.go()
  await quiet()
  assert.deepEqual(proof().photos, ['a/one.jpg', 'a/new.jpg'])
  assert.deepEqual(store.site.peek().galleries[1].photos, ['a/p06.jpg'])
})

test('a gallery that was deleted meanwhile gets nothing, and neither does the new one at its address', async () => {
  const held = phos.hold(r => r.path === 'photos/a/new.jpg')
  addFiles(files('new.jpg'), 'a', { gallery: 'g1' })
  await held.came
  store.edit('Another gallery', s => { s.galleries = [gallery('g3', 'proof'), s.galleries[1]] })
  held.go()
  await quiet()
  assert.deepEqual(store.site.peek().galleries.map(g => g.photos), [[], ['a/p06.jpg']])
  assert.ok(store.photo('a/new.jpg'), 'it is in its category')
  assert.deepEqual(store.coming(), [])
})

test('the order in a gallery is the order the files were chosen in, across drops and whoever comes last', async () => {
  const first = phos.hold(r => r.path === 'photos/a/first.jpg')
  addFiles(files('first.jpg', 'second.jpg'), 'a', { gallery: 'g1' })
  await first.came; await wait(10)
  addFiles(files('third.jpg'), 'a', { gallery: 'g1' })
  await wait(10)
  assert.deepEqual(proof().photos, ['a/one.jpg', 'a/second.jpg', 'a/third.jpg'])
  first.go()
  await quiet()
  assert.deepEqual(proof().photos, ['a/one.jpg', 'a/first.jpg', 'a/second.jpg', 'a/third.jpg'])
  assert.deepEqual(phos.draft.galleries[0].photos, proof().photos)
})

test('one that failed and is tried again later still gets its place, also when the others were moved meanwhile', async () => {
  const first = phos.hold(r => r.path === 'photos/a/first.jpg')
  addFiles(files('first.jpg', 'second.jpg'), 'a', { gallery: 'g1' })
  await first.came
  first.refuse(503, { error: 'Not now.' })
  await wait(10)
  phos.move('a/second.jpg', 'b')
  await store.refresh()
  addFiles(files('third.jpg'), 'a', { gallery: 'g1' })
  await wait(10)
  retry()
  await quiet()
  assert.deepEqual(proof().photos, ['a/one.jpg', 'a/first.jpg', 'b/second.jpg', 'a/third.jpg'])
})

test('while photos are on their way into a gallery everybody who publishes can know', async () => {
  const held = phos.hold(r => r.path === 'photos/a/holiday.jpg')
  addFiles(files('holiday.jpg'), 'a', { gallery: 'g1' })
  addFiles(files('elsewhere.jpg'), 'a')
  await held.came
  assert.deepEqual(store.coming().map(j => j.name), ['holiday.jpg'])
  held.go()
  await quiet()
  assert.deepEqual(store.coming(), [])
  assert.ok(proof().photos.includes('a/holiday.jpg'))
})

test('a photo waits outside while the owner decides which version of the site to keep', async () => {
  store.edit('Heading', s => { s.home.hero.heading = 'Mine' })
  phos.edit(d => { d.home.hero.text = 'Theirs' })
  await store.flush()
  assert.equal(store.conflict.peek(), true)
  addFiles(files('new.jpg'), 'a', { gallery: 'g1' })
  await wait(10)
  assert.deepEqual(proof().photos, ['a/one.jpg'])
  assert.equal(store.coming().length, 1)
  await store.resolve('theirs')
  await quiet()
  assert.deepEqual(phos.draft.galleries[0].photos, ['a/one.jpg', 'a/new.jpg'])
  assert.equal(phos.draft.home.hero.text, 'Theirs')
})

test('a file that has arrived is never reported as not replaced, whatever becomes of looking at it', async () => {
  phos.move('a/one.jpg', 'b')
  server.on = (handle => r => (r.path === 'state' || r.path === 'library' ? r.answer(503, { error: 'Not now.' }) : handle(r)))(server.on)
  await replacePhoto('a/one.jpg', file('new.jpg'))
  assert.equal(replacing.peek().size, 0)
  const sent = server.asked.find(r => r.path.includes('replace=1'))
  assert.equal(sent.moved, '0', 'and it is meant for the photo that was on screen')
})
