// Where a photo appears on the site, in words, with the place in the admin that changes it.
const has = (list, id) => list?.includes(id)

export function usesOf(id, site, library) {
  if (!site) return []
  const { home } = site, out = []
  const add = (yes, label, href) => { if (yes) out.push({ label, href }) }
  add(has(home.hero.photos, id), 'First screen', '#/home/hero')
  for (const scene of home.scenes) add([...scene.mobile, ...scene.desktop].some(l => l.photo === id), `Scene “${scene.name}”`, `#/scene/${encodeURIComponent(scene.id)}`)
  add(has(home.work.photos, id), home.work.heading || 'Selected work', '#/home')
  add(home.words.items.some(q => q.photo === id), home.words.heading || 'Kind words', '#/home')
  add(home.invite.photo === id, home.invite.heading || 'Invitation', '#/home')
  add(site.about.photo === id, 'About', '#/about')
  for (const g of site.galleries) add(has(g.photos, id) || g.cover === id, `Gallery “${g.name}”`, `#/galleries/${encodeURIComponent(g.slug)}`)
  for (const c of library.categories) add(c.cover === id, `Cover of ${c.name}`, `#/photos/${encodeURIComponent(c.slug)}`)
  const shared = [site.identity.share_photo, home.seo?.photo, home.services.seo?.photo, site.about.seo?.photo, site.contact.seo?.photo, site.galleries_page.seo?.photo]
  add(shared.includes(id), 'The picture shown when a link is shared', '#/settings')
  return out
}

/// The same for several photos at once: labels only, each once.
export const usesOfAll = (ids, site, library) => [...new Set(ids.flatMap(id => usesOf(id, site, library).map(u => u.label)))]

export const listed = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
