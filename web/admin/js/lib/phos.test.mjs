// A small Phos for the tests: a library whose photos move, and whose names are given to other photos afterwards; a draft, a
// live site, and every request the admin makes about them. Each photo has a `who`, so a test can tell which one was meant.
//
//   const phos = fresh({ photos: ['a/x.jpg'] })        starts over, and is what the stubbed server answers from now on
//   phos.move('a/x.jpg', 'b'); phos.add('a/x.jpg'); phos.remove('b/x.jpg'); phos.draft(d => { ... })      another window
//   phos.swap('a/x.jpg')                               another file in the same place, from another window or by hand
//   phos.hold(r => r.path === 'publish')               keeps such a request waiting; answers with { came, go(), lose(), drop() }:
//                                                      lose() does what was asked and drop() does not, but neither gets an answer
//   phos.answers                                       what was answered to which request: one that comes again is not done again
//   phos.restart()                                     forgets the answers, but still knows in `done` which words and orders it has taken
//   phos.write('a/x.jpg', { title: 'Dawn' })           words for a photo from another window; the same with 'a' for a category
//   phos.bare                                          requests that acted on a photo without saying which picture was meant

import { server } from './stub.test.mjs'

export const text = (heading, more = {}) => ({
  version: 1, moved: 0, published: '', home: { hero: { heading, text: '', photos: [] }, scenes: [], words: { items: [] }, ...more.home }, about: { photo: '', ...more.about }, galleries: more.galleries ?? [],
})
const copy = v => structuredClone(v)
const answer404 = { error: 'That photo no longer exists.' }
let runs = 0      // no two tests have the same picture

export function fresh({ photos = ['a/x.jpg', 'a/y.jpg', 'b/z.jpg'], categories = ['a', 'b'], live = text('Live') } = {}) {
  let serial = 0
  const db = { answers: new Map(), done: new Map(), run: `run-${++runs}`, n: 1, revision: 10, edited: 10, by: '', log: [], oldest: 0, live: copy(live), draft: null, versions: { 7: text('From before') }, categories: categories.map(slug => ({ slug, name: slug.toUpperCase(), description: '', cover: '' })), photos: [], uses: null, bare: [], sent: new Map(), asked: server.asked }
  const holds = []

  // `prints` are all that stand for the file it has: also the one from before it was read.
  const make = (id, raw = false) => { const print = `${raw ? '~' : ''}print-${runs}-${++serial}`; return { id, who: `${id} ${serial}`, title: '', description: '', print, prints: [print], raw } }
  const find = id => db.photos.find(p => p.id === id)
  const shape = ({ prints, raw, ...p }) => ({ ...p, category: p.id.split('/')[0], file: p.id.split('/')[1], key: raw || p.problem ? '' : `${p.who} ${p.print}`, problem: p.problem ?? '', widths: [800], width: 3, height: 2 })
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
    for (const q of next.home.words.items) q.photo = name(q.photo)
    next.moved = db.log.length
    return next
  }
  const spots = d => [...d.home.hero.photos.map(id => ['hero', id]), ['about', d.about.photo],
    ...d.galleries.flatMap(g => [...g.photos.map(id => [`gallery ${g.id}`, id]), [`cover ${g.id}`, g.cover]]),
    ...d.home.scenes.flatMap(s => ['mobile', 'desktop'].flatMap(x => s[x].map(l => [`scene ${s.id} ${x} ${l.id}`, l.photo]))),
    ...d.home.words.items.map(q => [`words ${q.id}`, q.photo])].filter(([, id]) => id)
  /** A document without the photos in `chosen` that are another picture by now, but for the places that have them already. */
  const leave = (doc, chosen) => {
    const next = follow(doc), had = new Set(spots(db.draft ?? db.live).map(String)), left = new Set()
    for (const [place, id] of spots(doc)) {
      const now = today(id, doc.moved), p = find(now)
      if (!(id in chosen) || p?.prints.includes(chosen[id]) || had.has(`${place},${now}`)) continue
      left.add(id)
      const [kind, of, device, frame] = place.split(' '), g = next.galleries.find(g => g.id === of), out = list => list.filter(x => x !== now)
      if (kind === 'hero') next.home.hero.photos = out(next.home.hero.photos)
      if (kind === 'about') next.about.photo = ''
      if (kind === 'gallery') g.photos = out(g.photos)
      if (kind === 'cover') g.cover = ''
      if (kind === 'scene') next.home.scenes.find(s => s.id === of)[device].find(l => l.id === frame).photo = ''
      if (kind === 'words') next.home.words.items.find(q => q.id === of).photo = ''
    }
    return [next, [...left]]
  }
  const edited = by => { db.edited = ++db.revision; db.by = by }
  /**
   * Puts what `r` says into `it`, without what is neither there already nor what the sender saw there. Answers with the names of that.
   * The second time the sender has seen their own words, and nothing is written.
   */
  const written = (r, it) => {
    const { over = {}, ...values } = r.body, again = db.done.get(r.id) === it, had = again ? values : over
    const left = Object.keys(had).filter(k => k in values && it[k] !== had[k] && it[k] !== values[k])
    if (!again) Object.assign(it, Object.fromEntries(Object.entries(values).filter(([k]) => !left.includes(k))))
    db.done.set(r.id, it)
    return left
  }
  const journal = (from, to) => { db.log.push({ from, to }); db.live = follow(db.live); if (db.draft) db.draft = follow(db.draft); db.revision++; db.n++ }

  const phos = Object.assign(db, {
    add(id, raw) { const p = make(id, raw); db.photos.push(p); db.n++; return p },
    swap(id) { const p = find(id), { print } = make(id); Object.assign(p, { print, prints: [print], raw: false, problem: '' }); db.n++; return p },
    develop(id, problem = '') { const p = find(id), print = p.print.replace('~', ''); Object.assign(p, { print, prints: [...p.prints, print], raw: false, problem }); db.n++ },
    write(id, words) { Object.assign(find(id) ?? db.categories.find(c => c.slug === id), words); db.n++ },
    move(id, slug) { const p = find(id), to = `${slug}/${id.split('/')[1]}`; p.id = to; journal(id, to); return p },
    remove(id) { db.photos = db.photos.filter(p => p.id !== id); journal(id, '') },
    edit(fn) { db.draft = copy(db.draft ?? db.live); fn(db.draft); edited('another window') },
    restart() { db.run = `run-${++runs}`; db.n = 0; db.by = ''; db.answers.clear() },
    who: id => find(id)?.who, title: who => db.photos.find(p => p.who === who)?.title,
    hold(match) { const h = { match, came: null, go: null }; h.came = new Promise(done => { h.arrived = r => { h.go = () => handle(r); h.refuse = (status, body) => r.answer(status, body); h.drop = () => r.answer(0); h.lose = () => { const { answer } = r; r.answer = () => {}; handle(r); answer(0) }; done(r) } }); holds.push(h); return h },
    state: () => state(), library: () => ({ library: library(), moved: db.log.length, seen: seen(), developing: { done: 1, total: 1 } }),
  })
  const state = more => ({ site: copy(db.draft ?? db.live), live: db.draft ? copy(db.live) : null, has_draft: !!db.draft, revision: String(db.revision), edited: String(db.edited), by: db.by, published_at: 1, library: library(), moved: db.log.length, seen: seen(), settings: { smtp: {} }, unread: 0, developing: { done: 1, total: 1 }, name: 'Phos', ...more })

  function handle(r) {
    const key = r.method !== 'GET' && r.id && `${r.id} ${r.path}`, { answer } = r
    if (key && db.answers.has(key)) return answer(...db.answers.get(key))
    r.answer = (status, body) => { if (key && status && status < 500 && status !== 429) db.answers.set(key, [status, copy(body)]); answer(status, body) }
    work(r)
  }
  function work(r) {
    const { method, path } = r, as = r.moved === undefined ? db.log.length : +r.moved, route = `${method} ${path}`
    const ok = body => r.answer(200, body), about = p => ({ photo: shape(p), at: of(p.id.split('/')[0]).findIndex(x => x.id === p.id), moved: db.log.length, seen: seen() })
    // Which picture is meant: true when it is another one by now.
    const other = (p, print, must = true) => { if (!print && must) db.bare.push(route); return !!print && !p.prints.includes(print) }
    const refuse = () => r.answer(412, { error: 'Another file has taken the place of that photo since you looked at it. Nothing was changed.' })
    if (as < db.oldest || (route === 'PUT draft' && r.body.moved < db.oldest)) return r.answer(410, { error: 'This window is too old.' })
    if (path === 'draft' || path === 'publish' || /restore$/.test(path)) {
      if (!r.revision) return r.answer(428, { error: 'no revision' })
      if (+r.revision < db.edited || +r.revision > db.revision) return r.answer(409, { error: 'This site was changed in another window.' })
    }
    if (route === 'GET state') return ok(state())
    if (route === 'GET library') return ok(phos.library())
    if (route === 'PUT draft') {
      const { chosen = {}, ...doc } = r.body, [next, left_out] = leave(doc, chosen)
      db.draft = next; edited(r.id)
      return ok({ revision: String(db.revision), has_draft: true, site: copy(db.draft), left_out })
    }
    if (route === 'DELETE draft') { db.draft = null; edited(r.id); return ok(state()) }
    if (route === 'POST publish') { db.live = db.draft ?? db.live; db.draft = null; edited(r.id); return ok({ revision: String(db.revision), published_at: 2, version: { id: '1', at: 2 }, site: copy(db.live), note: db.note ?? '' }) }
    if (/restore$/.test(path)) { db.draft = follow({ ...db.versions[path.split('/')[1]], moved: 0 }); edited(r.id); return ok(state({ lost: { deleted: 2, missing: 1, unsure: false } })) }
    if (route === 'GET versions') return ok({ versions: db.filed ?? [], live: db.live.published, note: db.note ?? '' })
    const names = route === 'POST uses' || route === 'POST delete' ? r.body.photos.map(id => today(id, as)) : [], prints = r.body?.prints
    if (names.some((id, i) => id && prints && other(find(id), prints[i]))) return refuse()
    if (route === 'POST uses') return ok({ count: r.body.category ? of(r.body.category).length : names.filter(Boolean).length, live: db.uses?.live ?? [], draft: db.uses?.draft ?? [], photos: names, mark: `mark-${db.revision}-${db.uses?.mark ?? ''}`, moved: db.log.length })
    if (route === 'POST delete') {
      if (names.length && !prints) db.bare.push(route)
      if (r.body.mark !== `mark-${db.revision}-${db.uses?.mark ?? ''}`) return r.answer(412, { error: 'It is shown in other places by now.' })
      for (const id of names.filter(Boolean)) phos.remove(id)
      if (r.body.category) { for (const p of of(r.body.category)) phos.remove(p.id); db.categories = db.categories.filter(c => c.slug !== r.body.category); db.n++ }
      return ok({ ...phos.library(), deleted: r.body.photos, trouble: '' })
    }
    if (route === 'PUT categories/order') {
      const now = String(db.categories.map(c => c.slug)), { slugs, over } = r.body, again = db.done.get(r.id) === 'order'
      if (again ? now !== String(slugs) : over && now !== String(over.slugs) && now !== String(slugs)) return r.answer(409, { error: 'Your categories were put in another order somewhere else.' })
      db.categories = slugs.map(s => db.categories.find(c => c.slug === s)); db.n++; db.done.set(r.id, 'order')
      return ok(phos.library())
    }
    const [kind, ...rest] = path.split('/').map(decodeURIComponent)
    if (kind === 'categories') {
      const c = db.categories.find(c => c.slug === rest[0])
      if (!c) return r.answer(404, { error: 'That category no longer exists.' })
      if (r.body.cover && other(find(today(r.body.cover, as)), r.print)) return refuse()
      const left_out = written(r, c); db.n++
      return ok({ category: { ...c }, left_out, moved: db.log.length, seen: seen() })
    }
    if (kind === 'photos') {
      const file = rest[1].split('?')[0]
      if (method === 'PUT' && !path.includes('?')) {
        const had = r.again && db.photos.find(p => p === db.sent.get(path))
        if (had) return ok(about(had))
        const p = phos.add(`${rest[0]}/${find(`${rest[0]}/${file}`) ? file.replace('.', '-2.') : file}`, db.slow)
        // The answer has the final print at once.
        if (p.raw) { p.print = p.print.replace('~', ''); p.prints.push(p.print) }
        db.sent.set(path, p)
        return ok(about(p))
      }
      const p = find(today(`${rest[0]}/${file}`, as))
      if (!p) return r.answer(404, answer404)
      if (path.includes('replace=1')) {
        if (p.file && p.file === r.file) return ok(about(p))
        if (other(p, r.print)) return refuse()
        return ok(about(Object.assign(phos.swap(p.id), { file: r.file })))
      }
      if (!(method === 'PATCH' && db.done.get(r.id) === p) && other(p, r.print)) return refuse()
      if (method === 'PATCH') { const left_out = written(r, p); db.n++; return ok({ ...about(p), left_out }) }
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
  phos.photos = photos.map(id => make(id))
  return phos
}
