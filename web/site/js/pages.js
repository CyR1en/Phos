// About, contact and the "not found" page. Everything here works without this file.

const still = () => document.documentElement.dataset.motion === 'still' || matchMedia('(prefers-reduced-motion: reduce)').matches

export default function init(root) {
  if (root.dataset.ready) return
  root.dataset.ready = ''
  const form = root.querySelector('[data-contact]')
  if (form) contact(form, root.querySelector('[data-sent]'))
  const light = root.querySelector('.room__light')
  if (light) carry(root, light)
}

// -- Contact ------------------------------------------------------------------

const checks = {
  name: v => v.trim() ? '' : 'Enter your name.',
  email: v => !v.trim() ? 'Enter your email address.'
    : /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(v.trim()) ? '' : 'Check the address. It should look like name@example.com.',
  message: v => v.trim() ? '' : 'Write a message.',
}

function contact(form, sent) {
  const fields = Object.keys(checks).map(name => form.elements.namedItem(name)).filter(Boolean)
  const button = form.querySelector('[type=submit]'), label = button.querySelector('span'), says = label.textContent
  const trouble = form.querySelector('.write__trouble')
  let busy = false
  form.noValidate = true

  const show = (field, words) => {
    const id = `${field.id}-help`
    let help = document.getElementById(id)
    if (!words) {
      help?.remove()
      field.removeAttribute('aria-invalid')
      field.removeAttribute('aria-describedby')
      return
    }
    if (!help) {
      help = Object.assign(document.createElement('p'), { id, className: 'field__help' })
      field.after(help)
    }
    help.textContent = words
    field.setAttribute('aria-invalid', 'true')
    field.setAttribute('aria-describedby', id)
  }
  for (const field of fields) {
    // Speak up once a visitor leaves a field they filled in wrongly, and stop as soon as it is right.
    field.addEventListener('blur', () => { if (field.value.trim()) show(field, checks[field.name](field.value)) })
    field.addEventListener('input', () => { if (field.ariaInvalid === 'true' || field.hasAttribute('aria-invalid')) show(field, checks[field.name](field.value)) })
  }

  const state = (name, words) => {
    busy = name === 'sending'
    button.dataset.state = name
    button.toggleAttribute('aria-disabled', false)
    if (busy) button.setAttribute('aria-disabled', 'true')
    label.textContent = words
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (busy) return
    trouble.textContent = ''
    let first
    for (const field of fields) {
      const words = checks[field.name](field.value)
      show(field, words)
      if (words) first ??= field
    }
    if (first) return first.focus()

    state('sending', 'Sending')
    let problem = ''
    try {
      const reply = await fetch(form.action, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new URLSearchParams(new FormData(form)),
        signal: AbortSignal.timeout?.(30000),
      })
      if (!reply.ok) problem = (await reply.json().catch(() => ({}))).error || `The message was not sent. Wait a minute, then press ${says} again.`
    } catch {
      problem = `The message was not sent. Check your connection, then press ${says} again.`
    }
    if (problem) {
      state('ready', says)
      trouble.textContent = problem
      return
    }
    state('sent', 'Sent')
    await new Promise(done => setTimeout(done, 650))
    form.hidden = true
    sent.dataset.fresh = ''
    sent.hidden = false
    sent.focus({ preventScroll: true })
    sent.scrollIntoView({ block: 'nearest' })
  })

  sent?.querySelector('.write__again')?.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    form.elements.namedItem('message').value = ''
    state('ready', says)
    sent.hidden = true
    form.hidden = false
    form.elements.namedItem('message').focus()
  })
}

// -- Not found: moving the light ----------------------------------------------

// The light is a slanted band as tall as the room, so one number places it. For every pixel it
// climbs, it leans this far to the right (the 106 degrees in pages.css).
const LEAN = .287

function carry(room, light) {
  if (still()) return
  const drifts = document.documentElement.dataset.motion !== 'calm'
  let x, to, frame = 0, last = 0, touched = -Infinity, seen = true

  const place = () => light.style.setProperty('--x', `${x.toFixed(1)}px`)
  const wake = () => { if (!frame && seen && !document.hidden) frame = requestAnimationFrame(tick) }
  const tick = now => {
    frame = 0
    if (!room.isConnected) return
    const dt = Math.min(now - last, 64), idle = drifts && now - touched > 2600
    last = now
    // Left alone, it crosses the wall and comes back, as if a day went by in a minute.
    if (idle) to = room.clientWidth * (.54 + .3 * Math.sin(now / 1000 * .16 + .2))
    x += (to - x) * (1 - Math.exp(-dt / (idle ? 1400 : 130)))
    place()
    if (drifts || Math.abs(to - x) > .3) wake()
  }
  const aim = (clientX, clientY) => {
    const box = room.getBoundingClientRect()
    to = clientX - box.left + (clientY - box.top - box.height / 2) * LEAN
    touched = performance.now()
    wake()
  }

  x = to = room.clientWidth * .6
  place()
  room.addEventListener('pointermove', e => aim(e.clientX, e.clientY), { passive: true })
  room.addEventListener('pointerdown', e => aim(e.clientX, e.clientY), { passive: true })
  // A finger that starts to scroll sends no more pointer events, but it still touches.
  room.addEventListener('touchmove', e => { const t = e.touches[0]; if (t) aim(t.clientX, t.clientY) }, { passive: true })
  // With a keyboard, the light goes to what has focus.
  room.addEventListener('focusin', e => {
    if (!e.target.matches(':focus-visible')) return
    const b = e.target.getBoundingClientRect()
    aim(b.left + b.width / 2, b.top + b.height / 2)
  })
  document.addEventListener('visibilitychange', wake)
  new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; wake() }).observe(room)
  wake()
}
