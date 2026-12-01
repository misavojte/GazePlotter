import { mixOklab } from './oklab'
import { contrastRatio } from './contrast'
import { paletteScale, type BuiltinPaletteId, type ColorScale, type ColorStop } from './palettes'

// The palette model lives in ./palettes (pure data, safe for the Node engine);
// this module renders it: OKLab sampling, resolved colour lists, swatches.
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

/** Samples per band of a stepped scale: enough that the plots' linear lookup
 *  between neighbours keeps each band's edge sharp. */
const SAMPLES_PER_BAND = 32
/** Samples of a continuous scale: dense enough that sRGB lookup between them
 *  follows the OKLab curve. */
const CONTINUOUS_SAMPLES = 33

/**
 * The scale as an evenly spaced colour list, the form every renderer draws
 * from (matrix cells, heatmap lookup tables, legends): steps applied,
 * colours sampled in OKLab.
 */
export function scaleColors(scale: Pick<ColorScale, 'stops' | 'steps'>): string[] {
  const stops = scale.stops
  const steps = scale.steps ?? 0
  if (steps >= 2) {
    const out: string[] = []
    for (let band = 0; band < steps; band++) {
      const c = sampleStops(stops, (band + 0.5) / steps)
      for (let i = 0; i < SAMPLES_PER_BAND; i++) out.push(c)
    }
    return out
  }
  return Array.from({ length: CONTINUOUS_SAMPLES }, (_, i) => sampleStops(stops, i / (CONTINUOUS_SAMPLES - 1)))
}

/** A plot's colour list to draw from: its scale, or its default palette while unset. */
export const resolveScale = (scale: ColorScale | undefined, fallback: BuiltinPaletteId | string): string[] =>
  scaleColors(scale ?? paletteScale(fallback))

const HEX = /^#[0-9a-f]{6}$/i

/** A CSS gradient of an evenly spaced colour list (swatches, previews). */
export const cssGradient = (colors: readonly string[]): string =>
  `linear-gradient(90deg, ${colors.filter(c => HEX.test(c)).join(', ')})`

let swatchSeq = 0
/** A 48×12 swatch as static SVG markup, for menu thumbnails. Colours are
 *  validated as hex before they enter the markup. */
export function swatchSvg(colors: readonly string[]): string {
  const id = `sw${++swatchSeq}`
  const safe = colors.filter(c => HEX.test(c))
  const stops = safe
    .map((c, i) => `<stop offset="${safe.length === 1 ? 0 : (i / (safe.length - 1)).toFixed(3)}" stop-color="${c}"/>`)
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

