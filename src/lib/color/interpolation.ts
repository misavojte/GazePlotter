import { hexToRgb, rgbToHex } from './conversions'
import { mixOklab } from './oklab'

/**
 * `factor` of the way from `color1` to `color2`, blended in OKLab so the
 * middle stays clean and equal steps look equal.
 */
export function interpolateColor(
  color1: string,
  color2: string,
  factor: number
): string {
  return mixOklab(color1, color2, factor)
}

/**
 * The colour for `value` on an evenly spaced colour list (a resolved colour
 * scale, see `scaleColors`). Any length works; values outside [min, max] clamp.
 */
export function getColorForValue(
  value: number,
  minValue: number,
  maxValue: number,
  colorScale: readonly string[]
): string {
  // A zero max marks "no data" (auto range over an empty matrix).
  // NOTE: value 0 deliberately has no special case — with a negative minValue
  // (diverging scales like correlation's [-1, 1]) zero maps to the midpoint.
  if (maxValue === 0) return colorScale[0]
  const t = maxValue === minValue ? 0 : (value - minValue) / (maxValue - minValue)
  return samplePalette(colorScale, Math.min(1, Math.max(0, t)))
}

/**
 * Sample an evenly spaced colour list at `t` ∈ [0, 1]. Neighbours are blended
 * in OKLab; resolved scales are dense, so this follows the scale's own curve.
 */
export function samplePalette(palette: readonly string[], t: number): string {
  if (palette.length === 1) return palette[0]
  const stops = palette.length - 1
  const scaled = Math.min(stops, Math.max(0, t * stops))
  const base = Math.min(stops - 1, scaled | 0)
  return interpolateColor(palette[base], palette[base + 1], scaled - base)
}

/**
 * Mixes a generic hex color with white by a given amount (0-1).
 * Used for "de-highlighting" by desaturating/lightening rather than opacity.
 * @param hex The color hex code (e.g. #ff0000 or #f00)
 * @param amount The amount to mix with white (0 = original color, 1 = white)
 */
export function desaturateToWhite(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex)
  return rgbToHex(
    r + (255 - r) * amount,
    g + (255 - g) * amount,
    b + (255 - b) * amount
  )
}

/** The one off-highlight fade: Scarf segments, legend items, AOI stream and beeswarm slots all dim by this. */
export const dimmedColor = (color: string): string => desaturateToWhite(color, 0.85)
