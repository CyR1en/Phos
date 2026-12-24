// Messages from the contact form.
import { h, signal, each, onStop } from '../lib/dom.js'
import { store } from '../lib/store.js'
import { button, iconButton, icon, toast } from '../lib/ui.js'
import { messages, more, full, load, loadOlder, mark, remove } from '../lib/messages.js'
import { When } from './parts.js'

export default {
  title: 'Inbox',
  mount(root) {
    const open = signal('')
    let timer = 0, stopped = false
    const read = said => load().catch(e => { if (stopped) return; if (!said) toast(e.message, { kind: 'error' }); timer = setTimeout(read, 4000, true) })
    onStop(() => { stopped = true; clearTimeout(timer) })
    read()
    const shown = () => messages() ?? []

    const list = h('ul', { class: 'mail' }, each(shown, m => m.id, m => {
      const id = m.peek().id
      const isOpen = () => open() === id
      return h('li', { class: 'mail__item', dataset: { unread: () => !m().read, open: isOpen } },
        h('button', { type: 'button', class: 'mail__top', 'aria-expanded': () => String(isOpen()), on: { click: () => { open.set(isOpen() ? '' : id); if (open.peek()) mark(id, true) } } },
          h('span', { class: 'mail__name' }, () => m().name || m().email), h('span', { class: 'mail__when' }, () => When(m().at)),
          () => !isOpen() && h('span', { class: 'mail__first' }, m().text.replace(/\s+/g, ' ').slice(0, 140))),
        () => isOpen() && h('div', { class: 'mail__body' },
          h('p', { class: 'mail__from' }, m().email),
          h('p', { class: 'mail__text' }, m().text),
          m().mail === 'failed' && h('p', { class: 'ui-hint' }, icon('warning'), 'The email copy could not be sent. ', h('a', { href: '#/settings/mail' }, 'Check the mail server')),
          h('div', { class: 'mail__acts' },
            h('a', { class: 'ui-button ui-button--primary', title: 'Opens your email program', href: `mailto:${encodeURIComponent(m().email).replace('%40', '@')}?subject=${encodeURIComponent(`Your message to ${store.site().identity.name}`)}&body=${encodeURIComponent('\n\n' + m().text.split('\n').map(l => '> ' + l).join('\n'))}` }, icon('reply'), h('span', null, 'Reply')),
            h('button', { type: 'button', class: 'ui-button ui-button--plain', on: { click: () => { open.set(''); mark(id, false) } } }, 'Mark unread'),
            iconButton({ label: 'Delete this message', icon: 'trash', onClick: () => { remove(m.peek()) } }))))
    }))
    root.append(h('div', { class: 'form' },
      h('div', null, () => full() && h('p', { class: 'mail__full' }, icon('warning'), h('span', null, h('b', null, 'Your inbox is full. '), 'New messages are turned away until you delete some.'))),
      h('div', null, () => {
        if (!messages()) return h('p', { class: 'ui-hint' }, 'Looking for messages')
        if (shown().length || more()) return null
        return h('div', { class: 'empty' }, h('p', null, 'No messages yet.'), h('p', { class: 'ui-hint' }, 'What people send through your contact page arrives here. ', store.settings().smtp.host ? '' : h('a', { href: '#/settings/mail' }, 'Add a mail server'), store.settings().smtp.host ? '' : ' to get a copy by email.'))
      }), list,
      h('div', { class: 'form__buttons', hidden: () => !more() }, button({ label: 'Show older messages', onClick: loadOlder }))))
  },
}
