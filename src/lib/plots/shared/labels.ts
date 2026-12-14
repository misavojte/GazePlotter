import {
  getMetric,
  instanceReadout,
  formatProjectionReadout,
  joinQualifiers,
  type Metric,
  type MetricInstance,
  type ProjectionLabelPart,
} from '$lib/metrics'
import { typographicMinus } from '$lib/shared/format'
import { roundHalfAway } from '$lib/shared/math'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'

/**
 * Axis / legend / colorbar label grammar — ONE format for every plot.
 *
 * A label is a **quantity** optionally followed by **shaping qualifiers**:
 *
 *     <Quantity> / <unit> (<qualifier>; <qualifier>; …)
 *
 *   - The quantity + unit use the IUPAC quantity/unit convention
 *     (`"Absolute dwell time / ms"`, `"Transition probability / %"`); the
 *     `/ unit` is dropped when the quantity is dimensionless.
 *   - Shaping qualifiers (window/step, "No-AOI excluded", a statistic, a
 *     correlation N, a sub-stimulus time range, …) follow in ONE parenthetical,
 *     separated by semicolons (commas belong to the interval notation inside,
 *     `t ∈ [100, 5000] ms`), as figure labels in publications are written.
 *     Names (a metric instance's label) are kept as they are, whatever they hold.
 *
 * NEVER use brackets `[unit]`, separators of other kinds, or ad-hoc clauses
 * outside the one parenthetical. Every plot routes its axis/legend/colorbar text through here so
 * the format is identical everywhere; only the inputs differ to reflect a
 * plot's real semantics (a time-series plot puts its binning window on the
 * time axis; an aggregate plot puts the metric's projection in the quantity).
 */

/**
 * IUPAC quantity/unit: `"<quantity> / <unit>"`, or just `"<quantity>"` when the
 * unit is empty. Whitespace is trimmed so callers can pass raw metric fields.
 */
export function formatQuantity(quantity: string, unit?: string | null): string {
  const q = quantity.trim()
  const u = (unit ?? '').trim()
  return u ? `${q} / ${u}` : q
}

/**
 * Quantity label for a resolved metric INSTANCE + its metric: the instance's
 * display name (which already carries projection/mode/window qualifiers via the
 * metrics-layer mid-dot grammar, and is user-renamable) + the metric's unit.
 * Use for aggregate plots (transition matrix, bar, similarity, …) where the
 * projection is part of the quantity's identity. Falls back to the metric's
 * generic name, then `fallback`, when no instance is resolved.
 */
export function formatInstanceLabel(
  instance: MetricInstance | null | undefined,
  fallback = 'Value'
): string {
  const metric = metricOf(instance)
  const name = instance?.label?.trim() || metric?.meta.label?.trim()
  if (!name) return fallback
  return formatQuantity(name, metric?.meta.unit ?? '')
}

/**
 * The instance's metric. Derived here rather than accepted as a parameter:
 * an instance DETERMINES its metric (`baseId`), so passing both invited a
 * mismatched pair and made every call site repeat the same lookup.
 */
function metricOf(instance: MetricInstance | null | undefined): Metric | undefined {
  return instance ? getMetric(instance.baseId) : undefined
}

/**
 * Append shaping qualifiers to a primary label: `Quantity / unit (q1; q2)`.
 * Falsy / blank qualifiers are dropped, so callers can pass conditionals
 * inline (`hideNoAoi && 'No-AOI excluded'`, `timeRangeQualifier(a, b)`).
 */
export function withQualifiers(
  primary: string,
  ...qualifiers: Array<string | null | undefined | false>
): string {
  const joined = joinQualifiers(qualifiers)
  return joined ? `${primary} (${joined})` : primary
}

/**
 * A label without its trailing qualifiers: `Quantity / unit (q1; q2)` gives `Quantity / unit`.
 * The short form a plot shows where the whole label does not fit. A label without them is returned as it is.
 */
export function withoutQualifiers(label: string): string {
  if (!label.endsWith(')')) return label
  let depth = 0
  for (let i = label.length - 1; i >= 0; i--) {
    if (label[i] === ')') depth++
    else if (label[i] === '(' && --depth === 0) return i > 0 ? label.slice(0, i).trimEnd() : label
  }
  return label
}

/**
 * Interval qualifier in math notation: `"<symbol> ∈ [a, b] <unit>"`,
 * `"<symbol> ≥ a <unit>"`, `"<symbol> ≤ b <unit>"`, or `null` when no bound is
 * set. The trailing unit is plain (`"100 ms"`) — this is an interval
 * expression, not an IUPAC quantity/unit, so it does NOT use the `/` separator.
 */
export function rangeQualifier(
  symbol: string,
  start = 0,
  end = 0,
  unit = ''
): string | null {
  const u = unit ? ` ${unit}` : ''
  // Whole numbers: a bound read off raw data (20086.5234375) is a label, not a readout.
  const a = Math.round(start)
  const b = Math.round(end)
  if (start > 0 && end > 0) return `${symbol} ∈ [${a}, ${b}]${u}`
  if (start > 0) return `${symbol} ≥ ${a}${u}`
  if (end > 0) return `${symbol} ≤ ${b}${u}`
  return null
}

/**
 * The instance's DERIVED qualifier tail for a plot axis/legend — its full
 * instance readout (`instanceReadout`: params + the cross-participant reduction,
 * the SAME readout the metric selector shows, so panel and figure agree and
 * exports self-document), plus as much of the projection as `projection` asks
 * for. `includeReduction: false` drops the reduction chip for the bar plot,
 * which discloses its statistic via its own mean±CI / median-IQR overlay
 * instead. Always derived, so a rename never drops these.
 */
function metricQualifiers(
  instance: MetricInstance | null | undefined,
  projection: ProjectionLabelOption = 'none',
  includeReduction = true,
): string[] {
  if (!instance) return []
  const qualifiers = instanceReadout(instance, { includeReduction })
  if (projection !== 'none') {
    const readout = formatProjectionReadout(instance, projection)
    if (readout) qualifiers.push(readout)
  }
  return qualifiers
}

/** {@link ProjectionLabelPart}, plus the option to print no projection at all. */
type ProjectionLabelOption = ProjectionLabelPart | 'none'

interface MetricLabelOptions {
  /** Fallback quantity name when no instance/metric resolves. */
  fallback?: string
  /**
   * How much of the projection to append. Default `'none'`.
   *   - `'full'` for aggregate plots with no time axis (bar, matrices,
   *     correlation): slice + window.
   *   - `'leaf'` for TIME-AXIS plots (Metric Timeline, AOI Timeline): the slice
   *     only, because the window is already drawn along x. Printing `'full'`
   *     there states the window twice; printing `'none'` (as both did before)
   *     silently drops WHICH AOI or type the instance picked, so two plots of
   *     different AOIs came out wearing identical axis labels.
   */
  projection?: ProjectionLabelOption
  /** Append the cross-participant reduction chip. Default `true`; pass `false`
   *  for the bar plot, which discloses its statistic via its overlay instead. */
  includeReduction?: boolean
  /** Append the IUPAC unit after the quantity. Default `true`; pass `false` for an
   *  axis carrying several metrics of differing units (correlation rows/cols). */
  unit?: boolean
  /** Plot-specific trailing qualifiers (statistic, "No-AOI excluded", time range). */
  extra?: Array<string | null | undefined | false>
}

/**
 * THE single builder for a metric-instance label — every plot calls this, so the
 * composition is identical everywhere:
 *
 *     <quantity>[ / <unit>] · <param qualifiers>[ · <projection>] · <plot extras>
 *
 * Per-plot differences are DATA (the options), never branching code in each plot.
 * The quantity is the (renamable) instance name; unit + qualifiers are derived,
 * so a rename can't drop them.
 */
export function buildMetricLabel(
  instance: MetricInstance | null | undefined,
  opts: MetricLabelOptions = {}
): string {
  const primary =
    opts.unit === false
      ? instance?.label?.trim() || metricOf(instance)?.meta.label?.trim() || opts.fallback || 'Value'
      : formatInstanceLabel(instance, opts.fallback)
  return withQualifiers(
    primary,
    ...metricQualifiers(
      instance,
      opts.projection ?? 'none',
      opts.includeReduction ?? true
    ),
    ...(opts.extra ?? [])
  )
}

/**
 * Sub-stimulus time-range qualifier (`"t ∈ [100, 5000] ms"`, …), or `null` when
 * unbounded. Signals that a metric was computed over a stimulus sub-extent, not
 * the full recording — disclose it wherever a clipped range is otherwise
 * invisible (aggregate plots; a time axis with a non-default extent).
 */
export function timeRangeQualifier(start = 0, end = 0): string | null {
  return rangeQualifier('t', start, end, 'ms')
}

/**
 * The recordings a figure, or one of its columns, rests on: those it uses, and
 * those of the selection its time range left out (no range in them).
 */
export interface Sample {
  used: number
  leftOut: number
}

/** `28`, or `28 to 30` when the bounds differ ("to": a dash beside a number reads as a minus). */
const countSpan = (lo: number, hi: number) => (lo === hi ? String(lo) : `${lo} to ${hi}`)

/**
 * The figure's N in the label grammar: `N = 30`; `N = 28 of 30` when the time
 * range left 2 of the 30 selected recordings out. Over columns whose samples
 * differ (Metric Matrix, Stimulus Comparison), the smallest and largest of
 * each: `N = 28 to 30 of 30`, so the weakest column is never hidden behind a
 * total. A column nobody was recorded on has no sample and is not counted;
 * with none left, `N = 0`.
 */
export function sampleQualifier(samples: readonly Sample[]): string {
  let usedLo = Infinity
  let usedHi = 0
  let ofLo = Infinity
  let ofHi = 0
  let leftOut = false
  for (const { used, leftOut: out } of samples) {
    if (used + out === 0) continue
    usedLo = Math.min(usedLo, used)
    usedHi = Math.max(usedHi, used)
    ofLo = Math.min(ofLo, used + out)
    ofHi = Math.max(ofHi, used + out)
    if (out > 0) leftOut = true
  }
  // No-break spaces: a wrapped label never splits the sample over two lines.
  if (ofHi === 0) return 'N\u00a0=\u00a00'
  const n = `N = ${countSpan(usedLo, usedHi)}`
  return (leftOut ? `${n} of ${countSpan(ofLo, ofHi)}` : n).replaceAll(' ', '\u00a0')
}

/** {@link sampleQualifier} for a figure without its own N: said only when the time range left someone out. */
export const leftOutQualifier = (samples: readonly Sample[]): string | null =>
  samples.some(s => s.leftOut > 0) ? sampleQualifier(samples) : null

/** Gaze units: whole numbers at pixel scale, three significant digits for normalized data. */
export const formatGaze = (v: number) =>
  typographicMinus(Math.abs(v) >= 10 ? String(roundHalfAway(v)) : String(Number(v.toPrecision(3))))

/** Map values and amounts: whole from 100 up, one decimal from 1, two significant digits below, trailing zeros trimmed (0.04, 1e-7). */
// 99.95 is the cut, not 100: below it toFixed(1) would print "100.0" in the whole-number band.
export const formatAmount = (v: number) =>
  typographicMinus(
    Math.abs(v) >= 99.95 ? String(roundHalfAway(v)) : Math.abs(v) >= 1 ? v.toFixed(1) : String(Number(v.toPrecision(2)))
  )

/** One tooltip row for a gaze point, shared so every plot words it the same. */
export const gazePositionRow = (x: number, y: number) => ({
  key: 'Position (x, y)',
  value: `${formatGaze(x)}, ${formatGaze(y)}`,
})

/** A tooltip millisecond value: whole ms, ties away from zero (finer is false precision at eye-tracker rates). */
export const msText = (ms: number) => `${typographicMinus(String(roundHalfAway(ms)))} ms`

/** The Start / End / Duration tooltip rows, shared so every plot words them the same. */
export const timeSpanRows = (start: number, end: number): TooltipRow[] => [
  { key: 'Start', value: msText(start) },
  { key: 'End', value: msText(end) },
  { key: 'Duration', value: msText(end - start) },
]

/** The time bin tooltip row; "to" separates because a dash next to a negative bound reads as a minus sign. */
export const binRow = (start: number, end: number): TooltipRow => ({
  key: 'Bin',
  value: `${typographicMinus(String(roundHalfAway(start)))} to ${typographicMinus(String(roundHalfAway(end)))} ms`,
})

/** Integers bare, else the {@link formatAmount} rule (so 0.04 isn't "0.0"); a `unit` trails after a space. */
export function formatCompact(v: number, unit = ''): string {
  const num = Number.isInteger(v) ? typographicMinus(String(v)) : formatAmount(v)
  return unit ? `${num} ${unit}` : num
}
