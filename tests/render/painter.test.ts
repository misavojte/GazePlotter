import { describe, it, expect } from 'vitest'
import { inflateSync } from 'node:zlib'
import { SOFT_CLIP } from '../../src/lib/render/coverage'
import { FONT_BANDS, type Font } from '../../src/lib/render/font'
import { createPlacement, type PlotPlacement } from '../../src/lib/render/placement'
import type { Raster } from '../../src/lib/render/render'
import {
  BOX_LIMIT, BOX_STRIDE, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, GRID_SMOOTH, HEAD, MARK, MARK_F_STRIDE,
  MARK_GROW, MARK_I_STRIDE, MARK_SOFT_CLIP, MARK_TIMED, NONE8, PLACE_CHANNELS, SPAN_CUM_STEP,
  SPAN_WEIGHT_STEPS, spanWeight, STYLE, T0, T1, TIME_TICKS_PER_MS, X0, X1, Y0, Y1, packHead,
  packStyle, type Scene, type SceneBlock,
} from '../../src/lib/render/scene'
import { openSpans, paint, SpanRow, toRgba8 } from '../../src/lib/render/paint/painter'
import { encodePng } from '../../src/lib/render/paint/png'

// ---------------------------------------------------------------------------------------------
// Fixtures: scenes, placements and a font built by hand from the layouts in scene.ts and font.ts.
// ---------------------------------------------------------------------------------------------

interface MarkSpec {
  kind: number
  box?: number
  clip?: number
  flags?: number
  color?: number
  fade?: number
  turn?: number
  u?: number[]
  o?: number[]
  p?: number[]
  t?: number[]
  x?: number[]
  y?: number[]
}

interface SceneSpec {
  palette?: number[]
  marks: MarkSpec[]
  /** [box, x scale, y scale] */
  boxes?: number[][]
  scales?: number[]
  ramps?: number[]
  fields?: number[][]
  blocks?: SceneBlock[]
  images?: number[]
}

function makeScene(spec: SceneSpec): Scene {
  const n = spec.marks.length
  const markF = new Float32Array(n * MARK_F_STRIDE)
  const markI = new Uint32Array(n * MARK_I_STRIDE)
  spec.marks.forEach((mk, m) => {
    const f = m * MARK_F_STRIDE
    const i = m * MARK_I_STRIDE
    markF.set(mk.u ?? [0, 0, 0, 0], f)
    markF.set(mk.o ?? [0, 0, 0, 0], f + 4)
    markF.set(mk.p ?? [0, 0, 0, 0], f + 8)
    markI[i + HEAD] = packHead(mk.kind, mk.box ?? 0, mk.clip ?? NONE8, mk.flags ?? 0)
    markI[i + STYLE] = packStyle(mk.color ?? 0, mk.fade ?? NONE8, mk.turn ?? NONE8)
    const t = mk.t ?? [0, 0]
    markI[i + T0] = t[0]
    markI[i + T1] = t[1]
    const x = mk.x ?? [0, 0]
    markI[i + X0] = x[0]
    markI[i + X1] = x[1]
    const y = mk.y ?? [0, 0]
    markI[i + Y0] = y[0]
    markI[i + Y1] = y[1]
  })
  const boxes = new Uint8Array(BOX_LIMIT * BOX_STRIDE)
  for (let b = 0; b < BOX_LIMIT; b++) boxes.set([NONE8, NONE8, 0, 0], b * BOX_STRIDE)
  for (const [b, xs, ys] of spec.boxes ?? []) boxes.set([xs, ys], b * BOX_STRIDE)
  const fields = new Uint32Array((spec.fields ?? []).length * FIELD_STRIDE)
  ;(spec.fields ?? []).forEach((words, k) => fields.set(words, k * FIELD_STRIDE))
  return {
    boxes,
    scales: new Float64Array(spec.scales ?? []),
    palette: new Float32Array(spec.palette ?? [0, 0, 0, 1]),
    ramps: new Float32Array(spec.ramps ?? []),
    markF,
    markI,
    markId: new Uint32Array(n),
    markCount: n,
    font: 0,
    fields,
    blocks: spec.blocks ?? [],
    images: new Uint32Array(spec.images ?? []),
    runs: new Uint32Array(0),
    strings: new Uint8Array(0),
    semantic: new Uint32Array(0),
    semanticValues: new Float64Array(0),
    hitF: new Float32Array(0),
    hitI: new Uint32Array(0),
  }
}

function place(scene: Scene, width: number, height: number, boxes: Record<number, number[]> = {}): PlotPlacement {
  const placement = createPlacement(scene)
  placement.width = width
  placement.height = height
  placement.boxes.set([0, 0, width, height], 0)
  for (const [b, rect] of Object.entries(boxes)) placement.boxes.set(rect, Number(b) * BOX_STRIDE)
  return placement
}

function raster(width: number, height: number): Raster {
  return { width, height, data: new Float32Array(width * height * 4) }
}

/** Glyph 1: the square [0.1, 0.6] x [0, 0.5] em. */
function squareFont(): Font {
  const [x0, y0, x1, y1] = [0.1, 0, 0.6, 0.5]
  const bands = new Uint32Array(2 * FONT_BANDS * 2)
  for (let b = 0; b < FONT_BANDS; b++) bands.set([0, 2], (FONT_BANDS + b) * 2)
  return {
    id: 0, faceCount: 1, glyphCount: 2,
    weights: new Int32Array([400]), metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
    mapCodes: new Uint32Array([65]), mapGlyphs: new Uint16Array([1]), advance: new Float32Array([0.5, 0.6]),
    kernStart: new Uint32Array([0, 0]), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
    bbox: new Float32Array([0, 0, 0, 0, x0, y0, x1, y1]),
    bands,
    segments: new Float32Array([x1, y0, x1, y1, x0, y1, x0, y0]),
    curveIndex: new Uint32Array([0, 0, 4]),
    curves: new Float32Array([
      x0, y0, (x0 + x1) / 2, y0, x1, y0,
      x1, y0, x1, (y0 + y1) / 2, x1, y1,
      x1, y1, (x0 + x1) / 2, y1, x0, y1,
      x0, y1, x0, (y0 + y1) / 2, x0, y0,
    ]),
  }
}

const font = squareFont()

/** Alpha-weighted centroid of the painted ink. */
function centroid(r: Raster): { x: number, y: number, sum: number } {
  let sx = 0, sy = 0, sum = 0
  for (let y = 0; y < r.height; y++) {
    for (let x = 0; x < r.width; x++) {
      const a = r.data[(y * r.width + x) * 4 + 3]
      sx += a * (x + 0.5)
      sy += a * (y + 0.5)
      sum += a
    }
  }
  return { x: sx / sum, y: sy / sum, sum }
}

function pixel(r: Raster, x: number, y: number): number[] {
  const i = (y * r.width + x) * 4
  return Array.from(r.data.subarray(i, i + 4))
}

/** A seeded generator (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Span fields -----------------------------------------------------------------------------------

interface Segment { start: number, duration: number, style: number }
/** A style: parts of slot, y0, y1. */
type Style = number[][]

/** The weight of a part: the parts of a style share its time equally (scene.ts, SPANS). */
function weightOf(style: Style, part: number): number {
  return spanWeight(part, style.length)
}

const STYLE_BITS = 8

/**
 * The blocks of a span field (starts, meta, cum, rows, styles, slot lists) for rows of segments,
 * by the layout in scene.ts. Every row lists all slots, so local and global slots agree.
 */
function spanBlocks(rows: Segment[][], styles: Style[], slotCount: number, step = SPAN_CUM_STEP): SceneBlock[] {
  const starts: number[] = [], meta: number[] = [], cum: number[] = [], rowWords: number[] = [], lists: number[] = []
  const entry = (sums: number[]) => { for (const v of sums) cum.push(v % 4294967296, Math.floor(v / 4294967296)) }
  for (const row of rows) {
    rowWords.push(starts.length, row.length, cum.length, lists.length, slotCount)
    for (let k = 0; k < slotCount; k++) lists.push(k)
    const sums = new Array<number>(slotCount).fill(0)
    row.forEach((s, j) => {
      if (j % step === 0) entry(sums)
      starts.push(s.start)
      meta.push(s.duration * 2 ** STYLE_BITS + s.style)
      styles[s.style].forEach(([slot], p) => { sums[slot] += s.duration * weightOf(styles[s.style], p) })
    })
    entry(sums)
  }
  const styleWords: number[] = []
  let part = 0
  for (const style of styles) {
    styleWords.push(part, style.length)
    part += style.length
  }
  for (const style of styles) style.forEach(([slot, y0, y1], p) => styleWords.push(slot, y0, y1, weightOf(style, p)))
  return [new Uint32Array(starts), new Uint32Array(meta), new Uint32Array(cum), new Uint32Array(rowWords), new Float32Array(styleWords), new Uint32Array(lists)]
}

/** Field words for span blocks registered from block index `at`. */
function spanWords(at: number, styleCount: number, slotCount: number, paletteBase: number, rowCount: number, step = SPAN_CUM_STEP): number[] {
  return [FIELD_SPANS, 0, at, at + 1, at + 2, at + 3, at + 4, styleCount, slotCount, step, paletteBase, rowCount, STYLE_BITS, at + 5]
}

/** Brute-force dwell share per slot of [tA, tB]. */
function bruteShares(row: Segment[], styles: Style[], slotCount: number, tA: number, tB: number): number[] {
  const shares = new Array<number>(slotCount).fill(0)
  for (const s of row) {
    const o = Math.max(Math.min(s.start + s.duration, tB) - Math.max(s.start, tA), 0)
    if (o <= 0) continue
    styles[s.style].forEach(([slot], p) => { shares[slot] += o * weightOf(styles[s.style], p) / SPAN_WEIGHT_STEPS / (tB - tA) })
  }
  return shares
}

// ---------------------------------------------------------------------------------------------

// The centroid of box-filtered ink equals the shape's centroid when each partial edge pixel is
// matched by the opposite edge, that is for whole-pixel widths: the fixtures use such widths, so a
// deviation measures position, not the filter's own bias of c (1 - c) / 2 per edge.
describe('painter: the motion rule', () => {
  it('a rect, a disc and a glyph run follow their continuous position', () => {
    const scene = makeScene({
      palette: [0.2, 0.3, 0.9, 1],
      marks: [{ kind: MARK.RECT, o: [5.3, 4.2, 9.3, 8.2] }],
    })
    const disc = makeScene({ palette: [0.2, 0.3, 0.9, 1], marks: [{ kind: MARK.DISC, o: [10.37, 9.81, 0, 0], p: [3.2, 0, 0, 0] }] })
    const s = 8
    const glyphs = makeScene({
      palette: [0, 0, 0, 1],
      marks: [
        { kind: MARK.GLYPH, o: [4.21, 14.6, 0, 0], p: [1, s, 0, 0] },
        { kind: MARK.GLYPH, o: [4.21, 14.6, 0.55 * s, 0], p: [1, s, 0, 0] },
      ],
    })
    const cases: [Scene, number, number, number][] = [
      [scene, 7.3, 6.2, 0.01],
      [disc, 10.37, 9.81, 0.05],
      // Two squares of 0.5 em at pen 0 and 0.55 em, starting at 0.1 em: centre at 0.1 + (0.5 + 0.55) / 2 em.
      [glyphs, 4.21 + (0.1 + 0.525) * s, 14.6 - 0.25 * s, 0.01],
    ]
    for (const [sc, cx, cy, tolerance] of cases) {
      const placement = place(sc, 30, 24)
      let previous = -Infinity
      for (let k = 0; k <= 60; k++) {
        const shift = k * 0.05
        placement.x = shift
        placement.y = shift * 0.37
        const r = raster(30, 24)
        paint(sc, placement, font, r)
        const c = centroid(r)
        expect(Math.abs(c.x - (cx + shift))).toBeLessThan(tolerance)
        expect(Math.abs(c.y - (cy + shift * 0.37))).toBeLessThan(tolerance)
        expect(c.x).toBeGreaterThan(previous)
        previous = c.x
      }
    }
  })

  it('a rect in a scaled box moves by pan / window length times box width', () => {
    const originMs = 36_000_000
    const scene = makeScene({
      palette: [1, 1, 1, 1],
      boxes: [[1, 0, NONE8]],
      scales: [0, TIME_TICKS_PER_MS, originMs, 1000],
      marks: [{ kind: MARK.RECT, box: 1, u: [0, 0.2, 0, 0.8], x: [(originMs + 400) * 16, (originMs + 440) * 16] }],
    })
    const placement = place(scene, 240, 40, { 1: [10.25, 0, 200, 40] })
    const r0 = raster(240, 40)
    paint(scene, placement, font, r0)
    const start = centroid(r0).x
    expect(Math.abs(start - (10.25 + 0.42 * 200))).toBeLessThan(0.01)
    for (let k = 1; k <= 40; k++) {
      const pan = k * 0.3
      placement.view[0] = originMs + pan
      const r = raster(240, 40)
      paint(scene, placement, font, r)
      expect(Math.abs(centroid(r).x - (start - pan / 1000 * 200))).toBeLessThan(0.01)
    }
  })
})

describe('painter: compositing and alpha', () => {
  it('two overlapping half-alpha rects give the source-over result', () => {
    const scene = makeScene({
      palette: [1, 0, 0, 0.5, 0, 0, 1, 0.5],
      marks: [{ kind: MARK.RECT, o: [0, 0, 6, 6] }, { kind: MARK.RECT, o: [3, 0, 9, 6], color: 1 }],
    })
    const r = raster(10, 6)
    paint(scene, place(scene, 10, 6), font, r)
    const both = pixel(r, 4, 2)
    const expected = [0.25, 0, 0.5, 0.75]
    both.forEach((v, k) => expect(Math.abs(v - expected[k])).toBeLessThan(1e-6))
    const first = pixel(r, 1, 2)
    ;[0.5, 0, 0, 0.5].forEach((v, k) => expect(Math.abs(first[k] - v)).toBeLessThan(1e-6))
  })

  it('opacity, a place channel and fade channels multiply alpha', () => {
    const alphaOf = (mark: Partial<MarkSpec>, set: (p: PlotPlacement) => void, clock?: number): number => {
      const scene = makeScene({ palette: [1, 1, 1, 0.8], marks: [{ ...mark, kind: MARK.RECT, o: [0, 0, 4, 4] }] })
      const placement = place(scene, 4, 4)
      set(placement)
      const r = raster(4, 4)
      paint(scene, placement, font, r, clock)
      return pixel(r, 1, 1)[3]
    }
    expect(alphaOf({}, (p) => { p.opacity = 0.5 })).toBeCloseTo(0.4, 6)
    expect(alphaOf({ fade: 3 }, (p) => { p.channels[3] = 0.25 })).toBeCloseTo(0.2, 6)
    const fading = (p: PlotPlacement): void => { p.fades.set([0, 1, 100], 2 * 3) }
    expect(alphaOf({ fade: PLACE_CHANNELS + 2 }, fading, 160)).toBeCloseTo(0.4, 6)
    expect(alphaOf({ fade: PLACE_CHANNELS + 2 }, fading)).toBeCloseTo(0.8, 6)
    expect(alphaOf({ fade: PLACE_CHANNELS + 2 }, (p) => { p.fades.set([0.3, 0.3, 0], 2 * 3) }, 50)).toBeCloseTo(0.24, 6)
  })
})

describe('painter: timed marks', () => {
  it('alpha is 0 before, 1 during and the trail value after', () => {
    const scene = makeScene({
      palette: [1, 1, 1, 1],
      marks: [{ kind: MARK.RECT, o: [0, 0, 4, 4], flags: MARK_TIMED, t: [1000 * TIME_TICKS_PER_MS, 2000 * TIME_TICKS_PER_MS] }],
    })
    const placement = place(scene, 4, 4)
    placement.trail = 500
    const at = (time: number): number => {
      placement.time = time
      const r = raster(4, 4)
      paint(scene, placement, font, r)
      return pixel(r, 1, 1)[3]
    }
    expect(at(900)).toBe(0)
    expect(at(1500)).toBeCloseTo(1, 6)
    expect(at(2250)).toBeCloseTo(0.5, 6)
    expect(at(2600)).toBe(0)
  })

  it('a growing disc paints an area proportional to elapsed time', () => {
    const scene = makeScene({
      palette: [1, 1, 1, 1],
      marks: [{ kind: MARK.DISC, o: [20.3, 19.7, 0, 0], p: [16, 0, 0, 0], flags: MARK_TIMED | MARK_GROW, t: [0, 1000 * TIME_TICKS_PER_MS] }],
    })
    const placement = place(scene, 40, 40)
    const area = (time: number): number => {
      placement.time = time
      const r = raster(40, 40)
      paint(scene, placement, font, r)
      return centroid(r).sum
    }
    const full = area(1000)
    for (const t of [250, 400, 500, 750]) expect(Math.abs(area(t) / full - t / 1000)).toBeLessThan(0.01)
  })
})

describe('painter: clips', () => {
  it('a rect clipped to a box paints nothing outside it', () => {
    const scene = makeScene({ palette: [1, 1, 1, 1], marks: [{ kind: MARK.RECT, o: [2, 1, 18, 14], clip: 1 }] })
    const placement = place(scene, 20, 16, { 1: [5.3, 3.1, 7.4, 6.3] })
    const r = raster(20, 16)
    paint(scene, placement, font, r)
    let sum = 0
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 20; x++) {
        const a = pixel(r, x, y)[3]
        sum += a
        if (x + 1 <= 5.3 || x >= 12.7 || y + 1 <= 3.1 || y >= 9.4) expect(a).toBe(0)
      }
    }
    expect(Math.abs(sum - 7.4 * 6.3)).toBeLessThan(1e-4)
  })

  it('a soft clip falls linearly over SOFT_CLIP content pixels', () => {
    const scene = makeScene({ palette: [1, 1, 1, 1], marks: [{ kind: MARK.RECT, o: [0, 0, 40, 4], clip: 1, flags: MARK_SOFT_CLIP }] })
    const placement = place(scene, 40, 4, { 1: [0, 0, 30, 4] })
    placement.contentScale = 1
    const r = raster(40, 4)
    paint(scene, placement, font, r)
    for (let x = 18; x < 32; x++) {
      const expected = Math.min(Math.max((30 - (x + 0.5)) / SOFT_CLIP, 0), 1) * (x < 30 ? 1 : 0)
      expect(Math.abs(pixel(r, x, 2)[3] - expected)).toBeLessThan(1e-6)
    }
  })
})

describe('painter: grid fields', () => {
  const twoStops = [1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0.5, 0.5, 0.5, 1]
  // Ramp over palette 0 and 1; below 2, above 3, missing 4.
  const ramp = [0, 2, 2, 3, 4, 0, 0, 1]

  function rampMix(v: number): number[] {
    return [1 - v, 0, v, 1]
  }

  it('a 2 by 2 hard grid gives each pixel the area-weighted mix', () => {
    const values = new Float32Array([0, 0.3, 0.7, 1])
    const [x0, y0, x1, y1] = [3.3, 2.6, 7.1, 6.2]
    const scene = makeScene({
      palette: twoStops, ramps: ramp, blocks: [values],
      fields: [[FIELD_GRID, 0, 0, 2, 2, 0]],
      marks: [{ kind: MARK.FIELD, o: [x0, y0, x1, y1], p: [0, 0, 0, 0] }],
    })
    const r = raster(10, 9)
    paint(scene, place(scene, 10, 9), font, r)
    const cw = (x1 - x0) / 2, ch = (y1 - y0) / 2
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 10; x++) {
        const expected = [0, 0, 0, 0]
        for (let cy = 0; cy < 2; cy++) {
          for (let cx = 0; cx < 2; cx++) {
            const ox = Math.max(Math.min(x + 1, x0 + (cx + 1) * cw) - Math.max(x, x0 + cx * cw), 0)
            const oy = Math.max(Math.min(y + 1, y0 + (cy + 1) * ch) - Math.max(y, y0 + cy * ch), 0)
            const c = rampMix(values[cy * 2 + cx])
            for (let k = 0; k < 4; k++) expected[k] += c[k] * ox * oy
          }
        }
        const got = pixel(r, x, y)
        for (let k = 0; k < 4; k++) expect(Math.abs(got[k] - expected[k])).toBeLessThan(1e-6)
      }
    }
  })

  it('a 64 by 64 grid drawn into 8 px keeps the mean', () => {
    const random = seeded(7)
    const values = new Float32Array(64 * 64)
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) values[y * 64 + x] = 0.5 + 0.35 * Math.sin(x / 5) * Math.cos(y / 7) + 0.1 * (random() - 0.5)
    const scene = makeScene({
      palette: twoStops, ramps: ramp, blocks: [values],
      fields: [[FIELD_GRID, 0, 0, 64, 64, 0]],
      marks: [{ kind: MARK.FIELD, o: [0, 0, 8, 8], p: [0, 0, 0, 0] }],
    })
    const r = raster(8, 8)
    paint(scene, place(scene, 8, 8), font, r)
    let painted = 0, truth = 0
    for (let i = 0; i < 64; i++) painted += r.data[i * 4 + 2] / 64
    for (const v of values) truth += v / values.length
    expect(Math.abs(painted - truth)).toBeLessThan(2 / 255)
  })

  it('a smooth grid over a linear ramp of values is monotone across pixels', () => {
    const scene = makeScene({
      palette: twoStops, ramps: ramp, blocks: [new Float32Array([0, 0.25, 0.5, 0.75, 1])],
      fields: [[FIELD_GRID, GRID_SMOOTH, 0, 5, 1, 0]],
      marks: [{ kind: MARK.FIELD, o: [0.4, 0, 39.7, 4], p: [0, 0, 0, 0] }],
    })
    const r = raster(40, 4)
    paint(scene, place(scene, 40, 4), font, r)
    let previous = -Infinity
    for (let x = 1; x < 39; x++) {
      const blue = pixel(r, x, 2)[2]
      expect(blue).toBeGreaterThanOrEqual(previous)
      previous = blue
    }
    expect(previous).toBeGreaterThan(0.95)
  })

  it('NaN takes the missing colour, values outside the domain the below and above colours', () => {
    const scene = makeScene({
      palette: twoStops, ramps: ramp, blocks: [new Float32Array([Number.NaN, -1, 5])],
      fields: [[FIELD_GRID, 0, 0, 3, 1, 0]],
      marks: [{ kind: MARK.FIELD, o: [0, 0, 30, 4], p: [0, 0, 0, 0] }],
    })
    const r = raster(30, 4)
    paint(scene, place(scene, 30, 4), font, r)
    expect(pixel(r, 5, 2)).toEqual([0.5, 0.5, 0.5, 1])
    expect(pixel(r, 15, 2)).toEqual([0, 1, 0, 1])
    expect(pixel(r, 25, 2)).toEqual([1, 1, 0, 1])
  })
})

describe('painter: span fields', () => {
  const palette = [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1]
  const styles: Style[] = [[[0, 0, 1]], [[1, 0, 1]], [[2, 0, 1]], [[0, 0, 0.5], [1, 0.5, 1]], [[2, 0.4, 0.6]]]

  function spanScene(rows: Segment[][], marks: MarkSpec[], extra: Partial<SceneSpec> = {}): Scene {
    return makeScene({
      palette, blocks: spanBlocks(rows, styles, 3), fields: [spanWords(0, styles.length, 3, 0, rows.length)], marks, ...extra,
    })
  }

  it('sparse: a pixel inside a segment has its colour, a boundary pixel the mix by time share', () => {
    const row = [{ start: 0, duration: 100, style: 0 }, { start: 100, duration: 115, style: 1 }, { start: 215, duration: 85, style: 2 }]
    const scene = spanScene([row], [{ kind: MARK.FIELD, o: [0, 0, 30, 10], p: [0, 0, 0, 0], x: [0, 300] }])
    const r = raster(30, 10)
    paint(scene, place(scene, 30, 10), font, r)
    pixel(r, 5, 4).forEach((v, k) => expect(Math.abs(v - [1, 0, 0, 1][k])).toBeLessThan(1e-6))
    pixel(r, 21, 4).forEach((v, k) => expect(Math.abs(v - [0, 0.5, 0.5, 1][k])).toBeLessThan(1e-6))
  })

  it('sparse: a two-part style paints two bands, a thin part its band only', () => {
    const row = [{ start: 0, duration: 100, style: 3 }, { start: 100, duration: 100, style: 4 }]
    const scene = spanScene([row], [{ kind: MARK.FIELD, o: [0, 0, 20, 10], p: [0, 0, 0, 0], x: [0, 200] }])
    const r = raster(20, 10)
    paint(scene, place(scene, 20, 10), font, r)
    expect(pixel(r, 4, 2)).toEqual([1, 0, 0, 1])
    expect(pixel(r, 4, 7)).toEqual([0, 1, 0, 1])
    for (let y = 0; y < 10; y++) {
      const expected = y === 4 || y === 5 ? [0, 0, 1, 1] : [0, 0, 0, 0]
      pixel(r, 15, y).forEach((v, k) => expect(Math.abs(v - expected[k])).toBeLessThan(1e-6))
    }
  })

  function denseRow(count: number, seed: number): Segment[] {
    const random = seeded(seed)
    const row: Segment[] = []
    let t = 3
    for (let j = 0; j < count; j++) {
      const duration = 1 + Math.floor(random() * 20)
      row.push({ start: t, duration, style: Math.floor(random() * styles.length) })
      t += duration + (random() < 0.2 ? Math.floor(random() * 5) : 0)
    }
    return row
  }

  it('dense: stacked bands equal the brute-force dwell shares, exactly across cumulative blocks', () => {
    const row = denseRow(10000, 11)
    const end = row[row.length - 1].start + row[row.length - 1].duration
    const H = 20
    const scene = spanScene([row], [{ kind: MARK.FIELD, o: [0, 0, 50, H], p: [0, 0, 0, 0], x: [0, end] }])
    const r = raster(50, H)
    paint(scene, place(scene, 50, H), font, r)
    for (let x = 0; x < 50; x++) {
      const tA = x / 50 * end, tB = (x + 1) / 50 * end
      const shares = bruteShares(row, styles, 3, tA, tB)
      let stacked = 0
      const expected: number[][] = Array.from({ length: H }, () => [0, 0, 0, 0])
      shares.forEach((share, k) => {
        if (!(share > 0)) return
        for (let y = 0; y < H; y++) {
          const c = Math.max(Math.min(y + 1, (stacked + share) * H) - Math.max(y, stacked * H), 0)
          expected[y][k] += c
          expected[y][3] += c
        }
        stacked += share
      })
      for (let k = 0; k < 3; k++) {
        let band = 0
        for (let y = 0; y < H; y++) {
          const got = pixel(r, x, y)[k]
          band += got
          expect(Math.abs(got - expected[y][k])).toBeLessThan(1e-6)
        }
        expect(Math.abs(band / H - shares[k])).toBeLessThan(1 / 255)
      }
    }
  })

  it('the cumulative dwell sums equal one-by-one sums in float64', () => {
    const row = denseRow(5000, 5)
    const blocks = spanBlocks([row], styles, 3)
    const scene = makeScene({ palette, blocks, fields: [spanWords(0, styles.length, 3, 0, 1)], marks: [] })
    const reader = new SpanRow(openSpans(scene, 0), 0)
    const sums = new Float64Array(3)
    const random = seeded(3)
    const end = row[row.length - 1].start + row[row.length - 1].duration
    for (let k = 0; k < 200; k++) {
      const a = random() * end, b = a + random() * (end - a)
      const jB = reader.lastAtOrBefore(b)
      if (jB < 0) continue
      const jA = Math.max(reader.lastAtOrBefore(a), 0)
      reader.dwell(jA, jB, a, b, sums)
      const brute = bruteShares(row, styles, 3, a, b)
      for (let s = 0; s < 3; s++) expect(Math.abs(sums[s] / SPAN_WEIGHT_STEPS / (b - a) - brute[s])).toBeLessThan(1e-9)
    }
  })

  it('the scaled-axis and the unscaled paths paint the same pixels', () => {
    const row = denseRow(2000, 9)
    const end = row[row.length - 1].start + row[row.length - 1].duration
    const from = 1234, to = end - 777
    const scaled = spanScene([row], [{ kind: MARK.FIELD, box: 1, u: [0, 0, 0, 1], p: [0, 0, 0, 0], x: [from, to] }], {
      boxes: [[1, 0, NONE8]], scales: [0, 1, from, to - from],
    })
    const plain = spanScene([row], [{ kind: MARK.FIELD, box: 1, u: [0, 0, 1, 1], p: [0, 0, 0, 0], x: [from, to] }])
    const boxes = { 1: [3.37, 2.5, 51.2, 12] }
    const a = raster(60, 16), b = raster(60, 16)
    paint(scaled, place(scaled, 60, 16, boxes), font, a)
    paint(plain, place(plain, 60, 16, boxes), font, b)
    let ink = 0
    for (let i = 0; i < a.data.length; i++) {
      expect(Math.abs(a.data[i] - b.data[i])).toBeLessThan(1e-6)
      ink += a.data[i]
    }
    expect(ink).toBeGreaterThan(100)
  })
})

describe('painter: images', () => {
  it('a 2 by 2 image stretched over 8 px interpolates; a null image paints nothing', () => {
    const scene = makeScene({ images: [2, 2], marks: [{ kind: MARK.IMAGE, o: [0, 0, 8, 8], p: [0, 0, 0, 0] }] })
    const placement = place(scene, 8, 8)
    const none = raster(8, 8)
    paint(scene, placement, font, none)
    expect(none.data.every((v) => v === 0)).toBe(true)
    placement.images[0] = { width: 2, height: 2, data: new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]) }
    const r = raster(8, 8)
    paint(scene, placement, font, r)
    let previous = -1
    for (let x = 0; x < 8; x++) {
      const [red, , , a] = pixel(r, x, 3)
      expect(a).toBeCloseTo(1, 6)
      expect(red).toBeGreaterThanOrEqual(previous)
      previous = red
    }
    expect(pixel(r, 0, 3)[0]).toBeLessThan(0.05)
    expect(pixel(r, 7, 3)[0]).toBeGreaterThan(0.95)
    expect(pixel(r, 3, 3)[0]).toBeGreaterThan(0.2)
    expect(pixel(r, 3, 3)[0]).toBeLessThan(0.5)
  })
})

describe('painter: quantisation and PNG', () => {
  it('toRgba8 gives the specified values', () => {
    const r: Raster = { width: 4, height: 1, data: new Float32Array([0.25, 0.5, 0, 0.5, 0, 0, 0, 0, 2, 0.1, -1, 1.5, 0.2, 0.2, 0.2, 0.2]) }
    expect(Array.from(toRgba8(r))).toEqual([128, 255, 0, 128, 0, 0, 0, 0, 255, 17, 0, 255, 255, 255, 255, 51])
  })

  it('painting the same scene twice gives identical bytes', () => {
    const scene = makeScene({
      palette: [0.3, 0.6, 0.1, 0.7, 0.9, 0.2, 0.4, 0.5],
      marks: [
        { kind: MARK.RECT, o: [1.3, 2.2, 14.6, 9.9], p: [2, 0, 0, 0] },
        { kind: MARK.DISC, o: [9.1, 7.4, 0, 0], p: [4.4, 0, 0, 0], color: 1 },
        { kind: MARK.LINE, o: [0.5, 15.2, 19.7, 1.1], p: [1.2, 2, 1, 0] },
        { kind: MARK.GLYPH, o: [3.1, 18.2, 0, 0], p: [1, 7.5, 0, 0], color: 1 },
      ],
    })
    const placement = place(scene, 20, 20)
    const a = raster(20, 20), b = raster(20, 20)
    paint(scene, placement, font, a)
    paint(scene, placement, font, b)
    expect(toRgba8(a)).toEqual(toRgba8(b))
  })

  it('encodePng writes a valid file that inflates back to the pixels', async () => {
    const width = 13, height = 7
    const random = seeded(1)
    const rgba = new Uint8Array(width * height * 4)
    for (let i = 0; i < rgba.length; i++) rgba[i] = Math.floor(random() * 256)
    const png = await encodePng(rgba, width, height)
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    const chunks: { type: string, data: Uint8Array }[] = []
    let at = 8
    while (at < png.length) {
      const length = view.getUint32(at)
      const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
      const data = png.subarray(at + 8, at + 8 + length)
      expect(view.getUint32(at + 8 + length)).toBe(bitwiseCrc(png.subarray(at + 4, at + 8 + length)))
      chunks.push({ type, data })
      at += 12 + length
    }
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'sRGB', 'IDAT', 'IEND'])
    const ihdr = new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset, 13)
    expect([ihdr.getUint32(0), ihdr.getUint32(4), ihdr.getUint8(8), ihdr.getUint8(9), ihdr.getUint8(10), ihdr.getUint8(11), ihdr.getUint8(12)]).toEqual([width, height, 8, 6, 0, 0, 0])
    expect(Array.from(chunks[1].data)).toEqual([0])
    const raw = inflateSync(chunks[2].data)
    expect(raw.length).toBe((width * 4 + 1) * height)
    for (let y = 0; y < height; y++) {
      expect(raw[y * (width * 4 + 1)]).toBe(0)
      expect(Array.from(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)))).toEqual(Array.from(rgba.subarray(y * width * 4, (y + 1) * width * 4)))
    }
  })
})

/** CRC-32 bit by bit, independent of the module's table. */
function bitwiseCrc(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of bytes) {
    c ^= byte
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

describe('painter: timing (printed, not asserted)', () => {
  it('paints a 1200 by 800 raster with a few thousand marks and a one-million-segment span row', () => {
    const random = seeded(42)
    const marks: MarkSpec[] = []
    for (let k = 0; k < 3000; k++) {
      const x = random() * 1180, y = random() * 780
      const kind = k % 3 === 0 ? MARK.DISC : k % 3 === 1 ? MARK.RECT : MARK.GLYPH
      if (kind === MARK.DISC) marks.push({ kind, o: [x, y, 0, 0], p: [2 + random() * 6, 0, 0, 0], color: k % 2 })
      else if (kind === MARK.RECT) marks.push({ kind, o: [x, y, x + random() * 20, y + random() * 12], color: k % 2 })
      else marks.push({ kind, o: [x, y, 0, 0], p: [1, 11, 0, 0] })
    }
    const scene = makeScene({ palette: [0.2, 0.4, 0.8, 0.8, 0.9, 0.3, 0.1, 0.6], marks })
    const placement = place(scene, 1200, 800)
    const r = raster(1200, 800)
    let t = performance.now()
    paint(scene, placement, font, r)
    const marksMs = performance.now() - t

    const styles: Style[] = [[[0, 0, 1]], [[1, 0, 1]], [[2, 0, 1]], [[0, 0, 0.5], [1, 0.5, 1]]]
    const rnd = seeded(8)
    const row: Segment[] = []
    let start = 0
    for (let j = 0; j < 1_000_000; j++) {
      const duration = 1 + Math.floor(rnd() * 40)
      row.push({ start, duration, style: Math.floor(rnd() * styles.length) })
      start += duration
    }
    const spans = makeScene({
      palette: [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1],
      blocks: spanBlocks([row], styles, 3),
      fields: [spanWords(0, styles.length, 3, 0, 1)],
      marks: [{ kind: MARK.FIELD, o: [0, 100, 1200, 160], p: [0, 0, 0, 0], x: [0, start] }],
    })
    const r2 = raster(1200, 800)
    t = performance.now()
    paint(spans, place(spans, 1200, 800), font, r2)
    const spanMs = performance.now() - t
    process.stdout.write(`paint 1200x800: 3000 marks ${marksMs.toFixed(1)} ms; one-million-segment span row 1200x60 px ${spanMs.toFixed(1)} ms\n`)
    expect(marksMs).toBeGreaterThan(0)
  })
})
