import { estimateTextWidth } from '$lib/shared/textMeasure'

/**
 * The measures every recording canvas of the libraries shares: a time
 * axis that gives a few round labels, its labels in seconds, and the width
 * a column of row names needs.
 */

/** A time axis step that gives a few labels over `extentMs`. */
export function timeStep(extentMs: number, labels = 7): number {
  const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000]
  return steps.find(s => extentMs / s <= labels) ?? steps[steps.length - 1]
}

/** The ticks of that axis from 0 up to `extentMs`. */
export function timeTicks(extentMs: number, labels = 7): number[] {
  if (!(extentMs > 0)) return []
  const step = timeStep(extentMs, labels)
  return Array.from({ length: Math.floor(extentMs / step) + 1 }, (_, i) => i * step)
}

/** A tick's label in seconds, without the unit: "5", "2.5". */
export function timeLabel(ms: number): string {
  const s = ms / 1000
  return Number.isInteger(s) ? `${s}` : s.toFixed(1)
}

/**
 * The width a column of row names needs at the given font size: the widest
 * name plus a little air, between 46 and `max` px. Names that still do not
 * fit end in an ellipsis.
 */
export const labelWidth = (names: readonly string[], fontPx = 12, max = 240): number =>
  Math.min(max, Math.max(46, Math.ceil(Math.max(0, ...names.map(name => estimateTextWidth(name, fontPx)))) + 10))
