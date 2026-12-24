/** An id that nothing else has. Browsers have randomUUID only on https and on the machine itself. */
export const newId = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')
