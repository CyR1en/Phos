// The home page: what is on it, in which order, and a form for each part.
import { h, each, computed } from '../lib/dom.js'
import { categoryPath } from '../lib/api.js'
import { newId } from '../lib/ids.js'
import { store } from '../lib/store.js'
import { saver } from '../lib/saver.js'
import { text, area, slider, segmented, toggle, button, iconButton, icon, group, menu, moved, sheet, sortable, toast, overNote } from '../lib/ui.js'
import { MANY, tooMany } from '../lib/limits.js'
import { NAMES } from '../lib/canvas.js'
import { bind, photoField, photoListField, sharing, whileThere } from './parts.js'
import { fillScene, filled } from './scenes.js'

const home = s => s.home
const sceneOf = (s, id) => s.home.scenes.find(x => x.id === id)
const go = hash => { location.hash = hash }

export default {
  title: 'Home',
  mount(root, { id }) {
    if (!id) { root.append(...list()); return }
    const kind = id === 'hero' ? 'hero' : store.site.peek().home.sections.find(s => s.id === id)?.kind
    const form = FORMS[kind]
    if (!form) { location.replace('#/home'); return }
    const part = s => s.home.sections.find(x => x.id === id)
    if (kind !== 'hero') whileThere(kind === 'scene' ? 'This scene' : 'This part', part, () => location.replace('#/home'))
    if (kind !== 'hero') root.append(h('div', { class: 'form__slot' }, () => !part(store.site())?.enabled && h('div', { class: 'part-off' }, h('p', null, 'This part is off, so it is not on the page.'),
      button({ label: 'Show it', onClick: () => store.edit(`Show ${nameOf(part(store.site.peek())).toLowerCase()}`, s => { store.there(part(s)).enabled = true }) }))))
    root.append(h('div', { class: 'form', 'data-part': id }, form(id)))
  },
  /** The inspector's heading and way back for a route. */
  head({ id }) {
    if (!id) return { title: 'Home' }
    const name = id === 'hero' || NAMES[id] ? NAMES[id] : sceneOf(store.site(), id)?.name || 'Scene'
    return { title: name, back: '#/home' }
  },
}

// -- The list ------------------------------------------------------------------------------------

const nameOf = s => (s.kind === 'scene' ? sceneOf(store.site(), s.id)?.name || 'Scene' : NAMES[s.kind])

function list() {
  const rows = h('ul', { class: 'rows' }, each(() => store.site().home.sections, s => s.id, item => h('li', { class: 'row', dataset: { off: () => !item().enabled } },
    h('button', { type: 'button', class: 'ui-handle', 'data-handle': true, 'aria-label': () => `Move ${nameOf(item())}. Use the arrow keys.` }, icon('drag')),
    h('a', { class: 'row__name', href: () => (item().kind === 'scene' ? '#/scene/' : '#/home/') + encodeURIComponent(item().id) },
      h('span', { class: 'row__label' }, () => nameOf(item())), h('span', { class: 'row__note' }, () => note(item()))),
    () => item().kind === 'scene' && iconButton({ label: 'More for this scene', icon: 'more', onClick: e => { sceneMenu(e.currentTarget, item.peek().id) } }),
    h('input', { type: 'checkbox', role: 'switch', class: 'ui-switch', 'aria-label': () => `Show ${nameOf(item())}`, checked: () => item().enabled,
      on: { change: e => { const on = e.target.checked; const { id } = item.peek(); store.edit(`${on ? 'Show' : 'Hide'} ${nameOf(item.peek()).toLowerCase()}`, s => { store.one(s.home.sections, id).enabled = on }) } } }))))
  sortable(rows, { onMove: (from, to) => store.edit('Order of the home page', s => { s.home.sections = moved(s.home.sections, from, to) }) })
  return [
    start,
    h('div', { class: 'row row--first' }, h('a', { class: 'row__name', href: '#/home/hero' }, h('span', { class: 'row__label' }, NAMES.hero), h('span', { class: 'row__note' }, () => store.site().home.hero.heading))),
    rows,
    button({ label: 'Add a scene', icon: 'plus', class: 'row__add', onClick: addScene }),
    sharing({ what: 'Home', at: home, description: () => store.site().home.hero.text, photo: () => store.site().home.hero.photos[0] }),
  ].map(x => (typeof x === 'function' ? h('div', { class: 'form__slot' }, x) : x))
}

/** What a new owner does next, one step at a time. Nothing once the page has its photos. */
function start() {
  const step = (title, text, act) => h('div', { class: 'start' }, h('h2', { class: 'ui-group__title' }, title), h('p', null, text), act)
  if (!store.library().categories.some(c => c.photos.length)) {
    return step('Start with your photos', 'Add some, and most of this page fills itself.', button({ label: 'Add photos', icon: 'upload', kind: 'primary', onClick: () => go('#/photos') }))
  }
  const { sections, scenes } = store.site().home
  const waiting = scenes.find(s => s.desktop.length && !filled(s) && sections.some(x => x.id === s.id && x.enabled))
  return waiting && step('Your scene waits for photos', 'Visitors fly through it as they scroll. Until it has photos they do not see it.', button({ label: 'Fill it with my photos', icon: 'photos', kind: 'primary', onClick: () => fill(waiting.id) }))
}

function fill(id) {
  if (fillScene(id)) toast('The scene has photos', { action: { label: 'Arrange them', onClick: () => go('#/scene/' + id) }, time: 8000 })
}

function note(s) {
  const { home, about } = store.site()
  if (s.kind === 'scene') { const n = filled(sceneOf(store.site(), s.id)); return n ? (n === 1 ? '1 photo' : `${n} photos`) : 'Empty, so visitors do not see it' }
  if (s.kind === 'intro') return home.intro || 'Empty, so visitors do not see it'
  if (s.kind === 'words') return home.words.items.length ? (home.words.items.length === 1 ? '1 quote' : `${home.words.items.length} quotes`) : 'No quotes yet'
  if (s.kind === 'work') return home.work.photos.length ? `${home.work.photos.length} photos` : 'A mix from every category'
  if (s.kind === 'collections') return home.collections.items.length ? `${home.collections.items.length} chosen` : 'Every category'
  if (s.kind === 'services') { const n = store.library().categories.filter(c => c.offer_service).length; return n ? `${n} offered` : 'Nothing offered yet' }
  if (s.kind === 'invite') return home.invite.heading
  return ''
}

// -- Scenes --------------------------------------------------------------------------------------

function freeId(s) {
  const taken = new Set([...s.home.scenes.map(x => x.id), ...s.home.sections.map(x => x.id)])
  let n = 1
  while (taken.has('scene-' + n)) n++
  return 'scene-' + n
}

function addScene() {
  const id = freeId(store.site.peek())
  store.edit('Add a scene', s => {
    s.home.scenes.push({ id, name: 'New scene', caption: '', text: '', intensity: 'dramatic', length: 'standard', atmosphere: 'stars', mobile: [], desktop: [] })
    const invite = s.home.sections.findIndex(x => x.kind === 'invite')
    s.home.sections.splice(invite < 0 ? s.home.sections.length : invite, 0, { id, kind: 'scene', enabled: true })
  })
  go('#/scene/' + id)
}

function sceneMenu(anchor, id) {
  menu(anchor, [
    { label: 'Arrange photos', icon: 'scene', onClick: () => go('#/scene/' + id) },
    { label: 'Edit words', icon: 'edit', onClick: () => go('#/home/' + id) },
    { label: 'Rename', icon: 'tag', onClick: () => rename(id) },
    { label: 'Duplicate', icon: 'duplicate', onClick: () => duplicate(id) },
    '-',
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(id) },
  ])
}

function rename(id) {
  sheet({
    title: 'Rename the scene', class: 'ui-sheet--small',
    content: close => {
      whileThere('This scene', s => sceneOf(s, id), close)
      return h('form', { class: 'form', on: { submit: e => { e.preventDefault(); close() } } }, text({ label: 'Name', hint: 'Only you see this name.', ...bind('Rename a scene', s => sceneOf(s, id), 'name') }))
    },
    actions: close => button({ label: 'Done', kind: 'primary', onClick: close }),
  })
}

function duplicate(id) {
  store.edit('Duplicate a scene', s => {
    const copy = structuredClone(store.one(s.home.scenes, id))
    copy.id = freeId(s)
    copy.name += ' copy'
    s.home.scenes.splice(s.home.scenes.findIndex(x => x.id === id) + 1, 0, copy)
    s.home.sections.splice(s.home.sections.findIndex(x => x.id === id) + 1, 0, { id: copy.id, kind: 'scene', enabled: true })
  })
}

function remove(id) {
  const name = sceneOf(store.site.peek(), id)?.name || 'Scene'
  if (location.hash.endsWith('/' + id)) go('#/home')
  const step = store.act('Delete a scene', s => {
    store.one(s.home.scenes, id)
    s.home.scenes = s.home.scenes.filter(x => x.id !== id)
    s.home.sections = s.home.sections.filter(x => x.id !== id)
  })
  if (step) toast(`${name} deleted`, { action: { label: 'Undo', onClick: () => store.takeBack(step) } })
}

// -- Forms ---------------------------------------------------------------------------------------


const FORMS = {
  hero: () => {
    const at = s => s.home.hero
    // Each group shows its own moment on the page: the words at the top, the photos hanging around after stepping back.
    const moment = (at, ...groups) => h('div', { class: 'form__moment', dataset: { at } }, groups)
    return [
      moment('0', group(null,
        text({ label: 'Heading', ...bind('Heading on the first screen', at, 'heading') }),
        area({ label: 'Text', rows: 2, ...bind('Text on the first screen', at, 'text') }))),
      moment('.8', group('Photos',
        photoListField({ label: 'Photos', hideLabel: true, title: 'Photos for the first screen', limit: MANY.hero, hint: 'The first one fills the screen. Up to five more hang around it. Phos chooses the ones you leave out.', ...bind('Photos on the first screen', at, 'photos') }),
        segmented({
          label: 'When scrolling', options: [{ value: 'step-back', label: 'Step back' }, { value: 'still', label: 'Stay still' }],
          hint: 'Stepping back shows the photo hanging among the others.',
          ...bind('Scrolling on the first screen', at, 'effect'), value: () => (at(store.site()).effect === 'still' ? 'still' : 'step-back'),
        }))),
      moment('0', group(null,
        slider({ label: 'Fade the photo', hint: 'Turn it up if the words are hard to read. A bright photo fades to light behind them, any other to dark.', min: 0, max: 1, step: 0.05, format: v => `${Math.round(v * 100)}%`, ...bind('Fading of the first screen', at, 'dim') })),
      group('Buttons',
        text({ label: 'To the galleries', ...bind('Gallery button', at, 'primary') }),
        text({ label: 'To the contact page', hint: 'A button without words is left out.', ...bind('Contact button', at, 'secondary') }))),
    ]
  },
  intro: () => group(null, area({ label: 'A sentence or two about how you work', hint: 'Set very large, so shorter is stronger. Empty hides this part.', rows: 4, ...bind('Introduction', home, 'intro') })),
  scene: id => {
    const at = s => sceneOf(s, id)
    return [
      h('div', { class: 'form__lead form__buttons' }, button({ label: 'Arrange photos', icon: 'scene', kind: 'primary', onClick: () => go('#/scene/' + id) }),
        () => { const s = at(store.site()); return s?.desktop.length > 0 && !filled(s) && store.library().categories.some(c => c.photos.length) && button({ label: 'Fill it with my photos', icon: 'photos', onClick: () => fill(id) }) }),
      // These appear at the end of the flight, so that is what the page shows while they are written.
      h('div', { class: 'ui-group', dataset: { at: '.97' } },
        area({ label: 'Words after the last photo', rows: 2, ...bind('Scene words', at, 'text') }),
        text({ label: 'Smaller line below', ...bind('Scene caption', at, 'caption') })),
      // The same names and choices as in the scene editor.
      group(null,
        segmented({ label: 'Flight', options: [{ value: 'subtle', label: 'Subtle' }, { value: 'balanced', label: 'Even' }, { value: 'dramatic', label: 'Full' }], ...bind('Scene flight', at, 'intensity') }),
        segmented({ label: 'Length', options: [{ value: 'short', label: 'Short' }, { value: 'standard', label: 'Medium' }, { value: 'long', label: 'Long' }], ...bind('Scene length', at, 'length') }),
        segmented({ label: 'In the air', options: [{ value: 'none', label: 'Clear' }, { value: 'stars', label: 'Dust' }, { value: 'vignette', label: 'Dusk' }], ...bind('Scene air', at, 'atmosphere') })),
      group(null, text({ label: 'Name, only for you', ...bind('Scene name', at, 'name') }),
        h('div', { class: 'form__buttons' }, button({ label: 'Duplicate', icon: 'duplicate', onClick: () => { duplicate(id) } }), button({ label: 'Delete', icon: 'trash', kind: 'danger', onClick: () => { remove(id) } }))),
    ]
  },
  work: () => {
    const at = s => s.home.work
    return group(null,
      text({ label: 'Heading', ...bind('Selected work heading', at, 'heading') }),
      area({ label: 'Text', rows: 2, ...bind('Selected work text', at, 'text') }),
      photoListField({ label: 'Photos', title: 'Photos for selected work', limit: MANY.work, hint: 'Leave this empty to show a mix from every category.', ...bind('Selected work photos', at, 'photos') }))
  },
  collections,
  services: () => {
    const at = s => s.home.services
    return [
      group(null, text({ label: 'Heading', ...bind('Services heading', at, 'heading') }), area({ label: 'Text', rows: 3, ...bind('Services text', at, 'text') })),
      group('What you offer', h('p', { class: 'ui-hint' }, 'Each category you offer is listed with its name and description. This is saved with your photos, so visitors see it at once.'),
        () => !store.library().categories.length && h('p', null, 'You have no categories yet. ', h('a', { href: '#/photos' }, 'Add photos'), ' to make the first one.'),
        h('div', null, each(() => store.library().categories, c => c.slug, c => toggle({ label: () => c().name, value: () => saver.view(categoryPath(c().slug), c()).offer_service, onInput: on => offer(c.peek().slug, on) })))),
    ]
  },
  words,
  invite: () => {
    const at = s => s.home.invite
    return group(null,
      text({ label: 'Heading', ...bind('Invitation heading', at, 'heading') }),
      area({ label: 'Text', rows: 2, ...bind('Invitation text', at, 'text') }),
      text({ label: 'Button', hint: 'Leads to the contact page.', ...bind('Invitation button', at, 'button') }),
      photoField({ label: 'Photo', hint: 'Leave this empty to use the last photo from the first screen.', ...bind('Invitation photo', at, 'photo') }))
  },
}

const offer = (slug, on) => saver.change(categoryPath(slug), { offer_service: on }, { wait: 0 })

function collections() {
  const at = s => s.home.collections
  const sources = computed(() => [
    ...store.library().categories.map(c => ({ kind: 'category', slug: c.slug, name: c.name, text: c.description })),
    ...store.site().galleries.map(g => ({ kind: 'gallery', slug: g.slug, name: g.name, text: g.description })),
  ])
  const sourceOf = i => sources().find(s => s.kind === i.kind && s.slug === i.slug)
  const items = () => at(store.site()).items
  const same = (a, b) => a.kind === b.kind && a.slug === b.slug
  const rows = h('ul', { class: 'rows' }, each(items, i => i.kind + '/' + i.slug, item => h('li', { class: 'row' },
    h('button', { type: 'button', class: 'ui-handle', 'data-handle': true, 'aria-label': 'Move. Use the arrow keys.' }, icon('drag')),
    h('button', { type: 'button', class: 'row__name', on: { click: () => reword(item.peek()) } },
      h('span', { class: 'row__label' }, () => item().title || sourceOf(item())?.name || item().slug),
      h('span', { class: 'row__note' }, () => (sourceOf(item()) ? (item().kind === 'gallery' ? 'Gallery' : 'Category') : 'No longer exists'))),
    iconButton({ label: 'Take out', icon: 'close', onClick: () => { store.edit('Take out a collection', s => { at(s).items = at(s).items.filter(x => !same(x, item.peek())) }) } }))))
  sortable(rows, { onMove: (from, to) => store.edit('Order of collections', s => { at(s).items = moved(at(s).items, from, to) }) })
  const add = e => {
    const left = sources.peek().filter(s => !at(store.site.peek()).items.some(i => same(i, s)))
    if (!left.length) return toast('Everything you have is already in the list.')
    menu(e.currentTarget, left.map(s => ({ label: s.name, icon: s.kind === 'gallery' ? 'galleries' : 'folder', onClick: () => store.edit('Add a collection', d => { at(d).items.push({ kind: s.kind, slug: s.slug, title: '', text: '' }) }) })))
  }
  const reword = item => sheet({
    title: sources.peek().find(s => same(s, item))?.name || item.slug, class: 'ui-sheet--small',
    content: close => {
      const find = s => at(s).items.find(x => same(x, item))
      whileThere('This collection', find, close)
      const from = sources.peek().find(s => same(s, item))
      return h('div', { class: 'form' }, text({ label: 'Name on the home page', placeholder: from?.name, ...bind('Name of a collection', find, 'title') }), area({ label: 'Text', placeholder: from?.text, rows: 2, ...bind('Text of a collection', find, 'text') }))
    },
    actions: close => button({ label: 'Done', kind: 'primary', onClick: close }),
  })
  return [
    group(null, text({ label: 'Heading', ...bind('Collections heading', at, 'heading') })),
    group('What is shown',
      segmented({
        label: 'What is shown', hideLabel: true, options: [{ value: 'all', label: 'Every category' }, { value: 'mine', label: 'My choice' }],
        value: () => (items().length ? 'mine' : 'all'),
        onInput: v => store.edit('What collections show', s => { at(s).items = v === 'all' ? [] : store.library.peek().categories.map(c => ({ kind: 'category', slug: c.slug, title: '', text: '' })) }),
      }),
      () => items().length > 0 && [rows, button({ label: 'Add', icon: 'plus', class: 'row__add', onClick: add })]),
  ]
}

function words() {
  const at = s => s.home.words
  const box = h('ul', { class: 'quotes' }, each(() => at(store.site()).items, q => q.id, item => {
    const { id } = item.peek(), get = s => at(s).items.find(q => q.id === id)
    const remove = () => {
      const step = store.act('Delete a quote', s => { at(s).items = at(s).items.filter(q => q.id !== id) })
      if (step) toast('Quote deleted', { action: { label: 'Undo', onClick: () => store.takeBack(step) } })
    }
    return h('li', { class: 'quote' },
      h('div', { class: 'quote__side' }, h('button', { type: 'button', class: 'ui-handle', 'data-handle': true, 'aria-label': 'Move this quote. Use the arrow keys.' }, icon('drag')),
        iconButton({ label: 'Delete this quote', icon: 'trash', onClick: remove })),
      h('div', { class: 'quote__form' },
        area({ label: 'Quote', hideLabel: true, placeholder: 'What they said', rows: 2, ...bind('A quote', get, 'quote') }),
        h('div', { class: 'form__two' }, text({ label: 'Name', hideLabel: true, placeholder: 'Name', ...bind('Name under a quote', get, 'author') }), text({ label: 'Who they are', hideLabel: true, placeholder: 'Who they are', ...bind('Line under a quote', get, 'role') })),
        photoField({ label: 'Photo next to it', hint: 'Leave this empty and Phos picks one that fits.', ...bind('Photo next to a quote', get, 'photo') })))
  }))
  sortable(box, { onMove: (from, to) => store.edit('Order of quotes', s => { at(s).items = moved(at(s).items, from, to) }) })
  return [
    group(null, text({ label: 'Heading', hint: 'You can leave this empty. The quotes speak for themselves.', ...bind('Kind words heading', at, 'heading') })),
    group('Quotes', box, overNote(() => tooMany(at(store.site()).items.length, MANY.quotes, 'quote'), 'quotes-over'), button({ label: 'Add a quote', icon: 'plus', class: 'row__add', onClick: () => {
      store.edit('Add a quote', s => { at(s).items.push({ id: newId(), quote: '', author: '', role: '', photo: '' }) })
      box.lastElementChild?.querySelector('textarea')?.focus()
    } })),
  ]
}
