// The floating navigation: a sliding drop of glass, and a dock that draws together while you scroll down.
export default function dock(root) {
  const el = root.querySelector('[data-dock]')
  if (!el || el.dataset.ready !== undefined) return
  const list = el.querySelector('.dock__list'), items = [...list.children], links = items.map(li => li.firstElementChild)
  const here = links.findIndex(a => a.hasAttribute('aria-current'))
  if (here >= 0) items[here].dataset.here = ''
  const drop = document.createElement('li')
  drop.className = 'dock__drop'; drop.setAttribute('aria-hidden', 'true'); drop.style.transition = 'none'
  let at = [], timer
  const measure = () => {
    delete el.dataset.ready; delete el.dataset.compact
    let x = 0
    at = items.map(li => { const w = li.getBoundingClientRect().width, r = [x, w]; x += w; return r })
    items.forEach((li, i) => li.style.setProperty('--w', at[i][1].toFixed(2) + 'px'))
    el.dataset.ready = ''; rest()
  }
  const move = i => {
    if (!at[i] || !at[i][1]) return void (drop.dataset.none = '')
    delete drop.dataset.none
    drop.style.setProperty('--dx', at[i][0].toFixed(2) + 'px'); drop.style.setProperty('--dw', at[i][1].toFixed(2) + 'px')
  }
  const rest = () => move(here)
  links.forEach((a, i) => { a.addEventListener('pointerenter', e => e.pointerType === 'mouse' && move(i)); a.addEventListener('focus', () => { open(); move(i) }) })
  el.addEventListener('pointerleave', rest)
  el.addEventListener('focusout', e => el.contains(e.relatedTarget) || rest())

  // Draw together on the way down, open on the way up. Never while it is in use.
  let y = scrollY, travel = 0
  const open = () => { delete el.dataset.compact; travel = 0 }
  el.addEventListener('pointerenter', open)
  // On touch the first tap on a gathered dock opens it instead of following the link.
  el.addEventListener('click', e => { if (el.dataset.compact !== undefined) { e.preventDefault(); open() } }, true)
  addEventListener('scroll', () => {
    const now = scrollY, d = now - y; y = now
    travel = Math.sign(d) === Math.sign(travel) ? travel + d : d
    if (now < 80 || innerHeight + now > document.documentElement.scrollHeight - 80 || travel < -40) open()
    else if (travel > 60 && here >= 0 && !el.matches(':hover') && !el.contains(document.activeElement)) el.dataset.compact = ''
  }, { passive: true })

  // Like the glass it is, the dock takes the light of what lies behind it: dark glass over photographs, clear glass over
  // paper and over bright photographs.
  const under = new Set(), watch = () => {
    const box = el.getBoundingClientRect(), mid = box.top + box.height / 2
    const photos = [...document.querySelectorAll('main .on-photo')]
    under.clear(); eyes?.disconnect()
    eyes = new IntersectionObserver(all => {
      for (const e of all) e.isIntersecting ? under.add(e.target) : under.delete(e.target)
      const top = photos.findLast(x => under.has(x))
      el.classList.toggle('on-photo', !!top)
      top?.dataset.bright ? el.dataset.bright = top.dataset.bright : delete el.dataset.bright
    }, { rootMargin: `${-Math.floor(mid)}px 0px ${-Math.floor(innerHeight - mid - 1)}px 0px` })
    photos.forEach(x => eyes.observe(x))
  }
  let eyes

  const mode = el.querySelector('[data-mode-toggle]')
  if (mode) {
    const html = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)')
    const isDark = () => html.dataset.mode === 'dark' || (html.dataset.mode === 'auto' && dark.matches)
    const show = () => mode.setAttribute('aria-pressed', String(!isDark()))
    mode.addEventListener('click', () => {
      const next = isDark() ? 'light' : 'dark', apply = () => { html.dataset.mode = next; show() }
      try { localStorage.setItem('phos-mode', next) } catch {}
      document.startViewTransition && html.dataset.motion !== 'still' && !matchMedia('(prefers-reduced-motion: reduce)').matches ? document.startViewTransition(apply) : apply()
    })
    dark.addEventListener('change', show)
    show()
    // A page from the browser's cache is as it was left, and another one may have changed the light since.
    addEventListener('pageshow', e => {
      if (!e.persisted) return
      let kept
      try { kept = localStorage.getItem('phos-mode') } catch {}
      if (kept === 'dark' || kept === 'light') html.dataset.mode = kept
      show()
    })
  }

  measure(); list.prepend(drop); watch()
  requestAnimationFrame(() => requestAnimationFrame(() => (drop.style.transition = '')))
  document.fonts?.ready.then(measure)
  let width = innerWidth
  addEventListener('resize', () => { watch(); if (innerWidth !== width) { width = innerWidth; clearTimeout(timer); timer = setTimeout(measure, 120) } })
}
