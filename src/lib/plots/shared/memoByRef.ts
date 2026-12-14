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
