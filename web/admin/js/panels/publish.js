// Publishing: says whether there is something to publish, what it will do, and does it.
import { h, signal } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { button, icon, toast, confirm } from '../lib/ui.js'
import { when } from './parts.js'
import { mod, shift } from './keys.js'

const busy = signal(false)

export async function publishNow() {
  if (busy.peek()) return
  busy.set(true)
  try {
    await store.flush()
    if (!store.hasDraft.peek() && !store.unsaved()) { toast('Everything is published already.'); return }
    // Changed somewhere else: nothing is published, and the owner is asked which version to keep.
    if (!await store.publish()) return
    toast('Published', { action: { label: 'Open the site', onClick: () => { window.open('/', '_blank', 'noopener') } }, time: 6000 })
  } catch (error) { toast(error.message, { kind: 'error' }) } finally { busy.set(false) }
}

async function discard() {
  const yes = await confirm({ title: 'Discard all changes?', text: 'Your draft goes back to what visitors see now. Undo can bring it back while this window is open.', action: 'Discard changes', danger: true })
  if (yes && await store.discard()) toast('Changes discarded', { action: { label: 'Undo', onClick: () => { store.undo() } } })
}

function card(close) {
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
      () => store.hasDraft() && button({ label: 'Publish', kind: 'primary', class: 'publish__go', onClick: () => { close(); return publishNow() } }),
      () => store.hasDraft() && !first() && button({ label: 'Discard changes', onClick: () => { close(); return discard() } }),
      h('a', { class: 'ui-button ui-button--plain', href: '/', target: '_blank', rel: 'noopener', on: { click: close } }, icon('external'), h('span', null, 'Open the site')),
      () => !first() && h('a', { class: 'ui-button ui-button--plain', href: '#/settings/versions', on: { click: close } }, icon('history'), h('span', null, 'Earlier versions'))),
  ]
}

export function publishButton() {
  const pop = h('div', { class: 'publish glass glass--pane', popover: 'auto', id: 'publish', role: 'dialog', 'aria-label': 'Publish' })
  pop.append(h('div', { class: 'publish__in' }, card(() => pop.hidePopover())))
  const el = h('button', {
    type: 'button', class: () => ['ui-button bar__publish', store.hasDraft() ? 'ui-button--primary' : 'ui-button--plain'], 'aria-haspopup': 'dialog', 'aria-busy': () => (busy() ? 'true' : null),
    title: `Publish (${mod}${shift}P)`, popovertarget: 'publish',
  }, () => !store.hasDraft() && store.publishedAt() > 0 && icon('check'), h('span', null, () => (busy() ? 'Publishing' : store.hasDraft() || !store.publishedAt() ? 'Publish' : 'Published')))
  pop.addEventListener('toggle', e => { if (e.newState === 'open') pop.querySelector('button, a')?.focus({ preventScroll: true }) })
  document.body.append(pop)
  return el
}
