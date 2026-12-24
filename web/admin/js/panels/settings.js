// Settings: a short index, and one page for each subject. Name, links and the "not found" page are part of
// the site and wait for Publish; the mail server is private and is saved at once.
import { h, signal, each, effect, untrack, onStop, batch } from '../lib/dom.js'
import { api } from '../lib/api.js'
import { newId } from '../lib/ids.js'
import { store } from '../lib/store.js'
import { text, area, number, segmented, toggle, button, iconButton, icon, group, toast, sortable, moved, confirm, sheet, overNote } from '../lib/ui.js'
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
    root.append(h('div', { class: 'form', 'data-native-undo': id === 'mail' }, (make ?? index)()))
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
      link({ label: TITLES.mail, note: () => (mail.changed() ? 'Not saved yet' : s().smtp.host ? 'On' : 'Off'), href: '#/settings/mail', name: 'contact' }),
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

/** Why visitors would not see a picture, or ''. The server only reads it, this window draws it. */
async function unseen(file) {
  const type = /svg/.test(file.type || file.name) ? 'image/svg+xml' : 'image/png', image = new Image(), reader = new FileReader()
  try {
    image.src = await new Promise((ok, no) => { reader.onload = () => ok(reader.result); reader.onerror = no; reader.readAsDataURL(new Blob([file], { type })) })
    await image.decode()
  } catch { return `${file.name} cannot be drawn, so it may be damaged. Nothing was changed.` }
  try {
    const side = 256, by = side / Math.max(image.naturalWidth, image.naturalHeight), canvas = h('canvas', { width: side, height: side }), pen = canvas.getContext('2d')
    pen.drawImage(image, 0, 0, image.naturalWidth * by, image.naturalHeight * by)
    if (!pen.getImageData(0, 0, side, side).data.some((v, i) => i % 4 === 3 && v)) return `${file.name} shows nothing. Nothing was changed.`
  } catch { /* some browsers draw it, but do not say what they drew */ }
  return ''
}

function upload({ kind, label, hint }) {
  const tick = signal(Date.now()), own = signal(false), look = signal('')
  // The server looks at the picture and says how pages show it: 'ink' in the colour of the text, 'plain' as it is.
  const shown = (mine, how) => { own.set(mine); look.set(how ?? '') }
  const changed = (mine, r) => { shown(mine, r.look); tick.set(Date.now()); store.savedTick.update(n => n + 1) }
  const ask = () => fetch(`/${kind}.svg?own=1&t=${tick.peek()}`).then(r => shown(r.status === 200, r.headers.get('X-Phos-Look')), () => {})
  ask()
  // Without an answer nobody knows which one is there. The next thing that is heard from the server is the moment to look.
  let lost = false
  const failed = error => { lost = !error.status; toast(error.message, { kind: 'error', time: 12000 }) }
  effect(() => { store.savedTick(); if (lost) { lost = false; tick.set(Date.now()); ask() } })
  const file = h('input', { type: 'file', accept: '.svg,.png,image/svg+xml,image/png', hidden: true, on: { change: async e => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    if (!/svg|png/.test(f.type || f.name)) { toast('Use an SVG or PNG file.', { kind: 'error' }); return }
    if (!f.size) { toast(`${f.name} is empty, so nothing was changed.`, { kind: 'error' }); return }
    const wrong = await unseen(f)
    if (wrong) { toast(wrong, { kind: 'error' }); return }
    try { changed(true, await api.upload('brand/' + kind, f)); toast(`${label} replaced. Visitors see it now.`) } catch (error) { failed(error) }
  } } })
  const original = () => kind === 'logo' && store.site().identity.logo_look === 'original', inked = () => look() === 'ink' && !original()
  return h('div', { class: 'ui-field' }, h('span', { class: 'ui-label' }, label), file,
    h('div', { class: 'brand' }, h('span', { class: 'brand__box' }, h('img', { alt: '', class: () => (inked() ? 'brand__ink' : ''), src: () => `/${kind}.svg?t=${tick()}` })),
      h('div', { class: 'form__buttons' }, button({ label: 'Choose a file', icon: 'upload', onClick: () => file.click() }),
        () => own() && button({ label: 'Use the Phos one', onClick: async () => { try { changed(false, await api.del('brand/' + kind)) } catch (error) { failed(error) } } }))),
    h('p', { class: 'ui-hint' }, hint, () => (inked() ? ' Pages show this one in the colour of the text.' : kind === 'logo' && (look() === 'plain' || original()) && own() ? ' Pages show this one as it is.' : '')),
    kind === 'logo' && h('div', { hidden: () => !own() || (look() !== 'ink' && !original()) }, toggle({
      label: 'Show its original colours', hint: 'Phos shows a logo of one colour in the colour of the text, so that it can be read on every page. Turn this on to show it exactly as it is in your file. Visitors see the change when you publish.',
      value: original, onInput: on => store.edit('Colours of the logo', s => { at(s).logo_look = on ? 'original' : 'auto' }) })))
}

/** What an earlier version had that the draft has not. */
function left({ deleted, missing }) {
  return (deleted === 1 ? ' One of its photos was deleted since then and is left out.' : deleted ? ` ${deleted} of its photos were deleted since then and are left out.` : '')
    + (missing === 1 ? ' The file of one photo is not in the photos folder right now. Its place is kept, and fills again when the file is back.' : missing ? ` The files of ${missing} photos are not in the photos folder right now. Their places are kept, and fill again when the files are back.` : '')
}

// The mail server is only used once it was saved with its own button. Until then what was typed waits here, whatever the owner
// looks at meanwhile.
const typed = signal({}), mail = {
  now: () => ({ host: '', port: 587, user: '', pass: '', from: '', to: '', ...store.settings().smtp, ...typed() }),
  changed: () => { const has = store.settings().smtp, now = mail.now(); return Object.keys(typed()).some(k => (has[k] ?? '') !== now[k] && !(k === 'port' && !has.host && !now.host)) },
}
store.join({ unsaved: () => untrack(mail.changed), flush: async () => {}, trouble: () => '', apart: () => (mail.changed() ? 'the mail server has a Save button of its own, under Settings' : '') })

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
    const box = h('ul', { class: 'quotes' }, each(list, x => x.id, item => {
      const { id } = item.peek(), get = s => s.social.find(x => x.id === id)
      return h('li', { class: 'quote' },
        h('div', { class: 'quote__side' }, h('button', { type: 'button', class: 'ui-handle', 'data-handle': true, 'aria-label': 'Move this link. Use the arrow keys.' }, icon('drag')),
          iconButton({ label: 'Delete this link', icon: 'trash', onClick: () => { store.edit('Delete a footer link', s => { s.social = s.social.filter(x => x.id !== id) }) } })),
        h('div', { class: 'quote__form' }, text({ label: 'Name', hideLabel: true, placeholder: 'Instagram', ...bind('Name of a footer link', get, 'platform') }), text({ label: 'Address', hideLabel: true, type: 'url', placeholder: 'https://', ...bind('Address of a footer link', get, 'url') })))
    }))
    sortable(box, { onMove: (from, to) => store.edit('Order of footer links', s => { s.social = moved(s.social, from, to) }) })
    return group(null, () => !list().length && h('p', { class: 'ui-hint' }, 'Links to your other places, such as Instagram or a shop. They stand at the end of every page, beside your galleries and the way to write to you.'), box,
      overNote(() => tooMany(list().length, MANY.links, 'link'), 'social-over'),
      button({ label: 'Add a link', icon: 'plus', class: 'row__add', onClick: () => { store.edit('Add a footer link', s => { s.social.push({ id: newId(), platform: '', url: '' }) }); box.lastElementChild?.querySelector('input')?.focus() } }))
  },

  missing: () => {
    const page = s => s.not_found
    return group(null, text({ label: 'Heading', ...bind('Heading of the not found page', page, 'heading') }), area({ label: 'Text', rows: 2, ...bind('Text of the not found page', page, 'text') }),
      text({ label: 'Button', hint: 'Leads to the galleries.', ...bind('Button of the not found page', page, 'button') }))
  },

  mail: () => {
    const { now, changed } = mail
    const f = key => ({ value: () => now()[key], onInput: v => typed.update(d => ({ ...d, [key]: v })) })
    // Nothing tells this window what another one has saved. So it looks when the form opens, and says with what it saves what
    // it had in front of it.
    const look = async () => { const had = store.settings.peek(), r = await api.get('settings'); if (store.settings.peek() === had) store.settings.set(r.settings) }
    look().catch(() => {})
    const save = async () => {
      const sent = typed.peek(), smtp = untrack(now), over = store.settings.peek()
      let r
      try { r = await api.put('settings', { smtp: { ...smtp, port: Math.round(smtp.port) || 587 }, over }) } catch (error) {
        if (error.status === 409) await look()
        throw error
      }
      batch(() => { store.settings.set(r.settings); typed.update(all => Object.fromEntries(Object.entries(all).filter(([k, v]) => sent[k] !== v))) })
    }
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
        button({ label: 'Send a test email', disabled: () => !now().host, onClick: async () => {
          if (untrack(changed)) await save()
          const { settings } = await api.post('settings/test-mail')
          store.settings.set(settings)
          toast(`Sent to ${settings.smtp.to}. It can take a minute to arrive.`)
        } })),
    ]
  },

  versions: () => {
    const read = signal(null), wrong = signal('')
    let timer = 0, serial = 0
    const load = async () => {
      const mine = ++serial
      clearTimeout(timer)
      try {
        const r = await api.get('versions')
        if (mine === serial) batch(() => { read.set(r); wrong.set('') })
      } catch (error) { if (mine === serial) { wrong.set(error.message); timer = setTimeout(load, 4000) } }
    }
    // Every time something is published there is one more, also from another window.
    effect(() => { store.publishedAt(); untrack(load) })
    onStop(() => { serial++; clearTimeout(timer) })
    const restore = async v => {
      const as = store.shown()       // the draft that the question below is about
      if (store.hasDraft.peek() && !(await confirm({ title: 'Replace your draft?', text: 'You have changes that are not published. The earlier version takes their place. Undo can bring them back while this window is open.', action: 'Use this version' }))) return
      const state = await store.restore(v.id, as)
      if (!state) return
      toast(`The version from ${when(v.at)} is now your draft.${left(state.lost)} Publish it to show it to visitors.`, { time: 9000, action: state.step && { label: 'Undo', onClick: () => store.takeBack(state.step) } })
      if (state.lost.unsure) sheet({
        title: 'Look at every photo first', class: 'ui-sheet--small', actions: close => [button({ label: 'I will look', kind: 'primary', onClick: close })],
        content: h('p', { class: 'ui-sheet__text' }, 'Phos no longer knows which photos were moved since this version was published. A place in it can show another photo now than it did then. Look at all of them before you publish.'),
      })
    }
    return [
      h('p', { class: 'ui-hint' }, 'Each time you publish, that version is kept. Using one puts it in your draft, where you can look at it before you publish.'),
      h('div', null, () => read()?.note && h('p', { class: 'mail__full' }, icon('warning'), h('span', null, read().note))),
      h('div', null, () => {
        if (!read()) return h('p', { class: 'ui-hint' }, wrong() ? `Phos cannot say which versions there are right now. ${wrong()}` : 'Looking for versions')
        const { versions: all, live } = read(), row = (at, side) => h('li', { class: 'version' }, h('span', { class: 'version__when' }, When(at)), side), filed = all.some(v => v.id === live)
        if (!all.length && !live) return h('p', null, 'Nothing published yet.')
        return h('ol', { class: 'versions' }, live && !filed && row(store.publishedAt(), h('span', { class: 'version__now' }, 'Visitors see this one, but it is not kept here yet')),
          all.map(v => row(v.at, v.id === live ? h('span', { class: 'version__now' }, 'Visitors see this') : button({ label: 'Use this version', onClick: () => restore(v) }))))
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
    // Photos with the same trouble, and what it is.
    const list = (title, why) => h('div', null, () => {
      const alike = new Map()
      for (const p of photos()) if (p[why]) alike.set(p[why], [...(alike.get(p[why]) ?? []), h('a', { href: `#/photos/${p.id.split('/').map(encodeURIComponent).join('/')}` }, p.file)])
      return alike.size > 0 && [h('p', null, title), h('ul', { class: 'facts__bad' }, [...alike].map(([text, links]) => h('li', null, h('span', { class: 'facts__names' }, links), h('span', { class: 'ui-hint' }, text))))]
    })
    return [
      h('dl', { class: 'facts' }, facts.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
      list('These photos could not be developed:', 'problem'),
      list('Look at the colours of these photos:', 'note'),
      h('p', { class: 'ui-hint' }, 'Photos you copy into the photos folder yourself are found when you look again.'),
      h('div', { class: 'form__buttons' }, button({ label: 'Look for new photos', icon: 'refresh', onClick: async () => { const r = await api.post('library/rescan'); await store.setLibrary(r); toast('The photos folder has been read again') } })),
    ]
  },
}
