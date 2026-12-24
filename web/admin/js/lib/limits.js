// How much fits where. The server refuses what is longer and cuts nothing, so the fields say it first.
// Counted in characters, as the server does: an emoji may be one, however many bytes it takes.

export const LINE = 500            // one line: headings, names, buttons, addresses
export const TEXT = 10000          // a few paragraphs
export const BIOGRAPHY = 200000
export const PHOTO_TITLE = 500, PHOTO_TEXT = 10000
export const CATEGORY_NAME = 200, CATEGORY_TEXT = 10000

/** How many of a kind a list can hold. */
export const MANY = { hero: 500, work: 1000, gallery: 20000, galleries: 2000, collections: 500, quotes: 500, gear: 500, links: 100, scenes: 50, layers: 24 }

const number = new Intl.NumberFormat('en-GB')
const count = text => { let n = 0; for (const _ of text) n++; return n }

/** What to say under a text that is too long, or ''. */
export function tooLong(text, limit) {
  // The length in UTF-16 is never smaller, so short texts need no counting.
  if (!text || text.length <= limit) return ''
  const over = count(text) - limit
  return over > 0 ? `That is ${number.format(over)} ${over === 1 ? 'character' : 'characters'} too many. ${number.format(limit)} fit here, and nothing is saved until it is shorter.` : ''
}

/** The same for a list. `one` and `many` name what is in it. */
export function tooMany(n, limit, one, many = one + 's') {
  return n > limit ? `That is ${number.format(n - limit)} ${n - limit === 1 ? one : many} too many. ${number.format(limit)} fit here, and nothing is saved until there are fewer.` : ''
}
