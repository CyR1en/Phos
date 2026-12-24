// Choosing photos from the library, anywhere in the admin.
//
//   pickPhotos({ title, multiple, selected, category?, only?, automatic? }) -> Promise<[{ id, print }] | null>   in the order chosen,
//       each as the owner saw it when they chose it. Hand them on to store.edit.
//       selected: ids, or for a list that will be replaced a function that says what is in it now.
//       only: nothing but the photos of `category`. automatic: the words of a button that chooses none, an empty id, and leaves it to Phos.
//   photoField({ label, hint?, value, onInput, empty?, automatic? })      one photo, value is an id
//   photoListField({ label, hint?, value, onInput, limit? })              an ordered list of ids
//       onInput(value, photos): what was chosen for it, as pickPhotos answers
import { h, signal, effect, onStop, untrack } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { button, overNote, toast } from '../lib/ui.js'
import { tooMany } from '../lib/limits.js'
import { openDialog } from './dialog.js'
import { lightTable, photoItem, photoName, plural, picks } from './table.js'
import { jobs, jobItem, keyOf, addTo, chooseFiles, hasFiles, dropped, dismiss, retry, stopWaiting, notAdded } from './upload.js'

const read = value => (typeof value === 'function' ? value() : value)

/// Follows photos while the owner does something else: now() are their names today, '' for one that is gone.
export function following(ids) {
  let now = ids
  const stop = store.keep({ names: () => now.filter(Boolean), follow: names => { now = now.map(id => names.get(id) ?? '') } })
  return { now: () => now, stop }
}

export const matches = (photo, words) => {
  const text = `${photo.title} ${photo.file} ${photo.description}`.toLowerCase()
  return words.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

/// The items of one category: its photos, then what is still on its way.
export function itemsOf(category, list, words = '') {
  const known = new Set(category.photos.map(p => p.id))
  const coming = new Map(list.filter(j => j.category === category.slug).map(j => [j.id || j.key, j]))
  const items = category.photos.filter(p => !words || matches(p, words)).map(p => {
    const item = photoItem(p, keyOf(p.id)), job = coming.get(p.id)
    // Not when another file has taken its place since.
    if (job?.preview && job.print === p.print) Object.assign(item, { preview: job.preview, job }, item.state === 'developing' && !p.width ? { ratio: job.ratio } : null)
    return item
  })
  // New photos wait at the end until all of them are done, so the rows are rearranged once and not for each.
  if (!words && [...coming.values()].some(j => !['done', 'failed'].includes(j.phase))) {
    const turn = [...coming.keys()], late = items.filter(i => coming.has(i.id)).sort((a, b) => turn.indexOf(a.id) - turn.indexOf(b.id))
    if (late.length) items.splice(0, items.length, ...items.filter(i => !coming.has(i.id)), ...late)
  }
  if (!words) for (const job of coming.values()) if (!known.has(job.id) && job.phase !== 'done' && (job.phase !== 'failed' || job.again)) items.push(jobItem(job))
  return items
}

/// Lets files be dropped on an element. onFiles(files, category?) and onAim(category or '') follow the
/// `data-drop` under the pointer.
export function dropZone(el, { onFiles, onAim }) {
  let depth = 0, target = null
  const aim = to => { if (to === target) return; target?.classList.remove('is-over'); target = to; target?.classList.add('is-over'); onAim?.(target?.dataset.drop || '') }
  const set = on => { el.classList.toggle('is-dropping', on); if (!on) aim(null) }
  const listen = {
    dragenter: e => { if (!hasFiles(e)) return; e.preventDefault(); if (++depth === 1) set(true) },
    dragover: e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; aim(e.target.closest?.('[data-drop]') || null) } },
    dragleave: e => { if (hasFiles(e) && --depth <= 0) { depth = 0; set(false) } },
    drop: async e => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.stopPropagation()
      depth = 0
      set(false)
      const to = e.target.closest?.('[data-drop]')?.dataset.drop
      onFiles(await dropped(e.dataTransfer), to)
    },
  }
  for (const [type, fn] of Object.entries(listen)) el.addEventListener(type, fn)
  return () => { for (const [type, fn] of Object.entries(listen)) el.removeEventListener(type, fn) }
}

export function sizeSlider(size) {
  const input = h('input', { type: 'range', min: '110', max: '460', step: '2', 'aria-label': 'Photo size', on: { input: () => size.set(+input.value) } })
  input.value = size.peek()
  return h('span', { class: 'lib-size', title: 'Photo size' }, h('i', { 'aria-hidden': 'true' }), input, h('i', { 'aria-hidden': 'true' }))
}

/// A row height that is remembered on this device.
export function rememberedSize(name, start) {
  let kept = 0
  try { kept = +localStorage.getItem(name) } catch { /* private window */ }
  const size = signal(kept >= 100 && kept <= 480 ? kept : matchMedia('(max-width: 640px)').matches ? Math.min(start, 170) : start)
  effect(() => { const v = size(); try { localStorage.setItem(name, v) } catch { /* private window */ } })
  return size
}

export function pickPhotos({ title, multiple = false, selected = [], category = '', only = false, automatic = '' } = {}) {
  const inList = () => untrack(() => read(selected))
  return new Promise(done => {
    const list = following(inList()), had = list.now().length > 0
    let answer = null, as = 0
    // What was there before the owner came here is not their choice of now, so nothing happens to it here.
    const chosen = picks((multiple ? list.now() : list.now().slice(0, 1)).filter(id => id && store.photo(id)), id => list.now().includes(id))
    const where = signal(category), aimed = signal(''), words = signal('')
    let added = []                   // what was added from here, in that order: { key, id }, without an id while it is on its way
    const stopAdded = store.keep({ names: () => added.map(a => a.id).filter(Boolean), follow: names => { for (const a of added) if (a.id) a.id = names.get(a.id) || 'gone' } })
    let old = list
    const here = ids => ids.filter(id => store.photo.peek(id)).join('\n'), changed = () => typeof selected === 'function' && here(inList()) !== here(old.now())
    const finish = photos => {
      // Another window put other photos there. The owner has not seen that, and would replace it.
      const now = inList()
      if (changed()) {
        if (old !== list) old.stop()
        old = following(now)
        return toast(`These photos were changed in another window while you were choosing. ${now.length ? plural(now.length, 'photo') : 'None'} ${now.length === 1 ? 'is' : 'are'} chosen there now. Confirm again to replace that with your choice.`, { kind: 'error', time: 12000 })
      }
      answer = photos
      as = store.moved.peek()
      sheet.close()
    }
    const closed = async () => {
      try {
        const now = answer && await store.today(answer.map(p => p.id), as), left = now?.map((id, i) => ({ id, print: answer[i].print })).filter((p, i) => p.id || !answer[i].id)
        if (left && left.length < now.length) toast(now.length === 1 ? 'That photo was deleted in another window just now.' : 'Photos that were deleted in another window just now are left out.', { kind: 'error' })
        if (left && changed()) throw new Error('These photos were changed in another window just now. Look at them, then choose again.')
        done(left && (left.length || !now.length) ? left : null)
      } catch (error) { toast(`Nothing was changed. ${error.message}`, { kind: 'error' }); done(null) } finally { list.stop(); old.stop(); stopAdded() }
    }

    const usable = item => item.state !== 'problem'
    const none = () => !jobs().length && !store.library().categories.some(c => c.photos.length)
    const content = () => {
      const size = rememberedSize('phos-pick-size', 200)
      const stage = h('div', { class: 'lib-pick__stage' })
      const table = lightTable({
        label: 'Photos', size, selection: chosen, single: !multiple, numbered: multiple, press: 'toggle', groupGap: 40, stage, scroller: stage,
        usable, onOpen: multiple ? null : item => { if (item.id && usable(item)) finish([item.photo]) },
      })
      if (!multiple) table.el.addEventListener('click', e => {
        const item = e.target.closest('.lib-frame')?._cell?.item
        if (item?.id && usable(item)) finish([item.photo])
      }, true)
      const empty = h('div', { class: 'lib-empty', hidden: true })
      const expect = keys => { added.push(...keys.map(key => ({ key, id: '' }))) }
      const add = async folder => { expect(await addTo(await chooseFiles({ folder }), where.peek())) }
      stage.append(table.el, empty)
      const heads = new Map()
      function headFor(c) {
        if (!heads.has(c.slug)) heads.set(c.slug, h('div', { class: 'lib-table__head', 'aria-hidden': 'true' }, h('span', {})))
        const el = heads.get(c.slug)
        el.firstChild.textContent = c.name
        return el
      }

      effect(() => {
        const list = store.library().categories.filter(c => !where() || c.slug === where()), all = jobs()
        const groups = list.map(c => ({
          key: c.slug,
          name: c.name,
          head: where() || list.length < 2 ? null : headFor(c),
          items: itemsOf(c, all, words()),
        })).filter(g => g.items.length)
        table.update(groups)
        empty.hidden = groups.length > 0
        if (!groups.length) untrack(() => empty.replaceChildren(...(words()
          ? [h('p', { class: 'title' }, `Nothing is called “${words()}”`), h('p', { class: 'quiet' }, 'Search looks at titles, descriptions and file names.')]
          : [h('p', { class: 'title' }, 'No photos here yet'), h('p', { class: 'quiet' }, 'Drop photos on this window, or choose them from your computer.'), button({ label: 'Add photos', kind: 'primary', onClick: () => { add() } })])))
      })
      // Photos added from here are chosen as soon as the server has them.
      effect(() => {
        const list = jobs(), ready = added.filter(a => !a.id && list.some(j => j.key === a.key && j.id && j.phase === 'done'))
        if (!ready.length) return
        for (const a of ready) { const { id, print } = list.find(j => j.key === a.key); Object.assign(a, { id, print }) }
        // They arrive in any order, but are chosen in the order the owner gave them, however often files were added.
        if (multiple) untrack(() => {
          const now = chosen(), fresh = ready.filter(({ id, print }) => { const p = store.photo(id); return p?.key && p.print === store.print(id, print) }).map(a => a.id)
          const mine = added.map(a => a.id).filter(id => now.includes(id) || fresh.includes(id))
          chosen.set([...new Set([...now.filter(id => !mine.includes(id)), ...mine])])
        })
      })

      const search = h('input', { class: 'lib-line', type: 'search', 'data-native-undo': true, placeholder: 'Search', 'aria-label': 'Search by title or file name', on: { input: () => words.set(search.value.trim()), keydown: e => { if (e.key === 'ArrowDown') { e.preventDefault(); table.focus() } } } })
      const tabs = h('nav', { class: 'lib-tabs', 'aria-label': 'Categories', hidden: () => only || none() }, () => [{ slug: '', name: 'All photos' }, ...store.library().categories].map(c =>
        h('button', { type: 'button', 'aria-pressed': () => String(where() === c.slug), dataset: { drop: c.slug || null }, on: { click: () => { where.set(c.slug); stage.scrollTop = 0 } } },
          c.name, h('span', { class: 'quiet' }, String(c.photos ? c.photos.length : store.library.peek().categories.reduce((n, k) => n + k.photos.length, 0))))))
      const failures = h('p', { class: 'lib-trouble', role: 'alert', hidden: () => !jobs().some(j => j.phase === 'failed' || j.phase === 'away') }, () => {
        const bad = jobs().filter(j => j.phase === 'failed'), away = jobs().filter(j => j.phase === 'away').length
        if (away) return [h('span', {}, `Phos does not answer. ${plural(away, 'photo')} ${away === 1 ? 'is' : 'are'} sent again as soon as it does.`), button({ label: 'Try again', onClick: () => retry() }), button({ label: 'Stop waiting', onClick: stopWaiting })]
        return bad.length ? [h('span', {}, bad.length === 1 ? notAdded(bad[0]) : `${bad.length} files were not added. ${bad[0].error}`), button({ label: 'Dismiss', onClick: () => dismiss() })] : null
      })
      const bar = h('div', { class: 'lib-bar glass', hidden: () => !multiple || none() }, () => {
        const n = chosen().length
        return [h('span', { class: 'lib-bar__count', role: 'status' }, n ? `${n} chosen` : 'None chosen'),
          n ? button({ label: 'Clear', onClick: () => { chosen.set([]) } }) : null,
          button({ label: n ? `Use ${plural(n, 'photo')}` : 'Use none', kind: 'primary', disabled: !n && !had, onClick: () => finish(chosen.photos()) })]
      })
      const body = h('div', { class: 'lib-pick' },
        h('div', { class: 'lib-pick__tools' }, tabs, h('div', { class: 'lib-pick__find', hidden: none }, automatic && button({ label: automatic, onClick: () => finish([{ id: '' }]) }), search, sizeSlider(size), button({ label: 'Add photos', icon: 'upload', onClick: () => { add() } }))),
        failures, stage, bar, h('div', { class: 'lib-drop', 'aria-hidden': 'true' }, () => { const c = store.library().categories.find(c => c.slug === (aimed() || where())); return c ? `Drop to add to ${c.name}` : 'Drop to add photos' }))
      onStop(dropZone(body, { onAim: aimed.set, onFiles: async (files, target) => { expect(await addTo(files, target || where.peek())) } }))
      onStop(() => table.destroy())
      requestAnimationFrame(() => { const first = chosen.peek()[0]; if (first) table.focus(first); else table.focus() })
      return body
    }
    const sheet = openDialog({ title: title || (multiple ? 'Choose photos' : 'Choose a photo'), content, full: true, onClose: closed })
    sheet.el.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && multiple) finish(chosen.photos()) })
  })
}

// -- Fields -------------------------------------------------------------------

/// What to call something that is not there. A `?` in front says that Phos still has to find out what 1.x meant by the name.
const nameOf = id => id.replace(/^\?/, '')

let serial = 0
function field({ label, hint, hideLabel }, ...children) {
  const id = `photo-field-${++serial}`
  return h('div', { class: 'ui-field photo-field', role: 'group', 'aria-labelledby': id },
    h('div', { class: ['ui-field__top', hideLabel && 'ui-hidden'] }, h('span', { class: 'ui-label', id }, label)), children, hint ? h('p', { class: 'ui-hint' }, hint) : null)
}

export function photoField({ label, hint, value, onInput, empty = 'No photo chosen', automatic = '' }) {
  const choose = async () => {
    const now = untrack(() => read(value)), photos = await pickPhotos({ title: label, selected: [now], automatic: now && automatic })
    if (photos) onInput(photos[0]?.id || '', photos)
  }
  return field({ label, hint }, h('div', { class: 'photo-field__one' }, () => {
    const id = read(value), photo = id && store.photo(id)
    if (!id) return [h('span', { class: 'photo-field__none quiet' }, empty), button({ label: 'Choose a photo', onClick: () => { choose() } })]
    if (!photo) return [h('span', { class: 'photo-field__none quiet' }, `${nameOf(id)} is no longer in the library.`), button({ label: 'Choose another', onClick: () => { choose() } }), button({ label: 'Remove', onClick: () => onInput('') })]
    const ratio = photo.width / photo.height || 1.5
    return [
      h('button', { class: 'photo-field__print', type: 'button', 'aria-label': `Change ${photoName(photo)}`, style: { '--tone': photo.tone, aspectRatio: String(ratio), width: `${Math.round(Math.min(200, 116 * ratio))}px`, backgroundImage: photo.blur ? `url("${photo.blur}")` : '' }, on: { click: choose } },
        photo.key ? h('img', { src: photoUrl(photo, 480), alt: '', draggable: 'false' }) : null),
      h('span', { class: 'photo-field__side' }, h('span', { class: 'photo-field__name' }, photoName(photo)),
        h('span', { class: 'photo-field__acts' }, button({ label: 'Change', onClick: () => { choose() } }), button({ label: automatic || 'Remove', onClick: () => onInput('') }))),
    ]
  }))
}

const splice = (list, moving, index) => {
  moving = moving.filter(i => i >= 0)
  const stay = list.filter((_, i) => !moving.includes(i)), before = moving.filter(i => i < index).length
  stay.splice(index - before, 0, ...moving.map(i => list[i]))
  return stay
}
/// The list after moving the photos at `moving` in front of position `index`.
export const reorder = splice

/// Items for an ordered list of ids, keeping one key per photo even when an id appears twice.
export function listItems(ids) {
  const times = new Map()
  return ids.map(id => {
    const n = times.get(id) || 0, photo = store.photo(id), key = n ? `${id}#${n}` : id
    times.set(id, n + 1)
    return photo ? photoItem(photo, key) : { key, id, photo: null, ratio: 1.5, name: `${nameOf(id)}, which is no longer in the library`, state: 'missing' }
  })
}

export function photoListField({ label, title = label, hint, hideLabel, value, onInput, limit = Infinity, empty = 'No photos chosen', size = 84 }) {
  const ids = () => read(value) || []
  const now = () => untrack(ids)
  const at = key => table.items().findIndex(i => i.key === key)
  const table = lightTable({
    label: `${label}, in order`, size: signal(size), gap: 6, removable: true,
    onOpen: async item => {
      const i = at(item.key), old = following([item.id]), next = await pickPhotos({ title: `Replace ${item.name}`, selected: [item.id] })
      const list = now(), [mine] = old.now(), place = list[i] === mine ? i : mine ? list.indexOf(mine) : -1
      old.stop()
      if (!next?.[0]) return
      if (place < 0) return toast(`${item.name} is no longer in this list, so nothing was replaced.`, { kind: 'error' })
      onInput(list.map((id, n) => (n === place ? next[0].id : id)), next)
    },
    onRemove: items => { const gone = items.map(i => at(i.key)); onInput(now().filter((_, i) => !gone.includes(i))); requestAnimationFrame(() => table.items().length && table.focus()) },
    onReorder: (keys, index) => onInput(splice(now(), keys.map(at), index)),
  })
  table.el.setAttribute('aria-description', 'Enter replaces a photo, Delete removes it, Option or Alt with an arrow key moves it')
  effect(() => table.update([{ key: 'all', items: listItems(ids()) }]))
  onStop(() => table.destroy())
  const choose = async () => {
    const next = await pickPhotos({ title, multiple: true, selected: now })
    if (next) onInput(next.map(p => p.id), next)
  }
  return field({ label, hint: hint || null, hideLabel },
    h('div', { class: 'photo-field__many' }, table.el), overNote(() => tooMany(ids().length, limit, 'photo'), `photo-list-${++serial}`),
    h('div', { class: 'photo-field__acts' },
      h('span', { class: 'quiet' }, () => (ids().length ? plural(ids().length, 'photo') + (ids().length > 1 ? ', drag to reorder' : '') : empty)),
      button({ label: () => (ids().length ? 'Add or change' : 'Choose photos'), onClick: () => { choose() } })))
}
