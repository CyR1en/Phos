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
  send(file) { fetch(this.url, { method: this.method, headers: this.headers, file }).then(async r => { this.status = r.status; this.responseText = await r.text(); this.onload() }, () => this.onerror()) }
}
const { store } = await import('../lib/store.js')
const { saver } = await import('../lib/saver.js')
const { jobs, addFiles, retry, dismiss, replacePhoto, replacing, stopWaiting, notAdded } = await import('./upload.js')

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
  await replacePhoto(store.photo('a/one.jpg'), file('new.jpg'))
  assert.equal(replacing.peek().size, 0)
  const sent = server.asked.find(r => r.path.includes('replace=1'))
  assert.equal(sent.moved, '0', 'and it is meant for the photo that was on screen')
})

// -- No answer, and which picture --------------------------------------------------------------------------------------------

const online = []
const again = () => { for (const fn of online.splice(0)) fn() }
/** The browser says that it is back online, which is when everything that waits for the server looks again. */
globalThis.addEventListener = (type, fn) => { if (type === 'online') online.push(fn) }
const until = async (done, what) => { for (let i = 0; i < 200; i++) { if (done()) return; await wait(2) } assert.fail(`never: ${what}`) }
const job = name => jobs.peek().findLast(j => j.name === name)

for (const restarted of [false, true]) test(`a file whose answer got lost is sent again by itself, and is there once${restarted ? ', also when Phos was restarted in between' : ''}`, async () => {
  const held = phos.hold(r => r.path === 'photos/a/new.jpg')
  addFiles(files('new.jpg'), 'a', { gallery: 'g1' })
  await held.came; held.lose()
  await until(() => job('new.jpg').phase === 'away', 'it waits')
  assert.equal(store.coming().length, 1, 'whoever publishes can know')
  if (restarted) phos.restart()
  again()
  await quiet()
  const sent = server.asked.filter(r => r.method === 'PUT' && r.path.startsWith('photos'))
  assert.deepEqual(sent.map(r => r.again), [undefined, '1'])
  assert.ok(sent[0].id && sent[0].id === sent[1].id, 'as the same request')
  assert.deepEqual(phos.photos.filter(p => p.id.includes('new')).map(p => p.id), ['a/new.jpg'])
  assert.deepEqual(phos.draft.galleries[0].photos, ['a/one.jpg', 'a/new.jpg'])
})

test('a file that never arrived is sent again too, also when the owner does not want to wait and tries again later', async () => {
  const held = phos.hold(r => r.path === 'photos/a/new.jpg')
  addFiles(files('new.jpg'), 'a')
  await held.came; held.drop()
  await until(() => job('new.jpg').phase === 'away', 'it waits')
  stopWaiting()
  assert.match(notAdded(job('new.jpg')), /^It is not certain that new\.jpg was added\./)
  retry()
  await quiet()
  assert.equal(server.asked.findLast(r => r.path === 'photos/a/new.jpg').again, '1')
  assert.deepEqual(phos.photos.filter(p => p.id.includes('new')).length, 1)
})

test('a photo that another window has replaced before it got into its gallery does not go there', async () => {
  phos.edit(d => { d.home.hero.text = 'Theirs' })
  const states = phos.hold(r => r.path === 'draft'), seen = phos.hold(r => r.path === 'photos/a/new.jpg')
  await store.refresh()
  addFiles(files('new.jpg'), 'a', { gallery: 'g1' })
  await seen.came; seen.go()
  await states.came
  phos.swap('a/new.jpg')
  states.go()
  await quiet()
  assert.deepEqual(phos.draft.galleries[0].photos, ['a/one.jpg'])
  assert.deepEqual(proof().photos, ['a/one.jpg'])
})

test('a replacement without an answer is sent again until there is one, and what was typed meanwhile goes with the new file', async () => {
  const photo = store.photo('a/one.jpg'), before = phos.photos[1].print, P = 'photos/a/one.jpg', held = phos.hold(r => r.path.includes('replace=1'))
  const done = replacePhoto(photo, file('better.jpg'))
  await held.came; held.lose()
  await until(() => replacing.peek().get('a/one.jpg').away.peek(), 'it waits')
  saver.change(P, { title: 'Typed meanwhile' }, { wait: 0 })
  // The library can show the new file before anybody has said that it is the one from here.
  await store.refresh()
  assert.notEqual(store.photo('a/one.jpg').print, before)
  again()
  await done
  assert.equal(await saver.flush(), true)
  assert.notEqual(phos.photos[1].print, before)
  assert.equal(phos.photos[1].title, 'Typed meanwhile')
  assert.equal(replacing.peek().size, 0)
  assert.deepEqual(server.asked.filter(r => r.path.includes('replace=1')).map(r => r.print), [before, before])
  assert.deepEqual([phos.bare, saver.lost()], [[], []])
})

test('nobody has to wait for that, and it is never called a failure', async () => {
  const held = phos.hold(r => r.path.includes('replace=1')), done = replacePhoto(store.photo('a/one.jpg'), file('better.jpg'))
  await held.came; held.lose()
  await until(() => replacing.peek().get('a/one.jpg').away.peek(), 'it waits')
  replacing.peek().get('a/one.jpg').stop()
  await assert.rejects(done, error => error.unsure && /^It is not certain whether the file was replaced/.test(error.message))
})

test('a file does not take the place of a photo that the owner has not seen', async () => {
  const photo = store.photo('a/one.jpg'), there = phos.swap('a/one.jpg').print
  await assert.rejects(replacePhoto(photo, file('better.jpg')), /Another file has taken the place/)
  assert.equal(phos.photos[1].print, there)
  await until(() => store.photo('a/one.jpg').print === there, 'the owner sees it')
})

test('whoever waits for photos waits until they are developed, and hears about one that cannot be', async () => {
  phos.slow = true
  const keys = new Set(addFiles(files('good.jpg', 'bad.jpg'), 'a', { gallery: 'g1' })), left = () => store.coming(keys).map(j => `${j.name} ${j.phase}`).sort()
  await until(() => jobs.peek().every(j => j.hung), 'they are in the gallery')
  assert.deepEqual(store.coming(), [])
  assert.deepEqual(left(), ['bad.jpg developing', 'good.jpg developing'])
  phos.develop('a/good.jpg'); phos.develop('a/bad.jpg', 'The file is cut off.'); await store.refresh()
  assert.deepEqual(left(), ['bad.jpg failed'])
  assert.equal(store.coming(keys)[0].said, 'bad.jpg could not be developed. The file is cut off.')
})

test('an answer about the server alone does not say that a file sent before did not arrive', async () => {
  const held = phos.hold(r => r.path === 'photos/a/new.jpg'), swap = phos.hold(r => r.path.includes('replace=1'))
  addFiles(files('new.jpg'), 'a')
  const done = replacePhoto(store.photo('a/one.jpg'), file('better.jpg')).catch(error => error)
  await held.came; await swap.came
  const second = phos.hold(r => r.path === 'photos/a/new.jpg'), third = phos.hold(r => r.path.includes('replace=1'))
  held.lose(); swap.lose()
  await until(() => job('new.jpg').phase === 'away' && replacing.peek().get('a/one.jpg').away.peek(), 'they wait')
  again()
  await second.came; second.refuse(503, { error: 'Not now.' }); await third.came; third.refuse(503, { error: 'Not now.' })
  assert.match((await done).message, /^It is not certain whether the file was replaced\. Not now\./)
  await until(() => job('new.jpg').phase === 'failed', 'it is said')
  assert.match(notAdded(job('new.jpg')), /^It is not certain that new\.jpg was added\. Not now\./)
  retry(); await quiet()
  assert.equal(phos.photos.filter(p => p.id.includes('new')).length, 1)
})
