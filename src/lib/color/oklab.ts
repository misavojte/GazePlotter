import { hexToRgb, rgbToHex } from './conversions'

/**
 * OKLab: a colour space built so that equal distances look equally different.
 * Blending in it keeps a gradient's middle clean (sRGB blends go muddy) and
 * makes equal steps in value read as equal steps in colour, which is what a
 * heatmap reader relies on.
 */
export type Oklab = [number, number, number]

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => {
  const c = Math.max(0, v)
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
}

/** Linear-light sRGB (0–1 per channel) of a hex colour. */
export function hexToLinear(hex: string): [number, number, number] {
  const { r, g, b } = hexToRgb(hex)
  return [toLinear(r / 255), toLinear(g / 255), toLinear(b / 255)]
}

/** Hex of a linear-light sRGB triple (clamped into gamut). */
export function linearToHex([r, g, b]: readonly number[]): string {
  return rgbToHex(toGamma(r) * 255, toGamma(g) * 255, toGamma(b) * 255)
}

export function hexToOklab(hex: string): Oklab {
  const [r, g, b] = hexToLinear(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function oklabToHex([L, A, B]: Oklab): string {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return linearToHex([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ])
}

/** `t` of the way from `a` to `b`, blended in OKLab so the middle stays clean and equal steps look equal. */
export function mixOklab(a: string, b: string, t: number): string {
  if (t <= 0) return a
  if (t >= 1) return b
  const x = hexToOklab(a)
  const y = hexToOklab(b)
  return oklabToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t])
}

/** Perceived lightness (OKLab L, 0–1) of a hex colour. */
export const lightnessOf = (hex: string): number => hexToOklab(hex)[0]
