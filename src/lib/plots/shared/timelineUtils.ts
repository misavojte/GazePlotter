/**
 * A value axis's domain and the formatting of its values, and the interval
 * search over sorted spans.
 */
import { groupThousands, toFixedMinus } from '$lib/shared/format'
import { roundHalfAway } from '$lib/shared/math'

/** A value axis's [min, max]: the data's range, the axis ending at the data. */
export interface TimelineDomain {
  minValue: number
  maxValue: number
}

/** A tick label at `decimals` places; whole labels group thousands by thin spaces (SI / ISO 80000-1), never a comma. */
export function formatTimelineLabel(value: number, decimals: number): string {
  return decimals === 0 ? groupThousands(roundHalfAway(value)) : toFixedMinus(value, decimals)
}

/** The domain [min, max], min never negative and max never below min. */
export function timelineDomain(minValue: number = 0, maxValue: number = 0): TimelineDomain {
  const min = Math.max(0, minValue)
  return { minValue: min, maxValue: Math.max(min, maxValue) }
}

/**
 * The domain of an axis locked on an event: the time from it, which starts
 * before it at a negative offset, so min is not floored at 0.
 */
export function eventLockedDomain(minValue: number, maxValue: number): TimelineDomain {
  return { minValue, maxValue: Math.max(minValue, maxValue) }
}

/**
 * Binary search for the interval holding `t` among `count` sorted, disjoint
 * half-open intervals; `-1` in a gap, outside them all, or for a `NaN` time.
 */
export function intervalAt(
  count: number,
  startOf: (i: number) => number,
  endOf: (i: number) => number,
  t: number
): number {
  let lo = 0
  let hi = count - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    // Negated, so a NaN fails both and falls out of the search as -1.
    if (!(t >= startOf(mid))) hi = mid - 1
    else if (!(t < endOf(mid))) lo = mid + 1
    else return mid
  }
  return -1
}

/** The colour of a join tick: where a time axis over every occurrence leaves the time between two out. */
export const JOIN_TICK_COLOR = '#374151'
