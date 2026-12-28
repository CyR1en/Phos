// Look: every choice is drawn with the real material, over the owner's own photo.
import { h } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { group, segmented } from '../lib/ui.js'
import { bind, link } from './parts.js'

const at = s => s.look
const PALETTES = ['phos', 'nord', 'noir', 'slate', 'rose-pine', 'everforest', 'solarized', 'bone']
const NAMES = { phos: 'Phos', nord: 'Nord', noir: 'Noir', slate: 'Slate', 'rose-pine': 'Rosé Pine', everforest: 'Everforest', solarized: 'Solarized', bone: 'Bone' }

let count = 0
function choices({ label, name, options, draw, hint, class: extra }) {
  const id = 'look' + ++count
  const b = bind(label, at, name)
  return h('fieldset', { class: ['choices', extra] }, h('legend', { class: 'ui-label' }, label),
    h('div', { class: 'choices__row' }, options.map(([value, text]) => h('label', { class: 'choice' },
      h('input', { type: 'radio', name: id, value, checked: () => b.value() === value, on: { change: () => b.onInput(value) } }),
      draw(value), h('span', { class: 'choice__name' }, text)))),
    hint && h('p', { class: 'ui-hint' }, hint))
}

export default {
  title: 'Look',
  page: () => null,
  mount(root) {
    const photo = () => { const s = store.site(); return store.photo(s.home.hero.photos[0]) ?? store.library().categories.flatMap(c => c.photos).find(p => p.key) }
    const behind = { 'background-image': () => (photo() ? `url("${photoUrl(photo(), 480)}")` : ''), '--tone': () => photo()?.tone }
    root.append(h('div', { class: 'form look' },
      group(null, segmented({ label: 'Light', options: [{ value: 'auto', label: 'Follow the visitor' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }], ...bind('Light', at, 'mode') })),
      group(null, choices({
        label: 'Paper and ink', name: 'palette', class: 'choices--papers', options: PALETTES.map(p => [p, NAMES[p]]),
        draw: p => h('span', { class: 'paper', 'data-palette': p, 'aria-hidden': 'true' }, h('span', { class: 'paper__dark' }, 'Aa'), h('span', { class: 'paper__light' }, 'Aa')),
      })),
      group(null, choices({
        label: 'Glass', name: 'glass', class: 'choices--three', options: [['clear', 'Clear'], ['frosted', 'Frosted'], ['solid', 'Solid']],
        draw: g => h('span', { class: 'sample sample--glass', style: behind, 'data-glass': g, 'aria-hidden': 'true' }, h('span', { class: 'glass sample__pill' })),
        hint: 'What buttons and the menu are made of. Clear shows the most of the photo, solid is the easiest to read.',
      })),
      group(null, choices({
        label: 'Letterforms', name: 'letterforms', class: 'choices--three', options: [['flared', 'Flared'], ['plain', 'Plain'], ['volume', 'Volume']],
        hint: 'For the text, best seen where it is large. Headings are set like the name of the site. Flared strokes widen towards their ends, volume also swells the curves.',
        draw: l => h('span', { class: 'sample sample--type', 'data-letterforms': l, 'aria-hidden': 'true' }, h('span', { class: 'display' }, 'Gk')),
      })),
      group(null, choices({
        label: 'Motion', name: 'motion', class: 'choices--three', options: [['full', 'Full'], ['calm', 'Calm'], ['still', 'Still']],
        draw: m => h('span', { class: 'sample sample--motion', 'data-move': m, 'aria-hidden': 'true' }, h('i', { style: behind }), h('i', { style: behind }), h('i', { style: behind })),
        hint: 'Visitors who ask their device for less motion always get the still version.',
      })),
      h('div', { class: 'links ui-group' }, link({ label: 'Name and logo', href: '#/settings/identity', name: 'tag' }))))
  },
}
