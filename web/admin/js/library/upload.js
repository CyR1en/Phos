// Adding photos: one queue for the whole admin, so uploads go on while the owner works elsewhere.
import { signal, effect, scope, batch, h } from '../lib/dom.js'
import { api, photoPath } from '../lib/api.js'
import { store } from '../lib/store.js'
import { saver } from '../lib/saver.js'
import { CATEGORY_NAME } from '../lib/limits.js'
import { sheet, button, toast, limited, overNote } from '../lib/ui.js'
import { followGallery } from './actions.js'

const AT_ONCE = 3
export const ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp'
const READS = /\.(jpe?g|png|webp)$/i
const IGNORE = /^(\.|_meta\.yaml$|thumbs\.db$|desktop\.ini$)/i

/// Every photo being added, in the order they were chosen:
/// { key, file, name, category, phase, sent: signal 0..1, error, again, preview, ratio, id, gallery?, turn }
/// phase: waiting, sending, developing, done, failed. `gallery` is the one that gets the photo as soon as the server has it.
export const jobs = signal([])
const keys = new Map()            // photo id -> the key its thumbnail already has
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

/// files: [{ file, folder }]. Returns the keys of the new jobs. With `gallery` (an address) the photos go into that gallery
/// too, in the order they were chosen, wherever the owner is by the time they arrive.
export function addFiles(files, category, { gallery = '' } = {}) {
  const fresh = [], mark = gallery && { slug: gallery }
  if (mark) followGallery(mark, store.site.peek())
  for (const { file } of files) {
    if (IGNORE.test(file.name)) continue
    const job = { key: `job:${++serial}`, turn: serial, file, name: file.name, category, gallery: mark || null, phase: 'waiting', sent: signal(0), error: '', again: true, preview: '', ratio: 1.5, id: '' }
    const error = refused(file)
    if (error) Object.assign(job, { phase: 'failed', again: false, error })
    fresh.push(job)
  }
  if (!fresh.length) return []
  for (const j of jobs.peek()) if (j.phase === 'done' && j.preview) URL.revokeObjectURL(j.preview)
  jobs.update(list => [...list.filter(j => j.phase !== 'done'), ...fresh])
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
    patch(job.key, { phase: 'sending', error: '' })
    send(job).finally(() => { running--; pump() })
  }
}

async function send(job) {
  job.sent.set(0)
  try {
    const answer = await api.upload(photoPath(`${job.category}/${job.name}`), job.file, { onProgress: part => job.sent.set(part) })
    const { photo } = answer
    job.sent.set(1)
    keys.set(photo.id, job.key)
    batch(() => {
      patch(job.key, { id: photo.id, phase: photo.key || photo.problem ? 'done' : 'developing' })
      store.setLibrary(answer)
    })
    if (job.gallery) hang(job, photo.id)
  } catch (error) {
    patch(job.key, { phase: 'failed', again: error.status !== 413 && error.status !== 415, error: error.message })
  }
}

// A gallery that waits for photos may get another address meanwhile, or go and come back with undo.
effect(() => {
  const site = store.site()
  if (site) for (const mark of new Set(jobs.peek().map(j => j.gallery).filter(Boolean))) followGallery(mark, site)
})
/// Puts a photo that arrived into its gallery, before the ones that were chosen after it but came first.
function hang(job, id) {
  const { slug } = job.gallery
  if (!store.site.peek().galleries.some(g => g.slug === slug)) return
  store.edit('Add photos to the gallery', site => {
    const { photos } = site.galleries.find(g => g.slug === slug)
    if (photos.includes(id)) return
    const later = new Set(jobs.peek().filter(j => j.gallery === job.gallery && j.id && j.turn > job.turn).map(j => j.id))
    const at = photos.findIndex(p => later.has(p))
    photos.splice(at < 0 ? photos.length : at, 0, id)
  })
}

/// Files on their way into the place of a photo: id -> signal 0..1, how much of it was sent.
export const replacing = signal(new Map())
/// Puts another file in the place of a photo, which keeps its words and every place it is used in. Resolves to its id, whose
/// ending follows the new file. The old photo stays untouched when the new file cannot be used, and the reason is thrown.
export async function replacePhoto(id, file) {
  const error = refused(file)
  if (error) throw new Error(`${file.name}: ${error}`)
  const sent = signal(0), show = on => replacing.update(all => { const next = new Map(all); if (on) next.set(id, sent); else next.delete(id); return next })
  const at = photoPath(id)
  show(true)
  try {
    return await saver.hold([at], async then => {
      const { photo } = await api.upload(`${at}?replace=1`, file, { onProgress: part => sent.set(part) })
      if (photo.id !== id) {
        renamed(id, photo.id)
        then.renamed(at, photoPath(photo.id))
      }
      await store.refresh()
      return photo.id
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
  for (const job of jobs.peek()) if (job.phase === 'failed' && job.again && (!key || job.key === key)) patch(job.key, { phase: 'waiting', error: '' })
  pump()
}
export function dismiss(key) {
  jobs.update(list => list.filter(j => !(j.phase === 'failed' && (!key || j.key === key))))
}
/// A photo that moved keeps its thumbnail.
export function renamed(from, to) { if (keys.has(from)) { keys.set(to, keys.get(from)); keys.delete(from) } }

addEventListener('beforeunload', e => {
  if (replacing.peek().size || jobs.peek().some(j => j.phase === 'waiting' || j.phase === 'sending')) e.preventDefault()
})

/// Resolves to the photo's id once the server has the file, or to null when it was refused.
export const arrived = key => new Promise(done => {
  const { stop } = scope(() => effect(() => {
    const job = jobs().find(j => j.key === key)
    if (job && !job.id && job.phase !== 'failed') return
    queueMicrotask(() => { stop(); done(job?.id || null) })
  }))
})

export const jobItem = job => ({
  key: job.key, id: '', job, name: job.name, ratio: job.ratio, preview: job.preview,
  state: job.phase === 'done' ? 'developing' : job.phase,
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

export async function createCategory(name) {
  const answer = await api.post('categories', { name: name.trim() })
  await store.setLibrary(answer)
  return answer.category.slug
}

/// One line that makes a category. made(slug) is called when it is there.
export function newName({ label, value = '', placeholder, action, kind = 'primary', focus, made }) {
  const typed = signal(value), wrong = signal(''), id = `new-name-${++serial}`, { over, props } = limited(typed, CATEGORY_NAME, id)
  const input = h('input', { class: 'ui-input', type: 'text', value, placeholder, 'aria-label': label, autocomplete: 'off', autofocus: focus, ...props, on: { input: () => batch(() => { typed.set(input.value); wrong.set('') }) } })
  const submit = async e => {
    e.preventDefault()
    if (!input.value.trim() || over() || go.getAttribute('aria-busy')) return input.focus()
    go.setAttribute('aria-busy', 'true')
    try { made(await createCategory(input.value)) } catch (error) { wrong.set(error.message) } finally { go.removeAttribute('aria-busy') }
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
