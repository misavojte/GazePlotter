/**
 * A value axis's domain and the formatting of its values. The ticks are not
 * here: they are chosen for the axis's real length when the frame is laid out
 * (`extendedTicks`, via `FrameAxis.ticksFor`).
 */
import { typographicMinus } from '$lib/shared/format'
import { clamp, roundHalfAway } from '$lib/shared/math'

/** A value axis's [min, max]: the data's range, the axis ending at the data. */
export interface TimelineDomain {
  minValue: number
  maxValue: number
}

/** Thin space (U+2009): the SI digit-group separator. */
const THIN_SPACE = String.fromCharCode(0x2009)

/**
 * An integer with thin-space thousands groups from five digits up
 * (`12500` -> `12 500`); four-digit numbers stay whole, as SI advises.
 */
export function groupThousands(value: number): string {
  const s = Math.abs(value).toString()
  if (s.length < 5) return typographicMinus(value.toString())
  const grouped = s.replace(/\B(?=(\d{3})+(?!\d))/g, THIN_SPACE)
  return value < 0 ? typographicMinus('-' + grouped) : grouped
}

/**
 * Format a tick label to be readable
 * @param value The value to format
 * @returns A formatted string representation
 */
export function formatTimelineLabel(value: number): string {
  // Guard against NaN or Infinity
  if (!Number.isFinite(value)) return '0'

  // Handle zero explicitly
  if (value === 0) return '0'

  // Large numbers: whole, and from five digits grouped by thousands with a thin
  // space (SI / ISO 80000-1), never a comma, which reads as a decimal comma.
  if (Number.isInteger(value) || Math.abs(value) >= 1000) return groupThousands(roundHalfAway(value))

  // Small numbers: determine precision based on magnitude
  const magnitude = Math.floor(Math.log10(Math.abs(value)))
  const digitsAfterDecimal = clamp(-magnitude + 1, 1, 20)

  return typographicMinus(
    value.toLocaleString('en-US', {
      maximumFractionDigits: digitsAfterDecimal,
      minimumFractionDigits: 0,
      useGrouping: false,
    })
  )
}

/**
 * Gets the position ratio (0-1) for a given value
 * @param timeline The timeline data or just min/max bounds
 * @param value The value to position
 * @param clamp Whether to clamp the value within the timeline bounds (default: true)
 * @returns A value between 0 and 1 representing the position
 */
export function getTimelinePositionRatio(
  timeline: TimelineDomain,
  value: number,
  clampToRange: boolean = true
): number {
  const { minValue, maxValue } = timeline
  if (maxValue <= minValue) return 0

  // Optional clamp value within bounds
  const usedValue = clampToRange
    ? clamp(value, minValue, maxValue)
    : value

  // Calculate position
  return (usedValue - minValue) / (maxValue - minValue)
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
