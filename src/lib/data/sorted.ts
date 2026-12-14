/**
 * Binary search over ascending numbers, within [from, to) of `values`. For
 * one lookup at a time: a loop over every sample keeps its own search on
 * its one array type, so the engine can keep the access monomorphic.
 */

/** The first index in [from, to) whose value is above `key`, else `to`. */
export function firstAbove(values: ArrayLike<number>, key: number, from = 0, to = values.length): number {
  let lo = from
  let hi = to
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (values[mid] <= key) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The first index in [from, to) whose value is at or above `key`, else `to`. */
export function firstAtOrAbove(values: ArrayLike<number>, key: number, from = 0, to = values.length): number {
  let lo = from
  let hi = to
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (values[mid] < key) lo = mid + 1
    else hi = mid
  }
  return lo
}
