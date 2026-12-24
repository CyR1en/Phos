import { test } from 'node:test'
import assert from 'node:assert/strict'
import { merge, words } from './merge.js'

const quote = (id, text = id) => ({ id, quote: text })
const list = (...items) => ({ items })
const ids = doc => doc && doc.items.map(x => x.id ?? x)

test('a change is made again beside what changed since', () => {
  assert.deepEqual(merge({ a: 'was', b: 'was' }, { a: 'mine', b: 'was' }, { a: 'was', b: 'theirs' }), { a: 'mine', b: 'theirs' })
  assert.deepEqual(merge({ a: 'was' }, { a: 'was' }, { a: 'theirs' }), { a: 'theirs' }, 'nothing was changed')
  assert.deepEqual(merge({ a: 'was' }, { a: 'same' }, { a: 'same' }), { a: 'same' }, 'both did the same')
})

test('where both changed the same, there is no answer, or mine', () => {
  assert.equal(merge({ a: 'was', b: '' }, { a: 'mine', b: '' }, { a: 'theirs', b: 'more' }), null)
  assert.deepEqual(merge({ a: 'was', b: '' }, { a: 'mine', b: '' }, { a: 'theirs', b: 'more' }, []), { a: 'mine', b: 'more' })
})

test('what stands in a list is the same thing wherever it stands', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => quote(id))
  assert.deepEqual(merge(list(a, b), list(a, quote('b', 'mine')), list(b, d, a)), list(quote('b', 'mine'), d, a))
  assert.deepEqual(ids(merge(list(a, b, c), list(a, c), list(c, a, b, d))), ['c', 'a', 'd'], 'taken out')
  assert.deepEqual(ids(merge(list(a, c), list(a, b, c), list(d, a, c))), ['d', 'a', 'b', 'c'], 'put back beside its neighbour')
  assert.deepEqual(ids(merge(list(a, b, c), list(c, a, b), list(a, d, b, c))), ['c', 'd', 'a', 'b'], 'another order, and what is new keeps its place')
  assert.deepEqual(merge({ photos: ['a/x', 'a/y'] }, { photos: ['a/x'] }, { photos: ['a/y', 'a/z', 'a/x'] }), { photos: ['a/z', 'a/x'] })
})

test('nothing is taken out that somebody has changed since, and no order is lost', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(id => quote(id))
  assert.equal(merge(list(a, b), list(a), list(a, quote('b', 'theirs'))), null)
  assert.equal(merge(list(a, b), list(a, quote('b', 'mine')), list(a)), null)
  assert.equal(merge(list(a, b, c), list(b, a, c), list(c, b, a)), null)
})

test('words that have no place any more are handed back, and only those', () => {
  const stuck = [], was = { id: 'b', quote: 'was', author: 'Ann', photo: 'a/x' }, now = { ...was, quote: 'mine', photo: 'a/y' }
  assert.deepEqual(ids(merge(list(quote('a'), was), list(quote('a'), now), list(quote('a')), stuck)), ['a'])
  assert.deepEqual(stuck.flatMap(words), ['mine'])
})

test('a list with the same thing twice, or without ids, is taken as a whole', () => {
  assert.deepEqual(merge({ gear: ['M6', 'M6'] }, { gear: ['M6'] }, { gear: ['M6', 'M6'] }), { gear: ['M6'] })
  assert.equal(merge(list({ quote: 'was' }), list({ quote: 'mine' }), list({ quote: 'theirs' })), null)
})
