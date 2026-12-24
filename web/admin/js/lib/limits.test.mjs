import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LINE, MANY, tooLong, tooMany } from './limits.js'

test('a text may be exactly as long as the limit, counted in characters', () => {
  assert.equal(tooLong('x'.repeat(LINE), LINE), '')
  assert.equal(tooLong('写'.repeat(LINE), LINE), '')
  assert.equal(tooLong('😀'.repeat(LINE), LINE), '', 'an emoji is one character')
  assert.match(tooLong('x'.repeat(LINE + 1), LINE), /^That is 1 character too many\. 500 fit here/)
  assert.match(tooLong('x'.repeat(12345), 10000), /^That is 2,345 characters too many\. 10,000 fit here/)
  assert.equal(tooLong(undefined, LINE), '')
})
test('lists say how many are too many', () => {
  assert.equal(tooMany(MANY.hero, MANY.hero, 'photo'), '')
  assert.match(tooMany(501, MANY.hero, 'photo'), /^That is 1 photo too many\. 500 fit here/)
  assert.match(tooMany(503, MANY.hero, 'photo'), /^That is 3 photos too many/)
})
