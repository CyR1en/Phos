// The contact page.
import { h } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { text, area, group } from '../lib/ui.js'
import { bind, sharing, link } from './parts.js'

const at = s => s.contact

export default {
  title: 'Contact',
  mount(root) {
    root.append(
      h('div', { class: 'form' }, group(null,
        text({ label: 'Heading', ...bind('Contact heading', at, 'heading') }),
        area({ label: 'Text', rows: 3, ...bind('Contact text', at, 'text') }),
        text({ label: 'Button', ...bind('Button of the contact form', at, 'button') }),
        area({ label: 'After sending', hint: 'What people read when their message has arrived.', rows: 2, ...bind('Thanks after a message', at, 'sent') }))),
      h('div', { class: 'links ui-group' },
        link({ label: 'Messages', note: () => (store.unread() ? `${store.unread()} unread` : 'All read'), href: '#/inbox', name: 'inbox' }),
        link({ label: 'Email copies', note: () => (store.settings().smtp.host ? 'On' : 'Off'), href: '#/settings/mail', name: 'contact' })),
      sharing({ what: 'Contact', at, title: () => at(store.site()).heading, description: () => at(store.site()).text }))
  },
}
