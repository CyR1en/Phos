// The inbox: what was loaded of it, and messages the owner deleted but can still bring back.
//
// Deleting is only sent once Undo is over, so it is kept here and not in the panel: the owner may be anywhere by then.

import { signal, computed, batch } from './dom.js'
import { api } from './api.js'
import { store } from './store.js'
import { saver } from './saver.js'
import { toast } from './ui.js'

const loaded = signal(null)              // newest first, or null before the first answer
const deleted = signal(new Map())        // id -> message, until the server knows
export const more = signal(false)        // there are older ones
export const full = signal(false)        // the server takes no new ones until some are deleted
export const messages = computed(() => loaded()?.filter(m => !deleted().has(m.id)) ?? null)

let last = null                          // the oldest one that the server has sent, also when it was deleted since

const path = id => 'messages/' + encodeURIComponent(id)
const without = (map, ids) => { const next = new Map(map); for (const id of ids) next.delete(id); return next }

export async function load() {
  const r = await api.get('messages')
  last = r.messages.at(-1)
  batch(() => { loaded.set(r.messages); more.set(!!r.more); full.set(!!r.full); unread(r.unread) })
}
export async function loadOlder() {
  for (let from = null; last && last !== from;) {
    from = last
    // With its time: the message itself may have been deleted meanwhile, here or in another window.
    const r = await api.get(`messages?before=${encodeURIComponent(last.id)}&at=${encodeURIComponent(last.at)}`)
    const known = new Set([...(loaded.peek() ?? []).map(m => m.id), ...deleted.peek().keys()]), fresh = r.messages.filter(m => !known.has(m.id))
    if (r.messages.length && r.messages.at(-1).id !== last.id) last = r.messages.at(-1)
    batch(() => {
      loaded.update(all => [...(all ?? []), ...fresh])
      more.set(!!r.more)
      full.set(!!r.full)
      unread(r.unread)
    })
    // Messages of the same second can come twice. A page with nothing else is no answer to the owner's question.
    if (fresh.length || !r.more || !r.messages.length) return
  }
}

// The server counts messages that are deleted here but not there yet.
const waiting = () => [...deleted.peek().values()].filter(m => !m.read).length
const unread = n => { if (n !== undefined) store.unread.set(Math.max(0, n - waiting())) }
const count = by => store.unread.update(n => Math.max(0, n + by))

/** Shown at once. The last choice wins, however slow the server is. */
export function mark(id, read) {
  const before = loaded.peek()?.find(m => m.id === id)
  if (!before || before.read === read) return
  batch(() => { loaded.update(all => all.map(m => (m.id === id ? { ...m, read } : m))); count(read ? -1 : 1) })
  saver.change(path(id), { read }, { wait: 0, took: r => unread(r.unread) })
}

let turn = 0
const going = new Set()                  // deleted for good, but the server has not said so yet
const kept = () => [...deleted.peek().values()].filter(m => !going.has(m.id))   // Undo can still bring these back
/** Hides messages, and deletes them as soon as their Undo is gone from the screen. Several in a row share one Undo. */
export function remove(m) {
  const mine = ++turn
  batch(() => { deleted.update(all => new Map(all).set(m.id, m)); if (!m.read) count(-1) })
  const n = kept().length
  toast(n === 1 ? `Message from ${m.name || m.email} deleted` : `${n} messages deleted`, {
    time: 8000,
    action: { label: 'Undo', onClick: () => batch(() => { const back = kept(); deleted.update(all => without(all, back.map(m => m.id))); count(back.filter(m => !m.read).length) }) },
    // A newer toast about deleted messages carries these too.
    onClose: acted => { if (!acted && mine === turn) settle() },
  })
}

/** Sends what is still waiting. Also before signing out and when the page closes. */
export async function settle() {
  turn++
  await Promise.all(kept().map(send))
}
async function send(m) {
  going.add(m.id)
  const gone = r => batch(() => {
    going.delete(m.id)
    loaded.update(all => all?.filter(x => x.id !== m.id) ?? null)
    deleted.update(all => without(all, [m.id]))
    unread(r?.unread)
    full.set(false)
  })
  try { gone(await api.del(path(m.id))) } catch (error) {
    // Deleted already, perhaps by this window before the answer got lost.
    if (error.status === 404) return gone()
    // Nobody knows whether it is still there, so it is said again until somebody does.
    if (error.status === 0) return void setTimeout(() => send(m), 4000)
    // Still there, so it is shown again.
    batch(() => { going.delete(m.id); deleted.update(all => without(all, [m.id])); if (!m.read) count(1) })
    toast(`The message from ${m.name || m.email} is still in your inbox. ${error.message}`, { kind: 'error' })
  }
}
addEventListener('pagehide', settle)
