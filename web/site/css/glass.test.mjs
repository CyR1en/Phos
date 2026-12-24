// Between two pages the browser shows a copy of the glass that has its blur but not its shape. Forget to give the shape
// back and there is a dark box behind the menu for half a second. Nothing reports that, so it is checked here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = name => readFileSync(new URL(name, import.meta.url), 'utf8')

test('glass keeps its shape while one page turns into the next', () => {
  for (const [file, what] of [['dock.css', '.dock'], ['gallery.css', '.switch']]) {
    const rule = css(file).split('\n').find(line => line.startsWith(what + '{'))
    assert.match(rule, /view-transition-name:/)
    assert.match(rule, /view-transition-class:glass/)
  }
  assert.match(css('glass.css'), /::view-transition-group\(\.glass\)\{[^}]*border-radius:999px/)
})
