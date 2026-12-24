// The server, in and out as JSON.
//
//   await api.get('library')            paths are relative to /api/ (a full '/api/library' works too)
//   await api.put('draft', site, { headers: { 'If-Match': revision } })
//   await api.upload(photoPath('wedding/' + file.name), file, { onProgress: part => {} })
//   await api.patch(path, words, { moved })     for a name that is older than the library is now
//   await api.del(path, { print })              for the photo that looked like this
//
// A photo is named by its place, so its name can mean another photo later. Every request that names one says as of when
// the name is meant, in X-Phos-Moved: as of the library in this window, unless the caller has kept the name for longer.
// The file in that place can be another one by then too. Whoever acts on a photo says which picture the owner had in front
// of them, in X-Phos-Print, and gets a 412 when that is not the one that is there. Only the caller knows, so nothing here
// fills it in.
//
// Every request that changes something has an id of its own, in X-Phos-Request. When it is sent again under the same one, by a
// browser that lost the connection or by us, Phos does not do it twice, but says again what it said. Whoever sends something
// again by themselves gives the `id` that it had before, see newId in ids.js.
//
// Failures throw ApiError { status, message }. `message` is a sentence that can be shown as it is.
// `status` is 0 when no answer came. Then nobody knows whether the server has done what it was asked, so never say that it
// has not. A 401 asks the owner to sign in again and then repeats the request, so callers never see one. Text answers
// (scene/preview) come back as a string.

import { signal } from './dom.js'
import { newId } from './ids.js'

export class ApiError extends Error {
  constructor(status, message) { super(message); this.name = 'ApiError'; this.status = status }
}

let signInAgain = null
/** app.js registers the sign-in screen here: () => Promise that resolves once signed in. */
export function onSignedOut(fn) { signInAgain = fn }

let namedAt = () => undefined
/** store.js registers here which `moved` the names of its library have. */
export function namesAsOf(fn) { namedAt = fn }
const NAMING = /^(\/api\/)?((photos|categories)\/|(uses|delete)$)/
/** The header that goes with a request. Read once: when the request is repeated after signing in, its names have not changed. */
const asOf = (path, moved = namedAt()) => (NAMING.test(path) && moved !== undefined ? { 'X-Phos-Moved': String(moved) } : {})

let doubted = () => {}
/** store.js registers here what to do when the server may have changed something, and its answer never came. */
export function onNoAnswer(fn) { doubted = fn }

const url = path => (path.startsWith('/') ? path : '/api/' + path)
// No part of an address may end in a space or a dot, but the name of a folder may. The server takes the bar off again.
const part = name => encodeURIComponent(/[ .|]$/.test(name) ? name + '|' : name)
export const photoPath = id => `photos/${id.split('/').map(part).join('/')}`
export const categoryPath = slug => `categories/${part(slug)}`
/** The other way: what an address is about, { kind: 'photos', id: 'category/file' } or { kind: 'categories', id: slug }. */
export function named(path) {
  const [kind, ...parts] = path.split('/')
  return { kind, id: parts.map(p => decodeURIComponent(p).replace(/\|$/, '')).join('/') }
}
/** How many requests that save something have been waiting for longer than anybody expects. Reactive. */
export const slow = signal(0)
const SAVES = (method, path) => method === 'PATCH' || (method === 'PUT' && path === 'draft')
function watched(sent) {
  let late = false
  const timer = setTimeout(() => { late = true; slow.update(n => n + 1) }, 5000)
  return sent.finally(() => { clearTimeout(timer); if (late) slow.update(n => n - 1) })
}

const UNREACHABLE = 'Phos cannot be reached. Check the connection and that the server is running.'
const PERHAPS = ' It may have got this all the same, so look at the result before you do it again.'
// These ask for something, but change nothing.
const ASKS = /^(uses|login|logout|scene\/preview)$/
/** What a caller hears when no answer came. What is said again by itself needs no more words than that. */
function noAnswer(method, path) {
  if (method === 'GET' || method === 'PATCH' || method === 'PUT' || ASKS.test(path)) return new ApiError(0, UNREACHABLE)
  doubted()
  return new ApiError(0, UNREACHABLE + PERHAPS)
}
// What stands between here and Phos answers with these when Phos itself did not.
const silent = status => status === 502 || status === 504
const FALLBACK = {
  401: 'Sign in first.', 403: 'The server refused that request.', 404: 'That no longer exists.',
  413: 'That file is too large for the server.', 429: 'Too many tries. Wait a minute, then try again.',
}

function parse(type, text) {
  if (!(type || '').includes('json')) return text
  try { return text ? JSON.parse(text) : {} } catch { return null }
}

const failure = (status, body) =>
  new ApiError(status, (body && typeof body === 'object' && body.error) || FALLBACK[status] || `The server could not do that (${status}).`)

async function request(method, path, body, { headers = {}, moved, print, id, signal, again = true } = {}) {
  headers = { ...asOf(path, moved), ...(print && { 'X-Phos-Print': print }), ...(method !== 'GET' && { 'X-Phos-Request': id ?? newId() }), ...headers }
  const init = { method, credentials: 'same-origin', cache: 'no-store', signal, headers: { Accept: 'application/json, text/html', ...headers } }
  if (method !== 'GET') init.headers['X-Phos'] = '1'
  if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body) }
  // A small change reaches the server even when the page closes right after it. Browsers allow that up to 64 kB in all.
  if (method !== 'GET' && (init.body?.length ?? 0) < 16000) init.keepalive = true
  let response, text
  try {
    const answer = fetch(url(path), init).then(async r => { response = r; text = await r.text() })
    await (SAVES(method, path) ? watched(answer) : answer)
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw noAnswer(method, path)
  }
  const data = parse(response.headers.get('content-type'), text)
  // An answer that breaks off half way says no more than none.
  if (silent(response.status) || (response.ok && data === null)) throw noAnswer(method, path)
  if (response.ok) return data
  if (response.status === 401 && again && signInAgain && !/login$|session$/.test(path)) {
    await signInAgain()
    return request(method, path, body, { headers, signal, again: false })
  }
  throw failure(response.status, data)
}

function upload(path, file, { onProgress, method = 'PUT', moved, print, id = newId(), repeated = false, signal, again = true } = {}) {
  const headers = { 'X-Phos-Request': id, ...asOf(path, moved), ...(print && { 'X-Phos-Print': print }), ...(repeated && { 'X-Phos-Again': '1' }) }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open(method, url(path))
    for (const [name, value] of Object.entries(headers)) x.setRequestHeader(name, value)
    x.setRequestHeader('X-Phos', '1')
    x.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress?.(e.loaded / e.total) }
    const lost = () => { doubted(); reject(new ApiError(0, UNREACHABLE + PERHAPS)) }
    x.onerror = lost
    x.onabort = () => reject(new DOMException('Stopped', 'AbortError'))
    x.onload = () => {
      const data = parse(x.getResponseHeader('content-type'), x.responseText)
      if (silent(x.status) || (x.status < 300 && data === null)) return lost()
      if (x.status >= 200 && x.status < 300) return resolve(data)
      if (x.status === 401 && again && signInAgain) {
        return signInAgain().then(() => upload(path, file, { onProgress, method, moved: headers['X-Phos-Moved'], print, id, repeated, signal, again: false })).then(resolve, reject)
      }
      reject(failure(x.status, data))
    }
    signal?.addEventListener('abort', () => x.abort())
    x.send(file)
  })
}

export const api = {
  get: (path, options) => request('GET', path, undefined, options),
  post: (path, body, options) => request('POST', path, body, options),
  put: (path, body, options) => request('PUT', path, body, options),
  patch: (path, body, options) => request('PATCH', path, body, options),
  del: (path, options) => request('DELETE', path, undefined, options),
  /** Sends a File or Blob as the raw body. onProgress gets 0 to 1. `repeated`: this very file may have arrived before. */
  upload,
}
