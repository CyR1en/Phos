// Keyboard: everything that can be done without leaving the keys, and the list of it.
import { h } from '../lib/dom.js'
import { sheet } from '../lib/ui.js'

const apple = /Mac|iP(hone|ad|od)/.test(navigator.platform)
export const mod = apple ? '⌘' : 'Ctrl '
export const shift = apple ? '⇧' : 'Shift '

const LIST = [
  [`${mod}Z`, 'Undo'], [`${mod}${shift}Z`, 'Redo'], [`${mod}S`, 'Save the draft now'], [`${mod}${shift}P`, 'Publish'],
  ['1 to 9', 'Go to a place in the dock'], ['Esc', 'Back to the list'], ['\\', 'Show or hide the panel'],
  ['↑ ↓', 'Move an item, on its handle'], ['?', 'Show this list'],
]

let open = null
export function showKeys() {
  if (open) return
  open = sheet({
    title: 'Keyboard', class: 'ui-sheet--small', onClose: () => { open = null },
    content: h('dl', { class: 'ui-keys' }, LIST.map(([keys, what]) => h('div', null, h('dt', null, what), h('dd', null, h('kbd', null, keys))))),
  })
}

const typing = el => el?.matches?.('input:not([type=checkbox], [type=radio], [type=range]), textarea, select, [contenteditable]')

export function shortcuts({ undo, redo, save, publish, panel, places, back }) {
  addEventListener('keydown', e => {
    if (e.defaultPrevented) return
    const key = e.key.toLowerCase()
    const modal = document.querySelector('dialog[open]')
    const own = document.activeElement?.closest?.('dialog, [data-native-undo]')
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      if (key === 's') { e.preventDefault(); save() }
      else if (key === 'p' && e.shiftKey && !modal) { e.preventDefault(); if (!e.repeat) publish() }
      else if (key === 'z' && !(own && typing(document.activeElement)) && !document.querySelector('.door')) { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (key === 'y' && !e.metaKey && !own) { e.preventDefault(); redo() }
      return
    }
    if (e.altKey || modal || typing(document.activeElement) || document.querySelector('.ui-menu')) return
    if (e.key === '?') { e.preventDefault(); showKeys() }
    else if (e.key === '\\') { e.preventDefault(); panel() }
    else if (/^[1-9]$/.test(e.key) && places[e.key - 1] && !document.querySelector('.whole:not([hidden])')?.contains(document.activeElement)) { e.preventDefault(); location.hash = '#/' + places[e.key - 1] }
    else if (e.key === 'Escape' && !document.querySelector(':popover-open:not(.ui-toasts)')) back()
  })
}
