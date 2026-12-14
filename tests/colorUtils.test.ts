import { describe, it, expect } from 'vitest'
import {
  mixOklab,
  getColorForValue,
  smoothRamp,
  isDarkColor,
  getContrastTextColor,
  colorToRgb,
  convertToHex,
  packRgba,
  desaturateToWhite,
  dimmedColor,
  CATEGORICAL_PALETTE,
  DEFAULT_AOI_COLORS,
  AOI_PALETTE,
} from '$lib/color'
import { aoiColourAt } from '$lib/data/aois/catalog'
import { hexToOklab } from '$lib/color/oklab'

const lightness = (hex: string) => hexToOklab(hex)[0]

// Helper function to normalize hex colors for comparison
const normalizeHex = (hex: string) => hex.toLowerCase()

describe('colorUtils', () => {
  describe('dimmedColor', () => {
    it('is desaturateToWhite at 0.85', () => {
      for (const hex of ['#ff0000', '#1a2b3c', '#000000', '#ffffff', '#0f0']) {
        expect(dimmedColor(hex)).toBe(desaturateToWhite(hex, 0.85))
      }
    })
  })

  // Blends are perceptual (OKLab): lightness moves evenly with the factor, so
  // the midpoint of white and black is a mid grey to the eye (#636363), not
  // the sRGB average (#808080), which reads light.
  describe('mixOklab', () => {
    it('keeps the ends and meets them exactly', () => {
      expect(normalizeHex(mixOklab('#FFFFFF', '#000000', 0))).toBe('#ffffff')
      expect(normalizeHex(mixOklab('#FFFFFF', '#000000', 1))).toBe('#000000')
    })

    it('puts the perceptual midpoint halfway in lightness', () => {
      expect(mixOklab('#FFFFFF', '#000000', 0.5)).toBe('#636363')
      expect(lightness(mixOklab('#FFFFFF', '#000000', 0.5))).toBeCloseTo(0.5, 2)
    })

    it('moves lightness evenly with the factor', () => {
      const a = '#000000'
      const b = '#ff6432'
      const la = lightness(a)
      const lb = lightness(b)
      for (const t of [0.25, 0.75]) {
        expect(lightness(mixOklab(a, b, t))).toBeCloseTo(la + (lb - la) * t, 2)
      }
    })

    it('does not darken the middle of a hue change (no muddy sRGB dip)', () => {
      const mid = mixOklab('#FF0000', '#0000FF', 0.5)
      expect(lightness(mid)).toBeGreaterThan(lightness('#800080'))
    })

    it('accepts 3-digit shorthand on either end', () => {
      expect(mixOklab('#03F', '#FFF', 0.5)).toBe(mixOklab('#0033ff', '#ffffff', 0.5))
      expect(mixOklab('#000000', '#0F0', 0.5)).toBe(mixOklab('#000000', '#00ff00', 0.5))
    })

    it('should handle same color interpolation', () => {
      expect(normalizeHex(mixOklab('#FF0000', '#FF0000', 0.5))).toBe('#ff0000')
    })
  })

  describe('getColorForValue', () => {
    it('should handle two-color scale', () => {
      const colorScale = smoothRamp(['#000000', '#FFFFFF'])
      expect(normalizeHex(getColorForValue(0, 0, 100, colorScale))).toBe('#000000')
      expect(normalizeHex(getColorForValue(100, 0, 100, colorScale))).toBe('#ffffff')
      expect(normalizeHex(getColorForValue(50, 0, 100, colorScale))).toBe('#636363')
    })

    it('should handle three-color scale', () => {
      const colorScale = smoothRamp(['#000000', '#FF0000', '#FFFFFF'])
      expect(normalizeHex(getColorForValue(0, 0, 100, colorScale))).toBe(
        '#000000'
      )
      expect(normalizeHex(getColorForValue(50, 0, 100, colorScale))).toBe(
        '#ff0000'
      )
      expect(normalizeHex(getColorForValue(100, 0, 100, colorScale))).toBe(
        '#ffffff'
      )
    })

    it('should handle zero value', () => {
      const colorScale = smoothRamp(['#000000', '#FFFFFF'])
      expect(normalizeHex(getColorForValue(0, 0, 100, colorScale))).toBe(
        '#000000'
      )
    })

    it('should handle zero max value', () => {
      const colorScale = smoothRamp(['#000000', '#FFFFFF'])
      expect(normalizeHex(getColorForValue(0, 0, 0, colorScale))).toBe(
        '#000000'
      )
    })

    it('maps zero to the midpoint on a diverging scale with a negative min', () => {
      const colorScale = smoothRamp(['#2166ac', '#ffffff', '#ca0020'])
      expect(normalizeHex(getColorForValue(0, -1, 1, colorScale))).toBe(
        '#ffffff'
      )
      expect(normalizeHex(getColorForValue(-1, -1, 1, colorScale))).toBe(
        '#2166ac'
      )
      expect(normalizeHex(getColorForValue(1, -1, 1, colorScale))).toBe(
        '#ca0020'
      )
      // Out-of-range values clamp to the scale ends.
      expect(normalizeHex(getColorForValue(-2, -1, 1, colorScale))).toBe(
        '#2166ac'
      )
      expect(normalizeHex(getColorForValue(2, -1, 1, colorScale))).toBe(
        '#ca0020'
      )
    })
  })

  describe('isDarkColor', () => {
    it('should identify dark colors', () => {
      expect(isDarkColor('#000000')).toBe(true)
      expect(isDarkColor('#500000')).toBe(true)
      expect(isDarkColor('#0000FF')).toBe(true)
    })

    it('should identify light colors', () => {
      expect(isDarkColor('#FFFFFF')).toBe(false)
      expect(isDarkColor('#FFFF00')).toBe(false)
      expect(isDarkColor('#90EE90')).toBe(false)
    })

    it('decides by WCAG contrast: mid grey takes black text', () => {
      // #7F7F7F: black text 5.3:1, white text 4.0:1
      expect(isDarkColor('#7F7F7F')).toBe(false)
      expect(isDarkColor('#737373')).toBe(true)
    })
  })

  describe('colorToRgb', () => {
    it('reads hex, shorthand and rgb()', () => {
      expect(colorToRgb('#1a2B3c')).toEqual({ r: 0x1a, g: 0x2b, b: 0x3c })
      expect(colorToRgb('03F')).toEqual({ r: 0x00, g: 0x33, b: 0xff })
      expect(colorToRgb('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30 })
    })

    it('reads anything else as black', () => {
      expect(colorToRgb('')).toEqual({ r: 0, g: 0, b: 0 })
      expect(colorToRgb('teal')).toEqual({ r: 0, g: 0, b: 0 })
    })

    it('agrees with convertToHex', () => {
      expect(convertToHex('rgb(255, 0, 128)')).toBe('#ff0080')
      expect(convertToHex('#F0A')).toBe('#ff00aa')
      expect(convertToHex('nope', '#123456')).toBe('#123456')
    })
  })

  describe('packRgba', () => {
    it('packs little-endian, alpha in the high byte (zero by default)', () => {
      expect(packRgba({ r: 0x12, g: 0x34, b: 0x56 })).toBe(0x563412)
      expect(packRgba({ r: 0x12, g: 0x34, b: 0x56 }, 0xff)).toBe(0xff563412)
    })
  })

  describe('3-digit shorthand contrast', () => {
    it('should classify shorthand like its expanded form', () => {
      expect(isDarkColor('#03F')).toBe(true)
      expect(isDarkColor('#FF0')).toBe(false)
      expect(getContrastTextColor('#03F')).toBe('#FFFFFF')
    })
  })

  describe('getContrastTextColor', () => {
    it('should return white text for dark backgrounds', () => {
      expect(normalizeHex(getContrastTextColor('#000000'))).toBe('#ffffff')
      expect(normalizeHex(getContrastTextColor('#500000'))).toBe('#ffffff')
      expect(normalizeHex(getContrastTextColor('#0000FF'))).toBe('#ffffff')
    })

    it('should return black text for light backgrounds', () => {
      expect(normalizeHex(getContrastTextColor('#FFFFFF'))).toBe('#000000')
      expect(normalizeHex(getContrastTextColor('#FFFF00'))).toBe('#000000')
      expect(normalizeHex(getContrastTextColor('#90EE90'))).toBe('#000000')
    })
  })
})

const isGrayscale = (hex: string): boolean => {
  const n = hex.replace('#', '')
  const r = parseInt(n.slice(0, 2), 16)
  const g = parseInt(n.slice(2, 4), 16)
  const b = parseInt(n.slice(4, 6), 16)
  return r === g && g === b
}

describe('DEFAULT_AOI_COLORS', () => {
  it('is the AOI palette, the colours the AOI picker offers', () => {
    expect(DEFAULT_AOI_COLORS).toEqual(AOI_PALETTE.map(p => p.color))
  })

  it('reserves grayscale for eye-movements / non-fixations (no gray AOI default)', () => {
    expect(DEFAULT_AOI_COLORS.some(isGrayscale)).toBe(false)
  })

  it('has enough hues that AOIs do not collide at a typical study size', () => {
    // Regression: the old 5-color list made the 6th AOI identical to the 1st.
    expect(DEFAULT_AOI_COLORS.length).toBeGreaterThanOrEqual(10)
    expect(new Set(DEFAULT_AOI_COLORS).size).toBe(DEFAULT_AOI_COLORS.length)
    expect(aoiColourAt(0)).not.toBe(aoiColourAt(5))
  })

  it('assigns AOI colors by wrapping index over the palette', () => {
    expect(aoiColourAt(0)).toBe(DEFAULT_AOI_COLORS[0])
    expect(aoiColourAt(DEFAULT_AOI_COLORS.length)).toBe(DEFAULT_AOI_COLORS[0])
  })
})
