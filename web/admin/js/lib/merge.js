// A change to a document, made again in another state of it.
//
//   merge(base, mine, onto)            what `onto` becomes when the change from `base` to `mine` is made in it too, or null when
//                                      something that has changed since builds on what this would change
//   merge(base, mine, onto, stuck)     the same, but `mine` always wins. What has no place in `onto` any more goes into the
//                                      list `stuck` as { was, now }, see `words`
//
// What stands in a list is the same thing wherever it stands: a photo by its name, anything else by its id, a collection by what
// it shows. A list with something else in it, or with the same thing twice, is taken as a whole.

const nothing = v => !v || (Array.isArray(v) && !v.length)
/** Two documents that say the same: in any order, and with an empty field or without it. */
export const alike = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object'
  ? [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => alike(a[k], b[k])) : nothing(a) && nothing(b))

class Clash extends Error {}
const clash = () => { throw new Clash() }
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v)
const keyOf = x => (typeof x === 'string' ? x : x?.id || (x?.slug && `${x.kind} ${x.slug}`))
function keyed(list) {
  const all = new Map(list.map(x => [keyOf(x), x]))
  return all.size === list.length && [...all.keys()].every(Boolean) ? all : null
}

export function merge(base, mine, onto, stuck) {
  try { return mix(base, mine, onto, stuck) } catch (error) { if (error instanceof Clash) return null; throw error }
}

function mix(base, mine, onto, stuck) {
  if (alike(base, mine)) return onto
  if (alike(base, onto) || alike(mine, onto)) return mine
  if ([base, mine, onto].every(plain)) {
    const out = { ...onto }
    for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) out[k] = mix(base[k], mine[k], onto[k], stuck)
    return out
  }
  const lists = [base, mine, onto].every(Array.isArray) ? [base, mine, onto].map(keyed) : []
  if (lists.length && lists.every(Boolean)) return mixLists(...lists, stuck)
  return stuck ? mine : clash()
}

function mixLists(base, mine, onto, stuck) {
  const out = new Map(onto)
  for (const [key, was] of base) {
    const now = mine.get(key), there = onto.get(key)
    if (!mine.has(key)) { if (onto.has(key) && !stuck && !alike(was, there)) clash(); out.delete(key) }
    else if (alike(was, now)) continue
    else if (onto.has(key)) out.set(key, mix(was, now, there, stuck))
    else if (stuck) stuck.push({ was, now })
    else clash()
  }
  let order = [...out.keys()]
  const common = key => base.has(key) && mine.has(key) && onto.has(key), [before, wanted, there] = [base, mine, onto].map(list => [...list.keys()].filter(common))
  if (!alike(before, wanted) && !alike(wanted, there)) {
    if (!stuck && !alike(before, there)) clash()
    let i = 0
    order = order.map(key => (common(key) ? wanted[i++] : key))
  }
  // What is new comes beside the same neighbour.
  const names = [...mine.keys()]
  names.forEach((key, i) => {
    if (base.has(key)) return
    if (onto.has(key)) { if (!stuck && !alike(mine.get(key), onto.get(key))) clash(); return void out.set(key, mine.get(key)) }
    const left = names.slice(0, i).reverse().find(k => order.includes(k)), right = names.slice(i + 1).find(k => order.includes(k))
    order.splice(left ? order.indexOf(left) + 1 : right ? order.indexOf(right) : order.length, 0, key)
    out.set(key, mine.get(key))
  })
  return order.map(key => out.get(key))
}

// These are not words, and what they name is not lost with them.
const NAMES = new Set(['id', 'kind', 'slug', 'photo', 'photos', 'cover', 'share_photo'])
/** The words in `now` that `was` did not have. */
export function words({ was, now }) {
  if (typeof now === 'string') return now && now !== was ? [now] : []
  return now && typeof now === 'object' ? Object.keys(now).flatMap(k => (NAMES.has(k) ? [] : words({ was: was?.[k], now: now[k] }))) : []
}
