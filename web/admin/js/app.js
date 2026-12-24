// Starts the admin: session, shell, routes, keyboard.
//
// Routes are `#/place/id`. A place is a module with `export default { title, mount(root, params) }`;
// mount returns an unmount function (optional: effects created while mounting stop by themselves).
// params = { place, id, rest: [...], query: URLSearchParams }, all decoded.
//
// Two kinds of place:
//   panel   mounted in the inspector next to the live page
//   whole   (scene/editor.js, library/index.js) `root` fills the window. The dock floats over its lower
//           edge, so keep var(--admin-bottom) free there; root already starts below the phone's top bar.
// library/index.js serves #/photos, #/photos/CATEGORY, #/galleries and #/galleries/SLUG: look at
// params.place. The editor gets #/scene/ID. Go somewhere with `location.hash = '#/scene/scene-1'`.

import { h, signal, mount } from './lib/dom.js'
import { api, onSignedOut } from './lib/api.js'
import { store } from './lib/store.js'
import { finishTyping } from './lib/ui.js'
import { signIn } from './panels/signin.js'
import { shell } from './panels/shell.js'

export const PLACES = {
  home: { label: 'Home', icon: 'home', load: () => import('./panels/home.js'), page: '/' },
  scene: { label: 'Scene', icon: 'scene', load: () => import('./scene/editor.js'), whole: true },
  photos: { label: 'Photos', icon: 'photos', load: () => import('./library/index.js'), whole: true },
  galleries: { label: 'Galleries', icon: 'galleries', load: () => import('./library/index.js'), whole: true },
  about: { label: 'About', icon: 'about', load: () => import('./panels/about.js'), page: '/about/' },
  contact: { label: 'Contact', icon: 'contact', load: () => import('./panels/contact.js'), page: '/contact/' },
  look: { label: 'Look', icon: 'look', load: () => import('./panels/look.js') },
  inbox: { label: 'Inbox', icon: 'inbox', load: () => import('./panels/inbox.js') },
  settings: { label: 'Settings', icon: 'settings', load: () => import('./panels/settings.js') },
}

const app = document.getElementById('app')
export const route = signal(read())
addEventListener('hashchange', () => route.set(read()))

function decoded(s) { try { return decodeURIComponent(s) } catch { return s } }
function read() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?')
  const [place = '', ...rest] = path.split('/').filter(Boolean).map(decoded)
  return { place: PLACES[place] ? place : 'home', id: rest[0] ?? '', rest: rest.slice(1), query: new URLSearchParams(query) }
}

// A session that ends while working asks for the password on top of everything, and carries on.
let asking = null
onSignedOut(() => (asking ??= signIn({ again: true }).finally(() => { asking = null })))

addEventListener('beforeunload', e => { finishTyping(); if (store.site() && store.unsaved()) { store.flush(); e.preventDefault() } })
// Phones close a page without asking. Being put away is the last thing they tell it.
addEventListener('visibilitychange', () => { if (document.hidden && store.site()) { finishTyping(); store.flush() } })

async function start() {
  const session = await api.get('session')
  if (!session.signed_in) await signIn({ name: session.name, configured: session.configured })
  await store.load()
  mount(app, () => shell({ places: PLACES, route }))
}

start().catch(error => {
  app.replaceChildren(h('div', { class: 'stop' }, h('h1', { class: 'head' }, 'The admin did not start'), h('p', { class: 'quiet' }, error.message),
    h('button', { class: 'ui-button ui-button--primary', on: { click: () => location.reload() } }, 'Try again')))
  console.error(error)
})
