import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { glyphCoverage } from '../../src/lib/render/coverage'
import { FACE_REGULAR, FACE_SEMIBOLD, FLAT_TOLERANCE, FONT_BANDS } from '../../src/lib/render/font'
import { createGlyphRun, createTypesetter, glyphOf, measure, openFont, shape } from '../../src/lib/render/text/font'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const bytes = new Uint8Array(readFileSync(join(root, 'src/lib/render/text/figtree.fonttable')))
const font = openFont(bytes)
const cp = (ch: string): number => ch.codePointAt(0) ?? -1

function fnv1a(arrays: ArrayBufferView[]): number {
  let h = 0x811c9dc5
  for (const a of arrays) {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193) >>> 0
  }
  return h
}

/** The flattened outline of a glyph, from the curves and independently of openFont. */
function outline(glyph: number): number[] {
  const out: number[] = []
  for (let c = font.curveIndex[glyph]; c < font.curveIndex[glyph + 1]; c++) {
    const [x0, y0, cx, cy, x1, y1] = font.curves.subarray(c * 6, c * 6 + 6)
    const ddx = x0 - 2 * cx + x1
    const ddy = y0 - 2 * cy + y1
    const n = Math.max(1, Math.ceil(Math.sqrt(Math.sqrt(ddx * ddx + ddy * ddy) / (4 * FLAT_TOLERANCE))))
    let px = x0, py = y0
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t
      const qx = u * u * x0 + 2 * u * t * cx + t * t * x1
      const qy = u * u * y0 + 2 * u * t * cy + t * t * y1
      out.push(px, py, qx, qy)
      px = qx
      py = qy
    }
  }
  return out
}

function shoelace(segments: number[]): number {
  let twice = 0
  for (let i = 0; i < segments.length; i += 4) twice += segments[i] * segments[i + 3] - segments[i + 2] * segments[i + 1]
  return 0.5 * twice
}

interface Edge {
  x0: number
  y0: number
  x1: number
  y1: number
  dir: number
}

/**
 * Exact area of closed polylines under the nonzero winding rule, the ink a font renderer draws.
 * Between consecutive heights at which a segment ends or two segments cross, the covered width is
 * linear in y, so the width at the middle times the height is exact. Unlike the shoelace sum, it
 * counts ink under two contours once.
 */
function nonzeroArea(segments: ArrayLike<number>): number {
  const edges: Edge[] = []
  const heights = new Set<number>()
  for (let i = 0; i < segments.length; i += 4) {
    const xa = segments[i], ya = segments[i + 1], xb = segments[i + 2], yb = segments[i + 3]
    if (ya === yb) continue
    edges.push(ya < yb ? { x0: xa, y0: ya, x1: xb, y1: yb, dir: 1 } : { x0: xb, y0: yb, x1: xa, y1: ya, dir: -1 })
    heights.add(ya)
    heights.add(yb)
  }
  edges.sort((p, q) => p.y0 - q.y0)
  const ys = [...heights].sort((p, q) => p - q)
  const xAt = (e: Edge, y: number): number => e.x0 + ((e.x1 - e.x0) * (y - e.y0)) / (e.y1 - e.y0)
  let active: Edge[] = []
  let next = 0
  let area = 0
  for (let i = 0; i + 1 < ys.length; i++) {
    const lo = ys[i], hi = ys[i + 1]
    active = active.filter((e) => e.y1 > lo)
    while (next < edges.length && edges[next].y0 < hi) active.push(edges[next++])
    const cuts = [lo, hi]
    for (let p = 0; p < active.length; p++) {
      for (let q = p + 1; q < active.length; q++) {
        const d0 = xAt(active[p], lo) - xAt(active[q], lo)
        const d1 = xAt(active[p], hi) - xAt(active[q], hi)
        if (d0 * d1 < 0) cuts.push(lo + ((hi - lo) * d0) / (d0 - d1))
      }
    }
    cuts.sort((p, q) => p - q)
    for (let k = 0; k + 1 < cuts.length; k++) {
      const y = 0.5 * (cuts[k] + cuts[k + 1])
      const hits = active.map((e): [number, number] => [xAt(e, y), e.dir]).sort((p, q) => p[0] - q[0])
      let winding = 0, start = 0
      for (const [x, dir] of hits) {
        if (winding === 0) start = x
        winding += dir
        if (winding === 0) area += (x - start) * (cuts[k + 1] - cuts[k])
      }
    }
  }
  return area
}

describe('font file', () => {
  it('opens with two faces and Figtree metrics', () => {
    expect(bytes.length).toBeLessThan(700 * 1024)
    expect(font.faceCount).toBe(2)
    expect(Array.from(font.weights)).toEqual([400, 600])
    for (let f = 0; f < 2; f++) {
      expect(Math.abs(font.metrics[f * 4 + 2] - 0.7)).toBeLessThan(0.02)
      expect(Math.abs(font.metrics[f * 4 + 3] - 0.5)).toBeLessThan(0.02)
      expect(font.metrics[f * 4 + 1]).toBeLessThan(0)
    }
  })

  it('rejects a wrong magic or version', () => {
    const wrongMagic = bytes.slice()
    wrongMagic[0] ^= 1
    expect(() => openFont(wrongMagic)).toThrow()
    const wrongVersion = bytes.slice()
    wrongVersion[4] = 99
    expect(() => openFont(wrongVersion)).toThrow()
  })

  it('maps Latin and Czech letters to real glyphs and the rest to the missing glyph', () => {
    for (const code of [cp('A'), cp('g'), cp('0'), 0x159, 0x17d, 0xe9, 0xf6, 0xdf, cp(' ')]) {
      for (const face of [FACE_REGULAR, FACE_SEMIBOLD]) {
        expect(glyphOf(font, face, code) % font.glyphCount).not.toBe(0)
        expect(Math.floor(glyphOf(font, face, code) / font.glyphCount)).toBe(face)
      }
    }
    expect(glyphOf(font, FACE_SEMIBOLD, 0x4e2d)).toBe(font.glyphCount)
    const run = createGlyphRun(8)
    shape(font, FACE_REGULAR, String.fromCodePoint(0x4e2d), run)
    expect(run.count).toBe(1)
    expect(run.missing).toBe(1)
    expect(run.glyphs[0]).toBe(0)
  })

  it('keeps the advances it was built from', () => {
    // Agreed with the spike's figtree.json (fontkit at wght 400) within 1e-4 em for all of ASCII.
    expect(font.advance[glyphOf(font, FACE_REGULAR, cp('H'))]).toBeCloseTo(0.7513427734375, 9)
    expect(font.advance[glyphOf(font, FACE_REGULAR, cp('e'))]).toBeCloseTo(0.54608154296875, 9)
    expect(font.advance[glyphOf(font, FACE_REGULAR, cp('0'))]).toBeCloseTo(0.64080810546875, 9)
  })
})

describe('characters the plots write', () => {
  // Digit groups use a thin space (shared/format.ts), intervals and filters the set and order signs,
  // projections an arrow. The build adds what the Figtree subsets lack (scripts/font-tables).
  const em = (code: number, face = FACE_REGULAR): number => font.advance[glyphOf(font, face, code)]

  it('maps every one of them to a glyph of its own', () => {
    for (const code of [0x2009, 0x202f, 0x2007, 0x2008, 0x200a, 0x2002, 0x2003, 0x2208, 0x2264, 0x2265, 0x2192, 0x2190, 0x2191, 0x2193, 0x2212, 0xd7, 0x2013]) {
      for (const face of [FACE_REGULAR, FACE_SEMIBOLD]) expect(glyphOf(font, face, code) % font.glyphCount, `U+${code.toString(16)}`).not.toBe(0)
    }
  })

  it('gives the spaces their Unicode widths and no ink', () => {
    expect(em(0x2009)).toBeCloseTo(0.2, 4)
    expect(em(0x202f)).toBeCloseTo(0.2, 4)
    expect(em(0x200a)).toBeCloseTo(0.1, 4)
    expect(em(0x2003)).toBeCloseTo(1, 4)
    expect(em(0x2007)).toBe(em(cp('0')))
    expect(em(0x2008)).toBe(em(cp('.')))
    for (const code of [0x2009, 0x202f, 0x2007, 0x200a]) {
      const g = glyphOf(font, FACE_REGULAR, code)
      expect(font.curveIndex[g + 1]).toBe(font.curveIndex[g])
    }
  })

  it('draws the made signs on the math axis, as wide and as heavy as their models', () => {
    const minus = glyphOf(font, FACE_REGULAR, 0x2212)
    const axis = 0.5 * (font.bbox[minus * 4 + 1] + font.bbox[minus * 4 + 3])
    for (const code of [0x2208, 0x2192, 0x2190]) {
      const g = glyphOf(font, FACE_REGULAR, code)
      expect(0.5 * (font.bbox[g * 4 + 1] + font.bbox[g * 4 + 3]), `U+${code.toString(16)}`).toBeCloseTo(axis, 2)
    }
    expect(em(0x2264)).toBe(em(cp('<')))
    expect(em(0x2265)).toBe(em(cp('>')))
    // An arrow turned a quarter keeps its length: the up arrow's height is the right arrow's width.
    const up = glyphOf(font, FACE_REGULAR, 0x2191), right = glyphOf(font, FACE_REGULAR, 0x2192)
    expect(font.bbox[right * 4 + 2] - font.bbox[right * 4]).toBeCloseTo(font.bbox[up * 4 + 3] - font.bbox[up * 4 + 1], 3)
    // Semibold signs are heavier than regular ones.
    const ink = (face: number) => {
      const g = glyphOf(font, face, 0x2208)
      return nonzeroArea(outline(g))
    }
    expect(ink(FACE_SEMIBOLD)).toBeGreaterThan(ink(FACE_REGULAR))
  })

  it('leaves no character of a digit group or an interval label to the missing glyph', () => {
    const run = createGlyphRun(64)
    for (const text of ['1\u2009000\u2009000', 't \u2208 [0, 5] s', 'x \u2264 3', 'x \u2265 3', 'A \u2192 B', '12\u202f345']) {
      shape(font, FACE_REGULAR, text, run)
      expect(run.missing, text).toBe(0)
    }
  })
})

describe('measure and shape', () => {
  const words = ['Participant 03', 'Fixation duration', 'Řeřicha žluťoučká', 'Größe', 'AVATAR', 'Tvoje', 'x', '']

  it('measure is the sum of advances and kerning that shape lays out', () => {
    const run = createGlyphRun(64)
    for (const face of [FACE_REGULAR, FACE_SEMIBOLD]) {
      for (const word of words) {
        const width = shape(font, face, word, run)
        expect(Math.abs(measure(font, face, word) - width)).toBeLessThan(1e-6)
        if (run.count === 0) {
          expect(width).toBe(0)
          continue
        }
        const last = run.glyphs[run.count - 1]
        expect(Math.abs(run.pens[run.count - 1] + font.advance[last] - width)).toBeLessThan(1e-6)
        for (let i = 1; i < run.count; i++) expect(run.pens[i]).toBeGreaterThanOrEqual(run.pens[i - 1])
        expect(run.missing).toBe(0)
      }
    }
  })

  it('kerns AV and makes semibold wider', () => {
    const a = font.advance[glyphOf(font, FACE_REGULAR, cp('A'))]
    const v = font.advance[glyphOf(font, FACE_REGULAR, cp('V'))]
    expect(measure(font, FACE_REGULAR, 'AV')).toBeLessThan(a + v - 0.01)
    expect(measure(font, FACE_SEMIBOLD, 'Participant 03')).toBeGreaterThan(measure(font, FACE_REGULAR, 'Participant 03'))
  })

  it('takes a surrogate pair as one code point and cuts at the capacity', () => {
    const run = createGlyphRun(3)
    shape(font, FACE_REGULAR, `a${String.fromCodePoint(0x1f600)}b`, run)
    expect(run.count).toBe(3)
    expect(run.missing).toBe(1)
    const width = shape(font, FACE_REGULAR, 'Participant', run)
    expect(run.count).toBe(3)
    expect(Math.abs(width - measure(font, FACE_REGULAR, 'Par'))).toBeLessThan(1e-6)
  })

  it('binds a typesetter', () => {
    const typesetter = createTypesetter(font)
    expect(typesetter.font).toBe(font)
    expect(typesetter.measure('Dwell', FACE_SEMIBOLD)).toBe(measure(font, FACE_SEMIBOLD, 'Dwell'))
  })
})

describe('derived drawing tables', () => {
  /** Summed coverage over a grid of pixels of side h em, times the pixel area. */
  function inkArea(g: number, h: number): number {
    const x0 = font.bbox[g * 4] - h, y0 = font.bbox[g * 4 + 1] - h
    const x1 = font.bbox[g * 4 + 2] + h, y1 = font.bbox[g * 4 + 3] + h
    let sum = 0
    for (let ey = y0 + 0.5 * h; ey < y1; ey += h) {
      for (let ex = x0 + 0.5 * h; ex < x1; ex += h) sum += glyphCoverage(font, g, ex, ey, h)
    }
    return sum * h * h
  }

  /** Every glyph index with ink, over all faces. */
  function inked(): number[] {
    const out: number[] = []
    for (let g = 0; g < font.faceCount * font.glyphCount; g++) if (font.curveIndex[g + 1] > font.curveIndex[g]) out.push(g)
    return out
  }

  // Figtree's variable outlines overlap in 97 code points (the strokes of a caron or a circumflex,
  // the bar of a dollar sign or of D with stroke), the made signs in 3 more. The build takes the union of each glyph's
  // contours, so the signed sum the coverage takes is the nonzero-winding ink.
  it('has no overlapping contours in any glyph', () => {
    const glyphs = inked()
    expect(glyphs.length).toBeGreaterThan(600)
    for (const code of [0x159, 0x17d, 0x10d, 0x26, 0x2c6, 0xa7, 0x24, 0x110]) {
      for (const face of [FACE_REGULAR, FACE_SEMIBOLD]) expect(glyphs).toContain(glyphOf(font, face, code))
    }
    for (const g of glyphs) {
      const segments = outline(g)
      const ink = nonzeroArea(segments)
      expect(ink, `glyph ${g}`).toBeGreaterThan(0)
      expect(Math.abs(Math.abs(shoelace(segments)) - ink) / ink, `glyph ${g}`).toBeLessThan(1e-9)
    }
  })

  // Per glyph: the coverage summed over a grid of pixels of 1/64 em (a 64 px size) times the pixel
  // area, against the exact nonzero-winding area of the same flattened outline. The grid covers the
  // ink box and one pixel around it, so the two agree up to the coverage's own error.
  it('covers every glyph with its nonzero-winding ink within 0.5 percent', () => {
    for (const g of inked()) {
      const area = nonzeroArea(outline(g))
      expect(Math.abs(inkArea(g, 1 / 64) - area) / area, `glyph ${g}`).toBeLessThan(0.005)
    }
  })

  it('is fully inside a stem and empty outside the box', () => {
    const g = glyphOf(font, FACE_REGULAR, cp('I'))
    const cx = 0.5 * (font.bbox[g * 4] + font.bbox[g * 4 + 2])
    const cy = 0.5 * (font.bbox[g * 4 + 1] + font.bbox[g * 4 + 3])
    expect(glyphCoverage(font, g, cx, cy, 1 / 64)).toBeCloseTo(1, 9)
    expect(glyphCoverage(font, g, font.bbox[g * 4 + 2] + 0.5, cy, 1 / 64)).toBe(0)
    expect(glyphCoverage(font, g, cx, font.bbox[g * 4 + 3] + 0.5, 1 / 64)).toBe(0)
  })

  it('derives the same bits on every run', () => {
    expect(fnv1a([font.segments, font.bands, font.bbox])).toBe(0x023a3a6d)
  })

  it('keeps every band inside the segment table, without NaN', () => {
    const segmentCount = font.segments.length / 4
    expect(font.bands.length).toBe(font.faceCount * font.glyphCount * FONT_BANDS * 2)
    for (let i = 0; i < font.bands.length; i += 2) {
      expect(font.bands[i] + font.bands[i + 1]).toBeLessThanOrEqual(segmentCount)
    }
    for (const table of [font.segments, font.bbox, font.curves, font.advance, font.kernValues, font.metrics]) {
      expect(table.some(Number.isNaN)).toBe(false)
    }
    expect(font.curveIndex[font.curveIndex.length - 1]).toBe(font.curves.length / 6)
    for (let f = 0; f < font.faceCount; f++) {
      for (let k = font.kernStart[f] + 1; k < font.kernStart[f + 1]; k++) expect(font.kernKeys[k]).toBeGreaterThan(font.kernKeys[k - 1])
    }
  })
})
