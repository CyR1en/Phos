// Runs before the first paint: a remembered choice of dark or light never flashes, and hero.css knows whether to begin in the
// dark. It does for somebody who comes from elsewhere, not for one who comes back from another page of the site.
{
  const root = document.documentElement
  try { const m = localStorage.getItem('phos-mode'); if ((m === 'dark' || m === 'light') && root.dataset.mode === 'auto') { root.dataset.mode = m; root.dataset.auto = '' } } catch {}
  const back = document.referrer.startsWith(location.origin + '/') || performance.getEntriesByType('navigation')[0]?.type === 'back_forward' || location.hash
  if (!back && root.dataset.motion === 'full' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.dataset.first = ''
    // Once. Otherwise it would begin again after printing, or whenever else the browser applies the styles anew.
    const over = e => { if (!e || e.animationName === 'hero-dawn') delete root.dataset.first }
    addEventListener('animationend', over)
    addEventListener('animationcancel', over)
    setTimeout(over, 9000)
  }
}
