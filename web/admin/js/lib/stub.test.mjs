// What the tests need instead of a browser and a server: just enough DOM for ui.js to load, and a server that answers when told to.
// Import it before anything that touches the page.

class Element {
  constructor() { this.children = []; this.childNodes = []; this.style = { setProperty() {} }; this.dataset = {}; this.classList = { add() {}, remove() {}, contains: () => false, toggle() {} } }
  append() {} prepend() {} remove() {} before() {} setAttribute() {} removeAttribute() {} addEventListener() {} querySelector() { return null } querySelectorAll() { return [] } matches() { return false } focus() {}
}
globalThis.Node = Element
globalThis.document = {
  hidden: false, activeElement: null, body: new Element(), documentElement: new Element(), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
  createElement: () => new Element(), createElementNS: () => new Element(), createComment: () => new Element(), createTextNode: () => new Element(), createDocumentFragment: () => new Element(),
}
/** Who listens to the window, by the kind of event. */
export const heard = {}
globalThis.addEventListener ??= (type, fn) => { (heard[type] ??= []).push(fn) }
globalThis.removeEventListener ??= () => {}
// Messages stay on screen for a while. The tests do not wait for them to go.
const later = globalThis.setTimeout
globalThis.setTimeout = (fn, ms, ...rest) => { const timer = later(fn, ms, ...rest); if (ms > 1000) timer.unref(); return timer }
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} })
globalThis.location ??= { hash: '', origin: 'http://phos.test', pathname: '/admin/' }
globalThis.localStorage ??= { getItem: () => null, setItem() {} }

/**
 * Requests in the order they came: { method, path, body, revision, moved, print, id, again, file, answer(status, body) }. `on(request)`
 * may answer at once, and answer(0) breaks the connection. `moved` is as of when the request means the names in it, `print` which
 * picture, `id` is the same for the same request sent again, and `again` says that the file may have arrived before.
 */
export const server = { asked: [], on: null }
globalThis.fetch = (url, init = {}) => new Promise((resolve, reject) => {
  const request = {
    method: init.method ?? 'GET', path: String(url).replace(/^\/api\//, ''), body: init.body && JSON.parse(init.body), revision: init.headers?.['If-Match'], moved: init.headers?.['X-Phos-Moved'],
    print: init.headers?.['X-Phos-Print'], id: init.headers?.['X-Phos-Request'], again: init.headers?.['X-Phos-Again'], file: init.file,
    answer: (status, body) => (status ? resolve({ ok: status < 300, status, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) }) : reject(new TypeError('offline'))),
  }
  server.asked.push(request)
  server.on?.(request)
})

/** Every line of text that came onto the page, for the messages. */
export const said = []
document.createTextNode = text => { said.push(text); return new Element() }

export const wait = (ms = 0) => new Promise(done => setTimeout(done, ms))
/** The requests that changed something, as short lines. */
export const changes = () => server.asked.filter(r => r.method !== 'GET').map(r => `${r.method} ${r.path}`)
