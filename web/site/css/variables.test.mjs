// `@property` counts for the whole page, whichever file it stands in. Somebody who gives the same name to something of
// another kind, in any file, gets the default value instead, and nothing reports it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const web = new URL('../../', import.meta.url)
const files = readdirSync(web, { recursive: true }).filter(f => /\.(css|js)$/.test(f)).map(f => [f, readFileSync(new URL(f, web), 'utf8')])
const LENGTH = 'px|r?em|[sdl]?v(?:[hw]|min|max)|cq[hw]'
// What a value of each kind never contains.
const foreign = {
  '<number>': new RegExp(`%|\\d(?:${LENGTH}|deg|turn|m?s)\\b`),
  '<length>': /%|\d(?:deg|turn|m?s)\b/,
  '<angle>': new RegExp(`%|\\d(?:${LENGTH}|m?s)\\b`),
  '<color>': /^-?[\d.]+[a-z%]*$/,
}

test('a registered variable is of one kind everywhere', () => {
  const known = files.flatMap(([file, text]) => [...text.matchAll(/@property (--[\w-]+)\s*\{\s*syntax:\s*"([^"]+)"/g)].map(m => [m[1], m[2], file]))
  assert.ok(known.length > 4)
  assert.equal(new Set(known.map(k => k[0])).size, known.length, 'one name is registered twice')
  for (const [name, kind, home] of known) {
    assert.ok(foreign[kind], `${name} is a ${kind}, which this test does not know`)
    for (const [file, text] of files) {
      for (const [, value] of text.matchAll(new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;}]+)`, 'g'))) {
        assert.ok(!foreign[kind].test(value.trim()), `${file} sets ${name} to "${value.trim()}", but ${home} says it is a ${kind}`)
      }
    }
  }
})
