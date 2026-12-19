// The AOI Timeline's input read once into typed arrays for the plot engine, memoised by input:
// the series' values (already Float32Array, copied into one plane), their colours, names and
// highlight refs, and the geometry of the chosen form in the data's unit space (x from the left,
// y downward), which is the same at every size: the stream's boundaries, the distribution's ranks
// and stack heights, the ridges with their baselines and reliefs as one band field, the heatmap's
// normalised cells.
//
// The formulas are the canvas layout's (layout.ts, transformStreamDataToCoordinates) with the
// floor's height and width set to 1, so a ridge, a band edge or a cell lands where it did.
import { resolveScale } from '$lib/color/scale'
import { highlightRef } from '$lib/data/highlightRef'
import { HEAT_ROW_LEAST } from '$lib/plots/shared/const'
import { formatCompact } from '$lib/plots/shared/labels'
import { cannotFitPlaceholder, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { BOX } from '$lib/render/chrome/frame'
import { heatPosition, heatScale, type HeatScale, type LegendSpec } from '$lib/render/chrome/legend'
import type { NamesSpec } from '$lib/render/chrome/names'
import { cssPalette, FACE } from '$lib/render/chrome/tokens'
import { RIDGELINE_CONTENT_FILL, RIDGELINE_SCALE, STREAM_SYMMETRY_FACTOR, Y_AXIS } from '../const'
import type { AoiStreamPlotResult, AoiStreamPlotSeries } from '../types'
import { calculateIdealStripHeight, computeMTop } from './ridgeline'
import type { AoiStreamInput } from './view'
import { memoByRef } from '$lib/shared/memo'

export type Alignment = 'stream' | 'distribution' | 'ridgeline' | 'heatmap'


export interface Prepared {
  readonly alignment: Alignment
  readonly n: number
  readonly bins: number
  /** Render knots: one per bin plus a zero sentinel at each edge. */
  readonly knots: number
  readonly labels: readonly string[]
  /** HighlightRef of each series. */
  readonly refs: Int32Array
  /** RGBA of each series. */
  readonly colors: Float32Array
  /** The values, series by series (n * bins); non-finite as read. */
  readonly values: Float32Array
  /** Unit x of each knot: the edges, then each window's centre. */
  readonly xs: Float32Array
  /** The scale the plot draws to (the sync group's where given). */
  readonly scaleMax: number
  readonly topPeak: number
  readonly legend: LegendSpec
  /** The heatmap's row names; null in the other forms. */
  readonly names: NamesSpec | null
  /**
   * Stream: n + 1 boundaries over the knots, boundary k under series k (k = 0 the stream's lower
   * edge), the band field's lines: layer s is series s. Ridgeline: each ridge's top over the knots.
   * Unit y.
   */
  readonly lines: Float32Array
  /** Stream: the value axis's half range. Distribution: its max. */
  readonly axisMax: number
  readonly ridge: Ridge | null
  readonly stack: Stack | null
  readonly heat: Heat | null
  /** The fit guard's message and the content px DATA needs: below it the placeholder shows. */
  readonly fit: PlotPlaceholderContent
  readonly minDataHeight: number
}

export interface Ridge {
  /** Each strip's baseline, unit y. */
  readonly baselines: Float64Array
  /** Each ridge's highest point, unit y. */
  readonly crests: Float64Array
  /** Unit height per value. */
  readonly unitPerValue: number
  /** The scale bar: its value (0 for none), its texts, and the widest text it may show at any size. */
  readonly barValue: number
  readonly barText: string
  readonly reserveTexts: readonly string[]
  /**
   * One band field over the knots and every point where a relief's edge bends: lines 2s and
   * 2s + 1 are ridge s's top and baseline (layer 2s its area); after them, lines 2n + 2q and
   * 2n + 2q + 1 bound relief q (layer 2n + 2q): where ridge `pairs[2q + 1]` covers the earlier ridge
   * `pairs[2q]`, from the lower of the two tops down to the earlier baseline. Odd layers are never
   * drawn. One palette entry and one HighlightRef per line: the ridge's colour, the cover's washed one.
   */
  readonly band: {
    readonly xs: Float32Array
    readonly ys: Float32Array
    readonly lines: number
    readonly colors: Float32Array
    readonly refs: Int32Array
  }
  readonly pairs: Int32Array
}

export interface Stack {
  /** Per bin, the series from the bottom of its stack up. */
  readonly order: Int32Array
  /** Per bin, n + 1 heights from the bottom up, unit y. */
  readonly heights: Float64Array
}

export interface Heat extends HeatScale {
  /** Cells, series by series: the ramp position, -1 below the range, 2 above it, NaN for no colour. */
  readonly cells: Float32Array
}

export function alignmentOf(input: AoiStreamInput): Alignment {
  return input.settings.alignment ?? 'stream'
}

/** The ridgeline scale bar's value: the largest 1, 2 or 5 times a power of ten up to `limit`. */
export function scaleBarValue(limit: number): number {
  if (!(limit > 0)) return 0
  const power = 10 ** Math.floor(Math.log10(limit))
  for (const m of [5, 2, 1]) if (m * power <= limit * (1 + 1e-9)) return Number((m * power).toPrecision(12))
  return Number(power.toPrecision(12))
}

/** The scale max `data` itself needs under `alignment`: the largest stacked total, or the largest single value. */
export const ownScaleMax = (data: Pick<AoiStreamPlotResult, 'maxTotal' | 'maxValue'>, alignment: Alignment): number =>
  alignment === 'stream' || alignment === 'distribution' ? data.maxTotal : data.maxValue

/**
 * The heatmap gradient's value range: the pane's `[min, max]` with a max of 0 (auto) replaced by
 * the scale max (1 when there is no data, so an empty plot still shows a sane colour bar). The one
 * resolver for the cells and the colour bar, so the two can never disagree.
 */
export function resolveHeatRange(colorValueRange: [number, number], scaleMax: number): [number, number] {
  const [min, max] = colorValueRange
  return [min, max > 0 ? max : scaleMax > 0 ? scaleMax : 1]
}

const finite = (v: number) => (Number.isFinite(v) ? v : 0)

/** Reuses the transformer's contiguous backing buffer zero-copy when series remain in slab order. */
function packSeriesValues(series: readonly AoiStreamPlotSeries[], bins: number): Float32Array {
  const n = series.length
  if (n === 0 || bins === 0) return new Float32Array(0)
  const first = series[0].values
  const buf = first.buffer
  const base = first.byteOffset
  let contiguous = first.length === bins
  for (let s = 1; s < n && contiguous; s++) {
    const v = series[s].values
    contiguous = v.buffer === buf && v.byteOffset === base + s * bins * 4 && v.length === bins
  }
  if (contiguous) return new Float32Array(buf, base, n * bins)
  const out = new Float32Array(n * bins)
  for (let s = 0; s < n; s++) out.set(series[s].values.subarray(0, bins), s * bins)
  return out
}

export const prepare = memoByRef((input: AoiStreamInput): Prepared => {
  const { data, settings } = input
  const alignment = alignmentOf(input)
  const n = data.series.length
  const bins = Math.max(data.binCount, 0)
  const knots = bins + 2
  const scaleMax = input.groupMax ?? ownScaleMax(data, alignment)
  const topPeak = input.groupTopPeak ?? data.topPeak

  const labels = data.series.map(s => s.label)
  const refs = Int32Array.from(data.series, s => highlightRef('aoi', s.id))
  const colors = cssPalette(data.series.map(s => s.color))
  const values = packSeriesValues(data.series, bins)
  const value = (s: number, k: number) => (k === 0 || k === knots - 1 ? 0 : finite(values[s * bins + k - 1]))

  const xs = new Float32Array(knots)
  const plotRange = Math.max(1, (bins - 1) * data.stepSize + data.windowSize)
  xs[knots - 1] = 1
  for (let i = 0; i < bins; i++) xs[i + 1] = (i * data.stepSize + data.windowSize / 2) / plotRange

  const legend: LegendSpec = {
    labels,
    colors,
    refs,
    shapes: new Uint8Array(n),
    groups: Uint32Array.of(0),
    titles: [''],
  }

  let lines = new Float32Array(0)
  let axisMax = 0
  let ridge: Ridge | null = null
  let stack: Stack | null = null
  let heat: Heat | null = null

  if (alignment === 'stream') {
    axisMax = Math.max(1, (Math.max(1, scaleMax) / 2) * Y_AXIS.HEADROOM_FACTOR)
    const perValue = 0.5 / axisMax
    lines = new Float32Array((n + 1) * knots)
    for (let k = 0; k < knots; k++) {
      let total = 0
      for (let s = 0; s < n; s++) total += value(s, k)
      let c = -total * STREAM_SYMMETRY_FACTOR
      lines[k] = 0.5 - c * perValue
      for (let s = 0; s < n; s++) {
        c += value(s, k)
        lines[(s + 1) * knots + k] = 0.5 - c * perValue
      }
    }
  } else if (alignment === 'distribution') {
    axisMax = Math.max(1, scaleMax)
    const perValue = 1 / axisMax
    const order = new Int32Array(bins * n)
    const heights = new Float64Array(bins * (n + 1))
    // One order sorted bin after bin, as the canvas layout did, so ties keep its order.
    const indices = new Int32Array(n)
    for (let s = 0; s < n; s++) indices[s] = s
    for (let k = 0; k < knots; k++) {
      indices.sort((a, b) => value(b, k) - value(a, k))
      if (k === 0 || k === knots - 1) continue
      const i = k - 1
      let c = 0
      heights[i * (n + 1)] = 1
      for (let r = 0; r < n; r++) {
        order[i * n + r] = indices[r]
        c += value(indices[r], k)
        heights[i * (n + 1) + r + 1] = 1 - c * perValue
      }
    }
    stack = { order, heights }
  } else if (alignment === 'ridgeline') {
    const scale = settings.ridgelineScale ?? RIDGELINE_SCALE
    const strip = calculateIdealStripHeight(n, 1, scale, computeMTop(topPeak, scaleMax))
    const unitPerValue = (strip * RIDGELINE_CONTENT_FILL) / Math.max(scaleMax, Number.EPSILON)
    const offset = strip / scale
    const groupTop = 1 - ((n - 1) * offset + strip)
    const baselines = new Float64Array(n)
    const crests = new Float64Array(n)
    lines = new Float32Array(n * knots)
    for (let s = 0; s < n; s++) {
      const base = Math.fround(groupTop + s * offset + strip)
      baselines[s] = base
      let crest = base
      for (let k = 0; k < knots; k++) {
        lines[s * knots + k] = base - value(s, k) * unitPerValue
        crest = Math.min(crest, lines[s * knots + k])
      }
      crests[s] = crest
    }
    const pairs: number[] = []
    // A later ridge reaches the earlier strip only where its crest rises above that baseline.
    for (let s = 0; s < n - 1; s++) for (let c = s + 1; c < n; c++) if (crests[c] < baselines[s]) pairs.push(s, c)
    const barValue = unitPerValue > 0 ? scaleBarValue(Math.min(scaleMax, 1 / unitPerValue)) : 0
    ridge = {
      baselines,
      crests,
      unitPerValue,
      barValue,
      barText: formatCompact(barValue),
      reserveTexts: ['0', formatCompact(scaleBarValue(scaleMax))],
      band: ridgeBand(xs, lines, baselines, Int32Array.from(pairs), colors, refs),
      pairs: Int32Array.from(pairs),
    }
  } else {
    heat = prepareHeat(input, n, bins, values, scaleMax)
  }

  const rows = alignment === 'ridgeline' || alignment === 'heatmap'
  const prepared: Prepared = {
    alignment,
    n,
    bins,
    knots,
    labels,
    refs,
    colors,
    values,
    xs,
    scaleMax,
    topPeak,
    legend,
    names: alignment === 'heatmap' ? { side: 'left', labels, centers: null, box: BOX.DATA, title: 'AOI', face: FACE.REGULAR } : null,
    lines,
    axisMax,
    ridge,
    stack,
    heat,
    fit: cannotFitPlaceholder('height', rows ? ['Join some AOIs in Prepare'] : []),
    minDataHeight: n === 0 ? 0 : alignment === 'heatmap' ? n * HEAT_ROW_LEAST : rows ? n * MIN_RIDGE_HEIGHT : MIN_STREAM_HEIGHT,
  }
  return prepared
})

/** The relief: the covering ridge's colour this far toward white (desaturateToWhite(color, 0.3)). */
const RELIEF_WASH = 0.3

/**
 * The ridgeline's band field (Ridge.band). A relief's top, min(max(top s, top c), base s), bends
 * where the two tops cross and where the cover's top crosses the earlier baseline; those points
 * join the knots, and every line is sampled at all of them, exact because each is straight
 * between its own knots. Positions are rounded to float32 before sampling, so the field's lines
 * are the ones the dividers stroke.
 */
function ridgeBand(knotXs: Float32Array, tops: Float32Array, baselines: Float64Array, pairs: Int32Array, colors: Float32Array, refs: Int32Array): Ridge['band'] {
  const knots = knotXs.length
  const n = baselines.length
  const top = (s: number, k: number) => tops[s * knots + k]
  const at: number[] = Array.from(knotXs)
  const cross = (k: number, da: number, db: number) => {
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) at.push(Math.fround(knotXs[k] + (knotXs[k + 1] - knotXs[k]) * (da / (da - db))))
  }
  for (let q = 0; q < pairs.length; q += 2) {
    const s = pairs[q]
    const c = pairs[q + 1]
    for (let k = 0; k + 1 < knots; k++) {
      cross(k, top(s, k) - top(c, k), top(s, k + 1) - top(c, k + 1))
      cross(k, top(c, k) - baselines[s], top(c, k + 1) - baselines[s])
    }
  }
  at.sort((a, b) => a - b)
  const xs = Float32Array.from(at.filter((x, i) => i === 0 || x !== at[i - 1]))
  const lines = 2 * n + pairs.length
  const ys = new Float32Array(lines * xs.length)
  let k = 0
  for (let i = 0; i < xs.length; i++) {
    while (k + 2 < knots && knotXs[k + 1] <= xs[i]) k++
    const t = knotXs[k + 1] > knotXs[k] ? (xs[i] - knotXs[k]) / (knotXs[k + 1] - knotXs[k]) : 0
    const y = (s: number) => top(s, k) + (top(s, k + 1) - top(s, k)) * t
    for (let s = 0; s < n; s++) {
      ys[2 * s * xs.length + i] = y(s)
      ys[(2 * s + 1) * xs.length + i] = baselines[s]
    }
    for (let q = 0; q < pairs.length; q += 2) {
      const s = pairs[q]
      const line = 2 * n + q
      ys[line * xs.length + i] = Math.min(Math.max(y(s), y(pairs[q + 1])), baselines[s])
      ys[(line + 1) * xs.length + i] = baselines[s]
    }
  }
  const palette = new Float32Array(lines * 4)
  const owners = new Int32Array(lines)
  for (let l = 0; l < lines; l++) {
    const relief = l >= 2 * n
    const s = relief ? pairs[l - 2 * n - ((l - 2 * n) % 2) + 1] : l >> 1
    for (let ch = 0; ch < 3; ch++) palette[l * 4 + ch] = relief ? colors[s * 4 + ch] + (1 - colors[s * 4 + ch]) * RELIEF_WASH : colors[s * 4 + ch]
    palette[l * 4 + 3] = colors[s * 4 + 3]
    owners[l] = refs[s]
  }
  return { xs, ys, lines, colors: palette, refs: owners }
}

/** The fit guard: a ridge per AOI needs this many px, a stream this much height. */
const MIN_RIDGE_HEIGHT = 8
const MIN_STREAM_HEIGHT = 40

function prepareHeat(input: AoiStreamInput, n: number, bins: number, values: Float32Array, scaleMax: number): Heat {
  const { settings, colorValueRange } = input
  const [heatMin, heatMax] = resolveHeatRange(colorValueRange, scaleMax)
  const scale = heatScale(resolveScale(settings.colorScale, 'ylorrd'), input.data.yAxisLabel, heatMin, colorValueRange[1], heatMax, settings.belowMinColor, settings.aboveMaxColor)
  const span = heatMax - heatMin
  const cells = new Float32Array(n * bins)
  for (let i = 0; i < n * bins; i++) {
    const raw = values[i]
    if (!(raw > 0)) cells[i] = NaN
    else if (raw < heatMin) cells[i] = scale.below === null ? NaN : -1
    else if (raw > heatMax) cells[i] = scale.above === null ? NaN : 2
    else cells[i] = heatPosition(scale, span > 0 ? (raw - heatMin) / span : 0)
  }
  return { ...scale, cells }
}
