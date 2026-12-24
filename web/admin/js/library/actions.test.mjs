import { test } from 'node:test'
import assert from 'node:assert/strict'
import '../lib/stub.test.mjs'
const { followGallery, slugFor } = await import('./actions.js')

const site = (...slugs) => ({ galleries: slugs.map(slug => ({ slug })) })
test('a gallery is followed through a new address and back', () => {
  const mark = { slug: 'b' }
  assert.equal(followGallery(mark, site('a', 'b', 'c')).slug, 'b')
  assert.equal(followGallery(mark, site('a', 'new', 'c')).slug, 'new')
  assert.equal(followGallery(mark, site('c', 'a', 'new')).slug, 'new', 'also after the order changed')
  assert.equal(followGallery(mark, site('c', 'a', 'b')).slug, 'b', 'and after undo')
})
test('a deleted gallery is not mistaken for its neighbour, and is found again after undo', () => {
  const mark = { slug: 'a' }
  followGallery(mark, site('a', 'b'))
  assert.equal(followGallery(mark, site('b')), undefined)
  assert.equal(followGallery(mark, site('b')), undefined)
  assert.equal(followGallery(mark, site('b', 'c')), undefined)
  assert.equal(followGallery(mark, site('a', 'b')).slug, 'a')
})
test('addresses are free, and never empty', () => {
  assert.equal(slugFor('Été à la mer', []), 'ete-a-la-mer')
  assert.equal(slugFor('写真', ['gallery']), 'gallery-2')
})
