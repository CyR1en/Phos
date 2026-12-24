// Runs before the first paint so a remembered choice never flashes.
try { const m = localStorage.getItem('phos-mode'), r = document.documentElement; if ((m === 'dark' || m === 'light') && r.dataset.mode === 'auto') { r.dataset.mode = m; r.dataset.auto = '' } } catch {}
