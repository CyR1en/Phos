// Adding photos: one queue for the whole admin, so uploads go on while the owner works elsewhere.
import { signal, effect, scope, batch, untrack, h } from '../lib/dom.js'
import { api, photoPath } from '../lib/api.js'
import { newId } from '../lib/ids.js'
import { store } from '../lib/store.js'
import { saver } from '../lib/saver.js'
import { CATEGORY_NAME } from '../lib/limits.js'
import { sheet, button, toast, limited, overNote } from '../lib/ui.js'

const AT_ONCE = 3
export const ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp'
const READS = /\.(jpe?g|png|webp)$/i
const IGNORE = /^(\.|_meta\.yaml$|thumbs\.db$|desktop\.ini$)/i

/// Every photo being added, in the order they were chosen:
/// { key, request, file, name, category, moved, phase, sent: signal 0..1, error, again, tried, unsure, preview, ratio, id, print, gallery, scene, hung, turn }
/// phase: waiting, sending, away, developing, done, failed. `id` is '' until the photo is in the library of this window, and
/// `print` is the picture it is. `away`: no answer came, so nobody knows whether the file arrived. It is sent again as soon as the
/// server can be reached, under the same `request`, so that Phos adds it once. `unsure`: the owner did not want to wait for that. `tried`: it may have arrived before.
/// `gallery` is the id of the one that gets the photo as soon as it is there, `scene` says that a scene does, and `hung` that
/// this is settled. `moved` is as of when the category was chosen.
export const jobs = signal([])
const keys = new Map()            // photo id -> the key its thumbnail already has
const orders = new Map()          // gallery id -> [{ turn, id }], what was put into it while earlier ones may still come
let serial = 0
let running = 0

export const keyOf = id => keys.get(id) || id
const patch = (key, more) => jobs.update(list => list.map(j => (j.key === key ? { ...j, ...more } : j)))
const find = key => jobs.peek().find(j => j.key === key)

/// Why Phos cannot use a file, or ''.
function refused(file) {
  if (!READS.test(file.name) && !/^image\/(jpeg|png|webp)$/.test(file.type)) {
    const photo = /^image\//.test(file.type) || /\.(heic|heif|tiff?|dng|cr[23]|nef|arw|raf|orf|rw2|avif|gif|psd)$/i.test(file.name)
    return photo ? 'Phos reads JPEG, PNG and WebP. Export this photo as a JPEG and add that.' : 'This file is not a photo.'
  }
  return file.size ? '' : 'This file is empty.'
}

/// files: [{ file, folder }]. Returns the keys of the new jobs. With `gallery` (its id) the photos go into that gallery
/// too, in the order they were chosen, wherever the owner is by the time they arrive. `scene`: see `arrived`.
export function addFiles(files, category, { gallery = '', scene = false } = {}) {
  const fresh = []
  for (const { file } of files) {
    if (IGNORE.test(file.name)) continue
    const job = { key: `job:${++serial}`, request: newId(), turn: serial, file, name: file.name, category, moved: store.moved.peek(), gallery, scene, hung: false, phase: 'waiting', sent: signal(0), error: '', again: true, tried: false, unsure: false, preview: '', ratio: 1.5, id: '', print: '' }
    const error = refused(file)
    if (error) Object.assign(job, { phase: 'failed', again: false, error })
    fresh.push(job)
  }
  if (!fresh.length) return []
  const over = j => j.phase === 'done' && !open(j)
  for (const j of jobs.peek()) if (over(j) && j.preview) URL.revokeObjectURL(j.preview)
  jobs.update(list => [...list.filter(j => !over(j)), ...fresh])
  shape(fresh.filter(j => j.phase === 'waiting'))
  look(fresh.filter(j => j.phase === 'waiting').map(j => j.key))
  pump()
  return fresh.map(j => j.key)
}

/// Reads only the start of each file to learn its shape, so that every new photo has its place in the
/// rows before the first one is decoded.
async function shape(list) {
  const ratios = await Promise.all(list.map(async j => {
    try { return ratioOf(new DataView(await j.file.slice(0, 262144).arrayBuffer())) } catch { return 0 }
  }))
  const known = new Map(list.map((j, i) => [j.key, ratios[i]]).filter(([, r]) => r > 0))
  if (known.size) jobs.update(all => all.map(j => (known.has(j.key) && !j.preview ? { ...j, ratio: known.get(j.key) } : j)))
}
export function ratioOf(d) {
  if (d.getUint32(0) === 0x89504e47) return d.getUint32(16) / d.getUint32(20)
  if (d.getUint16(0) !== 0xffd8) return 0
  let turned = false
  for (let at = 2; at + 9 < d.byteLength;) {
    const kind = d.getUint16(at), size = d.getUint16(at + 2)
    if (kind === 0xffe1 && d.getUint32(at + 4) === 0x45786966) {
      // Exif: orientations 5 to 8 lie on their side.
      const tiff = at + 10, small = d.getUint16(tiff) === 0x4949, dir = tiff + d.getUint32(tiff + 4, small)
      for (let i = 0, n = d.getUint16(dir, small); i < n; i++) if (d.getUint16(dir + 2 + i * 12, small) === 0x0112) turned = d.getUint16(dir + 10 + i * 12, small) > 4
    }
    if (kind >= 0xffc0 && kind <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(kind)) {
      const r = d.getUint16(at + 7) / d.getUint16(at + 5)
      return turned ? 1 / r : r
    }
    if (kind >> 8 !== 0xff) return 0
    at += 2 + size
  }
  return 0
}

/// Shows the local files at once, as small pictures so that a hundred of them stay light.
function look(list) {
  const next = async () => { while (list.length) await preview(list.shift()) }
  for (let i = 0; i < AT_ONCE; i++) next()
}
async function preview(key) {
  const job = find(key)
  if (!job || job.phase === 'done') return
  try {
    const url = URL.createObjectURL(job.file)
    const image = new Image()
    image.src = url
    await image.decode()
    const { naturalWidth: w, naturalHeight: t } = image, scale = Math.min(1, 900 / Math.max(w, t))
    const canvas = h('canvas', { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(t * scale)) })
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .86))
    URL.revokeObjectURL(url)
    if (find(key)) patch(key, { ratio: w / t, preview: URL.createObjectURL(blob) })
  } catch { /* the server will say what is wrong with it */ }
}

function pump() {
  while (running < AT_ONCE) {
    const job = jobs.peek().find(j => j.phase === 'waiting')
    if (!job) return
    running++
    patch(job.key, { phase: 'sending', error: '', unsure: false })
    send(job).finally(() => { running--; pump() })
  }
}

async function send(job) {
  job.sent.set(0)
  try {
    const answer = await api.upload(photoPath(`${job.category}/${job.name}`), job.file, { moved: job.moved, id: job.request, repeated: job.tried, onProgress: part => job.sent.set(part) })
    job.sent.set(1)
    patch(job.key, { print: answer.photo.print })
    if (answer.moved === store.moved.peek()) batch(() => { land(job, answer.photo.id); store.setLibrary(answer) })
    else landLater(job, answer)
  } catch (error) {
    if (error.status) return patch(job.key, { phase: 'failed', tried: true, unsure: job.tried && says(error), again: ![404, 410, 413, 415].includes(error.status), error: error.message })
    if (!jobs.peek().some(j => j.phase === 'away')) toast('Phos does not answer. Photos that were on their way are sent again as soon as it does, and none is added twice.', { kind: 'error' })
    patch(job.key, { phase: 'away', tried: true })
    reachable().then(() => { if (find(job.key)?.phase === 'away') retry(job.key) })
  }
}
/// An answer that is about the server at this moment. It says nothing about a file that was sent before.
const says = ({ status }) => status === 410 || status === 429 || status >= 500
let reaching = null
/// Resolves when the server answers again. Looks every few seconds, and at once when the browser is back online.
function reachable() {
  return (reaching ??= (async () => {
    for (;;) {
      await new Promise(done => {
        const go = () => { clearTimeout(timer); removeEventListener('online', go); done() }, timer = setTimeout(go, 4000)
        addEventListener('online', go)
      })
      // Whatever it says is an answer.
      const error = await api.get('session').then(() => null, e => e)
      if (error?.status !== 0) return void (reaching = null)
    }
  })())
}
/// The owner does not want to wait any longer for the ones that nobody knows about.
export function stopWaiting() {
  jobs.update(list => list.map(j => (j.phase === 'away' ? { ...j, phase: 'failed', unsure: true, error: 'No answer came. Look for it under Photos. Trying again does not add it twice.' } : j)))
}
/// What became of one that is not there, as a sentence.
export const notAdded = job => (job.unsure ? `It is not certain that ${job.name} was added.` : job.id ? `${job.name} could not be developed.` : `${job.name} was not added.`) + ` ${job.error}`

function land(job, id) {
  if (id) keys.set(id, job.key)
  patch(job.key, id ? { id, phase: 'developing' } : { phase: 'done', hung: true })
}
/// Photos moved that this window has not heard of. Until it has, the name of the new photo may belong to another one here.
async function landLater(job, { photo, moved }) {
  for (;;) {
    try { return await store.today([photo.id], moved, ([id]) => land(job, id)) } catch (error) {
      if (error.status !== 410) { await new Promise(done => setTimeout(done, 3000)); continue }
      land(job, '')
      if (job.gallery || job.scene) toast(`${job.name} was added to your photos, but not where you dropped it. Choose it there.`, { kind: 'error' })
      return store.refresh().catch(() => {})
    }
  }
}

// -- Into the gallery -----------------------------------------------------------

/// Still on its way into a gallery or a scene.
const open = j => !!(j.gallery || j.scene) && !j.hung && j.phase !== 'failed'
// With those that failed, so that whoever waits for them can say so. One that somebody waits for is not there before visitors
// can see it, so it has to be developed too, and has failed when that is not possible.
store.join({ unsaved: () => false, flush: async () => {}, trouble: () => '', coming: asked => jobs().filter(j => j.gallery || j.scene).flatMap(j => {
  const photo = j.hung && asked?.has(j.key) && store.photo(j.id)
  if (j.hung && (!photo || (photo.key && !photo.problem))) return []
  const now = !photo ? j : photo.problem ? { ...j, phase: 'failed', error: photo.problem } : { ...j, phase: 'developing' }
  return [{ ...now, said: notAdded(now) }]
}) })

let hanging = false
async function hangAll() {
  const ready = () => jobs.peek().filter(j => j.gallery && !j.hung && j.id).sort((a, b) => a.turn - b.turn)
  if (hanging || !ready().length || store.conflict.peek()) return
  hanging = true
  try {
    // While the owner is asked which version to keep, there is no site to put them into.
    if (!(await store.together()) || store.conflict.peek()) return
    batch(() => {
      const left = ready().filter(job => !hang(job))
      if (left.length) toast(`${left.length === 1 ? `${left[0].name} is` : `${left.length} photos are`} in your photos, but not in a gallery. The one you dropped ${left.length === 1 ? 'it' : 'them'} on was deleted.`, { kind: 'error' })
    })
  } finally { hanging = false }
  hangAll()
}
/// Puts a photo that arrived into its gallery, before the ones that were chosen after it but came first. False when the gallery is gone.
function hang(job) {
  const mine = g => g.id === job.gallery, there = store.site.peek().galleries.some(mine)
  if (there) {
    const order = orders.get(job.gallery) ?? orders.set(job.gallery, []).get(job.gallery), later = new Set(order.filter(o => o.turn > job.turn).map(o => o.id))
    order.push({ turn: job.turn, id: job.id })
    store.edit('Add photos to the gallery', site => {
      const { photos } = store.one(site.galleries, job.gallery)
      if (photos.includes(job.id)) return
      const at = photos.findIndex(p => later.has(p))
      photos.splice(at < 0 ? photos.length : at, 0, job.id)
    }, [job], [job.key])
  }
  patch(job.key, { hung: true })
  return there
}
effect(() => { jobs(); store.site(); store.conflict(); untrack(hangAll) })
// The order is known until nothing that was chosen earlier can come any more. What failed can be tried again.
effect(() => { for (const id of [...orders.keys()]) if (!jobs().some(j => j.gallery === id && !j.hung && (j.phase !== 'failed' || j.again))) orders.delete(id) })

/// Files on their way into the place of a photo: id -> { sent: signal 0..1, away: signal, true while the server does not answer, stop() }.
export const replacing = signal(new Map())
/// Puts another file in the place of a photo, which keeps its words and every place it is used in. Its ending
/// follows the new file. The old photo stays untouched when the new file cannot be used, and the reason is thrown.
/// Once the server has the file, nothing is thrown any more: looking at the result can wait, and must not sound like a failure.
/// When no answer comes the same file is sent again until there is one, or until the owner stops that. Then `unsure` is thrown.
export async function replacePhoto({ id, print }, file) {
  const error = refused(file)
  if (error) throw new Error(`The file was not replaced. ${file.name}: ${error}`)
  let stopped, lost = false
  const unsure = why => Object.assign(new Error(`It is not certain whether the file was replaced. ${why} Look at the photo when Phos can be reached again. You can replace it with the same file once more.`), { unsure: true })
  const sent = signal(0), away = signal(false), request = newId(), at = photoPath(id), moved = store.moved.peek(), stop = new Promise(done => { stopped = done }), entry = { sent, away, stop: () => stopped(true) }
  const show = on => replacing.update(all => new Map(on ? [...all, [id, entry]] : [...all].filter(([, e]) => e !== entry)))
  show(true)
  try {
    await saver.hold([at], async () => {
      for (;;) {
        try {
          const answer = await api.upload(`${at}?replace=1`, file, { moved, id: request, print: store.print(id, print), onProgress: part => batch(() => { sent.set(part); away.set(false) }) })
          // What the owner has chosen and typed goes on with the new file.
          store.inherit(id, print, answer.photo.print)
          return await store.setLibrary(answer)
        } catch (error) {
          if (error.status) {
            if (lost && says(error)) throw unsure(error.message)
            if (error.status === 412) store.refresh().catch(() => {})
            // Said once, also when the server begins with it.
            error.message = `The file was not replaced. ${error.message.replace(/^The photo was not replaced\. /, '')}`
            throw error
          }
          lost = true
          away.set(true)
          if (await Promise.race([reachable(), stop])) throw unsure('No answer came.')
        }
      }
    })
  } finally { show(false) }
}

// The store asks for the library until every photo is developed.
effect(() => {
  store.library()
  const done = jobs.peek().filter(j => j.phase === 'developing' && (p => !p || p.key || p.problem)(store.photo(j.id)))
  if (done.length) batch(() => { for (const job of done) patch(job.key, { phase: 'done' }) })
})

export function retry(key) {
  for (const job of jobs.peek()) if ((job.phase === 'away' || (job.phase === 'failed' && job.again)) && (!key || job.key === key)) patch(job.key, { phase: 'waiting', error: '' })
  pump()
}
export function dismiss(key) {
  jobs.update(list => list.filter(j => !(j.phase === 'failed' && (!key || j.key === key))))
}

// Photos that move keep their thumbnail, their place in a gallery that still fills, and the file on its way to them.
store.keep({
  names: () => [...keys.keys(), ...replacing.peek().keys(), ...jobs.peek().map(j => j.id), ...[...orders.values()].flat().map(o => o.id)].filter(Boolean),
  follow(names) {
    const now = map => new Map([...map].map(([id, v]) => [names.get(id), v]).filter(([id]) => id)), had = now(keys)
    keys.clear()
    for (const [id, key] of had) keys.set(id, key)
    replacing.update(now)
    for (const order of orders.values()) for (const o of order) o.id = names.get(o.id) || ''
    jobs.update(list => list.map(j => (j.id && names.get(j.id) !== j.id ? { ...j, id: names.get(j.id) || '', hung: j.hung || !names.get(j.id) } : j)))
  },
})

addEventListener('beforeunload', e => {
  if (replacing.peek().size || jobs.peek().some(j => ['waiting', 'sending', 'away'].includes(j.phase) || open(j))) e.preventDefault()
})

/// Calls use([{ id, print }]) once every one of these files is in the library or was refused, with the photos that are there, in the
/// order they were chosen. For files that were added with `scene`: until then they count as on their way.
export const arrived = (chosen, use) => new Promise(done => {
  const mine = () => jobs().filter(j => chosen.includes(j.key))
  const { stop } = scope(() => effect(() => {
    if (mine().some(j => !j.id && j.phase !== 'failed' && j.phase !== 'done')) return
    queueMicrotask(() => {
      stop()
      batch(() => { use(untrack(mine).filter(j => j.id)); for (const key of chosen) patch(key, { hung: true }) })
      done()
    })
  }))
})

export const jobItem = job => ({
  key: job.key, id: '', job, name: job.name, ratio: job.ratio, preview: job.preview,
  state: { done: 'developing', away: 'waiting' }[job.phase] ?? job.phase,
})

// -- Files from the owner ----------------------------------------------------

export function chooseFiles({ folder = false, one = false } = {}) {
  return new Promise(done => {
    const input = h('input', { type: 'file', multiple: !one, accept: folder ? null : ACCEPT, style: 'display:none' })
    if (folder) input.webkitdirectory = true
    input.addEventListener('change', () => { done([...input.files].map(file => ({ file, folder: file.webkitRelativePath?.split('/')[0] || '' }))); input.remove() })
    input.addEventListener('cancel', () => { done([]); input.remove() })
    document.body.append(input)
    input.click()
  })
}

export const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files')

/// Reads dropped files and whole folders. Must be called while the drop event is handled.
export async function dropped(transfer) {
  const entries = [...transfer.items].filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.() || i.getAsFile())
  const plain = [...transfer.files], files = []
  const walk = async (entry, folder) => {
    if (!entry) return
    if (entry instanceof File) return void files.push({ file: entry, folder })
    if (entry.isFile) return void files.push({ file: await new Promise((ok, no) => entry.file(ok, no)), folder })
    const reader = entry.createReader()
    for (;;) {
      const some = await new Promise((ok, no) => reader.readEntries(ok, no))
      if (!some.length) return
      for (const next of some) await walk(next, folder || entry.name)
    }
  }
  for (const entry of entries) await walk(entry, '').catch(() => {})
  // Some browsers hand over files but no entries that can be read. Folders have no type and no size to speak of.
  if (!files.length) for (const file of plain) if (file.type || READS.test(file.name)) files.push({ file, folder: '' })
  return files.filter(({ file, folder }) => !IGNORE.test(file.name) && !(folder && !READS.test(file.name) && !/^image\//.test(file.type)))
}

/// Asks which category the photos belong in. Resolves to a slug, or null.
/// With several folders the answer can also be EACH: a category from every folder.
const EACH = '*'
export function askCategory({ count, folder = '', folders = [], title }) {
  return new Promise(done => {
    let answer = null
    const some = store.library.peek().categories.length > 0
    sheet({
      title: title || (count === 1 ? 'Where does this photo belong?' : `Where do these ${count} photos belong?`),
      onClose: () => done(answer),
      content: close => {
        return h('div', { class: 'lib-ask' },
          !some && h('p', { class: 'ui-sheet__text' }, 'Every photo lives in a category, such as Weddings or Portraits. Name your first one. You can change it later.'),
          folders.length > 1 && button({ label: `Make a category from each of the ${folders.length} folders`, kind: 'primary', onClick: () => { answer = EACH; close() } }),
          h('div', { class: 'lib-ask__list' }, store.library.peek().categories.map((c, i) =>
            h('button', { type: 'button', autofocus: i === 0 && !folder && folders.length < 2, on: { click: () => { answer = c.slug; close() } } }, h('span', {}, c.name), h('span', { class: 'mark quiet' }, String(c.photos.length))))),
          newName({ label: 'Name of a new category', value: folder, placeholder: some ? 'Or a new category' : 'Name of the category', action: 'Create and add', focus: folders.length < 2 && (!some || !!folder),
            kind: (some && !folder) || folders.length > 1 ? 'plain' : 'primary', made: slug => { answer = slug; close() } }))
      },
    })
  })
}

export async function createCategory(name, id) {
  const answer = await api.post('categories', { name: name.trim() }, { id })
  await store.setLibrary(answer)
  return answer.category.slug
}

/// One line that makes a category. made(slug) is called when it is there.
export function newName({ label, value = '', placeholder, action, kind = 'primary', focus, made }) {
  const typed = signal(value), wrong = signal(''), id = `new-name-${++serial}`, { over, props } = limited(typed, CATEGORY_NAME, id)
  const input = h('input', { class: 'ui-input', type: 'text', value, placeholder, 'aria-label': label, autocomplete: 'off', autofocus: focus, ...props, on: { input: () => batch(() => { typed.set(input.value); wrong.set('') }) } })
  // The same name again after no answer came is the same wish, not a second category.
  let wish = { name: '', id: '' }
  const submit = async e => {
    e.preventDefault()
    if (!input.value.trim() || over() || go.getAttribute('aria-busy')) return input.focus()
    go.setAttribute('aria-busy', 'true')
    if (wish.name !== input.value) wish = { name: input.value, id: newId() }
    try { made(await createCategory(input.value, wish.id)) } catch (error) {
      // It was made the first time, and somebody has deleted it since. Whoever asks once more means another one.
      if (error.status === 404) wish = { name: '', id: '' }
      wrong.set(error.message)
    } finally { go.removeAttribute('aria-busy') }
  }
  const go = button({ label: action, kind, type: 'submit' })
  return h('form', { class: 'lib-ask__form', on: { submit } }, h('div', { class: 'lib-ask__new' }, input, go), overNote(over, `${id}o`), h('p', { class: 'ui-over', role: 'alert', hidden: () => !wrong() }, wrong))
}

/// Adds files to a category, asking for one when none is given. options: see addFiles.
export async function addTo(files, category, options) {
  if (!files.length) return []
  const folders = [...new Set(files.map(f => f.folder))]
  const slug = category || await askCategory({ count: files.length, folder: folders.length === 1 ? folders[0] : '', folders: folders.every(Boolean) ? folders : [] })
  if (slug !== EACH) return slug ? addFiles(files, slug, options) : []
  const keys = []
  for (const folder of folders) {
    try {
      const same = store.library.peek().categories.find(c => c.name.toLowerCase() === folder.toLowerCase())
      keys.push(...addFiles(files.filter(f => f.folder === folder), same?.slug || await createCategory(folder), options))
    } catch (error) { toast(error.message, { kind: 'error' }) }
  }
  return keys
}
