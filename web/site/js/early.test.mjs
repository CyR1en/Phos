import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const code = readFileSync(new URL('early.js', import.meta.url), 'utf8')

/** What the script leaves on `<html>` for a visitor. `tell` sends an event to the page. */
function visit({ mode = 'auto', motion = 'full', calm = false, kept = null, referrer = '', type = 'navigate', hash = '', storage = true } = {}) {
  const dataset = { mode, motion }, heard = {}
  let later
  const window = {
    document: { documentElement: { dataset }, referrer },
    location: { origin: 'https://ada.example', hash },
    performance: { getEntriesByType: () => type ? [{ type }] : [] },
    matchMedia: () => ({ matches: calm }),
    addEventListener: (name, f) => { heard[name] = f },
    setTimeout: f => { later = f },
  }
  Object.defineProperty(window, 'localStorage', { get() { if (!storage) throw new Error('SecurityError'); return { getItem: () => kept } } })
  runInNewContext(code, window)
  return { get mode() { return dataset.mode }, get chosen() { return 'auto' in dataset }, get first() { return 'first' in dataset }, tell: (name, animationName) => heard[name]({ animationName }), wait: () => later() }
}

test('a remembered choice of dark or light holds only where the site follows the device', () => {
  const light = visit({ kept: 'light' }), fixed = visit({ mode: 'dark', kept: 'light' })
  assert.deepEqual([light.mode, light.chosen], ['light', true])
  assert.deepEqual([fixed.mode, fixed.chosen], ['dark', false])
  assert.equal(visit({ kept: 'purple' }).mode, 'auto')
})

test('the light comes on for somebody who comes from elsewhere', () => {
  assert(visit().first)
  assert(visit({ referrer: 'https://search.example/' }).first)
  assert(visit({ referrer: 'https://ada.example.org/' }).first, 'a longer name is another site')
  assert(visit({ type: 'reload' }).first)
})

test('and not for somebody who is here already, or wants less motion', () => {
  assert(!visit({ referrer: 'https://ada.example/galleries/' }).first)
  assert(!visit({ type: 'back_forward' }).first)
  assert(!visit({ hash: '#work' }).first)
  assert(!visit({ calm: true }).first)
  for (const motion of ['calm', 'still']) assert(!visit({ motion }).first, motion)
})

test('it comes on once, whatever ends it', () => {
  for (const end of ['animationend', 'animationcancel']) {
    const page = visit()
    page.tell(end, 'hero-settle')
    assert(page.first, 'another animation does not end it')
    page.tell(end, 'hero-dawn')
    assert(!page.first, end)
  }
  const stuck = visit()
  stuck.wait()
  assert(!stuck.first, 'an animation that never ran')
})

test('a browser that keeps nothing still gets the light', () => {
  const page = visit({ storage: false, type: '' })
  assert.deepEqual([page.mode, page.chosen, page.first], ['auto', false, true])
})
