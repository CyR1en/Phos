// Settings: a short index, and one page for each subject. Name, links and the "not found" page are part of
// the site and wait for Publish; the mail server is private and is saved at once.
import { h, signal, each } from '../lib/dom.js'
import { api } from '../lib/api.js'
import { store } from '../lib/store.js'
import { text, area, number, segmented, button, iconButton, icon, group, toast, sortable, moved, confirm, overNote } from '../lib/ui.js'
import { bind, photoField, link, when, When } from './parts.js'
import { showKeys } from './keys.js'
import { settle } from '../lib/messages.js'
import { MANY, tooMany } from '../lib/limits.js'

const TITLES = { identity: 'Name and logo', social: 'Footer links', missing: 'Page not found', mail: 'Mail server', versions: 'Earlier versions', storage: 'Storage' }

export default {
  title: 'Settings',
  head: ({ id }) => (TITLES[id] ? { title: TITLES[id], back: '#/settings' } : { title: 'Settings' }),
  page: ({ id }) => (id === 'missing' ? '/not-found/' : id === 'identity' || id === 'social' ? '/' : null),
  region: ({ id }) => ({ identity: 'name', social: 'foot', missing: 'missing' })[id] ?? '',
  mount(root, { id }) {
    const make = PAGES[id]
    if (id && !make) { location.replace('#/settings'); return }
    root.append(h('div', { class: 'form' }, (make ?? index)()))
  },
}

function index() {
  const s = store.settings
  return [
    h('div', { class: 'links' },
      link({ label: TITLES.identity, note: () => store.site().identity.name, href: '#/settings/identity', name: 'tag' }),
      link({ label: TITLES.social, note: () => String(store.site().social.length || 'None'), href: '#/settings/social', name: 'link' }),
      link({ label: TITLES.missing, href: '#/settings/missing', name: 'info' })),
    h('div', { class: 'links ui-group' },
      link({ label: TITLES.mail, note: () => (s().smtp.host ? 'On' : 'Off'), href: '#/settings/mail', name: 'contact' }),
      link({ label: TITLES.versions, href: '#/settings/versions', name: 'history' }),
      link({ label: TITLES.storage, href: '#/settings/storage', name: 'folder' })),
    h('div', { class: 'form__buttons ui-group' },
      button({ label: 'Keyboard', icon: 'keyboard', onClick: showKeys }),
      button({ label: 'Sign out', icon: 'sign-out', onClick: signOut })),
  ]
}

async function signOut() {
  await Promise.all([store.flush(), settle()])
  if (store.unsaved() && !(await confirm({ title: 'Sign out without saving?', text: `Your latest changes are not saved. ${store.trouble()}`.trim(), action: 'Sign out', danger: true }))) return
  await api.post('logout')
  location.reload()
}

const at = s => s.identity

function upload({ kind, label, hint }) {
  const tick = signal(Date.now()), own = signal(false), look = signal('')
  // The server looks at the picture and says how pages show it: 'ink' in the colour of the text, 'plain' as it is.
  const shown = (mine, how) => { own.set(mine); look.set(how ?? '') }
  const changed = (mine, r) => { shown(mine, r.look); tick.set(Date.now()); store.savedTick.update(n => n + 1) }
  fetch(`/${kind}.svg?own=1&t=${tick.peek()}`).then(r => shown(r.status === 200, r.headers.get('X-Phos-Look')), () => {})
  const file = h('input', { type: 'file', accept: '.svg,.png,image/svg+xml,image/png', hidden: true, on: { change: async e => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    if (!/svg|png/.test(f.type || f.name)) { toast('Use an SVG or PNG file.', { kind: 'error' }); return }
    if (!f.size) { toast(`${f.name} is empty, so nothing was changed.`, { kind: 'error' }); return }
    try { changed(true, await api.upload('brand/' + kind, f)); toast(`${label} replaced. Visitors see it now.`) } catch (error) { toast(error.message, { kind: 'error' }) }
  } } })
  return h('div', { class: 'ui-field' }, h('span', { class: 'ui-label' }, label), file,
    h('div', { class: 'brand' }, h('span', { class: 'brand__box' }, h('img', { alt: '', class: () => (look() === 'ink' ? 'brand__ink' : ''), src: () => `/${kind}.svg?t=${tick()}` })),
      h('div', { class: 'form__buttons' }, button({ label: 'Choose a file', icon: 'upload', onClick: () => file.click() }),
        () => own() && button({ label: 'Use the Phos one', onClick: async () => { changed(false, await api.del('brand/' + kind)) } }))),
    h('p', { class: 'ui-hint' }, hint, () => (look() === 'ink' ? ' Pages show this one in the colour of the text.' : look() === 'plain' && kind === 'logo' ? ' Pages show this one as it is.' : '')))
}

const PAGES = {
  identity: () => [
    group(null,
      text({ label: 'Name', hint: 'It also ends every title in browser tabs and search results.', ...bind('Name of the site', at, 'name') }),
      upload({ kind: 'logo', label: 'Logo', hint: 'An SVG, or a PNG with a transparent background.' }),
      segmented({ label: 'On every page', hint: 'Small at the top and large at the end. Choose Logo if yours has the name in it.', options: [{ value: 'both', label: 'Logo and name' }, { value: 'logo', label: 'Logo' }, { value: 'name', label: 'Name' }], ...bind('Logo and name on every page', at, 'sign') })),
    group(null,
      area({ label: 'Description', hint: 'For search engines and shared links.', rows: 2, ...bind('Description of the site', at, 'description') }),
      text({ label: 'Language', hint: 'A language code such as en, de or pt-BR. Screen readers and translators rely on it.', placeholder: 'en', ...bind('Language of the site', at, 'language') }),
      photoField({ label: 'Photo for shared links', hint: 'Used by every page that has none of its own.', ...bind('Photo for shared links', at, 'share_photo') })),
    group(null, upload({ kind: 'favicon', label: 'Icon', hint: 'The small picture in the browser tab. Square works best.' })),
  ],

  social: () => {
    const list = () => store.site().social
    const box = h('ul', { class: 'quotes' }, each(() => list().map((x, i) => ({ ...x, i })), x => x.i, item => {
      const get = s => s.social[item.peek().i]
      return h('li', { class: 'quote' },
        h('div', { class: 'quote__side' }, h('button', { type: 'button', class: 'ui-handle', 'data-handle': true, 'aria-label': 'Move this link. Use the arrow keys.' }, icon('drag')),
          iconButton({ label: 'Delete this link', icon: 'trash', onClick: () => { store.edit('Delete a footer link', s => { s.social.splice(item.peek().i, 1) }) } })),
        h('div', { class: 'quote__form' }, text({ label: 'Name', hideLabel: true, placeholder: 'Instagram', ...bind('Name of a footer link', get, 'platform') }), text({ label: 'Address', hideLabel: true, type: 'url', placeholder: 'https://', ...bind('Address of a footer link', get, 'url') })))
    }))
    sortable(box, { onMove: (from, to) => store.edit('Order of footer links', s => { s.social = moved(s.social, from, to) }) })
    return group(null, () => !list().length && h('p', { class: 'ui-hint' }, 'Links to your other places, such as Instagram or a shop. They stand at the end of every page, beside your galleries and the way to write to you.'), box,
      overNote(() => tooMany(list().length, MANY.links, 'link'), 'social-over'),
      button({ label: 'Add a link', icon: 'plus', class: 'row__add', onClick: () => { store.edit('Add a footer link', s => { s.social.push({ platform: '', url: '' }) }); box.lastElementChild?.querySelector('input')?.focus() } }))
  },

  missing: () => {
    const page = s => s.not_found
    return group(null, text({ label: 'Heading', ...bind('Heading of the not found page', page, 'heading') }), area({ label: 'Text', rows: 2, ...bind('Text of the not found page', page, 'text') }),
      text({ label: 'Button', hint: 'Leads to the galleries.', ...bind('Button of the not found page', page, 'button') }))
  },

  mail: () => {
    const draft = signal({ host: '', port: 587, user: '', pass: '', from: '', to: '', ...store.settings.peek().smtp })
    const f = key => ({ value: () => draft()[key], onInput: v => draft.update(d => ({ ...d, [key]: v })) })
    const changed = () => { const now = store.settings().smtp; return Object.keys(draft()).some(k => (now[k] ?? '') !== draft()[k] && !(k === 'port' && !now.host && !draft().host)) }
    const save = async () => { const r = await api.put('settings', { smtp: { ...draft.peek(), port: Math.round(draft.peek().port) || 587 } }); store.settings.set(r.settings); draft.set({ ...draft.peek(), ...r.settings.smtp }) }
    return [
      h('p', { class: 'ui-hint' }, 'Every message is kept in your inbox. With a mail server you also get a copy by email.'),
      group(null,
        text({ label: 'Server', placeholder: 'smtp.example.com', inputmode: 'url', ...f('host') }),
        number({ label: 'Port', min: 1, max: 65535, hint: '587 for most servers, 465 if yours asks for it.', ...f('port') }),
        text({ label: 'User name', ...f('user'), autocomplete: 'off' }),
        text({ label: 'Password', type: 'password', hint: 'Stored on your server only.', ...f('pass'), autocomplete: 'new-password' })),
      group(null,
        text({ label: 'From', type: 'email', placeholder: 'site@example.com', hint: 'An address your mail server may send from.', ...f('from') }),
        text({ label: 'To', type: 'email', placeholder: 'you@example.com', hint: 'Where the copies go.', ...f('to') })),
      h('div', { class: 'form__buttons' },
        button({ label: 'Save', kind: 'primary', disabled: () => !changed(), onClick: async () => { await save(); toast('Mail server saved') } }),
        button({ label: 'Send a test email', disabled: () => !draft().host, onClick: async () => { if (changed()) await save(); await api.post('settings/test-mail'); toast(`Sent to ${draft.peek().to || 'your address'}. It can take a minute to arrive.`) } })),
    ]
  },

  versions: () => {
    const versions = signal(null)
    api.get('versions').then(r => versions.set(r.versions)).catch(e => { versions.set([]); toast(e.message, { kind: 'error' }) })
    const restore = async v => {
      if (store.hasDraft.peek() && !(await confirm({ title: 'Replace your draft?', text: 'You have changes that are not published. The earlier version takes their place. Undo can bring them back while this window is open.', action: 'Use this version' }))) return
      const state = await store.restore(v.id)
      if (!state) return
      const gone = !state.lost ? '' : state.lost === 1 ? ' One of its photos was deleted for good and is left out.' : ` ${state.lost} of its photos were deleted for good and are left out.`
      toast(`The version from ${when(v.at)} is now your draft.${gone} Publish it to show it to visitors.`, { time: 9000, action: { label: 'Undo', onClick: () => { store.undo() } } })
    }
    return [
      h('p', { class: 'ui-hint' }, 'Each time you publish, that version is kept. Using one puts it in your draft, where you can look at it before you publish.'),
      h('div', null, () => {
        const all = versions()
        if (!all) return h('p', { class: 'ui-hint' }, 'Looking for versions')
        if (!all.length) return h('p', null, 'Nothing published yet.')
        return h('ol', { class: 'versions' }, all.map((v, i) => h('li', { class: 'version' }, h('span', { class: 'version__when' }, When(v.at)),
          i === 0 ? h('span', { class: 'version__now' }, 'Visitors see this') : button({ label: 'Use this version', onClick: () => restore(v) }))))
      }),
    ]
  },

  storage: () => {
    const photos = () => store.library().categories.flatMap(c => c.photos)
    const size = b => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`)
    const facts = [
      ['Photos', () => String(photos().length)], ['Categories', () => String(store.library().categories.length)], ['Galleries', () => String(store.site().galleries.length)],
      ['Originals take up', () => size(photos().reduce((n, p) => n + (p.source_bytes || 0), 0))],
      ['Developed', () => { const d = store.developing(); return d.done < d.total ? `${d.done} of ${d.total}` : 'All of them' }],
    ]
    const troubled = () => photos().filter(p => p.problem)
    return [
      h('dl', { class: 'facts' }, facts.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
      h('div', null, () => troubled().length > 0 && [h('p', null, 'These photos could not be developed:'), h('ul', { class: 'facts__bad' }, troubled().map(p => h('li', null, h('b', null, p.file), h('span', { class: 'ui-hint' }, p.problem))))]),
      h('p', { class: 'ui-hint' }, 'Photos you copy into the photos folder yourself are found when you look again.'),
      h('div', { class: 'form__buttons' }, button({ label: 'Look for new photos', icon: 'refresh', onClick: async () => { const r = await api.post('library/rescan'); await store.setLibrary(r); toast('The photos folder has been read again') } })),
    ]
  },
}
