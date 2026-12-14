/**
 * Ticks for a linear value axis of a known length in px, chosen by Extended
 * Wilkinson (`extendedTicks`). Positions are normalised 0..1 along the edge
 * (0 = left/top, 1 = right/bottom); labels align with them.
 */
import { typographicMinus } from '$lib/shared/format'
import { formatTimelineLabel } from './timelineUtils'
import { extendedTicks } from './extendedTicks'
import { FONT_PRIMARY } from './const'
import { estimateTextWidth } from '$lib/shared/textMeasure'

/** Ticks along one edge of a plot area. */
export interface PlotAreaTicks {
  /** Normalised positions along the edge (0 = left/top, 1 = right/bottom). */
  positions: number[]
  /** Optional labels aligned with `positions`. Omit for tick marks only. */
  labels?: string[]
}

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
 * chosen step, so "0.0" never stands beside "2.5" as "0". The collision test
 * measures these printed labels.
 */
function valueTicks(
  min: number,
  max: number,
  options: Omit<Parameters<typeof extendedTicks>[2], 'format'>
): { values: number[]; labels: string[] } {
  return extendedTicks(min, max, { ...options, format: (v, step) => formatTimelineLabel(v, stepDecimals(step)) })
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
