/**
 * Tick builders: "domain -> (axis length -> PlotAreaTicks)", for
 * `FrameAxis.ticksFor`. Every value axis in the app takes its ticks from here,
 * and every one of them is chosen by Extended Wilkinson (`extendedTicks`) for
 * the axis's real length in px, once the frame resolver knows it.
 *
 * `PlotAreaTicks.positions` are normalised 0..1 along the edge (0 = left/top,
 * 1 = right/bottom). `labels` align with `positions`.
 */
import type { PlotAreaTicks } from './plotArea'
import { typographicMinus } from '$lib/shared/format'
import { formatTimelineLabel, type TimelineDomain } from './timelineUtils'
import { extendedTicks } from './extendedTicks'
import { FONT_PRIMARY } from './const'
import { estimateTextWidth } from '$lib/shared/textMeasure'

type Orientation = 'horizontal' | 'vertical'

/** Px of axis per label: the density Extended Wilkinson aims for. One value
 *  for both orientations: a vertical axis could pack its short labels tighter,
 *  but a value axis needs only a few reference values, not a ruler. */
const PX_PER_LABEL = 120

/** Label extent along an axis: its width on a horizontal one, its line height on a vertical one. */
function labelExtentFor(orientation: Orientation): (text: string) => number {
  return orientation === 'vertical'
    ? () => FONT_PRIMARY.SIZE * 1.2
    : text => estimateTextWidth(text, FONT_PRIMARY.SIZE, FONT_PRIMARY.FAMILY)
}

/** Decimals a nice step needs to print exactly: 250 -> 0, 2.5 -> 1, 0.25 -> 2. */
function stepDecimals(step: number): number {
  let decimals = 0
  while (decimals < 6 && Math.abs(Math.round(step * 10 ** decimals) - step * 10 ** decimals) > 1e-6) {
    decimals++
  }
  return decimals
}

/**
 * Extended Wilkinson ticks over [min, max], labelled at one precision from the
 * chosen step, so "0.0" never stands beside "2.5" as "0".
 */
function valueTicks(
  min: number,
  max: number,
  options: Omit<Parameters<typeof extendedTicks>[2], 'format'>
): { values: number[]; labels: string[] } {
  const { values } = extendedTicks(min, max, { ...options, format: v => String(Number(v.toPrecision(6))) })
  const decimals = stepDecimals(values.length > 1 ? values[1] - values[0] : max - min)
  return { values, labels: values.map(v => formatTimelineLabel(v, decimals)) }
}

/**
 * A value axis over `domain` (time, durations, counts): as many labels as the
 * length comfortably holds, never colliding, never past the data (the axis
 * ends at the data max). `invert` for a bottom-origin vertical axis.
 */
export function timelineTicksFor(
  domain: TimelineDomain,
  options: { orientation?: Orientation; invert?: boolean } = {}
): (lengthPx: number) => PlotAreaTicks {
  const { minValue: min, maxValue: max } = domain
  return lengthPx => {
    const { values, labels } = valueTicks(min, max, {
      lengthPx,
      labelExtent: labelExtentFor(options.orientation ?? 'horizontal'),
      pxPerLabel: PX_PER_LABEL,
    })
    const span = max - min || 1
    const positions = values.map(v => (v - min) / span)
    return { positions: options.invert ? positions.map(p => 1 - p) : positions, labels }
  }
}

/**
 * A linear [min, max] axis `lengthPx` long, e.g. gaze coordinates (min may be
 * negative). Labels share one precision, from the chosen step, so "0.0" never
 * stands beside "2.5" as "0".
 */
export function linearTicksFor(
  min: number,
  max: number,
  lengthPx: number,
  orientation: Orientation = 'horizontal'
): PlotAreaTicks {
  if (!(max > min)) {
    return { positions: [0.5], labels: [Number.isFinite(min) ? typographicMinus(String(Number(min.toPrecision(3)))) : ''] }
  }
  const { values, labels } = valueTicks(min, max, {
    lengthPx,
    labelExtent: labelExtentFor(orientation),
    pxPerLabel: PX_PER_LABEL,
  })
  return { positions: values.map(v => (v - min) / (max - min)), labels }
}

/**
 * A 1-based index axis (items 1..count), whole steps only. Item 1 keeps its
 * tick; with `labelFirst: false` it goes unlabelled, so a shared origin reads
 * "1" once.
 */
export function indexTicksFor(
  count: number,
  options: { invert?: boolean; labelFirst?: boolean; orientation?: Orientation } = {}
): (lengthPx: number) => PlotAreaTicks {
  return lengthPx => {
    if (count < 2) return { positions: [0], labels: ['1'] }
    const span = count - 1
    const { values } = extendedTicks(1, count, {
      lengthPx,
      format: String,
      labelExtent: labelExtentFor(options.orientation ?? 'horizontal'),
      pxPerLabel: PX_PER_LABEL,
      integer: true,
    })
    const all = values[0] === 1 ? values : [1, ...values]
    return {
      positions: all.map(v => {
        const p = (v - 1) / span
        return options.invert ? 1 - p : p
      }),
      labels: all.map(v => (v === 1 && options.labelFirst === false ? '' : String(v))),
    }
  }
}

/**
 * A streamgraph's centred value axis over [-halfRange, halfRange]: the values
 * are picked for HALF the axis (centre to edge) and mirrored below the centre,
 * both halves labelled with the unsigned distance (a stream grows outward both
 * ways, and "-2000" would read as negative time). The centre reads 0 once.
 */
export function centeredTicksFor(halfRange: number): (lengthPx: number) => PlotAreaTicks {
  return lengthPx => {
    const { values, labels: valueLabels } = valueTicks(0, halfRange, {
      lengthPx: lengthPx / 2,
      labelExtent: labelExtentFor('vertical'),
      pxPerLabel: PX_PER_LABEL,
      // Half an axis: at least the centre and one value a side, mirrored.
      minLabels: 2,
    })
    const positions: number[] = []
    const labels: string[] = []
    values.forEach((v, i) => {
      const offset = halfRange > 0 ? (v / halfRange) * 0.5 : 0
      positions.push(0.5 - offset)
      labels.push(valueLabels[i])
      if (v > 0) {
        positions.push(0.5 + offset)
        labels.push(valueLabels[i])
      }
    })
    return { positions, labels }
  }
}

/**
 * Label stride for a compact index axis (rows or cells numbered 0..count-1):
 * the whole step Extended Wilkinson picks for the axis's length, so index
 * labels thin by the same rule as every value axis and never collide.
 */
export function indexStride(count: number, lengthPx: number, orientation: Orientation = 'vertical'): number {
  if (count < 2) return 1
  const { values } = extendedTicks(0, count - 1, {
    lengthPx,
    format: String,
    labelExtent: labelExtentFor(orientation),
    pxPerLabel: PX_PER_LABEL,
    integer: true,
  })
  return values.length > 1 ? Math.max(1, Math.round(values[1] - values[0])) : count
}
