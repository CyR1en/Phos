// What an owner chose under Look counts as much as what a visitor's device asks for. The media query for the second one is
// hard to miss, and the first is easy to forget: this sees to it that both halves are still there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')

test('photos travel from page to page only with full motion', () => {
  const base = read('base.css')
  assert.match(base, /html:not\(\[data-motion=full\]\) :is\([^)]*\[style\*=view-transition-name\][^)]*\)\{view-transition-name:none!important\}/)
  for (const line of base.split('\n')) if (/::view-transition/.test(line) && /page-(in|out)/.test(line)) assert.ok(line.startsWith('html[data-motion=full]'), line)
})

test('nothing moves between pages when the site stands still', () => {
  const rule = read('base.css').split('\n').find(line => line.startsWith('html[data-motion=still]::view-transition')) ?? ''
  for (const part of ['group', 'old', 'new']) assert.ok(rule.includes(`html[data-motion=still]::view-transition-${part}(*)`), part)
  assert.match(rule, /\{animation:none!important\}$/)
})

test('no style sheet gives a name to what may travel without the first of these rules knowing', () => {
  const known = ['.dock', '.switch', '.gal__words', '.next__words']
  for (const file of readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.css'))) {
    for (const line of read(file).split('\n')) if (/view-transition-name:(?!none)/.test(line)) assert.ok(known.some(k => line.startsWith(k + '{')), `${file}: ${line.slice(0, 60)}`)
  }
})
