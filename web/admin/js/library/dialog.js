// The full-window sheet: the browser's own dialog, so focus stays inside, Escape closes it and it can
// lie on top of any other sheet.
import { h, scope } from '../lib/dom.js'
import { iconButton } from '../lib/ui.js'

let count = 0

/// { title, content: () => Node, onClose? } -> { el, close }. With `label` instead of `title` the
/// content brings its own heading and close button.
export function openDialog({ title, label, class: extra, content, onClose }) {
  const back = document.activeElement, id = `lib-full-${++count}`
  const { value: body, stop } = scope(content)
  const el = h('dialog', { class: ['lib-full', extra], 'aria-labelledby': title ? id : null, 'aria-label': label },
    title && h('header', { class: 'lib-full__top' }, h('h2', { id, class: 'head' }, title), iconButton({ label: 'Close', icon: 'close', onClick: () => close() })), body)
  let open = true
  function close() {
    if (!open) return
    open = false
    if (el.open) el.close()
    stop()
    el.remove()
    onClose?.()
    if (back?.isConnected) back.focus({ preventScroll: true })
  }
  // Escape: the content may want a word first, so close it ourselves.
  el.addEventListener('cancel', e => { if (e.target !== el) return; e.preventDefault(); onClose && label ? onClose() : close() })
  el.addEventListener('close', e => { if (e.target === el) close() })
  el.addEventListener('keydown', e => e.stopPropagation())      // not for the page underneath
  document.body.append(el)
  el.showModal()
  return { el, close }
}
