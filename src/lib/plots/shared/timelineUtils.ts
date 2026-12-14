/**
 * A value axis's domain and the formatting of its values. The ticks are not
 * here: they are chosen for the axis's real length when the frame is laid out
 * (`extendedTicks`, via `FrameAxis.ticksFor`).
 */
import { groupThousands, toFixedMinus } from '$lib/shared/format'
import { clamp, roundHalfAway } from '$lib/shared/math'

/** A value axis's [min, max]: the data's range, the axis ending at the data. */
export interface TimelineDomain {
  minValue: number
  maxValue: number
}

/** A tick label at `decimals` places; whole labels group thousands by thin spaces (SI / ISO 80000-1), never a comma. */
export function formatTimelineLabel(value: number, decimals: number): string {
  return decimals === 0 ? groupThousands(roundHalfAway(value)) : toFixedMinus(value, decimals)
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

/** The colour of a join tick: where a time axis over every occurrence leaves the time between two out. */
export const JOIN_TICK_COLOR = '#374151'

/**
 * Ticks along the bottom edge of a covered time axis, one per distinct join
 * (`coveredJoins`), 1 px wide and 6 px high: where some participant's time
 * between two occurrences is left out. A rug, so where many fall shows.
 */
export function paintJoinTicks(
  ctx: CanvasRenderingContext2D,
  frame: { x: number; width: number; bottom: number },
  timeline: TimelineDomain,
  joins: ArrayLike<number>
): void {
  if (joins.length === 0 || frame.width <= 0) return
  ctx.save()
  ctx.fillStyle = JOIN_TICK_COLOR
  for (let i = 0; i < joins.length; i++) {
    if (joins[i] <= timeline.minValue || joins[i] >= timeline.maxValue) continue
    const x = Math.round(frame.x + getTimelinePositionRatio(timeline, joins[i]) * frame.width)
    ctx.fillRect(x - 0.5, frame.bottom - 6, 1, 6)
  }
  ctx.restore()
}
