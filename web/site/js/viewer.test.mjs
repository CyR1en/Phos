// The viewer and the address of the page: Back and Forward come at any moment, also in the middle of a transition. Instead of a
// browser there is just enough of one here, with a real list of entries and events that arrive as late as they do in one.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const TURN = 30                     // how long an animation takes here, ms
const wait = ms => new Promise(done => setTimeout(done, ms))
const heard = {}
const on = (type, f) => (heard[type] ??= []).push(f)
const tell = (type, e = {}) => heard[type]?.forEach(f => f(e))

class Element {
  constructor(of = {}) { Object.assign(this, { dataset: {}, children: [], style: { setProperty() {}, getPropertyValue: () => '' }, isConnected: true, clientWidth: 1000, clientHeight: 700, on: {}, parts: {} }, of) }
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false }
  addEventListener(type, f) { (this.on[type] ??= []).push(f) }
  tell(type, e = {}) { this.on[type]?.forEach(f => f({ preventDefault() {}, target: this, ...e })) }
  querySelector(what) { return this.parts[what] ??= new Element({ children: [new Element(), new Element()] }) }
  querySelectorAll() { return [] }
  getBoundingClientRect() { return { left: 10, top: 10, right: 310, bottom: 210, width: 300, height: 200 } }
  getClientRects() { return [1] }
  getAnimations() { return [] }
  animate() { return { finished: wait(TURN), cancel() {}, finish() {}, commitStyles() {} } }
  closest() { return null }
  contains(other) { return other === this }
  focus() { document.activeElement = this }
  showModal() { this.open = true }
  close() { this.open = false; setTimeout(() => this.tell('close')) }
  append() {} remove() {} replaceChildren() {} setAttribute() {} scrollIntoView() {}
}

/** Links to the photos of one set, in the order they have on the page. */
function set(name, ...ids) {
  const box = new Element({ dataset: { viewSet: name } })
  return ids.map(id => {
    const img = new Element({ alt: '', complete: false, getAttribute: a => ({ srcset: `/p/${id.replace(/\W/g, '')}/480.jpg 480w`, width: 300, height: 200 })[a] })
    img.parentNode = new Element()
    return new Element({ dataset: { view: id }, closest: what => (what === '[data-view-set]' ? box : null), querySelector: () => img, querySelectorAll: () => [img], set: name })
  })
}
const links = [...set('one', 'a/1.jpg', 'a/2.jpg', 'a/3.jpg'), ...set('two', 'b/1.jpg')]
const link = id => links.find(a => a.dataset.view === id)

let dialog, entries, here
const go = to => { here = to; tell('popstate') }
Object.assign(globalThis, {
  document: {
    body: new Element(), documentElement: new Element(), activeElement: null, hasFocus: () => true, contains: () => true, addEventListener: on,
    createElement: tag => { const el = new Element(); if (tag === 'dialog') dialog = el; return el },
    querySelectorAll: what => { const name = what.match(/view-set="(\w+)"/)?.[1]; return links.filter(a => !name || a.set === name) },
  },
  history: {
    get state() { return entries[here].state },
    pushState(state, _, url) { entries.splice(++here, 9, { state, hash: url.slice(url.indexOf('#')) }) },
    replaceState(state, _, url) { entries[here] = { state, hash: url.includes('#') ? url.slice(url.indexOf('#')) : '' } },
    back() { setTimeout(() => go(here - 1)) },
  },
  location: { pathname: '/photos/all/', search: '', href: 'http://phos.test/photos/all/', get hash() { return entries[here].hash } },
  addEventListener: on, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ objectPosition: '50% 50%', borderTopLeftRadius: '0px', transform: 'none', getPropertyValue: () => '' }),
  requestAnimationFrame: f => setTimeout(() => f(performance.now()), 4), cancelAnimationFrame: clearTimeout, Image: Element, IntersectionObserver: class { observe() {} }, CSS: { escape: s => s },
  innerWidth: 1000, innerHeight: 700, devicePixelRatio: 1, scrollY: 0, scrollTo() {},
})

/** Someone types an address: a new entry, without anything of ours in it. */
const type = hash => { entries.splice(here + 1, 9, { state: null, hash }); go(here + 1) }
const click = id => tell('click', { target: { closest: () => link(id) }, preventDefault() {} })
const key = name => dialog.tell('keydown', { key: name })
const GONE = '#photo=a/gone.jpg'

/** Where the server says that addresses of 1.x lead, those that lead nowhere any more, and what was asked. */
const led = { '/photos/thumbs/old-a/1.webp': '/p/a2jpg/480.jpg', '/photos/thumbs/old%20b/x%2Fy.webp': '/p/none/480.jpg', '/photos/thumbs/a/1.jpg.webp': '/p/a3jpg/480.jpg' }
const lost = ['/photos/thumbs/a/3.jpg.webp'], asked = []
let slow = 0, down = 0
globalThis.fetch = async (url, { method }) => {
  asked.push(`${method} ${url}`)
  await wait(slow)
  if (down === 'line') throw new TypeError('Failed to fetch')
  const status = down || (url in led ? 200 : 404)
  return { ok: status === 200, status, url: 'http://phos.test' + (led[url] ?? url), headers: new Headers(lost.includes(url) ? { 'X-Phos-Old': '1' } : {}) }
}

entries = [{ state: null, hash: GONE }]
here = 0
const { default: init } = await import('./viewer.js')
init()

const closed = (hash, id) => {
  assert.equal(dialog.open, false)
  assert.equal(entries[here].hash, hash)
  assert.equal(document.activeElement, link(id))
}
beforeEach(async () => { entries = [{ state: null, hash: '' }]; go(0); await wait(TURN * 3); entries = [{ state: null, hash: GONE }] })

test('Back to a photo that is not here closes the viewer, and the focus returns to the photo that was open', async () => {
  click('a/2.jpg')
  await wait(TURN * 2)
  assert.equal(dialog.open, true)
  assert.equal(entries[1].hash, '#photo=a/2.jpg')
  go(0)
  await wait(TURN * 3)
  closed(GONE, 'a/2.jpg')
  go(1)
  assert.equal(dialog.open, true)
  // Escape leads to the same entry and does not change it either.
  key('Escape')
  await wait(TURN * 3)
  assert.equal(here, 0)
  closed(GONE, 'a/2.jpg')
})

test('the address of the photo before is not written over the one that is not here', async () => {
  type('#photo=a/1.jpg')
  key('ArrowRight')
  go(0)
  await wait(300)
  closed(GONE, 'a/2.jpg')
})

test('Back while Escape is closing the viewer leaves the address alone', async () => {
  type('#photo=a/1.jpg')
  await wait(TURN * 2)
  key('Escape')
  go(0)
  await wait(TURN * 3)
  closed(GONE, 'a/1.jpg')
})

test('Forward while the viewer closes opens it again, and it stays', async () => {
  for (const pause of [0, TURN / 2]) {
    type('#photo=a/3.jpg')
    await wait(TURN * 2)
    go(0)
    await wait(pause)
    go(1)
    await wait(TURN * 3)
    assert.equal(dialog.open, true)
    assert.equal(entries[here].hash, '#photo=a/3.jpg')
    assert.equal(document.activeElement, dialog)
    go(0)
    await wait(TURN * 3)
    closed(GONE, 'a/3.jpg')
  }
})

test('a photo of another set takes the place of the one that is open', async () => {
  type('#photo=a/1.jpg')
  await wait(TURN * 2)
  type('#photo=b/1.jpg')
  await wait(TURN * 3)
  assert.equal(dialog.open, true)
  assert.equal(entries[here].hash, '#photo=b/1.jpg')
  go(0)
  await wait(TURN * 3)
  closed(GONE, 'b/1.jpg')
})

test('an address of 1.x opens the photo that the server says it meant', async () => {
  asked.length = 0
  // The photo has another name and another folder now, and one of the others is called as it was.
  type('#photo=old-a%2F1')
  await wait(TURN * 2)
  assert.deepEqual(asked, ['HEAD /photos/thumbs/old-a/1.webp'])
  assert.equal(dialog.open, true)
  key('Escape')
  await wait(TURN * 3)
  assert.equal(document.activeElement, link('a/2.jpg'))
})

test('a file that was called 1.jpg.png in 1.x is not the 1.jpg of today, and an address of today is one with its slash encoded too', async () => {
  for (const [hash, id] of [['#photo=a%2F1.jpg', 'a/3.jpg'], ['#photo=a/1.jpg', 'a/1.jpg'], ['#photo=a%2f2.jpg', 'a/2.jpg']]) {
    type(hash)
    await wait(TURN * 2)
    assert.equal(dialog.open, true, hash)
    key('Escape')
    await wait(TURN * 3)
    assert.equal(document.activeElement, link(id), hash)
  }
})

test('an address of 1.x opens no other photo when its own is gone, or the server does not answer', async () => {
  asked.length = 0
  // What 1.x called so was a 3.jpg.png, and that is deleted. The 3.jpg of today is another photo.
  type('#photo=a%2F3.jpg')
  await wait(TURN * 2)
  assert.equal(dialog.open, false)
  for (down of ['line', 502, 503]) {
    for (const hash of ['#photo=a%2F2.jpg', '#photo=old-a%2F1']) {
      type(hash)
      await wait(TURN * 2)
      assert.equal(dialog.open, false, `${down} ${hash}`)
    }
  }
  down = 0
  assert.equal(asked.length, 7)
})

test('an address of 1.x opens nothing when nobody knows the photo, or it is on another page', async () => {
  asked.length = 0
  for (const hash of ['#photo=old-a%2F2', '#photo=old b%2Fx', '#photo=a', '#photo=a%2F', '#photo=a%2Fb%2Fc', '#photo=%']) {
    type(hash)
    await wait(TURN)
    assert.equal(dialog.open, false, hash)
  }
  assert.deepEqual(asked, ['HEAD /photos/thumbs/old-a/2.webp', 'HEAD /photos/thumbs/old%20b/x.webp'])
})

test('an answer that comes late changes nothing any more', async () => {
  slow = TURN * 2
  type('#photo=old-a%2F1')
  type('#photo=a/3.jpg')
  await wait(TURN * 4)
  assert.equal(entries[here].hash, '#photo=a/3.jpg')
  key('Escape')
  await wait(TURN * 3)
  closed(entries[here].hash, 'a/3.jpg')
  slow = 0
})
