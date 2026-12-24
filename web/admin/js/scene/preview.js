// The scene as visitors get it: the server's markup and the site's stylesheet in a frame the size
// of a real screen. The stage lies on top of it while editing; scrubbing takes the stage away.

import { h, effect, signal, onStop } from '../lib/dom.js'
import { api } from '../lib/api.js'
import { store } from '../lib/store.js'

const assets = new URL('../../../', import.meta.url).pathname.replace(/\/$/, '')
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/**
 * at      signal: null at rest (the pose the owner edits), or 0..1 through the whole passage
 * rest    signal: where on 0..1 the rest pose is
 */
export function createPreview(ed) {
  const at = signal(null), rest = signal(1 / 4), playing = signal(false), failed = signal('')
  const frame = h('iframe', { class: 'sc-page', title: 'The scene as visitors see it', tabindex: '-1', 'aria-hidden': 'true' })
  let page = null, latest = '', timer = 0, asked = 0, raf = 0

  const look = store.site.peek()?.look ?? {}
  frame.srcdoc = `<!doctype html><html lang="${esc(store.site.peek()?.identity.language || 'en')}" data-preview data-editing
    data-mode="${esc(look.mode)}" data-palette="${esc(look.palette)}" data-glass="${esc(look.glass)}" data-letterforms="${esc(look.letterforms)}" data-motion="${esc(look.motion)}">
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="${assets}/site.css">
    <style>html{overflow:hidden!important}body{overflow-x:clip}main{padding:0!important}.sc-room{height:100vh;height:100lvh}html[data-editing] .scene__print{visibility:hidden!important}</style>
    <script type="module" src="${assets}/admin/js/scene/frame.js"></script></head>
    <body data-page="home"><main><div class="sc-room"></div><div id="scene"></div><div class="sc-room"></div></main></body></html>`

  const ready = () => {
    if (page || !frame.contentWindow?.showScene) return
    page = frame.contentWindow
    if (latest) put(latest)
  }
  const heard = e => { if (e.source === frame.contentWindow && e.data === 'phos-frame-ready') ready() }
  addEventListener('message', heard)
  frame.addEventListener('load', ready)

  async function put(html) { await page.showScene(html); place() }

  // The server draws the scene again whenever it changes, a moment after the last change.
  effect(() => {
    const scene = ed.scene()
    if (!scene) return
    clearTimeout(timer)
    const draw = async () => {
      const mine = ++asked
      try {
        const html = await api.post('scene/preview', scene)
        if (mine !== asked) return
        latest = html
        failed.set('')
        if (page) put(html)
      } catch (error) {
        if (mine !== asked) return
        failed.set(error.message)
        // No answer, or trouble that passes: the same scene again, until it is there.
        if (!error.status || error.status >= 500) timer = setTimeout(draw, 4000)
      }
    }
    timer = setTimeout(draw, latest ? 220 : 0)
  })

  // Not scrollHeight: prints that fly past the window make the document taller for a moment.
  const length = () => page ? Math.max(1, page.document.getElementById('scene').offsetHeight + page.innerHeight) : 1
  function place() {
    if (!page) return
    const room = page.innerHeight, max = length()
    rest.set(max > room ? room / max : 0.25)
    const v = at.peek()
    page.document.documentElement.toggleAttribute('data-editing', v === null)
    page.scrollTo(0, v === null ? room : v * max)
  }
  effect(() => { at(); place() })

  function stop() { cancelAnimationFrame(raf); raf = 0; playing.set(false) }
  function play() {
    if (playing.peek()) return stop()
    let from = at.peek()
    if (from === null || from > 0.985) from = 0
    // About as fast as an unhurried visitor scrolls.
    const whole = Math.max(4200, length() / (page?.innerHeight || 1) * 1700)
    let start = 0
    playing.set(true)
    const tick = now => {
      start ||= now - from * whole
      const t = (now - start) / whole
      if (t >= 1) { stop(); at.set(1); raf = requestAnimationFrame(() => setTimeout(() => { if (at.peek() === 1 && !playing.peek()) at.set(null) }, 500)); return }
      at.set(t)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
  }

  onStop(() => { stop(); clearTimeout(timer); asked++; removeEventListener('message', heard) })
  return {
    frame, at, rest, playing, failed, play, stop, place,
    scrub(v) { stop(); at.set(Math.abs(v - rest.peek()) < 0.004 ? null : Math.max(0, Math.min(1, v))) },
    /** Moves by scroll pixels of the real page. */
    scroll(px) { const v = at.peek() ?? rest.peek(); this.scrub(v + px / length()) },
    leave() { stop(); at.set(null) },
  }
}
