// A small Phos for the tests: a library whose photos move, and whose names are given to other photos afterwards; a draft, a
// live site, and every request the admin makes about them. Each photo has a `who`, so a test can tell which one was meant.
//
//   const phos = fresh({ photos: ['a/x.jpg'] })        starts over, and is what the stubbed server answers from now on
//   phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); phos.remove('b/x.jpg'); phos.draft(d => { ... })      another window
//   phos.hold(r => r.path === 'publish')               keeps such a request waiting; answers with { came, go() }

import { server } from './stub.test.mjs'

export const text = (heading, more = {}) => ({
  version: 1, moved: 0, published: '', home: { hero: { heading, text: '', photos: [] }, scenes: [], ...more.home }, about: { photo: '', ...more.about }, galleries: more.galleries ?? [],
})
const copy = v => structuredClone(v)
const answer404 = { error: 'That photo no longer exists.' }
let runs = 0

export function fresh({ photos = ['a/x.jpg', 'a/y.jpg', 'b/z.jpg'], categories = ['a', 'b'], live = text('Live') } = {}) {
  let serial = 0
  const db = { run: `run-${++runs}`, n: 1, revision: 10, edited: 10, log: [], oldest: 0, live: copy(live), draft: null, versions: { 7: text('From before') }, categories: categories.map(slug => ({ slug, name: slug.toUpperCase(), description: '', cover: '' })), photos: [], uses: null, asked: server.asked }
  const holds = []

  const make = id => ({ id, who: `${id} ${++serial}`, title: '', description: '' })
  const find = id => db.photos.find(p => p.id === id)
  const shape = p => ({ ...p, category: p.id.split('/')[0], file: p.id.split('/')[1], key: p.who, problem: '', widths: [800], width: 3, height: 2 })
  const of = slug => db.photos.filter(p => p.id.startsWith(`${slug}/`)).map(shape)
  const library = () => ({ recipe: 1, categories: db.categories.map(c => ({ ...c, photos: of(c.slug) })) })
  const seen = () => ({ run: db.run, n: db.n })
  /** What a photo that was called `id` as of `as` is called now, '' when it is gone. */
  const today = (id, as) => { for (const { from, to } of db.log.slice(as)) if (from === id) id = to; return find(id) ? id : '' }
  const follow = doc => {
    const next = copy(doc), name = id => (id ? db.log.slice(next.moved).reduce((at, m) => (at === m.from ? m.to : at), id) : id), list = l => l.map(name).filter(Boolean)
    next.home.hero.photos = list(next.home.hero.photos)
    next.about.photo = name(next.about.photo)
    for (const g of next.galleries) { g.photos = list(g.photos); g.cover = name(g.cover ?? '') }
    for (const s of next.home.scenes) for (const d of ['mobile', 'desktop']) for (const l of s[d]) l.photo = name(l.photo)
    next.moved = db.log.length
    return next
  }
  const edited = () => { db.edited = ++db.revision }
  const journal = (from, to) => { db.log.push({ from, to }); db.live = follow(db.live); if (db.draft) db.draft = follow(db.draft); db.revision++; db.n++ }

  const phos = Object.assign(db, {
    add(id) { const p = make(id); db.photos.push(p); db.n++; return p },
    move(id, slug) { const p = find(id), to = `${slug}/${id.split('/')[1]}`; p.id = to; journal(id, to); return p },
    remove(id) { db.photos = db.photos.filter(p => p.id !== id); journal(id, '') },
    edit(fn) { db.draft = copy(db.draft ?? db.live); fn(db.draft); edited() },
    restart() { db.run = `run-${++runs}`; db.n = 0 },
    who: id => find(id)?.who, title: who => db.photos.find(p => p.who === who)?.title,
    hold(match) { const h = { match, came: null, go: null }; h.came = new Promise(done => { h.arrived = r => { h.go = () => handle(r); h.refuse = (status, body) => r.answer(status, body); done(r) } }); holds.push(h); return h },
    state: () => state(), library: () => ({ library: library(), moved: db.log.length, seen: seen(), developing: { done: 1, total: 1 } }),
  })
  const state = more => ({ site: copy(db.draft ?? db.live), live: db.draft ? copy(db.live) : null, has_draft: !!db.draft, revision: String(db.revision), edited: String(db.edited), published_at: 1, library: library(), moved: db.log.length, seen: seen(), settings: { smtp: {} }, unread: 0, developing: { done: 1, total: 1 }, name: 'Phos', ...more })

  function handle(r) {
    const { method, path } = r, as = r.moved === undefined ? db.log.length : +r.moved, route = `${method} ${path}`
    const ok = body => r.answer(200, body), about = p => ({ photo: shape(p), at: of(p.id.split('/')[0]).findIndex(x => x.id === p.id), moved: db.log.length, seen: seen() })
    if (as < db.oldest || (route === 'PUT draft' && r.body.moved < db.oldest)) return r.answer(410, { error: 'This window is too old.' })
    if (path === 'draft' || path === 'publish' || /restore$/.test(path)) {
      if (!r.revision) return r.answer(428, { error: 'no revision' })
      if (+r.revision < db.edited || +r.revision > db.revision) return r.answer(409, { error: 'This site was changed in another window.' })
    }
    if (route === 'GET state') return ok(state())
    if (route === 'GET library') return ok(phos.library())
    if (route === 'PUT draft') { db.draft = follow(r.body); edited(); return ok({ revision: String(db.revision), has_draft: true, site: copy(db.draft) }) }
    if (route === 'DELETE draft') { db.draft = null; edited(); return ok(state()) }
    if (route === 'POST publish') { db.live = db.draft ?? db.live; db.draft = null; edited(); return ok({ revision: String(db.revision), published_at: 2, version: { id: '1', at: 2 }, site: copy(db.live), note: db.note ?? '' }) }
    if (/restore$/.test(path)) { db.draft = follow({ ...db.versions[path.split('/')[1]], moved: 0 }); edited(); return ok(state({ lost: { deleted: 2, missing: 1, unsure: false } })) }
    if (route === 'POST uses') return ok({ live: db.uses?.live ?? [], draft: db.uses?.draft ?? [], photos: r.body.photos.map(id => today(id, as)), mark: `mark-${db.revision}-${db.uses?.mark ?? ''}`, moved: db.log.length })
    if (route === 'POST delete') {
      if (r.body.mark !== `mark-${db.revision}-${db.uses?.mark ?? ''}`) return r.answer(412, { error: 'It is shown in other places by now.' })
      for (const id of r.body.photos.map(id => today(id, as)).filter(Boolean)) phos.remove(id)
      if (r.body.category) { for (const p of of(r.body.category)) phos.remove(p.id); db.categories = db.categories.filter(c => c.slug !== r.body.category); db.n++ }
      return ok({ ...phos.library(), deleted: r.body.photos, trouble: '' })
    }
    if (route === 'PUT categories/order') { db.categories = r.body.slugs.map(s => db.categories.find(c => c.slug === s)); db.n++; return ok(phos.library()) }
    const [kind, ...rest] = path.split('/').map(decodeURIComponent)
    if (kind === 'categories') {
      const c = db.categories.find(c => c.slug === rest[0])
      if (!c) return r.answer(404, { error: 'That category no longer exists.' })
      Object.assign(c, r.body); db.n++
      return ok({ category: { ...c }, moved: db.log.length, seen: seen() })
    }
    if (kind === 'photos') {
      const file = rest[1].split('?')[0]
      if (method === 'PUT' && !path.includes('?')) return ok(about(phos.add(`${rest[0]}/${find(`${rest[0]}/${file}`) ? file.replace('.', '-2.') : file}`)))
      const p = find(today(`${rest[0]}/${file}`, as))
      if (!p) return r.answer(404, answer404)
      if (method === 'PATCH') { Object.assign(p, r.body); db.n++ }
      if (rest[2] === 'move') phos.move(p.id, r.body.to)
      return ok(about(p))
    }
    r.answer(404, { error: 'Not here.' })
  }
  server.asked = []
  server.on = r => {
    const at = holds.findIndex(h => h.match(r))
    if (at >= 0) return holds.splice(at, 1)[0].arrived(r)
    handle(r)
  }
  phos.photos = photos.map(make)
  return phos
}
