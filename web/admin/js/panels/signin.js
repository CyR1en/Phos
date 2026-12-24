// The door: one field over one photograph. Also used on top of the admin when a session ends.
import { h, signal } from '../lib/dom.js'
import { api } from '../lib/api.js'
import { button, icon } from '../lib/ui.js'

// The logo and the name as they stand on the site. The server puts them into the page.
const sign = () => document.getElementById('sign')?.content.firstElementChild?.cloneNode(true)

const NOT_KEPT = 'That is the right password, but this browser did not keep the cookie that says so. Allow cookies for this address, or open the admin area by its https:// address.'

/** Shows the sign-in screen and resolves when the owner is in. */
export function signIn({ name = '', configured = true, again = false } = {}) {
  return new Promise(resolve => {
    const error = signal('')
    const input = h('input', {
      type: 'password', name: 'password', class: 'door__input', autocomplete: 'current-password', 'aria-label': 'Password', placeholder: 'Password', required: true,
      autofocus: true, 'aria-describedby': 'door-error', on: { input: () => error.set('') },
    })
    const submit = async () => {
      if (!input.value) { input.focus(); return }
      try {
        await api.post('login', { password: input.value })
        // What says so is a cookie, and a browser can refuse to keep one. Then every request would be a stranger's again.
        const { signed_in = true } = await api.get('session').catch(() => ({}))
        if (!signed_in) throw new Error(NOT_KEPT)
        door.dataset.leaving = ''
        setTimeout(() => { if (door.open) door.close(); door.remove(); resolve() }, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 420)
      } catch (e) { error.set(e.message); input.select() }
    }
    const form = h('form', { class: 'door__form glass', on: { submit: e => { e.preventDefault(); if (go.getAttribute('aria-busy')) return; go.setAttribute('aria-busy', 'true'); submit().finally(() => go.removeAttribute('aria-busy')) } } },
      h('input', { type: 'text', name: 'username', value: 'owner', autocomplete: 'username', hidden: true }), input)
    const go = button({ label: 'Sign in', kind: 'primary', type: 'submit' })
    form.append(go)
    const door = h('dialog', { class: ['door on-photo', again && 'door--again'], 'aria-label': 'Sign in' },
      h('div', { class: 'door__light', 'aria-hidden': 'true' }),
      h('div', { class: 'door__inside' },
        again ? h('h1', { class: 'display door__again' }, 'Sign in again') : h('h1', { class: 'door__name' }, sign() ?? (name || 'Phos')),
        !configured
          ? h('div', { class: 'door__setup' },
            h('p', null, 'There is no admin password yet. Set ADMIN_PASSWORD where Phos runs, then restart it.'),
            h('pre', { class: 'door__code' }, 'services:\n  phos:\n    environment:\n      ADMIN_PASSWORD: choose-a-long-one'),
            button({ label: 'Check again', kind: 'primary', onClick: () => location.reload() }))
          : [again && h('p', { class: 'door__why' }, 'Your session ended. Everything you changed is still here.'), form,
            h('p', { class: 'door__error', id: 'door-error', role: 'alert' }, () => error() && [icon('warning'), error()])]))
    door.addEventListener('cancel', e => e.preventDefault())
    document.body.append(door)
    door.showModal()
    if (configured) input.focus()
    light(door)
  })
}

// The room is lit by the first photo visitors see.
async function light(door) {
  try {
    const doc = new DOMParser().parseFromString(await (await fetch('/')).text(), 'text/html')
    const img = doc.querySelector('[data-section=hero] img, .hero img, main img')
    if (!img) return
    const wanted = innerWidth * Math.min(devicePixelRatio, 2)
    const files = (img.getAttribute('srcset') ?? '').split(',').map(s => s.trim().split(/\s+/)).filter(s => s[1])
    const src = (files.find(([, w]) => parseInt(w) >= wanted) ?? files.at(-1) ?? [img.getAttribute('src')])[0]
    if (!src || !src.startsWith('/')) return
    const load = new Image()
    load.src = src
    await load.decode()
    const el = door.querySelector('.door__light')
    el.style.setProperty('--photo', `url("${src}")`)
    el.style.setProperty('--focus', img.style.getPropertyValue('--focus') || '50% 50%')
    door.dataset.lit = ''
  } catch { /* the dark is fine too */ }
}
