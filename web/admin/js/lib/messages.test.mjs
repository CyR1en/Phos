import { test } from 'node:test'
import assert from 'node:assert/strict'
import { server } from './stub.test.mjs'
const { load, loadOlder, messages, more } = await import('./messages.js')

// Newest first, ten on a page. Two in every second, so that a page can end between them.
let inbox
const at = i => 1000 - Math.floor(i / 2)
const page = (id, time) => {
  const start = id ? inbox.findIndex(m => m.id === id) + 1 || inbox.findIndex(m => m.at <= time) : 0, from = start < 0 ? inbox.length : start
  return { messages: inbox.slice(from, from + 10), more: inbox.length > from + 10, unread: 0, full: false }
}
server.on = r => { const q = new URLSearchParams(r.path.split('?')[1]); r.answer(200, page(q.get('before'), +q.get('at'))) }
const fill = () => { inbox = Array.from({ length: 35 }, (_, i) => ({ id: `m${i}`, at: at(i), name: '', email: '', text: '', read: true })) }

test('older messages come up when the last one on screen was deleted in another window', async () => {
  fill(); await load()
  inbox = inbox.filter(m => m.id !== 'm9')
  await loadOlder()
  assert.ok(messages().some(m => m.id === 'm10'), 'the first one after it, of the same second')
  while (more()) await loadOlder()
  assert.equal(messages().length, 35)
  assert.equal(new Set(messages().map(m => m.id)).size, 35)
})

test('also when everything that was loaded is gone', async () => {
  fill(); await load()
  inbox = inbox.slice(12)
  await loadOlder()
  assert.ok(messages().some(m => m.id === 'm12'))
})
