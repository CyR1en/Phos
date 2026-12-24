// Where a photo appears on the site, in words, with the place in the admin that changes it.

/// `place` as the server names it, see POST uses. Another window may have deleted what it is about.
export function placeOf({ place }, site, library) {
  const { home } = site, [kind, id] = [place.split(':')[0], place.slice(place.indexOf(':') + 1)]
  const scene = kind === 'scene' && home.scenes.find(s => s.id === id), gallery = kind === 'gallery' && site.galleries.find(g => g.slug === id), category = kind === 'cover' && library.categories.find(c => c.slug === id)
  const [label, href] = {
    hero: ['First screen', '#/home/hero'],
    scene: [scene ? `Scene “${scene.name}”` : 'A scene', `#/scene/${encodeURIComponent(id)}`],
    work: [home.work.heading || 'Selected work', '#/home'],
    collections: [home.collections.heading || 'Collections', '#/home'],
    services: [home.services.heading || 'Services', '#/home'],
    words: [home.words.heading || 'Kind words', '#/home'],
    invite: [home.invite.heading || 'Invitation', '#/home'],
    about: ['About', '#/about'],
    contact: ['Contact', '#/contact'],
    missing: ['Page not found', '#/settings/missing'],
    galleries: [site.galleries_page.heading || 'Galleries', '#/galleries'],
    gallery: [`Gallery “${gallery?.name || id}”`, `#/galleries/${encodeURIComponent(id)}`],
    cover: [`Cover of ${category?.name || id}`, `#/photos/${encodeURIComponent(id)}`],
    share: ['The picture shown when a link is shared', '#/settings'],
  }[kind] ?? [place, '#/home']
  return { label, href }
}

export const listed = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
