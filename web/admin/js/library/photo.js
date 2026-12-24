// One photo, large, beside everything the owner can say about it.
import { h, signal, effect, untrack, onStop, batch } from '../lib/dom.js'
import { api } from '../lib/api.js'
import { store, photoUrl } from '../lib/store.js'
import { saver, shown } from '../lib/saver.js'
import { lostWords } from '../lib/lost.js'
import { PHOTO_TITLE, PHOTO_TEXT } from '../lib/limits.js'
import { button, iconButton, icon, text, area, number, select, toast } from '../lib/ui.js'
import { openDialog } from './dialog.js'
import { photoName } from './table.js'
import { path, movePhotos, deletePhotos, patchCategory, galleryMenu, failed } from './actions.js'
import { chooseFiles, replacing, replacePhoto } from './upload.js'
import { following } from './picker.js'
import { placeOf, listed } from './uses.js'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const hashOf = id => `#/photos/${id.split('/').map(encodeURIComponent).join('/')}`
const clamp = n => Math.max(0, Math.min(100, n))
const bytes = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`)
const day = d => { const at = new Date(`${d}T12:00`); return isNaN(at) ? d : new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(at) }

/// Racks focus from the table to the photo and back, with the photo itself travelling.
function travel(from, change, to) {
  const el = from()
  if (!document.startViewTransition || calm() || !el) return change()
  el.style.viewTransitionName = 'lib-photo'
  document.startViewTransition(() => {
    el.style.viewTransitionName = ''
    change()
    const next = to()
    if (next) { next.style.viewTransitionName = 'lib-photo'; setTimeout(() => { next.style.viewTransitionName = '' }, 700) }
  })
}
const frameOf = id => [...document.querySelectorAll('.whole .lib-frame')].find(f => f._cell?.item.id === id)?.querySelector('.lib-frame__paper')

/// options: ids() -> ids in the order shown, onClose(id), linked: the address already names the photo
export function openPhoto(id, { ids = () => [id], onClose, linked } = {}) {
  // '' in the order, and as the current one, is a photo that is gone. `here` is the place of the current one, `last` its last name.
  const current = signal(id), turn = signal(0), order = ids()
  let pushed = false, shut = false, dialog = null, last = id, deleting = false
  if (!order.includes(id)) order.push(id)
  let here = order.indexOf(id)
  if (!linked) { history.pushState(null, '', hashOf(id)); pushed = true }

  const show = at => { here = at; last = order[at]; current.set(last); history.replaceState(null, '', hashOf(last)) }
  const near = by => { for (let at = here + by; at >= 0 && at < order.length; at += by) if (store.photo.peek(order[at])) return at; return -1 }
  const step = by => { const at = near(by); if (at >= 0) show(at) }
  const leave = () => { const at = near(1) < 0 ? near(-1) : near(1); if (at >= 0) show(at); else close() }
  const remove = async photo => {
    deleting = true
    const done = await deletePhotos([photo])
    deleting = false
    if (done) leave()
    else if (!current.peek()) turn.update(n => n + 1)
  }
  // The panel stays with the photo it shows when that one is moved, here or in another window.
  const stopFollowing = store.keep({
    names: () => order.filter(Boolean),
    follow(names) {
      if (names.forgotten) return void queueMicrotask(close)
      order.forEach((id, i) => { order[i] = names.get(id) || '' })
      if (order[here] === current.peek()) return
      const back = place()
      if (order[here]) show(here)
      else current.set('')
      queueMicrotask(back)
    },
  })

  // Also when the address leads to another photo, which opens by itself.
  const left = () => { if (location.hash !== hashOf(last)) finish(false) }
  function finish(back) {
    if (shut) return
    shut = true
    removeEventListener('hashchange', left)
    stopFollowing()
    const at = last
    travel(() => dialog.el.querySelector('.lib-photo__print'), () => dialog.close(), () => frameOf(at))
    if (back && pushed) history.back()
    else if (back) history.replaceState(null, '', `#/photos/${encodeURIComponent(at.split('/')[0])}`)
    onClose?.(at)
  }
  const close = () => finish(true)
  // The page is drawn again when the photo or its name changed. Whoever is typing beside it stays in the same field, at the
  // same place: this remembers it, and answers with the way back.
  function place() {
    const at = document.activeElement, form = '.lib-photo__form', name = at?.closest?.(form) && at.labels?.[0]?.textContent
    const range = name && [at.selectionStart, at.selectionEnd]
    return () => {
      const same = name && [...dialog.el.querySelectorAll(`${form} label`)].find(l => l.textContent === name)?.control
      if (!same) return
      same.focus({ preventScroll: true })
      if (range[0] !== null) try { same.setSelectionRange(...range) } catch { /* a list has no cursor */ }
    }
  }
  const again = () => queueMicrotask(() => { const back = place(); turn.update(n => n + 1); back() })
  addEventListener('hashchange', left)

  travel(() => frameOf(id), () => {
    dialog = openDialog({
      label: 'Photo', class: 'lib-photo',
      content: () => h('div', { class: 'lib-photo__in' }, () => {
        const at = current()
        turn()
        return untrack(() => {
          const photo = store.photo(at)
          return photo ? page(photo, { step, close, remove, here, order, again }) : deleting ? null : gone(last, { step, close })
        })
      }),
      onClose: () => { if (!shut) finish(true) },
    })
    dialog.el.addEventListener('keydown', e => {
      if (e.target.closest('input, textarea, select, .lib-photo__point') || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1) }
    })
  }, () => dialog.el.querySelector('.lib-photo__print'))
}

function page(photo, { step, close, remove, here, order, again }) {
  const id = photo.id, at = path(id)
  // The photo with everything the owner changed about it, also while that is still being saved.
  const live = () => saver.view(at, store.photo(id) || photo)
  const x = () => live().focus_x, y = () => live().focus_y
  const [title, description, priority] = ['title', 'description', 'priority'].map(key => shown(at, key, () => store.photo(id) || photo))
  const change = (key, s) => value => { s.set(value); saver.change(at, { [key]: value }) }
  const saved = () => ({ saving: 'Saving', saved: 'Saved', failed: 'Not saved' })[saver.state(at)] ?? ''
  // Another file, or the same one after another try: a new picture, a new shape, or new words about what is wrong with it.
  // Everything that is done here goes along with `photo`, so it is about the picture that is on screen.
  effect(() => { const now = store.photo(id); if (!now || now.print !== photo.print || now.key !== photo.key || now.problem !== photo.problem) untrack(again) })
  // Leaving is the moment to save, not to wait for more.
  onStop(() => { saver.flush(at) })
  saver.forget(at)          // "Saved" is about this visit

  // -- The photo, and where the eye should land --------------------------------
  // Both at once, because they are one point.
  const aimAt = (across, down) => saver.change(at, { focus_x: round(across), focus_y: round(down) }), round = n => Math.round(clamp(n) * 10) / 10
  const point = h('button', { class: 'lib-photo__point', type: 'button', style: { left: () => `${x()}%`, top: () => `${y()}%` },
    'aria-label': () => `Focal point, ${Math.round(x())}% from the left and ${Math.round(y())}% from the top. Arrow keys move it.`,
    on: { keydown: e => {
      const by = e.shiftKey ? 10 : 1, d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key]
      if (!d) return
      e.preventDefault()
      untrack(() => aimAt(x() + d[0], y() + d[1]))
    } } })
  const ready = !!photo.key
  const image = ready && h('img', { src: photoUrl(photo, Math.min(innerWidth, 1500) * Math.min(devicePixelRatio || 1, 2)), alt: photo.description || photoName(photo), draggable: 'false', style: { backgroundImage: photo.blur ? `url("${photo.blur}")` : '' } })
  const print = h('div', { class: 'lib-photo__print', style: { '--r': photo.width && photo.height ? String(photo.width / photo.height) : '1.5', '--tone': photo.tone } }, image, ready && point)
  const aim = e => { const r = print.getBoundingClientRect(); aimAt((e.clientX - r.left) / r.width * 100, (e.clientY - r.top) / r.height * 100) }
  if (ready) print.addEventListener('pointerdown', e => {
    if (e.button || (e.pointerType === 'touch' && e.target !== point)) return
    e.preventDefault()
    point.focus({ preventScroll: true })
    aim(e)
    print.setPointerCapture(e.pointerId)
    const stop = () => { print.removeEventListener('pointermove', aim); print.removeEventListener('pointerup', stop); print.removeEventListener('pointercancel', stop) }
    print.addEventListener('pointermove', aim); print.addEventListener('pointerup', stop); print.addEventListener('pointercancel', stop)
  })
  // On a touch screen a tap sets the point, so that a finger can still scroll the page.
  if (ready) print.addEventListener('click', e => { if (e.pointerType === 'touch' && e.target !== point) aim(e) })

  const crop = (label, kind) => h('figure', { class: `lib-crop lib-crop--${kind}` },
    h('div', {}, h('img', { src: photoUrl(photo, 800), alt: '', style: { objectPosition: () => `${x()}% ${y()}%` } })), h('figcaption', { class: 'quiet' }, label))

  const top = h('div', { class: 'lib-photo__top' },
    h('span', { class: 'mark', 'aria-label': `Photo ${here + 1} of ${order.length}` }, `${here + 1} / ${order.length}`),
    iconButton({ label: 'Previous photo', icon: 'left', disabled: here <= 0, onClick: () => { step(-1) } }),
    iconButton({ label: 'Next photo', icon: 'right', disabled: here >= order.length - 1, onClick: () => { step(1) } }),
    iconButton({ label: 'Close', icon: 'close', onClick: close }))

  // -- Another file in its place ----------------------------------------------------
  const refused = signal('')
  let open = true
  onStop(() => { open = false })
  const replace = async () => {
    // The owner may take a while to choose, and the photo may be moved meanwhile.
    const name = photoName(untrack(live)), it = following([id]), [chosen] = await chooseFiles({ one: true }), [now] = it.now()
    it.stop()
    if (!chosen) return
    refused.set('')
    try {
      if (!now) throw new Error('The file was not replaced. This photo was deleted in another window.')
      await replacePhoto({ id: now, print: photo.print }, chosen.file)
      toast(`${name} has a new file`)
    } catch (error) {
      // When another file is there by now, this page is drawn again to show it.
      if (open && error.status !== 412) refused.set(error.message)
      else toast(`${name}: ${error.message}`, { kind: 'error', time: 12000 })
    }
  }

  // -- The words ------------------------------------------------------------------
  const { exposure: e } = photo, camera = [[e.camera, e.lens], [e.focal, e.aperture, e.shutter, e.iso]].map(l => l.filter(Boolean)).filter(l => l.length)
  const home = signal(photo.category)
  const cat = () => store.library().categories.find(c => c.slug === photo.category)
  const form = h('div', { class: 'lib-photo__form' },
    h('header', { class: 'lib-photo__head' }, h('h2', { class: 'lib-photo__name' }, () => title().trim() || photo.file), h('span', { class: 'quiet', role: 'status' }, () => saved()), iconButton({ label: 'Close', icon: 'close', onClick: close })),
    () => store.lost().length > 0 && h('section', { class: 'ui-group' }, h('p', { class: 'ui-hint' }, 'These changes of yours could not be saved. Copy what you still need, then let it go.'), lostWords()),
    photo.note && h('section', { class: 'ui-group' }, h('p', { class: 'mail__full' }, icon('warning'), h('span', {}, photo.note))),
    h('section', { class: 'ui-group' },
      text({ label: 'Title', value: title, onInput: change('title', title), placeholder: photoName({ ...photo, title: '' }), limit: PHOTO_TITLE }),
      area({ label: 'Description', value: description, onInput: change('description', description), rows: 2, limit: PHOTO_TEXT, hint: 'Say what is in the photo. Screen readers read this aloud to people who cannot see it, and search engines use it.' })),
    ready && h('section', { class: 'ui-group' }, h('h3', { class: 'ui-group__title' }, 'Focal point'),
      h('p', { class: 'ui-hint' }, 'Click the photo where the eye should land. When a screen cuts the photo, that part stays in view.'),
      h('div', { class: 'lib-crops' }, crop('Phone', 'phone'), crop('Desktop', 'desktop')),
      () => (live().focus_own ? h('div', {}, button({ label: 'Let Phos choose', onClick: () => saver.change(at, { focus_auto: true }, { wait: 0 }) })) : h('p', { class: 'ui-hint' }, 'Phos found this point.'))),
    h('section', { class: 'ui-group' },
      number({ label: 'Priority', value: priority, onInput: change('priority', priority), min: 0, max: 1000, step: 1, hint: 'While you have chosen no photos for the first screen, the ones with the highest number go there.' })),
    ready && h('section', { class: 'ui-group' }, h('h3', { class: 'ui-group__title' }, 'Light'),
      h('div', { class: 'lib-light', role: 'img', 'aria-label': `Tone ${photo.tone}, palette ${photo.palette.join(', ')}` }, h('span', { style: { background: photo.tone }, title: `Tone ${photo.tone}` }), photo.palette.map(c => h('span', { style: { background: c }, title: c }))),
      h('p', { class: 'ui-hint' }, 'The first colour is the light this photo gives to the page around it.')),
    h('section', { class: 'ui-group' }, h('h3', { class: 'ui-group__title' }, 'Record'),
      h('div', { class: 'lib-record mark' }, camera.map(line => h('p', {}, line.map(w => h('span', {}, w)))), !camera.length && h('p', { class: 'lib-record__none' }, 'The file carries no camera record.'),
        h('p', {}, e.taken && h('span', {}, day(e.taken)), photo.width ? h('span', {}, `${photo.width} × ${photo.height}`) : null, photo.source_bytes ? h('span', {}, bytes(photo.source_bytes)) : null, h('span', {}, photo.file)))),
    h('section', { class: 'ui-group' }, h('h3', { class: 'ui-group__title' }, 'Where it is used'), usesOf(id, () => cat()?.name)),
    h('section', { class: 'ui-group' },
      select({ label: 'Category', value: home, options: () => store.library().categories.map(c => ({ value: c.slug, label: c.name })), onInput: async to => { home.set(to); if (!await movePhotos([photo], to)) home.set(photo.category) } }),
      h('div', { class: 'lib-photo__acts' },
        ready && button({ label: () => (cat()?.cover === id ? 'Is the category cover' : 'Use as category cover'), disabled: () => cat()?.cover === id, onClick: () => patchCategory(photo.category, { cover: id, cover_print: photo.print }) }),
        ready && button({ label: 'Add to gallery', onClick: ev => { galleryMenu(ev.currentTarget, [photo]) } }),
        // A photo that could not be developed has this button in the middle of the page.
        !photo.problem && button({ label: 'Replace the file', onClick: replace, disabled: () => replacing().has(id) }),
        button({ label: 'Delete photo', kind: 'danger', onClick: () => remove(photo) })),
      !photo.problem && progress(id, refused)))
  return [h('div', { class: 'lib-photo__view' }, top, ready ? print : trouble(photo, { replace, refused })), form]
}

/// The places that show the photo, as the server says: it also knows where nothing was chosen and Phos took this one.
function usesOf(id, category) {
  const uses = signal(null), wrong = signal('')
  let timer = 0, serial = 0
  const ask = async () => {
    const mine = ++serial
    try {
      const r = await api.post('uses', { photos: [id], category: '' })
      if (mine === serial) batch(() => { uses.set(r); wrong.set('') })
    } catch (error) {
      if (mine !== serial) return
      wrong.set(error.message)
      clearTimeout(timer)
      timer = setTimeout(ask, 4000)
    }
  }
  // Asked again when something was saved, once for several changes in a row.
  effect(() => { store.savedTick(); clearTimeout(timer); timer = setTimeout(ask, untrack(uses) ? 400 : 0) })
  onStop(() => { clearTimeout(timer); serial++ })
  return () => {
    if (wrong()) return h('p', { class: 'ui-hint' }, `Phos cannot say where this photo is used right now. ${wrong()}`)
    if (!uses()) return h('p', { class: 'ui-hint' }, 'Looking for its places')
    const { draft, live } = uses(), name = (p, site) => placeOf(p, site, store.library())
    const still = live.filter(p => !draft.some(d => d.place === p.place)).map(p => name(p, store.live()).label)
    return [draft.length ? h('ul', { class: 'lib-uses' }, draft.map(p => { const { label, href } = name(p, store.site()); return h('li', {}, h('a', { href }, label), p.auto && h('span', { class: 'quiet' }, ' picked by Phos')) })) : h('p', { class: 'ui-hint' }, `Only in its category${category() ? `, ${category()}` : ''}.`),
      still.length > 0 && h('p', { class: 'ui-hint' }, `Until you publish, visitors also see it in ${listed([...new Set(still)])}.`)]
  }
}

/// Instead of a photo that was deleted while it was open here, with what the owner had typed about it.
function gone(id, { step, close }) {
  const top = h('div', { class: 'lib-photo__top' }, iconButton({ label: 'Previous photo', icon: 'left', onClick: () => { step(-1) } }), iconButton({ label: 'Next photo', icon: 'right', onClick: () => { step(1) } }), iconButton({ label: 'Close', icon: 'close', onClick: close }))
  return [h('div', { class: 'lib-photo__view' }, top, h('div', { class: 'lib-photo__trouble' }, h('p', { class: 'head' }, 'This photo is gone'), h('p', {}, `${id.split('/')[1]} was deleted, or its file is no longer in the photos folder.`))),
    h('div', { class: 'lib-photo__form' },
      h('header', { class: 'lib-photo__head' }, iconButton({ label: 'Close', icon: 'close', onClick: close })),
      h('section', { class: 'ui-group' }, () => store.lost().length > 0 && h('p', { class: 'ui-hint' }, 'These changes of yours could not be saved. Copy what you still need, then let it go.'), lostWords()))]
}

/// How far the new file is, and why it was refused.
const progress = (id, refused) => h('div', { class: 'lib-swap', role: 'status' }, () => {
  const now = replacing().get(id)
  if (!now) return refused() && h('p', { class: 'ui-over' }, refused())
  const { sent, away, stop } = now
  if (away()) return [h('p', { class: 'ui-hint' }, 'Phos does not answer. The new file is sent again as soon as it does.'), button({ label: 'Stop waiting', onClick: stop })]
  return [h('p', { class: 'ui-hint' }, () => (sent() < 1 ? `Sending the new file, ${Math.round(sent() * 100)}%` : 'Developing the new file')), h('i', { style: { scale: () => `${sent()} 1` }, 'aria-hidden': 'true' })]
})

/// What went wrong with a photo that could not be developed, and what to do about it.
function trouble(photo, { replace, refused }) {
  if (!photo.problem) return h('div', { class: 'lib-photo__trouble' }, h('p', { class: 'head' }, 'Still developing'), h('p', {}, 'The photo appears here when it is done.'))
  return h('div', { class: 'lib-photo__trouble' },
    h('p', { class: 'head' }, 'This photo could not be developed'), h('p', {}, photo.problem), h('p', { class: 'quiet' }, 'Visitors do not see it until this is solved. A new file keeps its title and its places.'),
    h('div', { class: 'lib-photo__acts' },
      button({ label: 'Replace the file', kind: 'primary', onClick: replace, disabled: () => replacing().has(photo.id) }),
      button({ label: 'Try again', disabled: () => replacing().has(photo.id), onClick: async () => {
        try { await store.setLibrary(await api.post(`${path(photo.id)}/develop`, undefined, { print: photo.print })) } catch (error) { failed(error); if (error.status === 412) store.refresh().catch(() => {}) }
      } })), progress(photo.id, refused))
}
