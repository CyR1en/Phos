// What can be done to photos and categories, with the words that go with it.
import { api, photoPath as path, categoryPath } from '../lib/api.js'
import { store } from '../lib/store.js'
import { saver } from '../lib/saver.js'
import { toast, confirm, menu } from '../lib/ui.js'
import { plural, photoName } from './table.js'
import { createCategory, renamed } from './upload.js'
import { usesOfAll, listed } from './uses.js'

export { path, categoryPath }
export const categoryOf = slug => store.library().categories.find(c => c.slug === slug)
const untracked = slug => store.library.peek().categories.find(c => c.slug === slug)
export const failed = error => { toast(error.message, { kind: 'error' }) }

/// Changes a category, after whatever else is being saved about it. True once the server has it.
export async function patchCategory(slug, change) {
  saver.change(categoryPath(slug), change, { wait: 0 })
  return saver.flush(categoryPath(slug))
}

/// Moves photos, then says so and offers the way back. Returns the new ids.
export async function movePhotos(ids, to, { quiet } = {}) {
  const moving = ids.filter(id => !id.startsWith(`${to}/`))
  if (!moving.length) return []
  const from = new Map()
  try {
    // Words that are still being saved go first, and what is typed meanwhile follows the photo.
    await saver.hold(moving.map(path), then => store.follow(async () => {
      for (const id of moving) {
        const { photo } = await api.post(`${path(id)}/move`, { to })
        renamed(id, photo.id)
        then.renamed(path(id), path(photo.id))
        from.set(photo.id, id.split('/')[0])
      }
    }))
  } catch (error) { failed(error) }
  const name = store.library.peek().categories.find(c => c.slug === to)?.name || to
  if (from.size && !quiet) {
    toast(`Moved ${plural(from.size, 'photo')} to ${name}`, {
      action: { label: 'Undo', onClick: async () => {
        for (const home of new Set(from.values())) await movePhotos([...from].filter(([, c]) => c === home).map(([id]) => id), home, { quiet: true })
      } },
    })
  }
  return [...from.keys()]
}

/// Where photos will be missing: `places(site)` names them. What visitors see changes at once, so that comes first and says so.
function missedIn(places, one) {
  const live = places(store.live.peek()), draft = places(store.site.peek()).filter(u => !live.includes(u))
  const it = one ? 'it' : 'them'
  return (live.length ? ` Visitors see ${it} now in ${listed(live)}, and will miss ${it} there at once.` : '')
    + (draft.length ? ` Your draft${live.length ? ' also' : ''} shows ${it} in ${listed(draft)}.` : '')
}

let asking = false
/// Asks before something is deleted, once however often somebody clicks. `question` writes it with what visitors see
/// at this moment: another window may have published since this one last heard, or deleted the same.
async function sure(question) {
  if (asking) return false
  asking = true
  try {
    await store.refresh().catch(() => {})
    const asked = question()
    return !!asked && await confirm({ ...asked, danger: true })
  } finally { asking = false }
}

export async function deletePhotos(ids) {
  let photos = []
  const yes = await sure(() => {
    photos = ids.map(id => store.photo(id)).filter(Boolean)
    const one = photos.length === 1
    return photos.length && {
      title: one ? `Delete ${photoName(photos[0])}?` : `Delete ${photos.length} photos?`,
      text: `${one ? 'It moves' : 'They move'} to the .trash folder inside your photos folder, where you can get ${one ? 'it' : 'them'} back.${missedIn(site => usesOfAll(photos.map(p => p.id), site, store.library.peek()), one)}`,
      action: one ? 'Delete photo' : 'Delete photos',
    }
  })
  if (!yes) return false
  let done = 0
  try {
    await saver.hold(photos.map(p => path(p.id)), then => store.follow(async () => {
      for (const { id } of photos) { await api.del(path(id)); then.gone(path(id)); done++ }
    }))
  } catch (error) { failed(error) }
  if (done) toast(`${plural(done, 'photo')} moved to the trash folder`)
  return done > 0
}

export async function deleteCategory({ slug }) {
  let category = null
  const yes = await sure(() => {
    category = untracked(slug)
    if (!category) return null
    const n = category.photos.length, ids = category.photos.map(p => p.id)
    const places = site => [...usesOfAll(ids, site, { categories: [] }),
      ...(site.home.collections.items.some(i => i.kind === 'category' && i.slug === slug) ? [site.home.collections.heading || 'Collections'] : [])]
    return {
      title: `Delete ${category.name}?`,
      text: n ? `The category and its ${plural(n, 'photo')} move to the .trash folder inside your photos folder. Nothing is erased.${missedIn(places, n === 1)}` : 'The category has no photos. Its folder moves to .trash inside your photos folder.',
      action: 'Delete category',
    }
  })
  if (!yes) return false
  try {
    const paths = [categoryPath(slug), ...category.photos.map(p => path(p.id))]
    await saver.hold(paths, then => store.follow(async () => { await api.del(categoryPath(slug)); paths.forEach(then.gone) }))
    toast(`${category.name} moved to the trash folder`)
    return true
  } catch (error) { failed(error); return false }
}

export function orderCategories(slugs) {
  const now = store.library.peek()
  // Shown at once. The server's answer replaces it.
  store.library.set({ ...now, categories: slugs.map(s => now.categories.find(c => c.slug === s)) })
  // Written in full, so that it is never taken for a category called “order”.
  saver.change('/api/categories/order', { slugs }, { wait: 0, method: 'put' })
}

export const moveMenu = (anchor, ids, then) => menu(anchor, [
  ...store.library.peek().categories.map(c => ({ label: c.name, disabled: ids.every(id => id.startsWith(`${c.slug}/`)), onClick: async () => then?.(await movePhotos(ids, c.slug)) })),
])

export function slugFor(name, taken) {
  const stem = name.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'gallery'
  let slug = stem
  for (let n = 2; taken.includes(slug); n++) slug = `${stem}-${n}`
  return slug
}

/// Follows a gallery while its address changes, also through undo: by its address, or by its place in the list when that is
/// all that is left. `mark` is { slug } and is kept up to date. Returns the gallery in `site`, or undefined when it is gone.
export function followGallery(mark, site) {
  const list = site.galleries, at = list.findIndex(g => g.slug === mark.slug)
  // One less, or one more: the gallery was deleted, and another one stands in its place. Only its own address brings it back.
  if (at >= 0 || list.length !== mark.of) mark.at = at
  mark.of = list.length
  const found = list[mark.at]
  if (found) mark.slug = found.slug
  return found
}

/// Makes a gallery and returns its slug.
export function createGallery(name, photos = []) {
  const s = store.site.peek()
  // Categories and galleries share the same addresses.
  const slug = slugFor(name, [...s.galleries.map(g => g.slug), ...store.library.peek().categories.map(c => c.slug)])
  store.edit(`New gallery: ${name}`, d => { d.galleries.push({ slug, name, description: '', cover: '', unlisted: false, photos: [...photos] }) })
  return slug
}

export const galleryMenu = (anchor, ids, then) => menu(anchor, [
  ...store.site.peek().galleries.map(g => ({ label: g.name || g.slug, onClick: () => {
    const fresh = ids.filter(id => !g.photos.includes(id))
    if (fresh.length) store.edit(`Add to ${g.name}`, d => { d.galleries.find(x => x.slug === g.slug).photos.push(...fresh) })
    toast(fresh.length ? `Added ${plural(fresh.length, 'photo')} to ${g.name}` : `Already in ${g.name}`, { action: { label: 'Open gallery', onClick: () => { location.hash = `#/galleries/${encodeURIComponent(g.slug)}` } } })
    then?.()
  } })),
  store.site.peek().galleries.length ? '-' : null,
  { label: 'New gallery', icon: 'plus', onClick: () => { const slug = createGallery('New gallery', ids); then?.(); location.hash = `#/galleries/${slug}` } },
])

export { createCategory }
