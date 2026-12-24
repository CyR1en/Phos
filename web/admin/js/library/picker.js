// Choosing photos from the library, anywhere in the admin.
//
//   pickPhotos({ title, multiple, selected, category?, only?, automatic? }) -> Promise<string[] | null>   ids in the order chosen
//       only: nothing but the photos of `category`. automatic: the words of a button that chooses none, [''], and leaves it to Phos.
//   photoField({ label, hint?, value, onInput, empty?, automatic? })      one photo, value is an id
//   photoListField({ label, hint?, value, onInput, limit? })              an ordered list of ids
import { h, signal, effect, onStop, untrack } from '../lib/dom.js'
import { store, photoUrl } from '../lib/store.js'
import { button, overNote } from '../lib/ui.js'
import { tooMany } from '../lib/limits.js'
import { openDialog } from './dialog.js'
import { lightTable, photoItem, photoName, plural } from './table.js'
import { jobs, jobItem, keyOf, addTo, chooseFiles, hasFiles, dropped, dismiss } from './upload.js'

const read = value => (typeof value === 'function' ? value() : value)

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
    if (job?.preview) Object.assign(item, { preview: job.preview, job }, item.state === 'developing' && !p.width ? { ratio: job.ratio } : null)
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
  return new Promise(done => {
    let answer = null
    const chosen = signal((multiple ? selected : selected.slice(0, 1)).filter(id => id && store.photo(id)))
    const where = signal(category), aimed = signal(''), words = signal('')
    let added = [], batch = []       // keys of photos added from here: still on their way, and all of them in order
    const finish = ids => { answer = ids; sheet.close() }

    const usable = item => item.state !== 'problem'
    const none = () => !jobs().length && !store.library().categories.some(c => c.photos.length)
    const content = () => {
      const size = rememberedSize('phos-pick-size', 200)
      const stage = h('div', { class: 'lib-pick__stage' })
      const table = lightTable({
        label: 'Photos', size, selection: chosen, single: !multiple, numbered: multiple, press: 'toggle', groupGap: 40, stage, scroller: stage,
        usable, onOpen: multiple ? null : item => { if (item.id && usable(item)) finish([item.id]) },
      })
      if (!multiple) table.el.addEventListener('click', e => {
        const item = e.target.closest('.lib-frame')?._cell?.item
        if (item?.id && usable(item)) finish([item.id])
      }, true)
      const empty = h('div', { class: 'lib-empty', hidden: true })
      const expect = keys => { added.push(...keys); batch.push(...keys) }
      const add = async folder => { expect(await addTo(await chooseFiles({ folder }), where.peek())) }
      stage.append(table.el, empty)
      const heads = new Map()
      function headFor(c) {
        if (!heads.has(c.slug)) heads.set(c.slug, h('div', { class: 'lib-table__head', role: 'presentation' }, h('span', {})))
        const el = heads.get(c.slug)
        el.firstChild.textContent = c.name
        return el
      }

      effect(() => {
        const list = store.library().categories.filter(c => !where() || c.slug === where()), all = jobs()
        const groups = list.map(c => ({
          key: c.slug,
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
        const list = jobs(), ready = added.map(key => list.find(j => j.key === key)).filter(j => j?.id && j.phase === 'done')
        if (!ready.length) return
        added = added.filter(key => !ready.some(j => j.key === key))
        // They arrive in any order, but are chosen in the order the owner gave them.
        if (multiple) untrack(() => {
          const now = chosen(), fresh = ready.map(j => j.id).filter(id => store.photo(id)?.key)
          const mine = batch.map(key => list.find(j => j.key === key)?.id).filter(id => id && (now.includes(id) || fresh.includes(id)))
          chosen.set([...new Set([...now.filter(id => !mine.includes(id)), ...mine])])
        })
      })

      const search = h('input', { class: 'lib-line', type: 'search', placeholder: 'Search', 'aria-label': 'Search by title or file name', on: { input: () => words.set(search.value.trim()), keydown: e => { if (e.key === 'ArrowDown') { e.preventDefault(); table.focus() } } } })
      const tabs = h('nav', { class: 'lib-tabs', 'aria-label': 'Categories', hidden: () => only || none() }, () => [{ slug: '', name: 'All photos' }, ...store.library().categories].map(c =>
        h('button', { type: 'button', 'aria-pressed': () => String(where() === c.slug), dataset: { drop: c.slug || null }, on: { click: () => { where.set(c.slug); stage.scrollTop = 0 } } },
          c.name, h('span', { class: 'quiet' }, String(c.photos ? c.photos.length : store.library.peek().categories.reduce((n, k) => n + k.photos.length, 0))))))
      const failures = h('p', { class: 'lib-trouble', role: 'alert', hidden: () => !jobs().some(j => j.phase === 'failed') }, () => {
        const bad = jobs().filter(j => j.phase === 'failed')
        return bad.length ? [h('span', {}, bad.length === 1 ? `${bad[0].name} was not added. ${bad[0].error}` : `${bad.length} files were not added. ${bad[0].error}`), button({ label: 'Dismiss', onClick: () => dismiss() })] : null
      })
      const bar = h('div', { class: 'lib-bar glass', hidden: () => !multiple || none() }, () => {
        const n = chosen().length
        return [h('span', { class: 'lib-bar__count', role: 'status' }, n ? `${n} chosen` : 'None chosen'),
          n ? button({ label: 'Clear', onClick: () => { chosen.set([]) } }) : null,
          button({ label: n ? `Use ${plural(n, 'photo')}` : 'Use none', kind: 'primary', disabled: !n && !selected.length, onClick: () => finish(chosen.peek()) })]
      })
      const body = h('div', { class: 'lib-pick' },
        h('div', { class: 'lib-pick__tools' }, tabs, h('div', { class: 'lib-pick__find', hidden: none }, automatic && button({ label: automatic, onClick: () => finish(['']) }), search, sizeSlider(size), button({ label: 'Add photos', icon: 'upload', onClick: () => { add() } }))),
        failures, stage, bar, h('div', { class: 'lib-drop', 'aria-hidden': 'true' }, () => { const c = store.library().categories.find(c => c.slug === (aimed() || where())); return c ? `Drop to add to ${c.name}` : 'Drop to add photos' }))
      onStop(dropZone(body, { onAim: aimed.set, onFiles: async (files, target) => { expect(await addTo(files, target || where.peek())) } }))
      onStop(() => table.destroy())
      requestAnimationFrame(() => { const first = chosen.peek()[0]; if (first) table.focus(first); else table.focus() })
      return body
    }
    const sheet = openDialog({ title: title || (multiple ? 'Choose photos' : 'Choose a photo'), content, full: true, onClose: () => done(answer) })
    sheet.el.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && multiple) finish(chosen.peek()) })
  })
}

// -- Fields -------------------------------------------------------------------

let serial = 0
function field({ label, hint, hideLabel }, ...children) {
  const id = `photo-field-${++serial}`
  return h('div', { class: 'ui-field photo-field', role: 'group', 'aria-labelledby': id },
    h('div', { class: ['ui-field__top', hideLabel && 'ui-hidden'] }, h('span', { class: 'ui-label', id }, label)), children, hint ? h('p', { class: 'ui-hint' }, hint) : null)
}

export function photoField({ label, hint, value, onInput, empty = 'No photo chosen', automatic = '' }) {
  const choose = async () => {
    const now = untrack(() => read(value)), ids = await pickPhotos({ title: label, selected: [now], automatic: now && automatic })
    if (ids) onInput(ids[0] || '')
  }
  return field({ label, hint }, h('div', { class: 'photo-field__one' }, () => {
    const id = read(value), photo = id && store.photo(id)
    if (!id) return [h('span', { class: 'photo-field__none quiet' }, empty), button({ label: 'Choose a photo', onClick: () => { choose() } })]
    if (!photo) return [h('span', { class: 'photo-field__none quiet' }, `${id} is no longer in the library.`), button({ label: 'Choose another', onClick: () => { choose() } }), button({ label: 'Remove', onClick: () => onInput('') })]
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
    return photo ? photoItem(photo, key) : { key, id, photo: null, ratio: 1.5, name: `${id}, which is no longer in the library`, state: 'missing' }
  })
}

export function photoListField({ label, title = label, hint, hideLabel, value, onInput, limit = Infinity, empty = 'No photos chosen', size = 84 }) {
  const ids = () => read(value) || []
  const now = () => untrack(ids)
  const at = key => table.items().findIndex(i => i.key === key)
  const table = lightTable({
    label: `${label}, in order`, size: signal(size), gap: 6, removable: true,
    onOpen: async item => {
      const i = at(item.key), next = await pickPhotos({ title: `Replace ${item.name}`, selected: [item.id] })
      if (next?.[0]) onInput(now().map((id, n) => (n === i ? next[0] : id)))
    },
    onRemove: items => { const gone = items.map(i => at(i.key)); onInput(now().filter((_, i) => !gone.includes(i))); requestAnimationFrame(() => table.items().length && table.focus()) },
    onReorder: (keys, index) => onInput(splice(now(), keys.map(at), index)),
  })
  table.el.setAttribute('aria-description', 'Enter replaces a photo, Delete removes it, Option or Alt with an arrow key moves it')
  effect(() => table.update([{ key: 'all', items: listItems(ids()) }]))
  onStop(() => table.destroy())
  const choose = async () => {
    const next = await pickPhotos({ title, multiple: true, selected: now() })
    if (next) onInput(next)
  }
  return field({ label, hint: hint || null, hideLabel },
    h('div', { class: 'photo-field__many' }, table.el), overNote(() => tooMany(ids().length, limit, 'photo'), `photo-list-${++serial}`),
    h('div', { class: 'photo-field__acts' },
      h('span', { class: 'quiet' }, () => (ids().length ? plural(ids().length, 'photo') + (ids().length > 1 ? ', drag to reorder' : '') : empty)),
      button({ label: () => (ids().length ? 'Add or change' : 'Choose photos'), onClick: () => { choose() } })))
}
