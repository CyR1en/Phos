import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'

const path = '/photos/all/'
class Location extends URL {
  get href() { return super.href }
  set href(to) { super.href = new URL(to, this).href }
}
const url = cat => new Location(path + (cat ? '?cat=' + cat : ''), 'https://ada.example')
const frame = (view, cover = '') => ({
  dataset: { view }, style: { viewTransitionName: cover, viewTransitionClass: '' },
  getBoundingClientRect: () => ({ top: 1, bottom: 120 }),
})

// A visit with control over when each response arrives and when the browser takes each snapshot.
async function visit(t, motion = 'still') {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const events = {}, pending = new Map(), entries = [], transitions = []
  const on = (name, fn) => { events[name] = fn }
  const list = {
    scrollWidth: 800, clientWidth: 200,
    querySelector: () => ({ offsetLeft: wall.cat ? 640 : 0, offsetWidth: 80 }),
    scrollTo({ left }) { this.scrollLeft = left },
  }
  const wall = {
    dataset: { gallery: 'wall' }, cat: '', frames: [frame('snow/a+b.jpg'), frame('snow/a-b.jpg')],
    querySelector: s => s === '.switch__list' ? list : null,
    querySelectorAll: s => s === '.frame' ? wall.frames : [],
    replaceChildren(cat) {
      this.cat = cat
      this.frames = [frame(cat + '/a-b.jpg', 'cover-' + cat), frame(cat + '/a+b.jpg')]
    },
  }
  const head = { querySelectorAll: () => [], append() {} }, body = { style: {} }
  Object.assign(globalThis, {
    location: url(''), history: { pushState(_, __, to) { entries.push(to); location.href = to } },
    addEventListener: on, innerHeight: 800, scrollY: 0, matchMedia: () => ({ matches: false }),
    IntersectionObserver: class {},
    document: {
      head, body, documentElement: { dataset: { motion, glass: 'solid' } }, addEventListener: on,
      querySelector: () => wall, importNode: node => node, createElement: () => ({ getContext: () => null }),
      startViewTransition(update) {
        const finish = Promise.withResolvers()
        transitions.push({ update, end: finish.resolve })
        return { ready: Promise.resolve(), finished: finish.promise }
      },
    },
    DOMParser: class {
      parseFromString(cat) { return { title: cat, head, body, querySelector: () => ({ childNodes: [cat] }) } }
    },
    fetch(to) {
      const answer = Promise.withResolvers()
      pending.set(new URL(to, location).searchParams.get('cat') ?? '', answer)
      return answer.promise
    },
  })
  const { default: init } = await import(`./gallery.js?${encodeURIComponent(t.name)}`)
  init(wall)
  return {
    entries, transitions, wall, list,
    click: cat => events.click({ target: { closest: () => url(cat) }, preventDefault() {} }),
    back: cat => { globalThis.location = url(cat); events.popstate() },
    answer: async cat => { pending.get(cat).resolve({ text: () => cat }); await tick() },
    fail: async cat => { pending.get(cat).reject(new Error('offline')); await tick() },
  }
}

test('selecting the displayed category cancels a slow change without adding history', async t => {
  const { click, answer, entries, wall } = await visit(t)
  click('snow'); click('')
  await answer('snow')
  assert.equal(wall.cat, '')
  assert.deepEqual(entries, [])
})

test('a stale failure cannot redirect away from a newer selection', async t => {
  const { click, answer, fail, wall } = await visit(t)
  click('snow'); click('cars')
  await answer('cars')
  await fail('snow')
  assert.equal(wall.cat, 'cars')
  assert.equal(location.href, url('cars').href)
})

test('a failure on the current selection still falls back to the ordinary link', async t => {
  const { click, fail } = await visit(t)
  click('snow'); await fail('snow')
  assert.equal(location.href, url('snow').href)
})

test('opening a photo while a switch loads keeps its viewer entry', async t => {
  const { click, answer, wall } = await visit(t)
  click('cars')
  location.hash = '#photo=snow/a-b.jpg'
  await answer('cars')
  assert.equal(wall.cat, '')
  assert.equal(location.hash, '#photo=snow/a-b.jpg')
})

test('Back before the transition callback cancels both the swap and its history entry', async t => {
  const { click, answer, back, transitions, entries, wall } = await visit(t, 'full')
  click('snow'); await answer('snow')
  back('')
  transitions[0].update(); transitions[0].end()
  assert.equal(wall.cat, '')
  assert.deepEqual(entries, [])
})

test('a switch centres the new tab, matches photos by exact id and restores the cover name', async t => {
  const { click, answer, transitions, wall, list } = await visit(t, 'full')
  click('snow'); await answer('snow')
  const names = () => wall.frames.map(a => a.style.viewTransitionName)
  const before = names()
  assert.notEqual(before[0], before[1])
  transitions[0].update()
  assert.deepEqual(names(), before.reverse())
  assert.equal(list.scrollLeft, 580)
  transitions[0].end(); await tick()
  assert.deepEqual(names(), ['cover-snow', ''])
})

test('a late finish cannot erase the next transition’s print names', async t => {
  const { click, answer, transitions, wall } = await visit(t, 'full')
  click('snow'); await answer('snow'); transitions[0].update()
  click('cars'); await answer('cars')
  transitions[0].end(); await tick()
  assert.match(wall.frames[0].style.viewTransitionName, /^print-/)
  transitions[1].update(); transitions[1].end(); await tick()
  assert.equal(wall.frames[0].style.viewTransitionName, 'cover-cars')
})
