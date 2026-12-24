// The about page.
import { h } from '../lib/dom.js'
import { text, area, tags, group } from '../lib/ui.js'
import { bind, photoField, sharing } from './parts.js'
import { store } from '../lib/store.js'
import { BIOGRAPHY } from '../lib/limits.js'

const at = s => s.about

export default {
  title: 'About',
  mount(root) {
    root.append(
      h('div', { class: 'form', 'data-part': 'words' }, group(null,
        text({ label: 'Your name', ...bind('Your name', at, 'name'), autocomplete: 'name' }),
        area({ label: 'First sentence', hint: 'Reads on from your name if it starts with “a” or “the”.', rows: 2, ...bind('First sentence about you', at, 'intro') }),
        area({ label: 'Your story', hint: 'Leave an empty line between paragraphs. **Bold**, *italic*, [links](https://example.com) and lists with - work too.', rows: 6, limit: BIOGRAPHY, ...bind('Your story', at, 'bio') }),
        photoField({ label: 'Photo of you', ...bind('Photo of you', at, 'photo') }),
        text({ label: 'Email address on the page', type: 'email', hint: 'Leave it empty to be reached through the contact form only.', ...bind('Email address on the about page', at, 'email') }))),
      h('div', { class: 'form ui-group', 'data-part': 'gear' }, h('h2', { class: 'ui-group__title' }, 'Gear'),
        text({ label: 'Heading', ...bind('Gear heading', at, 'gear_heading') }),
        tags({ label: 'Cameras and lenses', placeholder: 'Add a camera or lens', hint: 'Press Enter after each one, or paste a list.', ...bind('Gear', at, 'gear') })),
      h('div', { class: 'form ui-group', 'data-part': 'invite' }, h('h2', { class: 'ui-group__title' }, 'Invitation'),
        text({ label: 'Heading', ...bind('Invitation on the about page', at, 'invite_heading') }),
        text({ label: 'Button', hint: 'Leads to the contact page.', ...bind('Invitation button on the about page', at, 'invite_button') })),
      sharing({ what: 'About', at, title: () => at(store.site()).name || 'About', description: () => at(store.site()).intro, photo: () => at(store.site()).photo }))
  },
}
