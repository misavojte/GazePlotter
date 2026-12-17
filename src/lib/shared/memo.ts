/**
 * Two runs of numbers hold the same values (NaN equals NaN, 0 equals -0);
 * null equals only null. The one value-by-value compare: memo keys, hit-cell
 * keys, the board's sent placements and `sameValue`'s typed arrays all use it.
 */
export function sameNumbers(a: ArrayLike<number> | null, b: ArrayLike<number> | null): boolean {
  if (!a || !b || a.length !== b.length) return a === b
  for (let i = 0; i < a.length; i++) {
    const p = a[i]
    const q = b[i]
    if (p !== q && !(p !== p && q !== q)) return false
  }
  return true
}

/**
 * Memoise `fn` per object: one result per input identity, released with it.
 * For plot work that must survive resizes and renders (orders, caches),
 * keyed by the immutable data object the view handed over.
 */
export function memoByRef<K extends object, V>(fn: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>()
  return key => {
    if (cache.has(key)) return cache.get(key) as V
    const value = fn(key)
    cache.set(key, value)
    return value
  }
}

const refIds = new WeakMap<object, number>()
let nextRefId = 1

/** A number naming `obj`'s identity, for a numeric key: an immutable table's number is its version. */
export function refId(obj: object): number {
  let id = refIds.get(obj)
  if (id === undefined) refIds.set(obj, (id = nextRefId++))
  return id
}

/**
 * Memoise per object and numeric key: the `limit` most recent results per
 * anchor, released with it. The caller packs what the result depends on into
 * numbers (ids, versions, choices as their option index, spans), compared value
 * by value as `hitIndex` compares its cells' keys; nothing is serialised.
 */
export function memoKeyed<A extends object, V>(limit = 16): (anchor: A, key: Float64Array, compute: () => V) => V {
  const byAnchor = new WeakMap<A, { key: Float64Array; value: V }[]>()
  return (anchor, key, compute) => {
    let recent = byAnchor.get(anchor)
    if (!recent) byAnchor.set(anchor, (recent = []))
    // Newest first: a re-derive asks for the key it asked for last.
    for (let i = recent.length - 1; i >= 0; i--) {
      const hit = recent[i]
      if (!sameNumbers(hit.key, key)) continue
      if (i !== recent.length - 1) recent.push(recent.splice(i, 1)[0])
      return hit.value
    }
    const value = compute()
    recent.push({ key, value })
    if (recent.length > limit) recent.shift()
    return value
  }
}
