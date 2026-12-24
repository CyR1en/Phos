// What can be done to photos and categories, with the words that go with it.
import { batch } from '../lib/dom.js'
import { api, photoPath as path, categoryPath } from '../lib/api.js'
import { store } from '../lib/store.js'
import { saver } from '../lib/saver.js'
import { toast, confirm, menu } from '../lib/ui.js'
import { plural, photoName } from './table.js'
import { createCategory } from './upload.js'
import { placeOf, listed } from './uses.js'

export { path, categoryPath }
export const categoryOf = slug => store.library().categories.find(c => c.slug === slug)
const untracked = slug => store.library.peek().categories.find(c => c.slug === slug)
export const failed = error => { toast(error.message, { kind: 'error' }) }

/// Changes a category, after whatever else is being saved about it. True once the server has it.
export async function patchCategory(slug, change) {
  saver.change(categoryPath(slug), change, { wait: 0 })
  return saver.flush(categoryPath(slug))
}

/// Runs ask(photos, moved, then) with what photos are called in this window now, who were called `ids` as of `as`. Words that
/// are still being saved go first, and what is typed meanwhile follows the photo. With `category`, all of that one waits too.
const changing = (ids, as, ask, category = '') => store.today(ids, as, now => {
  const photos = now.filter(Boolean), moved = store.moved.peek(), about = [...photos, ...(untracked(category)?.photos ?? []).map(p => p.id)].map(path)
  if (category) about.push(categoryPath(category))
  return saver.hold(about, then => store.follow(() => ask(photos, moved, () => then.gone(about))))
})

/// Moves photos, then says so and offers the way back. `as` is as of when the ids are meant. True when any of them moved.
export async function movePhotos(ids, to, as = store.moved.peek()) {
  // One request for each. Every answer names its photo as of then, and so does the way back.
  const back = [], send = async (list, done) => { for (const { id, moved, to } of list) { const r = await api.post(`${path(id)}/move`, { to }, { moved }); done?.push({ id: r.photo.id, moved: r.moved, to: id.split('/')[0] }) } }
  try {
    await changing(ids, as, (photos, moved) => send(photos.filter(id => !id.startsWith(`${to}/`)).map(id => ({ id, moved, to })), back))
  } catch (error) { failed(error) }
  if (back.length) toast(`Moved ${plural(back.length, 'photo')} to ${untracked(to)?.name || to}`, { action: { label: 'Undo', onClick: () => store.follow(() => send(back)).catch(failed) } })
  return back.length > 0
}

/// Where photos will be missing, in words. What visitors see changes at once, so that comes first and says so. Phos fills the
/// places it chose itself with another photo.
export function missedIn({ live, draft }, one, words) {
  const it = one ? 'it' : 'them', known = new Set(live.map(p => p.place))
  const names = (list, auto, of) => [...new Set(list.filter(p => !!p.auto === auto).map(p => words(p, of).label))]
  const only = draft.filter(p => !known.has(p.place)), seen = names(live, false, 'live'), picked = names(live, true, 'live'), drawn = names(only, false, 'draft'), drafted = names(only, true, 'draft')
  return (seen.length ? ` Visitors see ${it} now in ${listed(seen)}, and will miss ${it} there at once.` : '')
    + (picked.length ? ` Visitors ${seen.length ? 'also ' : ''}see ${it} now in ${listed(picked)}, where nothing was chosen and Phos picked ${it}. It picks something else there.` : '')
    + (drawn.length ? ` Your draft${live.length ? ' also' : ''} shows ${it} in ${listed(drawn)}.` : '')
    + (drafted.length ? ` In your draft, Phos picked ${it} for ${listed(drafted)}, and picks something else there.` : '')
}

let asking = false
/// Asks before something is deleted, once however often somebody clicks, and deletes it. `question(photos, places)` writes it
/// with what the server says at this moment: another window may have published or deleted the same since this one last heard.
/// When the server cannot say it, nobody is asked. Answers with how many photos went, or null.
async function remove({ photos, category = '', as }, question) {
  if (asking) return null
  asking = true
  try {
    await store.flush()
    for (let again = false; ; again = true) {
      const uses = await api.post('uses', { photos, category }, { moved: as })
      photos = uses.photos
      as = uses.moved
      // The question names the photos on screen, so this window must be where the server is.
      const asked = await store.today(photos, as, now => question(now.map(id => store.photo.peek(id)).filter(Boolean), uses))
      if (!asked) return null
      if (!await confirm({ ...asked, text: (again ? 'This changed while you were asked, so have another look. ' : '') + asked.text, danger: true })) return null
      try {
        const answer = await changing(photos, as, async (now, moved, gone) => {
          const answer = await api.post('delete', { photos: category ? [] : now, category, mark: uses.mark }, { moved })
          gone()
          return answer
        }, category)
        if (answer.trouble) toast(answer.trouble, { kind: 'error' })
        return answer.deleted.length
      } catch (error) { if (error.status !== 412) throw error }
    }
  } catch (error) { failed(error); return null } finally { asking = false }
}
const words = (place, of) => placeOf(place, store[of === 'live' ? 'live' : 'site'].peek(), store.library.peek())

export async function deletePhotos(ids, as = store.moved.peek()) {
  const n = await remove({ photos: ids, as }, (photos, uses) => {
    const one = photos.length === 1
    if (!photos.length) { toast(ids.length === 1 ? 'That photo is gone already.' : 'Those photos are gone already.'); return null }
    return {
      title: one ? `Delete ${photoName(photos[0])}?` : `Delete ${photos.length} photos?`,
      text: `${one ? 'It moves' : 'They move'} to the .trash folder inside your photos folder, where you can get ${one ? 'it' : 'them'} back.${missedIn(uses, one, words)}`,
      action: one ? 'Delete photo' : 'Delete photos',
    }
  })
  if (n) toast(`${plural(n, 'photo')} moved to the trash folder`)
  return n > 0
}

export async function deleteCategory({ slug }) {
  let name = ''
  const n = await remove({ photos: [], category: slug, as: store.moved.peek() }, (_, { live, draft }) => {
    const category = untracked(slug)
    if (!category) { toast('That category no longer exists.'); return null }
    const { length } = category.photos, other = list => list.filter(p => p.place !== `cover:${slug}`)
    name = category.name
    return {
      title: `Delete ${name}?`,
      text: length ? `The category and its ${plural(length, 'photo')} move to the .trash folder inside your photos folder. Nothing is erased.${missedIn({ live: other(live), draft: other(draft) }, length === 1, words)}` : 'The category has no photos. Its folder moves to .trash inside your photos folder.',
      action: 'Delete category',
    }
  })
  if (n === null) return false
  toast(`${name} moved to the trash folder`)
  return true
}

/// Shown at once, and kept whatever else the server answers until it has the new order too.
export function orderCategories(slugs) {
  store.arrange(slugs)
  // Written in full, so that it is never taken for a category called “order”.
  saver.change('/api/categories/order', { slugs }, { wait: 0, method: 'put', refused: () => store.arrange(null), took: (answer, more) => batch(() => { if (!more) store.arrange(null); store.setLibrary(answer) }) })
}

export const moveMenu = (anchor, ids, then, as = store.moved.peek()) => menu(anchor, [
  ...store.library.peek().categories.map(c => ({ label: c.name, disabled: ids.every(id => id.startsWith(`${c.slug}/`)), onClick: async () => then?.(await movePhotos(ids, c.slug, as)) })),
])

// The server has the same rules. A new address has room for this many characters, one that is an address already for more.
const NEW = 120, ANY = 500
const cut = (stem, room) => stem.slice(0, room).replace(/-+$/, '')
/// The address for a name, free among `taken`. With `typed`, `name` is an address the owner wrote, and stays as it is when it can be one.
export function slugFor(name, taken, { typed = false } = {}) {
  const whole = typed && name.length <= ANY && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name), room = whole ? ANY : NEW
  const stem = whole ? name : cut(name.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, ''), room) || 'gallery'
  let slug = stem
  for (let n = 2; taken.includes(slug); n++) slug = `${cut(stem, room - `-${n}`.length)}-${n}`
  return slug
}

// Plain http has no randomUUID.
const newId = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')

/// Makes a gallery and returns its slug.
export function createGallery(name, photos = []) {
  const s = store.site.peek()
  // Categories and galleries share the same addresses.
  const slug = slugFor(name, [...s.galleries.map(g => g.slug), ...store.library.peek().categories.map(c => c.slug)])
  store.edit(`New gallery: ${name}`, d => { d.galleries.push({ id: newId(), slug, name, description: '', cover: '', unlisted: false, photos: [...photos] }) })
  return slug
}

/// What is chosen here is meant as of now, however long the menu stays open.
export function galleryMenu(anchor, ids, then) {
  const as = store.moved.peek(), put = use => store.today(ids, as, now => use(now.filter(Boolean))).then(() => then?.(), failed)
  return menu(anchor, [
    ...store.site.peek().galleries.map(({ id, name, slug }) => ({ label: name || slug, onClick: () => put(photos => {
      const g = store.site.peek().galleries.find(g => g.id === id)
      if (!g) return toast(`${name || 'That gallery'} was deleted meanwhile.`, { kind: 'error' })
      const fresh = photos.filter(id => !g.photos.includes(id))
      if (fresh.length) store.edit(`Add to ${g.name}`, d => { d.galleries.find(g => g.id === id).photos.push(...fresh) })
      toast(fresh.length ? `Added ${plural(fresh.length, 'photo')} to ${g.name}` : `Already in ${g.name}`, { action: { label: 'Open gallery', onClick: () => { location.hash = `#/galleries/${encodeURIComponent(g.slug)}` } } })
    }) })),
    store.site.peek().galleries.length ? '-' : null,
    { label: 'New gallery', icon: 'plus', onClick: () => put(photos => { location.hash = `#/galleries/${createGallery('New gallery', photos)}` }) },
  ])
}

export { createCategory }
