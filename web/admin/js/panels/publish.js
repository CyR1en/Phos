// Publishing: says whether there is something to publish, what it will do, and does it.
import { h, signal, effect, scope, untrack } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { button, icon, toast, confirm, sheet } from '../lib/ui.js'
import { when } from './parts.js'
import { mod, shift } from './keys.js'

const busy = signal(false)

/** `as` is the site that the owner saw when they decided, see store.shown. */
export async function publishNow(as = store.shown()) {
  if (busy.peek()) return
  busy.set(true)
  try {
    if (!await complete()) return
    await store.flush()
    if (!store.hasDraft.peek() && !store.unsaved()) { toast('Everything is published already.'); return }
    // Changed somewhere else: nothing is published, and the owner is asked which version to keep.
    const done = await store.publish(as)
    if (!done) return
    toast('Published', { action: { label: 'Open the site', onClick: () => { window.open('/', '_blank', 'noopener') } }, time: 6000 })
    if (done.note) toast(done.note, { kind: 'error', time: 20000 })
  } catch (error) { toast(error.message, { kind: 'error', time: 12000 }) } finally { busy.set(false) }
}

/** Photos on their way into a gallery or a scene are not in the site yet. The owner decides whether publishing waits for them. */
function complete() {
  const all = () => store.coming(), left = () => all().filter(j => j.phase !== 'failed')
  if (!untrack(left).length) return true
  const mine = new Set(untrack(left).map(j => j.key)), waits = signal(false), failed = () => all().filter(j => j.phase === 'failed' && mine.has(j.key))
  const where = j => (j.gallery ? store.site().galleries.find(g => g.id === j.gallery)?.name || 'a gallery' : 'your scene')
  return new Promise(done => {
    let yes = false, close = null
    const go = () => { yes = true; close() }
    const { value: { words, acts }, stop } = scope(() => {
      effect(() => { if (waits() && !left().length && !failed().length) queueMicrotask(go) })
      const without = button({ label: () => (left().length || failed().length ? `Publish without ${left().length + failed().length === 1 ? 'it' : 'them'}` : 'Publish'), onClick: go })
      const later = button({ label: () => `Publish when ${left().length === 1 ? 'it is' : 'they are'} there`, kind: 'primary', onClick: () => { waits.set(true); return new Promise(() => {}) } })
      effect(() => { later.hidden = !left().length })
      const words = h('p', { class: 'ui-sheet__text', role: 'status' }, () => {
        const n = left().length, bad = failed(), places = [...new Set(left().map(where))], one = n === 1 ? `${left()[0].name} is` : `${n} photos are`
        return [n > 0 && (waits() ? `${one} still on the way. Your site is published as soon as ${n === 1 ? 'it is' : 'they are'} there.` : `${one} still on the way into ${places.length === 1 ? places[0] : 'your galleries'}. If you publish now, visitors do not see ${n === 1 ? 'it' : 'them'} there until you publish again.`),
          !n && !bad.length && 'They are all there now.',
          bad.length > 0 && ` ${bad.length === 1 ? `${bad[0].name} was` : `${bad.length} photos were`} not added. ${bad[0].error} Close this to try again under Photos, or publish without ${bad.length === 1 ? 'it' : 'them'}.`]
      })
      return { words, acts: [without, later] }
    })
    close = sheet({ title: 'Photos are still on their way', class: 'ui-sheet--small', content: words, actions: acts, onClose: () => { stop(); done(yes) } })
  })
}

async function discard() {
  // The question is about the site as it is while it is asked.
  const as = store.shown(), yes = await confirm({ title: 'Discard all changes?', text: 'Your draft goes back to what visitors see now. Undo can bring it back while this window is open.', action: 'Discard changes', danger: true })
  if (yes && await store.discard(as)) toast('Changes discarded', { action: { label: 'Undo', onClick: () => { store.undo() } } })
}

function card(close, seen) {
  const first = () => !store.publishedAt()
  return [
    h('h2', { class: 'publish__title' }, () => (store.hasDraft() ? (first() ? 'Publish your site' : 'Publish your changes') : first() ? 'Your site is open' : 'Everything is published')),
    h('p', { class: 'publish__text' }, () => {
      if (first()) return store.hasDraft() ? 'Visitors see the site without these changes until you publish.' : 'New photos show at once. Words, layout and look wait here until you publish them.'
      return store.hasDraft() ? `Visitors still see the site as it was ${when(store.publishedAt())}.` : `Visitors see your latest changes, published ${when(store.publishedAt())}.`
    }),
    () => store.hasDraft() && h('ul', { class: 'publish__list' },
      store.changes().slice(0, 6).map(c => h('li', null, c)),
      store.changes().length > 6 && h('li', null, `and ${store.changes().length - 6} more`),
      store.earlierDraft() && h('li', null, store.changes().length ? 'Changes from earlier visits' : 'Changes you made on an earlier visit')),
    h('div', { class: 'publish__acts' },
      () => store.hasDraft() && button({ label: 'Publish', kind: 'primary', class: 'publish__go', onClick: () => { close(); return publishNow(seen()) } }),
      () => store.hasDraft() && !first() && button({ label: 'Discard changes', onClick: () => { close(); return discard() } }),
      h('a', { class: 'ui-button ui-button--plain', href: '/', target: '_blank', rel: 'noopener', on: { click: close } }, icon('external'), h('span', null, 'Open the site')),
      () => !first() && h('a', { class: 'ui-button ui-button--plain', href: '#/settings/versions', on: { click: close } }, icon('history'), h('span', null, 'Earlier versions'))),
  ]
}

export function publishButton() {
  const pop = h('div', { class: 'publish glass glass--pane', popover: 'auto', id: 'publish', role: 'dialog', 'aria-label': 'Publish' })
  let seen = 0
  pop.append(h('div', { class: 'publish__in' }, card(() => pop.hidePopover(), () => seen)))
  pop.addEventListener('beforetoggle', e => { if (e.newState === 'open') seen = store.shown() })
  const el = h('button', {
    type: 'button', class: () => ['ui-button bar__publish', store.hasDraft() ? 'ui-button--primary' : 'ui-button--plain'], 'aria-haspopup': 'dialog', 'aria-busy': () => (busy() ? 'true' : null),
    title: `Publish (${mod}${shift}P)`, popovertarget: 'publish',
  }, () => !store.hasDraft() && store.publishedAt() > 0 && icon('check'), h('span', null, () => (busy() ? 'Publishing' : store.hasDraft() || !store.publishedAt() ? 'Publish' : 'Published')))
  pop.addEventListener('toggle', e => { if (e.newState === 'open') pop.querySelector('button, a')?.focus({ preventScroll: true }) })
  document.body.append(pop)
  return el
}
