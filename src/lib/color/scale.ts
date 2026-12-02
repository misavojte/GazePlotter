import { mixOklab } from './oklab'
import { contrastRatio } from './contrast'
import { paletteScale, type BuiltinPaletteId, type ColorScale, type ColorStop } from './palettes'

// The palette model lives in ./palettes (pure data, safe for the Node engine);
// this module renders it: OKLab sampling, resolved ramps, swatches.
export {
  BUILTIN_PALETTES,
  COLOR_SCALE_STEPS,
  builtinPalette,
  evenStops,
  migrateColorList,
  paletteScale,
  reversedStops,
  scaleFromPalette,
  type BuiltinPaletteId,
  type ColorScale,
  type ColorStop,
  type Palette,
} from './palettes'

/** Stops sorted by position (the editor lets them be dragged past each other). */
export const sortedStops = (stops: readonly ColorStop[]): ColorStop[] => [...stops].sort((a, b) => a.p - b.p)

/** The colour at position `t` (0–1) along the stops, blended in OKLab. */
export function sampleStops(stops: readonly ColorStop[], t: number): string {
  const s = sortedStops(stops)
  if (s.length === 0) return '#000000'
  if (t <= s[0].p) return s[0].c
  const last = s[s.length - 1]
  if (t >= last.p) return last.c
  let i = 0
  while (i < s.length - 2 && t > s[i + 1].p) i++
  const a = s[i]
  const b = s[i + 1]
  return mixOklab(a.c, b.c, (t - a.p) / (b.p - a.p || 1))
}

/**
 * A resolved colour scale, the form every renderer draws from (matrix cells,
 * heatmap lookup tables, legends, swatches): evenly spaced colours, blended
 * between neighbours, or, `stepped`, one flat band per colour with hard edges.
 */
export interface ColorRamp {
  readonly colors: readonly string[]
  readonly stepped: boolean
}

/** A smooth ramp through evenly spaced colours. */
export const smoothRamp = (colors: readonly string[]): ColorRamp => ({ colors, stepped: false })

/** Samples of a continuous scale: dense enough that sRGB lookup between them
 *  follows the OKLab curve. */
const CONTINUOUS_SAMPLES = 33

/**
 * The scale as a ramp. Stepped: one colour per class, taken at k/(N−1) so the
 * end classes keep the scale's own end colours, as ColorBrewer's N-class
 * schemes do. Continuous: densely sampled in OKLab.
 */
export function scaleRamp(scale: Pick<ColorScale, 'stops' | 'steps'>): ColorRamp {
  const steps = scale.steps ?? 0
  const count = steps >= 2 ? steps : CONTINUOUS_SAMPLES
  return {
    colors: Array.from({ length: count }, (_, i) => sampleStops(scale.stops, i / (count - 1))),
    stepped: steps >= 2,
  }
}

/** A plot's ramp to draw from: its scale, or its default palette while unset. */
export const resolveScale = (scale: ColorScale | undefined, fallback: BuiltinPaletteId | string): ColorRamp =>
  scaleRamp(scale ?? paletteScale(fallback))

/**
 * The band of `t` ∈ [0, 1] among `n` equal bands; the top value falls in the
 * last. The tolerance puts a value computed onto an edge (0.6 / 3 → 0.1999…)
 * in the band the legend shows it starting.
 */
export const bandIndex = (t: number, n: number): number =>
  Math.min(n - 1, Math.max(0, Math.floor(t * n + 1e-9)))

/**
 * Sample a ramp at `t` ∈ [0, 1]. A stepped ramp splits [0, 1] into equal
 * bands, one per colour, so a band edge is a hard edge; a smooth one blends
 * neighbours in OKLab (resolved ramps are dense, so this follows the scale's
 * own curve).
 */
export function sampleRamp(ramp: ColorRamp, t: number): string {
  const colors = ramp.colors
  const n = colors.length
  if (n <= 1) return colors[0]
  if (ramp.stepped) return colors[bandIndex(t, n)]
  const stops = n - 1
  const scaled = Math.min(stops, Math.max(0, t * stops))
  const base = Math.min(stops - 1, scaled | 0)
  return mixOklab(colors[base], colors[base + 1], scaled - base)
}

/** The colour for `value` on a ramp. Values outside [min, max] clamp. */
export function getColorForValue(value: number, minValue: number, maxValue: number, ramp: ColorRamp): string {
  // A zero max marks "no data" (auto range over an empty matrix).
  // NOTE: value 0 deliberately has no special case — with a negative minValue
  // (diverging scales like correlation's [-1, 1]) zero maps to the midpoint.
  if (maxValue === 0) return ramp.colors[0]
  const t = maxValue === minValue ? 0 : (value - minValue) / (maxValue - minValue)
  return sampleRamp(ramp, Math.min(1, Math.max(0, t)))
}

/**
 * The ramp as gradient stops (offset 0–1, colour) for a canvas, CSS or SVG
 * gradient: evenly spaced for a smooth ramp; for a stepped one two stops at
 * each band edge, so the edge is hard rather than a blend.
 */
export function rampGradientStops(ramp: ColorRamp): [offset: number, color: string][] {
  const { colors } = ramp
  const n = colors.length
  if (n === 0) return []
  if (n === 1) return [[0, colors[0]], [1, colors[0]]]
  if (!ramp.stepped) return colors.map((c, i) => [i / (n - 1), c])
  const out: [number, string][] = []
  for (let i = 0; i < n; i++) out.push([i / n, colors[i]], [(i + 1) / n, colors[i]])
  return out
}

const HEX = /^#[0-9a-f]{6}$/i
const hexStops = (ramp: ColorRamp) => rampGradientStops(ramp).filter(([, c]) => HEX.test(c))

/** A CSS gradient of a ramp (swatches, previews); a stepped ramp keeps its hard band edges. */
export const cssGradient = (ramp: ColorRamp): string =>
  `linear-gradient(90deg, ${hexStops(ramp)
    .map(([o, c]) => `${c} ${+(o * 100).toFixed(3)}%`)
    .join(', ')})`

let swatchSeq = 0
/** A 48×12 swatch as static SVG markup, for menu thumbnails. Colours are
 *  validated as hex before they enter the markup. */
export function swatchSvg(ramp: ColorRamp): string {
  const id = `sw${++swatchSeq}`
  const stops = hexStops(ramp)
    .map(([o, c]) => `<stop offset="${o.toFixed(3)}" stop-color="${c}"/>`)
    .join('')
  return `<svg width="48" height="12" viewBox="0 0 48 12"><defs><linearGradient id="${id}">${stops}</linearGradient></defs><rect width="48" height="12" rx="3" fill="url(#${id})" stroke="rgba(30,41,59,.12)"/></svg>`
}

/** A stable key for a scale (sync groups, caches): same colours, same key. */
export const scaleKey = (scale: ColorScale): string =>
  `${scale.steps ?? 0}:${sortedStops(scale.stops).map(s => `${s.p.toFixed(3)}${s.c}`).join('|')}`

/** The lowest colour is almost white: on a white background the lowest values vanish. */
export const lowEndVanishes = (stops: readonly ColorStop[]): boolean => {
  const low = sortedStops(stops)[0]
  // White or near-white only: the light ends of ColorBrewer ramps are meant to sit close to white.
  return !!low && contrastRatio(low.c, '#ffffff') < 1.02
}

