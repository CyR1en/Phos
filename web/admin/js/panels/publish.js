// Publishing: says whether there is something to publish, what it will do, and does it.
import { h, signal, effect, scope, untrack } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { button, icon, toast, confirm, sheet, finishTyping } from '../lib/ui.js'
import { when } from './parts.js'
import { mod, shift } from './keys.js'

const busy = signal(false)

/** The shortcut. What another window changed is only published once the owner has had it in the list of changes, so that opens then. */
export function publishByKey() {
  finishTyping()
  // Whoever strikes the keys twice has not read it yet.
  if (performance.now() - opened < 1000) return
  if (!store.unseen.peek()) return publishNow()
  const list = document.getElementById('publish')
  if (list.matches(':popover-open')) list.hidePopover()
  list.showPopover()
  opened = performance.now()
}
let opened = -1e9

/** `as` is the site that the owner saw when they decided, see store.shown. Call it in the click: what comes after that is not published. */
export async function publishNow(as = store.shown()) {
  if (busy.peek()) return
  busy.set(true)
  try {
    const what = store.coming().some(j => j.phase !== 'failed') ? await complete() : store.decide()
    if (!what) return
    if (!what.news) { toast('Everything is published already.'); return }
    // Changed somewhere else: nothing is published, and the owner is asked which version to keep.
    const done = await store.publish(as, what)
    if (!done) return
    toast('Published', { action: { label: 'Open the site', onClick: () => { window.open('/', '_blank', 'noopener') } }, time: 6000 })
    if (done.note) toast(done.note, { kind: 'error', time: 20000 })
  } catch (error) { toast(error.message, { kind: 'error', time: 12000 }) } finally { busy.set(false) }
}

/**
 * Photos on their way into a gallery or a scene are not in the site yet. The owner decides whether publishing waits for them,
 * until visitors can see every one. Answers with the site as it was in the click that said so, or null.
 */
function complete() {
  const asked = new Set(untrack(() => store.coming()).filter(j => j.phase !== 'failed').map(j => j.key)), all = () => store.coming(asked).filter(j => asked.has(j.key))
  const left = () => all().filter(j => j.phase !== 'failed'), failed = () => all().filter(j => j.phase === 'failed'), waits = signal(false)
  // Those that had failed already when the owner said to wait for the others, and the button that waits with them.
  let known = [], ready = () => {}
  const where = j => (j.gallery ? store.site().galleries.find(g => g.id === j.gallery)?.name || 'a gallery' : 'your scene')
  return new Promise(done => {
    let what = null, yes = false, close = null
    const go = () => { yes = true; close() }
    // One that is in the site already, but that visitors would not see, is left out too.
    const decide = waits => { what = store.decide({ without: untrack(all).filter(j => j.hung && !waits.includes(j.key)).map(j => j.id), waits }) }
    const { value: { words, acts }, stop } = scope(() => {
      effect(() => {
        if (!waits()) return
        // The owner said to wait for this one. Without it, that is another decision.
        if (failed().some(j => !known.includes(j.key))) { waits.set(false); ready() }
        else if (!left().length) queueMicrotask(go)
      })
      const without = button({ label: () => (left().length || failed().length ? `Publish without ${left().length + failed().length === 1 ? 'it' : 'them'}` : 'Publish'), onClick: () => { decide([]); go() } })
      const later = button({ label: () => `Publish when ${left().length === 1 ? 'it is' : 'they are'} there`, kind: 'primary', onClick: () => { known = untrack(failed).map(j => j.key); decide(untrack(left).map(j => j.key)); waits.set(true); return new Promise(done => { ready = done }) } })
      effect(() => { later.hidden = !left().length })
      const words = h('p', { class: 'ui-sheet__text', role: 'status' }, () => {
        const n = left().length, bad = failed(), places = [...new Set(left().map(where))], one = n === 1 ? `${left()[0].name} is` : `${n} photos are`
        return [n > 0 && (waits() ? `${one} still on the way. Your site is published as soon as ${n === 1 ? 'it is' : 'they are'} there.` : `${one} still on the way into ${places.length === 1 ? places[0] : 'your galleries'}. If you publish now, visitors do not see ${n === 1 ? 'it' : 'them'} there until you publish again.`),
          !n && !bad.length && 'They are all there now.',
          bad.length > 0 && ` ${bad.length === 1 ? bad[0].said : `${bad.length} photos cannot be shown. ${bad[0].said}`} Close this to look at ${bad.length === 1 ? 'it' : 'them'} under Photos, or publish without ${bad.length === 1 ? 'it' : 'them'}.`]
      })
      return { words, acts: [without, later] }
    })
    close = sheet({ title: 'Photos are still on their way', class: 'ui-sheet--small', content: words, actions: acts, onClose: () => { stop(); done(yes ? what : null) } })
  })
}

async function discard() {
  // The question is about the site as it is while it is asked.
  const as = store.shown(), yes = await confirm({ title: 'Discard all changes?', text: 'Your draft goes back to what visitors see now. Undo can bring it back while this window is open.', action: 'Discard changes', danger: true })
  const done = yes && await store.discard(as)
  if (done) toast('Changes discarded', { action: done.step && { label: 'Undo', onClick: () => store.takeBack(done.step) } })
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
  pop.addEventListener('beforetoggle', e => { if (e.newState === 'open') { finishTyping(); seen = store.shown(); store.saw() } })
  const el = h('button', {
    type: 'button', class: () => ['ui-button bar__publish', store.hasDraft() ? 'ui-button--primary' : 'ui-button--plain'], 'aria-haspopup': 'dialog', 'aria-busy': () => (busy() ? 'true' : null),
    title: `Publish (${mod}${shift}P)`, popovertarget: 'publish',
  }, () => !store.hasDraft() && store.publishedAt() > 0 && icon('check'), h('span', null, () => (busy() ? 'Publishing' : store.hasDraft() || !store.publishedAt() ? 'Publish' : 'Published')))
  pop.addEventListener('toggle', e => { if (e.newState === 'open') pop.querySelector('button, a')?.focus({ preventScroll: true }) })
  document.body.append(pop)
  return el
}
