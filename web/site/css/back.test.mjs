// Safari 27 loses the scroll timelines of a page that it kept, so main.js has base.css renew them. No test here can go
// back in Safari: this one only sees to it that both halves are still there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')

test('a page that comes back gets new scroll timelines', () => {
  const rule = read('base.css').match(/html\[data-back\] \*,html\[data-back\] ::before,html\[data-back\] ::after\{([^}]*)\}/)?.[1] ?? ''
  for (const what of ['animation-timeline:auto', 'view-timeline:none', 'scroll-timeline:none']) assert.ok(rule.includes(`${what}!important`), what)
  assert.match(read('../js/main.js'), /'pageshow'[^]*persisted[^]*'data-back', true[^]*'data-back', false/)
})
