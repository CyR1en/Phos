// Runs inside the preview frame, next to the site's own stylesheet. The editor hands it the
// server's markup for the scene; it puts that on the page and starts the site's own script.
const root = document.getElementById('scene')
let module = null

window.showScene = async html => {
  const at = scrollY
  root.innerHTML = html
  scrollTo(0, at)
  try {
    module ??= import(new URL('../../../site/js/scene.js', import.meta.url).href)
    const { default: init } = await module
    for (const el of root.querySelectorAll('[data-scene]')) init(el)
  } catch { module = null }   // The scene moves with CSS alone where the browser can.
}
parent.postMessage('phos-frame-ready', location.origin === 'null' ? '*' : location.origin)
window.frameReady = true
