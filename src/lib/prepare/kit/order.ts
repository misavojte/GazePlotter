import { naturalCompare } from '$lib/shared/naturalCompare'

/**
 * The plot order of every library's list (slice 3b), as pure functions:
 * the two sorts in Actions, and moving one row (a drag or Alt+arrow).
 */

/** The keys A to Z (numbers by value, so P2 before P10) or Z to A; equal names keep their order. */
export function sortedKeys<K>(items: readonly { key: K; name: string }[], how: 'az' | 'za'): K[] {
  const sign = how === 'az' ? 1 : -1
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => sign * naturalCompare(a.item.name, b.item.name) || a.i - b.i)
    .map(({ item }) => item.key)
}

/** The order with `key` moved before the row at `at` (in the order as it is; `order.length` puts it last). */
export function moveTo<K>(order: readonly K[], key: K, at: number): K[] {
  const from = order.indexOf(key)
  if (from < 0) return [...order]
  const rest = order.filter(k => k !== key)
  const to = Math.max(0, Math.min(rest.length, at > from ? at - 1 : at))
  return [...rest.slice(0, to), key, ...rest.slice(to)]
}

/** The order with `key` one place up (-1) or down (1); unchanged at either end. */
export function moveBy<K>(order: readonly K[], key: K, by: -1 | 1): K[] {
  const from = order.indexOf(key)
  const to = from + by
  if (from < 0 || to < 0 || to >= order.length) return [...order]
  const next = [...order]
  next[from] = order[to]
  next[to] = key
  return next
}
