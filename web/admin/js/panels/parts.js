// Pieces the panels share.
import { h, scope, onStop, effect, untrack } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { group, text, area, icon, toast } from '../lib/ui.js'

/**
 * Ties a field to the site: text({ label: 'Heading', ...bind('Hero heading', s => s.home.hero, 'heading') }). `at` finds it in
 * the site of the moment. When it is not there any more, the words are kept to be copied.
 */
export const bind = (label, at, key) => ({
  value: () => at(store.site())?.[key],
  onInput: (v, photos) => {
    const done = store.edit(label, s => { store.there(at(s))[key] = v }, photos)
    if (typeof v === 'string' && !photos) typedInto(label, done, v)
  },
})
/** `done` is what store.edit answered. When what the words were about was gone, they are kept to be copied. */
export function typedInto(label, done, text) { if (done === false && text) store.giveUp({ name: label, why: 'What this was about is not in your site any more.', values: { text } }) }

/** Leaves a form in the moment in which what it is about goes out of the site. `what` is the first word or two of the message. */
export function whileThere(what, there, leave) { effect(() => { if (!there(store.site())) untrack(() => { leave(); toast(`${what} is not in your site any more.`) }) }) }

// The photo fields belong to the library. Until they load, a quiet space holds their place.
let picker = null
const later = name => props => {
  const box = h('div', { class: 'part-later' }, h('span', { class: 'ui-label' }, props.label))
  picker ??= import('../library/picker.js')
  // The field arrives after the panel was built, so it is tied to the panel by hand: it ends when the panel does.
  let gone = false, stop = null
  onStop(() => { gone = true; stop?.() })
  picker.then(m => {
    if (gone) return
    const field = scope(() => m[name](props))
    stop = field.stop
    box.replaceWith(field.value)
  }, () => { picker = null; box.append(h('p', { class: 'ui-hint' }, 'Choosing photos is not available here yet.')) })
  return h('div', { class: 'part-photo' }, box)
}
export const photoField = later('photoField')
export const photoListField = later('photoListField')

/** Title, description and photo for search engines and link previews, with the card people will see. */
export function sharing({ what, at, title, description, photo }) {
  const seo = () => at(store.site()).seo
  const site = () => store.site().identity
  const shown = {
    title: () => { const t = seo().title || title?.(); return t ? `${t} – ${site().name}` : site().name },
    description: () => seo().description || description?.() || site().description,
    photo: () => store.photo(seo().photo || photo?.() || site().share_photo) ?? store.library().categories.flatMap(c => c.photos)[0],
  }
  return h('details', { class: 'part-more' }, h('summary', null, h('span', null, 'When someone shares this page'), icon('down')),
    h('div', { class: 'part-more__in' },
      h('div', { class: 'part-card', 'aria-hidden': 'true' },
        h('div', { class: 'part-card__photo', style: { 'background-image': () => { const p = shown.photo(); return p ? `url("${photoUrl(p, 800)}")` : '' }, 'background-position': () => { const p = shown.photo(); return p ? `${p.focus_x}% ${p.focus_y}%` : '' } } }),
        h('div', { class: 'part-card__words' }, h('p', { class: 'part-card__host' }, location.host), h('p', { class: 'part-card__title' }, shown.title), h('p', { class: 'part-card__text' }, shown.description))),
      text({ label: 'Title', placeholder: title?.() || '', ...bind(`${what} sharing title`, s => at(s).seo, 'title') }),
      area({ label: 'Description', hint: 'One or two sentences. Search engines show about 150 characters.', rows: 2, ...bind(`${what} sharing description`, s => at(s).seo, 'description') }),
      photoField({ label: 'Photo', ...bind(`${what} sharing photo`, s => at(s).seo, 'photo') })))
}

/** A row that leads somewhere. */
export const link = ({ label, note, href, name }) =>
  h('a', { class: 'part-link', href }, name && icon(name), h('span', { class: 'part-link__label' }, label), note && h('span', { class: 'part-link__note' }, note), icon('right'))

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' })
const year = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
/** "today at 14:02", "yesterday at 9:10", "3 December at 14:02" */
export function when(seconds) {
  if (!seconds) return ''
  const d = new Date(seconds * 1000)
  const now = new Date()
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5)
  return `${days === 0 ? 'today' : days === 1 ? 'yesterday' : d.getFullYear() === now.getFullYear() ? day.format(d) : year.format(d)} at ${clock.format(d)}`
}
/** The same at the start of a line. */
export const When = seconds => when(seconds).replace(/^./, c => c.toUpperCase())
export { group }
