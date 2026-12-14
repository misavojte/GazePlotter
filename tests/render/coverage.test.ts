import { describe, it, expect } from 'vitest'
import {
  cov1, dashLength, discCoverage, erf, glyphCoverage, lineCoverage, rectCoverage, rectStrokeCoverage,
  roundRectCoverage, shadowCoverage, triangleCoverage, turnVector,
} from '../../src/lib/render/coverage'
import { FONT_BANDS, type Font } from '../../src/lib/render/font'

/** Sum of a coverage function over the pixels of a grid (pixel centres at i + 0.5). */
function sumOver(width: number, height: number, coverage: (px: number, py: number) => number): number {
  let sum = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) sum += coverage(x + 0.5, y + 0.5)
  return sum
}

/** A font with one square glyph (glyph 1) and its eight band entries. */
function squareFont(x0: number, y0: number, x1: number, y1: number): Font {
  const glyphCount = 2
  const bbox = new Float32Array(glyphCount * 4)
  bbox.set([x0, y0, x1, y1], 4)
  const bands = new Uint32Array(glyphCount * FONT_BANDS * 2)
  for (let b = 0; b < FONT_BANDS; b++) bands.set([0, 2], (FONT_BANDS + b) * 2)
  return {
    id: 0,
    faceCount: 1,
    glyphCount,
    weights: new Int32Array([400]),
    metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
    mapCodes: new Uint32Array([65]),
    mapGlyphs: new Uint16Array([1]),
    advance: new Float32Array([0.5, 0.6]),
    kernStart: new Uint32Array([0, 0]),
    kernKeys: new Uint32Array(0),
    kernValues: new Float32Array(0),
    bbox,
    bands,
    // The two vertical edges; the horizontal ones are never listed.
    segments: new Float32Array([x1, y0, x1, y1, x0, y1, x0, y0]),
    curveIndex: new Uint32Array([0, 0, 0]),
    curves: new Float32Array(0),
  }
}

describe('coverage reference: summed over pixels', () => {
  it('rectCoverage equals the area for fractional edges', () => {
    for (const [x0, y0, x1, y1] of [[2.3, 3.7, 10.15, 8.9], [0.01, 0.99, 0.6, 1.2], [5.5, 5.5, 5.75, 12.125], [11.2, 9.9, 3.31, 1.07]]) {
      const area = Math.abs(x1 - x0) * Math.abs(y1 - y0)
      expect(Math.abs(sumOver(20, 20, (px, py) => rectCoverage(x0, y0, x1, y1, px, py)) - area)).toBeLessThan(1e-9)
    }
  })

  it('rectStrokeCoverage equals outer minus inner area at radius 0', () => {
    const [x0, y0, x1, y1] = [2.3, 3.7, 15.15, 12.9]
    for (const stroke of [0.4, 1, 1.3, 2.75]) {
      const outer = (x1 - x0) * (y1 - y0)
      const inner = (x1 - x0 - 2 * stroke) * (y1 - y0 - 2 * stroke)
      expect(Math.abs(sumOver(20, 20, (px, py) => rectStrokeCoverage(x0, y0, x1, y1, 0, stroke, px, py)) - (outer - inner))).toBeLessThan(1e-9)
    }
  })

  it('discCoverage follows the disc area for r of 3 to 20', () => {
    for (let r = 3; r <= 20; r += 0.7) {
      const sum = sumOver(50, 50, (px, py) => discCoverage(25.31, 24.77, r, px, py))
      expect(Math.abs(sum / (Math.PI * r * r) - 1)).toBeLessThan(0.003)
    }
  })

  it('discCoverage falls to 0 with the radius, without a jump where the two branches meet', () => {
    const sumAt = (r: number): number => sumOver(8, 8, (px, py) => discCoverage(4.13, 3.91, r, px, py))
    let previous = Infinity
    for (let r = 1; r >= 0; r -= 0.01) {
      const s = sumAt(r)
      expect(s).toBeLessThanOrEqual(previous + 1e-12)
      previous = s
    }
    expect(sumAt(0)).toBe(0)
    expect(sumAt(0.001)).toBeLessThan(1e-4)
    expect(Math.abs(sumAt(Math.sqrt(1 / 3) - 1e-6) - sumAt(Math.sqrt(1 / 3) + 1e-6))).toBeLessThan(1e-4)
  })

  it('horizontal and vertical lines equal length times width, also under a pixel wide', () => {
    for (const width of [0.3, 0.6, 1, 2.4]) {
      const h = sumOver(20, 20, (px, py) => lineCoverage(2.3, 5.4, 12.7, 5.4, width, 0, 0, false, px, py))
      expect(Math.abs(h - 10.4 * width)).toBeLessThan(1e-9)
      const v = sumOver(20, 20, (px, py) => lineCoverage(7.61, 1.2, 7.61, 17.95, width, 0, 0, false, px, py))
      expect(Math.abs(v - 16.75 * width)).toBeLessThan(1e-9)
    }
  })

  it('a dashed line equals the dash length times width', () => {
    const width = 1.3, dash = 2.2, gap = 1.7, length = 15.9
    const sum = sumOver(24, 20, (px, py) => lineCoverage(3.1, 9.37, 3.1 + length, 9.37, width, dash, gap, false, px, py))
    expect(Math.abs(sum - dashLength(0, length, dash, gap) * width)).toBeLessThan(1e-9)
  })

  it('triangleCoverage is within 1.5 percent of its area in all four directions', () => {
    const [x0, y0, x1, y1] = [3.2, 4.1, 17.7, 15.3]
    const area = 0.5 * (x1 - x0) * (y1 - y0)
    for (let direction = 0; direction < 4; direction++) {
      const sum = sumOver(22, 20, (px, py) => triangleCoverage(x0, y0, x1, y1, direction, px, py))
      expect(Math.abs(sum / area - 1)).toBeLessThan(0.015)
    }
  })

  it('shadowCoverage sums to the rectangle area within 1e-4', () => {
    const [x0, y0, x1, y1] = [12.3, 14.6, 25.85, 21.2]
    const sum = sumOver(40, 40, (px, py) => shadowCoverage(x0, y0, x1, y1, 1.7, px, py))
    expect(Math.abs(sum - (x1 - x0) * (y1 - y0))).toBeLessThan(1e-4)
  })

  it('glyphCoverage of a square glyph equals its area at fractional positions and sizes', () => {
    const font = squareFont(0.1, 0, 0.6, 0.5)
    const side = (font.bbox[6] - font.bbox[4]) * (font.bbox[7] - font.bbox[5])
    for (const [ax, ay, s] of [[5.37, 30.81, 23.7], [6.02, 40.5, 41.3], [4.9, 20.13, 9.45]]) {
      const sum = sumOver(48, 48, (px, py) => glyphCoverage(font, 1, (px - ax) / s, -(py - ay) / s, 1 / s))
      expect(Math.abs(sum - side * s * s)).toBeLessThan(1e-5)
    }
  })
})

describe('coverage reference: continuity and spot values', () => {
  it('moving a rect edge by 0.01 px changes no pixel by more than 0.01', () => {
    for (let x1 = 6; x1 < 9; x1 += 0.01) {
      for (let x = 0; x < 12; x++) {
        const a = rectCoverage(2.3, 1.4, x1, 5.2, x + 0.5, 3.5)
        const b = rectCoverage(2.3, 1.4, x1 + 0.01, 5.2, x + 0.5, 3.5)
        expect(Math.abs(b - a)).toBeLessThanOrEqual(0.01 + 1e-12)
      }
    }
  })

  it('cov1 and dashLength give the expected values', () => {
    expect(cov1(0.2, 0.7, 0.5)).toBeCloseTo(0.5, 12)
    expect(cov1(-1, 2, 0.5)).toBe(1)
    expect(cov1(1.2, 3, 0.5)).toBe(0)
    expect(cov1(0.3, 0.4, 0.5)).toBeCloseTo(0.1, 12)
    expect(cov1(1.25, 5, 1.5)).toBeCloseTo(0.75, 12)
    expect(dashLength(0, 10, 2, 3)).toBe(4)
    expect(dashLength(1, 6, 2, 3)).toBe(2)
    expect(dashLength(-3, 0, 2, 3)).toBe(0)
    expect(dashLength(0.5, 1.5, 2, 3)).toBeCloseTo(1, 12)
  })
})

describe('coverage reference: engine-independent functions', () => {
  it('turnVector gives exact quarter turns and the cosine and sine to 1e-15 elsewhere', () => {
    const out = new Float64Array(2)
    for (const [k, c, sn] of [[0, 1, 0], [1, 0, 1], [2, -1, 0], [3, 0, -1], [-1, 0, -1], [-2, -1, 0], [4, 1, 0]]) {
      turnVector(k * Math.PI / 2, out, 0)
      expect([out[0] + 0, out[1] + 0]).toEqual([c, sn])
    }
    for (let theta = -7; theta <= 7; theta += 0.0137) {
      turnVector(theta, out, 0)
      expect(Math.abs(out[0] - Math.cos(theta))).toBeLessThan(1e-15)
      expect(Math.abs(out[1] - Math.sin(theta))).toBeLessThan(1e-15)
    }
  })

  it('erf is odd, 0 at 0, 1 far out and within 3e-7 of reference values', () => {
    expect(erf(0)).toBe(0)
    expect(1 - erf(50)).toBeLessThan(1e-15)
    expect(erf(-50)).toBe(-erf(50))
    for (const [x, want] of [[0.1, 0.1124629160182849], [0.5, 0.5204998778130465], [1, 0.8427007929497149], [2, 0.9953222650189527], [3, 0.9999779095030014]]) {
      expect(Math.abs(erf(x) - want)).toBeLessThan(3e-7)
      expect(erf(-x)).toBe(-erf(x))
    }
  })

  it('a line or a rounded rect with an end 1e8 px away has the same coverage near its other end as a short one', () => {
    for (let x = 0; x < 12; x++) {
      for (let y = 0; y < 8; y++) {
        const px = x + 0.5, py = y + 0.5
        expect(lineCoverage(-1e8, 3.3, 6.4, 3.3, 2.5, 0, 0, false, px, py)).toBeCloseTo(lineCoverage(-20, 3.3, 6.4, 3.3, 2.5, 0, 0, false, px, py), 12)
        expect(lineCoverage(5.2, 4.1, 1e8, 4.1, 3, 0, 0, true, px, py)).toBeCloseTo(lineCoverage(5.2, 4.1, 40, 4.1, 3, 0, 0, true, px, py), 12)
        expect(roundRectCoverage(-1e8, 1.2, 7.7, 6.9, 2.5, px, py)).toBeCloseTo(roundRectCoverage(-30, 1.2, 7.7, 6.9, 2.5, px, py), 12)
      }
    }
  })
})
