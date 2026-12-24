import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { server } from './stub.test.mjs'
const { load, loadOlder, messages, more, remove, settle } = await import('./messages.js')
const { store } = await import('./store.js')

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

test('a deletion without an answer is asked for again, and the message is never said to be still there', async () => {
  fill(); inbox[0].read = false; store.unread.set(1)
  await load()
  const read = server.on, asked = []
  server.on = r => {
    if (r.method !== 'DELETE') return read(r)
    asked.push(r.path)
    inbox = inbox.filter(m => m.id !== 'm0')
    // The first answer gets lost. The second one can only say that there is no such message.
    r.answer(asked.length === 1 ? 0 : 404, { error: 'That message no longer exists.' })
  }
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    remove(messages()[0])
    await settle()
    assert.equal(messages().some(m => m.id === 'm0'), false)
    mock.timers.tick(4000)
    for (let i = 0; i < 10; i++) await new Promise(done => setImmediate(done))
    assert.deepEqual(asked, ['messages/m0', 'messages/m0'])
    assert.equal(messages().some(m => m.id === 'm0'), false)
    assert.equal(store.unread(), 0)
    await settle()
    assert.equal(asked.length, 2, 'and that was it')
  } finally { mock.timers.reset(); server.on = read }
})
