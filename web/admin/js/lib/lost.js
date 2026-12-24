// What the owner typed and nothing can take any more: about a photo that is gone or another picture by now, about a part of the
// site that is not there, or where somebody else has written since. It is shown here to be copied, and stays until the owner lets
// it go.
import { h } from './dom.js'
import { store } from './store.js'
import { button, sheet, toast } from './ui.js'

const NAMES = { title: 'Title', name: 'Name', description: 'Description', priority: 'Priority' }
/** One line for each thing that was changed, in words. */
export function lines({ values: v }) {
  const point = 'focus_x' in v || 'focus_y' in v
  return [
    v.text, ...Object.keys(NAMES).filter(k => k in v).map(k => `${NAMES[k]}: ${v[k]}`),
    point && `Focal point: ${v.focus_x ?? 50}% from the left, ${v.focus_y ?? 50}% from the top`, v.focus_auto && 'Focal point: left to Phos',
    'cover' in v && 'Another cover', 'offer_service' in v && (v.offer_service ? 'Offered as a service' : 'Not offered as a service'),
  ].filter(Boolean)
}

export const lostWords = () => h('ul', { class: 'lost' }, () => store.lost().map(item => {
  const text = lines(item).join('\n'), words = h('p', { class: 'lost__words', tabindex: '0' }, text)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast('Copied') } catch {
      getSelection().selectAllChildren(words)
      toast('The browser did not allow copying. The words are selected now, so you can copy them yourself.', { kind: 'error' })
    }
  }
  return h('li', {}, h('p', {}, h('b', {}, `${item.name}: `), item.why), words,
    h('div', { class: 'form__buttons' }, button({ label: 'Copy', onClick: copy }), button({ label: 'Let it go', onClick: () => store.letGo(item.key) })))
}))

export const showLost = () => sheet({
  title: 'Not saved', content: close => h('div', {}, h('p', { class: 'ui-sheet__text' }, () => (store.lost().length ? 'These changes of yours could not be saved. Copy what you still need, then let it go.' : 'Nothing is left here.')), lostWords()),
  actions: close => [button({ label: 'Close', onClick: close })],
})
