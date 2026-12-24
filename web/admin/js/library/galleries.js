// Galleries: sets of photos picked from any category. They are part of the Site document, so every
// change here can be undone and reaches visitors with Publish.
import { h, signal, effect, untrack, onStop, each, batch } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { button, iconButton, icon, text, area, toggle, toast, confirm, sortable, overNote } from '../lib/ui.js'
import { MANY, tooMany } from '../lib/limits.js'
import { lightTable, plural, picks } from './table.js'
import { pickPhotos, photoField, listItems, reorder, sizeSlider, rememberedSize, dropZone } from './picker.js'
import { addTo } from './upload.js'
import { createGallery, slugFor } from './actions.js'
import { openPhoto } from './photo.js'
import { typedInto } from '../panels/parts.js'

export default { title: 'Galleries', mount: (root, params) => (params.id ? gallery(root, params.id) : index(root)) }

const link = slug => `#/galleries/${encodeURIComponent(slug)}`
const address = slug => `${location.origin}/galleries/${encodeURIComponent(slug)}/`
const make = () => { location.hash = link(createGallery('New gallery')) }

// Addresses the owner typed, remembered on this device: those never follow the name again.
const TYPED = 'phos-gallery-addresses'
const typedOnes = () => { try { return JSON.parse(localStorage.getItem(TYPED)) || [] } catch { return [] } }
const rememberTyped = slug => { try { localStorage.setItem(TYPED, JSON.stringify([...new Set([...typedOnes(), slug])].slice(-200))) } catch { /* private window */ } }

function index(root) {
  const list = h('ol', { class: 'lib-reels' }, each(() => store.site().galleries, g => g.id, g => h('li', {},
    h('button', { class: 'ui-handle', type: 'button', dataset: { handle: true }, 'aria-label': () => `Reorder ${g().name}` }, icon('drag')),
    h('a', { href: () => link(g().slug), draggable: 'false' },
      h('span', { class: 'lib-reels__words' }, h('span', { class: 'lib-reels__name' }, () => g().name || g().slug), h('span', { class: 'quiet' }, () => (g().photos.length ? plural(g().photos.length, 'photo') : 'No photos yet') + (g().unlisted ? ', unlisted' : ''))),
      h('span', { class: 'lib-reels__strip' }, () => reel(g()).map(p => h('img', { src: photoUrl(p, 480), alt: '', loading: 'lazy', draggable: 'false', style: { aspectRatio: String(p.width / p.height), '--tone': p.tone } })))))))
  sortable(list, { onMove: (from, to) => store.edit('Order of galleries', d => { d.galleries.splice(to, 0, ...d.galleries.splice(from, 1)) }) })
  root.append(h('div', { class: 'lib lib--single' }, h('div', { class: 'lib__stage' },
    h('header', { class: 'lib__top' }, h('div', { class: 'lib__words' }, h('h1', { class: 'head' }, 'Galleries'), h('p', { class: 'quiet' }, 'Sets of photos from any category, each with an address of its own.')),
      h('div', { class: 'lib__tools', hidden: () => !store.site().galleries.length }, button({ label: 'New gallery', kind: 'primary', icon: 'plus', onClick: () => { make() } }))),
    list,
    () => (store.site().galleries.length ? null : !store.library().categories.some(c => c.photos.length) ? h('div', { class: 'lib-empty' }, h('p', { class: 'title' }, 'Galleries start with photos'), h('p', { class: 'quiet' }, 'Add photos first. Then you can put any of them together here, for your site or for one client.'), button({ label: 'Add photos', kind: 'primary', onClick: () => { location.hash = '#/photos' } })) : h('div', { class: 'lib-empty' }, h('p', { class: 'title' }, 'Make a set for someone'), h('p', { class: 'quiet' }, 'Choose photos from any category and put them in order. List the gallery on your site, or keep it unlisted and send its link to a client.'), button({ label: 'Make a gallery', kind: 'primary', onClick: () => { make() } }))))))
}
// The cover first, when it is one of them. It can also be a photo that is not in the gallery.
const reel = g => [...new Set([g.photos.includes(g.cover) && g.cover, ...g.photos])].map(id => id && store.photo(id)).filter(p => p?.key).slice(0, 14)

function gallery(root, start) {
  const slug = signal(start), found = store.site.peek().galleries.find(g => g.slug === start)
  if (!found) { toast('That gallery no longer exists.'); location.hash = '#/galleries'; return }
  // Its address can change, also through undo, and another gallery can get the one it had.
  const { id } = found, mine = g => g.id === id, now = () => store.site().galleries.find(mine)

  // In one go, or the page would follow an address that is not in the site yet.
  const edit = (what, fn, photos) => batch(() => store.edit(what, d => fn(store.one(d.galleries, id), d), photos))
  let deleted = false
  // Visitors can already open this address.
  const visible = () => !!store.live()?.galleries.some(g => g.slug === slug())
  effect(() => {
    const g = now()
    if (!g) { if (!deleted) untrack(() => toast('This gallery is not in your site any more.')); return void (location.hash = '#/galleries') }
    if (g.slug !== slug.peek()) untrack(() => { slug.set(g.slug); history.replaceState(null, '', link(g.slug)) })
  })

  const taken = site => [...site.galleries.filter(g => !mine(g)).map(g => g.slug), ...store.library.peek().categories.map(c => c.slug)]
  const readdress = (g, site, next) => {
    for (const item of site.home.collections.items) if (item.kind === 'gallery' && item.slug === g.slug) item.slug = next
    g.slug = next
    slug.set(next)
    history.replaceState(null, '', link(next))
  }
  const rename = name => typedInto('Gallery name', edit('Gallery name', (g, site) => {
    // The address follows the name until it is typed by hand or visitors may already have the link.
    const follows = !untrack(visible) && !typedOnes().includes(g.slug) && g.slug === slugFor(g.name, taken(site))
    g.name = name
    if (follows && name.trim()) readdress(g, site, slugFor(name, taken(site)))
  }), name)

  // -- The form ---------------------------------------------------------------
  const typed = signal(null), note = signal('')
  const slugField = text({ label: 'Address', value: () => typed() ?? now()?.slug, onInput: v => typed.set(v), spellcheck: 'false' })
  // It counts once the owner leaves it.
  Object.assign(slugField.querySelector('input').dataset, { late: '', nativeUndo: '' })
  slugField.addEventListener('change', () => {
    const wish = typed.peek()
    typed.set(null)
    if (wish == null || !wish.trim()) return
    edit('Gallery address', (g, site) => {
      const next = slugFor(wish.trim(), [], { typed: true }), free = slugFor(wish.trim(), taken(site), { typed: true })
      note.set(free !== next ? `“${next}” is taken by another gallery or category, so this one is “${free}”.` : '')
      if (free !== g.slug) readdress(g, site, free)
      rememberTyped(free)
    })
  })
  const copy = async () => {
    try { await navigator.clipboard.writeText(address(slug.peek())); toast('Link copied') } catch { toast('The browser did not allow copying. Select the link and copy it.', { kind: 'error' }) }
  }
  const back = () => h('a', { class: 'lib__back', href: '#/galleries' }, icon('left'), 'All galleries')
  const form = h('div', { class: 'lib__side lib__side--form' },
    back(),
    text({ label: 'Name', value: () => now()?.name, onInput: rename }),
    area({ label: 'Description', value: () => now()?.description, onInput: v => typedInto('Gallery description', edit('Gallery description', g => { g.description = v }), v), rows: 3 }),
    photoField({ label: 'Cover', empty: 'The first photo is the cover', automatic: 'Use the first photo', value: () => now()?.cover || '', onInput: (id, photos) => edit('Gallery cover', g => { g.cover = id }, photos) }),
    toggle({ label: 'Unlisted', hint: 'An unlisted gallery opens only from its link and appears nowhere on your site.', value: () => !!now()?.unlisted, onInput: on => edit(on ? 'Unlist gallery' : 'List gallery', g => { g.unlisted = on }) }),
    slugField,
    h('div', { class: 'lib-share' }, h('p', { class: 'ui-hint' }, () => note() || null), h('output', { class: 'lib-share__link' }, () => address(slug())),
      h('div', { class: 'photo-field__acts' }, button({ label: 'Copy link', onClick: copy }),
        button({ label: 'Open the page', onClick: () => { window.open(`/galleries/${encodeURIComponent(slug.peek())}/?preview=draft`, '_blank', 'noopener') } })),
      h('p', { class: 'ui-hint' }, () => (visible() ? null : 'Visitors can open this link once you publish.'))),
    h('div', {}, button({ label: 'Delete gallery', kind: 'danger', onClick: async () => {
      const { name } = untrack(now)
      if (!await confirm({ title: `Delete ${name || 'this gallery'}?`, text: 'The photos stay in their categories. Undo brings the gallery back.', action: 'Delete gallery', danger: true })) return
      const g = store.site.peek().galleries.find(mine)
      deleted = true
      location.hash = '#/galleries'
      if (g) store.edit(`Delete ${name || 'gallery'}`, d => { d.galleries = d.galleries.filter(x => !mine(x)); d.home.collections.items = d.home.collections.items.filter(i => i.kind !== 'gallery' || i.slug !== g.slug) })
    } })))

  // -- The photos, in order -----------------------------------------------------
  const chosen = picks(), size = rememberedSize('phos-gallery-size', 220), stage = h('div', { class: 'lib__stage' })
  const place = key => table.items().findIndex(i => i.key === key)
  const remove = ids => { const n = ids.length; edit(n === 1 ? 'Remove a photo from the gallery' : `Remove ${n} photos from the gallery`, g => { g.photos = g.photos.filter(id => !ids.includes(id)); if (ids.includes(g.cover)) g.cover = '' }); chosen.set([]) }
  const table = lightTable({
    label: 'Photos of the gallery, in order', size, selection: chosen, stage, scroller: stage,
    onOpen: item => item.photo && openPhoto(item.id, { ids: () => table.items().filter(i => i.photo).map(i => i.id), onClose: id => { history.replaceState(null, '', link(slug.peek())); table.focus(id) } }),
    onRemove: items => remove(items.map(i => i.id)),
    onReorder: (keys, index) => edit('Order of photos', g => { g.photos = reorder(g.photos, keys.map(place), index) }),
  })
  table.el.setAttribute('aria-description', 'Option or Alt with an arrow key moves a photo, Delete takes it out')
  const choose = async () => {
    const photos = await pickPhotos({ title: `Photos in ${untrack(now).name || 'the gallery'}`, multiple: true, selected: () => now()?.photos ?? [] }), ids = photos?.map(p => p.id)
    if (ids) edit('Photos of the gallery', x => { if (x.photos.includes(x.cover) && !ids.includes(x.cover)) x.cover = ''; x.photos = ids }, photos)
  }
  const empty = h('div', { class: 'lib-empty', hidden: () => !!now()?.photos.length }, h('p', { class: 'title' }, 'No photos in this gallery'), h('p', { class: 'quiet' }, 'Choose them from any category, in the order you want to show them. You can also drop new files here.'), button({ label: 'Choose photos', kind: 'primary', onClick: () => { choose() } }))
  effect(() => { const g = now(); if (g) { const items = listItems(g.photos); untrack(() => table.update([{ key: 'all', items }])) } })
  const bar = h('div', { class: 'lib-bar lib-bar--dock glass', role: 'toolbar', 'aria-label': 'Chosen photos', hidden: () => !chosen().length },
    h('span', { class: 'lib-bar__count', role: 'status' }, () => plural(chosen().length, 'photo')),
    button({ label: 'Use as cover', disabled: () => chosen().length !== 1, onClick: () => { const photos = chosen.photos(); edit('Gallery cover', g => { g.cover = photos[0].id }, photos); chosen.set([]); toast('Cover changed') } }),
    button({ label: 'Take out', onClick: () => remove(chosen.peek()) }),
    iconButton({ label: 'Clear', icon: 'close', onClick: () => { chosen.set([]) } }))
  stage.append(back(), h('header', { class: 'lib__top' },
    h('div', { class: 'lib__words' }, h('h1', { class: 'head' }, () => now()?.name || 'Gallery'), h('p', { class: 'quiet' }, () => { const n = now()?.photos.length; return n ? `${plural(n, 'photo')}${n > 1 ? (matchMedia('(hover: none)').matches ? '. Hold and drag one to change the order.' : '. Drag to change the order.') : ''}` : '' })),
    h('div', { class: 'lib__tools' }, sizeSlider(size), button({ label: 'Choose photos', kind: 'primary', onClick: () => { choose() } }))), overNote(() => tooMany(now()?.photos.length ?? 0, MANY.gallery, 'photo'), 'gallery-over'), table.el, empty)

  // On a phone the whole page scrolls, not the light table.
  const page = h('div', { class: 'lib' }, form, stage, bar, h('div', { class: 'lib-drop', 'aria-hidden': 'true' }, 'Drop to add to this gallery'))
  // They go into a category first, then into the gallery as soon as the server has them, wherever the owner is by then.
  onStop(dropZone(page, { onFiles: files => addTo(files, '', { gallery: id }) }))
  onStop(() => table.destroy())
  root.append(page)
  table.layout()
}
