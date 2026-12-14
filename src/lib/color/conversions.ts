import { clamp } from '$lib/shared/math'
import { detectColorFormat } from './validation'

/**
 * The 0-255 channels of a colour the app accepts: hex (#rgb, #rrggbb, # optional)
 * or rgb()/rgba() (alpha dropped). Anything else reads as black.
 */
export function colorToRgb(color: string): { r: number; g: number; b: number } {
  const c = color.trim()
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c)
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3] }
  let hex = c.replace(/^#/, '')
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2]
  if (!/^[0-9a-f]{6}$/i.test(hex)) return { r: 0, g: 0, b: 0 }
  const n = parseInt(hex, 16)
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }
}

/** Channels packed little-endian into one int, as ImageData's Uint32 view reads them: alpha high, red low. */
export const packRgba = (c: { r: number; g: number; b: number }, a = 0): number =>
  ((a << 24) | (c.b << 16) | (c.g << 8) | c.r) >>> 0

/**
 * Converts RGB components to hex string
 */
export function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map(x => {
        const hex = clamp(Math.round(x), 0, 255).toString(16)
        return hex.length === 1 ? '0' + hex : hex
      })
      .join('')
  )
}

/** Any valid colour string as #rrggbb; `defaultValue` for anything else. */
export function convertToHex(color: string, defaultValue = '#000000'): string {
  if (detectColorFormat(color) === 'invalid') return defaultValue
  const { r, g, b } = colorToRgb(color)
  return rgbToHex(r, g, b)
}

/**
 * Converts RGB (0-255) to HSV (h 0-360, s/v 0-100) directly.
 * The picker's native model; no HSL hop, so values round once.
 */
export function rgbToHsv(
  r: number,
  g: number,
  b: number
): { h: number; s: number; v: number } {
  const rNorm = r / 255
  const gNorm = g / 255
  const bNorm = b / 255

  const max = Math.max(rNorm, gNorm, bNorm)
  const min = Math.min(rNorm, gNorm, bNorm)
  const d = max - min

  let h = 0
  if (d !== 0) {
    switch (max) {
      case rNorm:
        h = (gNorm - bNorm) / d + (gNorm < bNorm ? 6 : 0)
        break
      case gNorm:
        h = (bNorm - rNorm) / d + 2
        break
      case bNorm:
        h = (rNorm - gNorm) / d + 4
        break
    }
    h *= 60
  }

  return {
    h: Math.round(h),
    s: Math.round((max === 0 ? 0 : d / max) * 100),
    v: Math.round(max * 100),
  }
}

/**
 * Converts HSV (h 0-360, s/v 0-100) to RGB (0-255).
 * Handles hue wrapping [0, 360] and clamps s/v.
 */
export function hsvToRgb(
  h: number,
  s: number,
  v: number
): { r: number; g: number; b: number } {
  // Normalize hue to [0, 360) for calculation, but handle 360 specifically
  const hCalc = h === 360 ? 0 : ((h % 360) + 360) % 360
  const sNorm = clamp(s, 0, 100) / 100
  const vNorm = clamp(v, 0, 100) / 100

  const c = vNorm * sNorm
  const x = c * (1 - Math.abs(((hCalc / 60) % 2) - 1))
  const m = vNorm - c

  let r = 0,
    g = 0,
    b = 0

  if (hCalc < 60) {
    ;[r, g, b] = [c, x, 0]
  } else if (hCalc < 120) {
    ;[r, g, b] = [x, c, 0]
  } else if (hCalc < 180) {
    ;[r, g, b] = [0, c, x]
  } else if (hCalc < 240) {
    ;[r, g, b] = [0, x, c]
  } else if (hCalc < 300) {
    ;[r, g, b] = [x, 0, c]
  } else {
    ;[r, g, b] = [c, 0, x]
  }

  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  }
}
