// The photo library: every photo on the light table, category by category. Also opens the galleries.
import { h, signal, effect, untrack, onStop } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { saver, shown } from '../lib/saver.js'
import { CATEGORY_NAME, CATEGORY_TEXT } from '../lib/limits.js'
import { button, iconButton, icon, toggle, toast, menu, sortable, sheet, limited, overNote } from '../lib/ui.js'
import { lightTable, plural, picks } from './table.js'
import { itemsOf, dropZone, sizeSlider, rememberedSize, pickPhotos } from './picker.js'
import { jobs, addTo, chooseFiles, retry, dismiss, stopWaiting, notAdded, newName } from './upload.js'
import { categoryPath, movePhotos, deletePhotos, deleteCategory, orderCategories, moveMenu, galleryMenu } from './actions.js'
import { openPhoto } from './photo.js'
import galleries from './galleries.js'

export default {
  title: 'Photos',
  mount: (root, params) => (params.place === 'galleries' ? galleries.mount(root, params) : library(root, params)),
}

const places = new Map()          // category -> how far it was scrolled
const go = slug => { location.hash = slug ? `#/photos/${encodeURIComponent(slug)}` : '#/photos' }
const total = lib => lib.categories.reduce((n, c) => n + c.photos.length, 0)

function library(root, params) {
  const slug = params.id
  // With what the owner changed about it, also while that is still being saved.
  const category = () => saver.view(categoryPath(slug), store.library().categories.find(c => c.slug === slug))
  if (slug && !untrack(category)) { toast('That category no longer exists.'); go(''); return }
  if (slug) effect(() => { if (!category()) untrack(() => { toast('This category no longer exists.'); go('') }) })

  const chosen = picks(), words = signal(''), aimed = signal(''), size = rememberedSize('phos-table-size', 230)
  const stage = h('div', { class: 'lib__stage' })
  const add = async (files, to) => {
    const keys = await addTo(files, to || slug)
    // A folder dropped on the whole library may have made a new category: go and watch it develop.
    const job = keys.length && !slug && jobs.peek().find(j => j.key === keys[0])
    if (job && !to) go(job.category)
  }
  const choose = async folder => add(await chooseFiles({ folder }))
  const open = item => { if (item.job?.phase === 'failed' || !item.id) return; openPhoto(item.id, { ids: () => table.items().filter(i => i.id).map(i => i.id), onClose: id => table.focus(id) }) }

  const table = lightTable({
    label: slug ? untrack(category).name : 'All photos', size, selection: chosen, press: 'open', stage, scroller: stage,
    onOpen: open,
    onRemove: (_, photos) => drop(photos),
    canDrop: (target, items) => items.some(i => i.id && !i.id.startsWith(`${target.dataset.drop}/`)),
    onDrop: async (target, photos, as) => { chosen.set([]); await movePhotos(photos, target.dataset.drop, as) },
  })
  // They stay chosen only when the owner said no.
  const drop = async photos => { if (photos.length && await deletePhotos(photos) !== null) chosen.set([]) }

  // -- Heading ---------------------------------------------------------------

  const top = slug ? categoryTop() : h('div', { class: 'lib__words' }, h('h1', { class: 'head' }, 'All photos'),
    h('p', { class: 'quiet' }, () => { const l = store.library(); return total(l) ? `${plural(total(l), 'photo')} in ${plural(l.categories.length, 'category', 'categories')}` : '' }))

  function categoryTop() {
    // Without what still waits here: `shown` adds that.
    const there = () => store.library().categories.find(c => c.slug === slug), typed = shown(categoryPath(slug), 'name', there), told = shown(categoryPath(slug), 'description', there)
    let before = typed.peek()    // what Escape goes back to
    const put = more => saver.change(categoryPath(slug), more)
    const long = limited(typed, CATEGORY_NAME, 'category-name'), wide = limited(told, CATEGORY_TEXT, 'category-about')
    const name = h('input', { class: 'lib__name head', 'aria-label': 'Name of the category', autocomplete: 'off', ...long.props, on: {
      focus: () => { before = untrack(category)?.name ?? before },
      keydown: e => { if (e.key === 'Enter') name.blur(); if (e.key === 'Escape') { typed.set(before); name.value = before; put({ name: before }); name.blur() } },
      // A category always has a name: an empty field is never saved, and shows the last name again when left.
      input: () => { typed.set(name.value); if (name.value.trim()) put({ name: name.value.trim() }) },
      blur: () => { if (!name.value.trim()) { name.value = untrack(category)?.name || ''; typed.set(name.value) } },
    } })
    const about = h('textarea', { class: 'lib__about', rows: '1', placeholder: 'Describe these photos', 'aria-label': 'Description of the category', ...wide.props, on: {
      keydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); about.blur() } },
      input: () => { told.set(about.value); put({ description: about.value.trim() }); fit() },
    } })
    const fit = () => { about.style.height = 'auto'; about.style.height = `${about.scrollHeight}px` }
    effect(() => { if (name.value !== typed()) name.value = typed() })
    effect(() => { if (about.value !== told()) about.value = told(); requestAnimationFrame(fit) })
    return h('div', { class: 'lib__words', 'data-native-undo': true }, h('h1', { class: 'ui-hidden' }, () => category()?.name), name, overNote(long.over, 'category-nameo'), about, overNote(wide.over, 'category-abouto'),
      h('div', { class: 'lib__facts' }, () => {
        const now = category()
        if (!now) return null
        const cover = store.photo(now.cover) || now.photos.find(p => p.key)
        if (!cover) return null
        return h('button', { class: 'lib__cover', type: 'button', on: { click: chooseCover } },
          cover.key ? h('img', { src: photoUrl(cover, 200), alt: '', style: { objectPosition: `${cover.focus_x}% ${cover.focus_y}%` } }) : h('span', { class: 'lib__cover-none' }), h('span', {}, 'Change cover'))
      }, toggle({ label: 'Offered as a service', value: () => !!category()?.offer_service, onInput: on => { put({ offer_service: on }) } })))
  }
  async function chooseCover() {
    const c = untrack(category), photos = await pickPhotos({ title: `Cover of ${c.name}`, selected: [c.cover], category: slug, only: true, automatic: 'Let Phos choose' })
    if (photos) saver.change(categoryPath(slug), { cover: photos[0]?.id ?? '', cover_print: photos[0]?.print }, { wait: 0 })
  }

  const search = h('input', { class: 'lib-line', type: 'search', 'data-native-undo': true, placeholder: 'Search', 'aria-label': 'Search by title or file name', on: { input: () => words.set(search.value.trim()), keydown: e => { if (e.key === 'ArrowDown') { e.preventDefault(); table.focus() } } } })
  const more = slug && iconButton({ label: 'More', icon: 'more', onClick: e => {
    const order = () => store.library.peek().categories.map(c => c.slug), list = order(), at = list.indexOf(slug)
    // One further than where it is when the owner clicks, however long the menu was open.
    const shift = by => { const next = order(), at = next.indexOf(slug); if (at < 0 || !(at + by in next)) return; next.splice(at + by, 0, ...next.splice(at, 1)); orderCategories(next) }
    menu(e.currentTarget, [
      { label: 'Add a folder', icon: 'upload', onClick: () => { choose(true) } },
      { label: 'Change cover', icon: 'photos', disabled: !untrack(category).photos.length, onClick: () => { chooseCover() } },
      { label: 'Move up', icon: 'up', disabled: at === 0, onClick: () => shift(-1) },
      { label: 'Move down', icon: 'down', disabled: at === list.length - 1, onClick: () => shift(1) },
      '-', { label: 'Delete category', icon: 'trash', danger: true, onClick: async () => { if (await deleteCategory(untrack(category))) go('') } },
    ])
  } })
  const header = h('header', { class: 'lib__top' }, top, h('div', { class: 'lib__tools', hidden: () => !slug && !total(store.library()) && !jobs().length }, search, sizeSlider(size), more,
    button({ label: 'Add photos', kind: 'primary', icon: 'upload', onClick: () => { choose() } })))

  // -- Categories --------------------------------------------------------------

  const list = h('ol', { class: 'lib__list' })
  const rows = new Map()
  effect(() => {
    const all = store.library().categories
    list.replaceChildren(...all.map(c => {
      let row = rows.get(c.slug)
      if (!row) {
        row = h('li', { dataset: { drop: c.slug } },
          h('a', { href: `#/photos/${encodeURIComponent(c.slug)}`, 'aria-current': c.slug === slug ? 'page' : null, draggable: 'false' }, h('span', {}), h('span', { class: 'mark quiet' })),
          h('button', { class: 'ui-handle', type: 'button', dataset: { handle: true }, 'aria-label': 'Reorder' }, icon('drag')))
        rows.set(c.slug, row)
      }
      row.firstChild.firstChild.textContent = c.name
      row.firstChild.lastChild.textContent = String(c.photos.length)
      return row
    }))
  })
  sortable(list, { onMove: (from, to) => { const s = store.library.peek().categories.map(c => c.slug); s.splice(to, 0, ...s.splice(from, 1)); orderCategories(s) } })
  const side = h('nav', { class: 'lib__side', 'aria-label': 'Categories' },
    h('a', { class: 'lib__all', href: '#/photos', 'aria-current': slug ? null : 'page' }, h('span', {}, 'All photos'), h('span', { class: 'mark quiet' }, () => String(total(store.library())))),
    list, button({ label: 'New category', icon: 'plus', class: 'lib__new', onClick: newCategory }))

  function newCategory() {
    sheet({ title: 'New category', content: close => {
      return newName({ label: 'Name', placeholder: 'Weddings', action: 'Create', focus: true, made: slug => { close(); go(slug) } })
    } })
  }

  // -- The table -----------------------------------------------------------------

  const heads = new Map()
  const head = c => {
    if (!heads.has(c.slug)) heads.set(c.slug, h('div', { class: 'lib-table__head', 'aria-hidden': 'true' }, h('a', { href: `#/photos/${encodeURIComponent(c.slug)}`, tabindex: '-1' })))
    const el = heads.get(c.slug)
    el.firstChild.textContent = c.name
    return el
  }
  const empty = h('div', { class: 'lib-empty', hidden: true })
  effect(() => {
    const lib = store.library(), all = jobs(), find = words()
    const groups = lib.categories.filter(c => !slug || c.slug === slug)
      .map(c => ({ key: c.slug, name: c.name, head: slug ? null : head(c), items: itemsOf(c, all, find) })).filter(g => g.items.length)
    table.update(groups)
    empty.hidden = groups.length > 0
    if (!groups.length) untrack(() => empty.replaceChildren(...emptyWords(lib, find)))
  })
  effect(() => {
    // Photos that are gone cannot stay chosen.
    store.library()
    untrack(() => { const ids = chosen(), still = ids.filter(id => store.photo(id)); if (still.length !== ids.length) chosen.set(still) })
  })
  function emptyWords(lib, find) {
    if (find) return [h('p', { class: 'title' }, `Nothing is called “${find}”`), h('p', { class: 'quiet' }, 'Search looks at titles, descriptions and file names.')]
    const first = !total(lib)
    return [
      h('p', { class: 'title' }, first ? 'Put your first photos on the table' : 'This category is empty'),
      h('p', { class: 'quiet' }, first && !slug ? 'Drop photos or whole folders anywhere in this window. A folder can become a category of its own.' : 'Drop photos or a whole folder anywhere in this window, or drag photos here from another category.'),
      h('div', { class: 'lib-empty__acts' }, button({ label: 'Choose photos', kind: 'primary', onClick: () => { choose() } }), button({ label: 'Choose a folder', onClick: () => { choose(true) } })),
    ]
  }

  // -- What is chosen, and what is on its way ---------------------------------------

  const bar = h('div', { class: 'lib-bar lib-bar--dock glass', role: 'toolbar', 'aria-label': 'Chosen photos', hidden: () => !chosen().length },
    h('span', { class: 'lib-bar__count', role: 'status' }, () => plural(chosen().length, 'photo')),
    button({ label: 'Move', onClick: e => { moveMenu(e.currentTarget || e.target.closest('button'), chosen.photos(), () => chosen.set([])) } }),
    button({ label: 'Add to gallery', onClick: e => { galleryMenu(e.currentTarget || e.target.closest('button'), chosen.photos(), () => chosen.set([])) } }),
    button({ label: 'Delete', onClick: () => drop(chosen.photos()) }),
    iconButton({ label: 'Clear', icon: 'close', onClick: () => { chosen.set([]) } }))

  stage.append(header, table.el, empty)
  const page = h('div', { class: 'lib' }, side, stage, bar, tray(),
    h('div', { class: 'lib-drop', 'aria-hidden': 'true' }, () => { const c = store.library().categories.find(c => c.slug === (aimed() || slug)); return c ? `Drop to add to ${c.name}` : 'Drop to add photos, or drop on a category' }))
  onStop(dropZone(page, { onFiles: add, onAim: aimed.set }))
  onStop(() => { places.set(slug, stage.scrollTop); table.destroy() })
  root.append(page)
  table.layout()
  stage.scrollTop = places.get(slug) || 0

  // Files can also be pasted.
  const paste = e => { const files = [...(e.clipboardData?.files || [])]; if (files.length && !e.target.closest('input, textarea')) { e.preventDefault(); add(files.map(file => ({ file, folder: '' }))) } }
  addEventListener('paste', paste)
  onStop(() => removeEventListener('paste', paste))

  const wanted = params.rest?.[0] && `${slug}/${params.rest[0]}`
  if (wanted && untrack(() => store.photo(wanted))) requestAnimationFrame(() => openPhoto(wanted, { ids: () => table.items().filter(i => i.id).map(i => i.id), onClose: id => table.focus(id), linked: true }))
}

/// How the uploads are going, and what could not be added and why.
function tray() {
  let seen = 0
  effect(() => {
    const list = jobs(), busy = list.some(j => !['done', 'failed'].includes(j.phase)), done = list.filter(j => j.phase === 'done')
    if (busy) seen = 1
    else if (seen) {
      seen = 0
      const here = untrack(() => done.map(j => store.photo(j.id))), good = here.filter(p => !p?.problem).length, noted = here.filter(p => p?.note)
      if (good) untrack(() => toast(`${plural(good, 'photo')} added`))
      // Such as one that was saved for print. The owner has the right file at hand now.
      if (noted.length) untrack(() => toast(`${noted[0].file}: ${noted[0].note}${noted.length > 1 ? ` ${noted.length === 2 ? 'Another one is' : `${noted.length - 1} others are`} like that, see Storage in Settings.` : ''}`, { about: 'note', time: 12000 }))
    }
  })
  return h('div', { class: 'lib-tray', role: 'status' }, () => {
    const list = jobs(), bad = list.filter(j => j.phase === 'failed'), away = list.filter(j => j.phase === 'away'), live = list.filter(j => j.phase !== 'failed' && j.phase !== 'away')
    const left = live.filter(j => j.phase !== 'done').length, parts = []
    if (left) parts.push(h('p', { class: 'lib-tray__now glass' }, h('span', {}, left === 1 ? (live.find(j => j.phase !== 'done').phase === 'developing' ? 'Developing the last photo' : 'Adding 1 photo') : `Adding ${plural(left, 'photo')}`),
      h('i', { style: { scale: () => `${live.reduce((n, j) => n + (j.phase === 'done' ? 1 : j.sent() * .8), 0) / live.length} 1` } })))
    if (away.length) parts.push(h('div', { class: 'lib-tray__bad glass glass--pane' },
      h('div', { class: 'lib-tray__head' }, h('strong', {}, 'Phos does not answer'), button({ label: 'Try again', onClick: () => retry() }), button({ label: 'Stop waiting', onClick: stopWaiting })),
      h('p', { class: 'quiet' }, `${away.length === 1 ? `${away[0].name} is` : `${away.length} photos are`} sent again as soon as it does, and not added twice.`)))
    if (bad.length) parts.push(h('div', { class: 'lib-tray__bad glass glass--pane' },
      h('div', { class: 'lib-tray__head' }, h('strong', {}, bad.every(j => j.unsure) ? (bad.length === 1 ? 'One file may be missing' : `${bad.length} files may be missing`) : bad.length === 1 ? 'One file was not added' : `${bad.length} files were not added`),
        bad.some(j => j.again) && button({ label: 'Try again', onClick: () => retry() }), iconButton({ label: 'Dismiss', icon: 'close', onClick: () => dismiss() })),
      h('ul', {}, bad.map(j => h('li', {}, h('span', {}, j.name), h('span', { class: 'quiet' }, j.unsure ? notAdded(j) : j.error))))))
    return parts
  })
}
