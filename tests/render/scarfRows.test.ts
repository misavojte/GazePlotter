import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { highlightRef } from '$lib/data/highlightRef'
import type { ScarfGazeSource } from '$lib/plots/scarf/types'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { PLACE_SLOPE_LIMIT, ticksPerUnitFor, type SpanRows } from '$lib/render/kit'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { packSpans } from '$lib/render/kit/spans'
import { plotStill } from '$lib/render/kit/still'
import { BOX_AXIS, BOX_NAMES, BOX_ROWS, parseColor, scarfRowsKit, type ScarfRowsInput } from '$lib/render/kits/scarfRows'
import type { PlotPlacement } from '$lib/render/placement'
import { BOX_STRIDE, SPAN_WEIGHT_STEPS, TIME_TICKS_PER_MS } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const AOI_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4']
const NO_AOI = 5
const SACCADE_STYLE = 6
const SACCADE = 1
const FIX = 0

interface Built {
  input: ScarfRowsInput
  /** Times of the marked places. */
  single: { row: number; start: number; end: number; aoi: number; index: number }
  double: { row: number; start: number; end: number; aois: [number, number] }
  gap: { row: number; start: number; end: number }
  max: number
}

/** 8 participants, about 40 segments each, 5 AOIs; row 7 shows its window in two pieces. */
function buildInput(seed: number, rows = 8, perRow = 40): Built {
  const r = rng(seed)
  const startMs: number[] = []
  const endMs: number[] = []
  const category: number[] = []
  const sliceStart: number[] = [0]
  const sliceStyles: number[] = []
  const ranges: [number, number][] = []
  let single = { row: 3, start: 0, end: 0, aoi: 2, index: 0 }
  let double = { row: 4, start: 0, end: 0, aois: [0, 3] as [number, number] }
  let gap = { row: 5, start: 0, end: 0 }
  for (let p = 0; p < rows; p++) {
    const first = startMs.length
    let t = r() * 50
    for (let k = 0; k < perRow; k++) {
      const fixation = k % 2 === 0
      let d = fixation ? 150 + r() * 250 : 30 + r() * 30
      let slices: number[] = []
      if (fixation) {
        const u = r()
        slices = u < 0.1 ? [NO_AOI] : u < 0.3 ? [Math.floor(r() * 5), Math.floor(r() * 5)].filter((v, i, a) => a.indexOf(v) === i) : [Math.floor(r() * 5)]
        if (k === 10 && p === single.row) {
          d = 3000
          slices = [single.aoi]
          single = { ...single, start: t, end: t + d, index: startMs.length }
        }
        if (k === 10 && p === double.row) {
          d = 3000
          slices = [...double.aois]
          double = { ...double, start: t, end: t + d }
        }
      }
      if (k === 10 && p === gap.row) {
        gap = { ...gap, start: t, end: t + 3000 }
        t += 3000
      }
      startMs.push(t)
      endMs.push(t + d)
      category.push(fixation ? FIX : SACCADE)
      sliceStyles.push(...slices)
      sliceStart.push(sliceStyles.length)
      t += d
    }
    ranges.push([first, startMs.length])
  }
  const max = Math.max(...endMs)
  const projOffsets = new Uint32Array(rows + 1)
  const pieces: number[] = []
  const projScale = new Float32Array(rows)
  for (let p = 0; p < rows; p++) {
    projOffsets[p] = pieces.length / 3
    if (p === 7) {
      const scale = 1 / (max - 2000)
      pieces.push(0, 4000, 0, 6000, max, 4000 * scale)
      projScale[p] = scale
    } else {
      pieces.push(0, max, 0)
      projScale[p] = 1 / max
    }
  }
  projOffsets[rows] = pieces.length / 3
  const participantIds = Array.from({ length: rows }, (_, p) => 100 + p)
  const gazeSource: ScarfGazeSource = {
    reader: {
      startMs: Float64Array.from(startMs),
      endMs: Float64Array.from(endMs),
      category: Uint32Array.from(category),
      range: (_stimulus, pid) => {
        const [startIndex, endIndex] = ranges[pid - 100]
        return { startIndex, endIndex }
      },
    },
    participantIds,
    stimulusId: 1,
    isOrdinal: false,
    projOffsets,
    projPieces: Float64Array.from(pieces),
    projScale,
    categoryStyleIdxMap: Int16Array.of(-1, SACCADE_STYLE),
    resolvedSlotBase: Int32Array.from(ranges.map(([a]) => a)),
    resolvedSliceStart: Uint32Array.from(sliceStart),
    resolvedSliceStyles: Int16Array.from(sliceStyles),
    resolvedOccStart: new Uint32Array(0),
    resolvedOccSlot: new Uint32Array(0),
  }
  const item = (kind: 'aoi' | 'category', id: number, name: string, color: string) => ({ identifier: highlightRef(kind, id), name, color })
  const input: ScarfRowsInput = {
    data: {
      participants: participantIds.map((id, p) => ({ id, label: `Participant ${p + 1}`, width: 1 })),
      timeline: { minValue: 0, maxValue: max },
      gazeSource,
      stylingAndLegend: {
        aoi: [...AOI_COLORS.map((c, i) => item('aoi', i, `AOI ${i + 1}`, c)), item('aoi', -1, 'No AOI', 'rgb(160, 160, 160)')],
        category: [item('category', SACCADE, 'Saccade', 'rgba(40, 40, 40, 1)')],
        event: [],
        shown: [],
      },
    },
  }
  return { input, single, double, gap, max }
}

/** A PNG back to RGBA bytes: filter 0 on every row, as encodePng writes. */
function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let at = 8
  let width = 0
  let height = 0
  const idat: Uint8Array[] = []
  while (at < png.length) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    const body = png.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
    }
    if (type === 'IDAT') idat.push(body)
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1)
    if (raw[row] !== 0) throw new Error(`row ${y} has filter ${raw[row]}`)
    rgba.set(raw.subarray(row + 1, row + 1 + width * 4), y * width * 4)
  }
  return { width, height, rgba }
}

function pixel(img: { width: number; rgba: Uint8Array }, x: number, y: number): number[] {
  const at = (Math.floor(y) * img.width + Math.floor(x)) * 4
  return Array.from(img.rgba.subarray(at, at + 4))
}

function colorBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseColor(css, out, 0)
  return Array.from(out).map(v => Math.round(v * 255))
}

function expectColor(actual: number[], expected: number[], tolerance: number): void {
  for (let k = 0; k < 4; k++) expect(Math.abs(actual[k] - expected[k]), `channel ${k} of ${actual} against ${expected}`).toBeLessThanOrEqual(tolerance)
}

function box(placement: PlotPlacement, b: number): { x: number; y: number; w: number; h: number } {
  const o = b * BOX_STRIDE
  return { x: placement.boxes[o], y: placement.boxes[o + 1], w: placement.boxes[o + 2], h: placement.boxes[o + 3] }
}

/** Device position of a time on a one-piece row, at a fraction of the row's height from the row's top. */
function at(placement: PlotPlacement, built: Built, row: number, time: number, down: number): [number, number] {
  const rows = box(placement, BOX_ROWS)
  return [rows.x + (time / built.max) * rows.w, rows.y + ((row + down * 0.8) / 8) * rows.h]
}

function hasInk(img: { width: number; rgba: Uint8Array }, b: { x: number; y: number; w: number; h: number }): boolean {
  for (let y = Math.ceil(b.y); y < b.y + b.h - 1; y++) {
    for (let x = Math.ceil(b.x); x < b.x + b.w - 1; x++) {
      const p = pixel(img, x, y)
      if (p[0] < 200 || p[1] < 200 || p[2] < 200) return true
    }
  }
  return false
}

describe('scarf rows reference kit', () => {
  const built = buildInput(5)

  it('keeps every kit rule', () => {
    expect(checkKit(scarfRowsKit, built.input, text)).toEqual([])
  })

  it('emits a valid scene', () => {
    const still = plotStill(scarfRowsKit, built.input, text, 420, 300, 2)
    expect(validateScene(still.scene)).toEqual([])
  })

  it('paints rows, names and axis into a PNG', async () => {
    const still = plotStill(scarfRowsKit, built.input, text, 420, 300, 2)
    const png = await render(encodeScene(still.scene, still.placement), { format: 'png', width: 420, height: 300, scale: 2, font, background: WHITE })
    const img = decodePng(png)
    expect([img.width, img.height]).toEqual([840, 600])
    const p = still.placement

    const s = built.single
    expectColor(pixel(img, ...at(p, built, s.row, (s.start + s.end) / 2, 0.5)), colorBytes(AOI_COLORS[s.aoi]), 1)

    const d = built.double
    const mid = (d.start + d.end) / 2
    expectColor(pixel(img, ...at(p, built, d.row, mid, 0.25)), colorBytes(AOI_COLORS[d.aois[0]]), 1)
    expectColor(pixel(img, ...at(p, built, d.row, mid, 0.75)), colorBytes(AOI_COLORS[d.aois[1]]), 1)

    const g = built.gap
    expectColor(pixel(img, ...at(p, built, g.row, (g.start + g.end) / 2, 0.5)), [255, 255, 255, 255], 0)

    expect(hasInk(img, box(p, BOX_NAMES))).toBe(true)
    expect(hasInk(img, box(p, BOX_AXIS))).toBe(true)
  })

  it('writes an SVG with names, an axis group and ticks', async () => {
    const still = plotStill(scarfRowsKit, built.input, text, 420, 300, 2)
    const svg = new TextDecoder().decode(await render(encodeScene(still.scene, still.placement), { format: 'svg', width: 420, height: 300, scale: 2, font, background: WHITE }))
    for (let k = 1; k <= 8; k++) expect(svg).toContain(`aria-label="Participant ${k}"`)
    expect(svg).toContain('data-role="axis-x"')
    expect(svg).toMatch(/data-role="tick"[^>]*data-value="[0-9.]+"/)
  })

  it('moves the rows box edges monotonically and slowly from 300 to 500 wide', () => {
    let prevLeft = -Infinity
    let prevRight = -Infinity
    for (let w = 300; w <= 500; w++) {
      const { placement } = plotStill(scarfRowsKit, built.input, text, w, 300, 1)
      const rows = box(placement, BOX_ROWS)
      const left = rows.x
      const right = rows.x + rows.w
      if (w > 300) {
        expect(left).toBeGreaterThanOrEqual(prevLeft)
        expect(right).toBeGreaterThanOrEqual(prevRight)
        expect(left - prevLeft).toBeLessThan(PLACE_SLOPE_LIMIT)
        expect(right - prevRight).toBeLessThan(PLACE_SLOPE_LIMIT)
      }
      prevLeft = left
      prevRight = right
    }
  })

  it('hits the known fixation', () => {
    const still = plotStill(scarfRowsKit, built.input, text, 420, 300, 2)
    const s = built.single
    const [x, y] = at(still.placement, built, s.row, (s.start + s.end) / 2, 0.5)
    const hit = scarfRowsKit.hit?.(built.input, scarfRowsKit.decide(built.input, { width: 416, height: 296, text }), { scene: still.scene, placement: still.placement, text, x, y })
    expect(hit).toEqual({ row: s.row, participantId: 100 + s.row, segment: s.index })
  })

  it('draws a row of a million segments with exact dwell shares', async () => {
    const r = rng(99)
    const n = 1_000_000
    const startMs = new Float64Array(n)
    const endMs = new Float64Array(n)
    const category = new Uint32Array(n)
    const slices = new Int16Array(n)
    const sliceStart = new Uint32Array(n + 1)
    let t = 0
    for (let i = 0; i < n; i++) {
      const d = 1 + Math.floor(r() * 8)
      startMs[i] = t
      endMs[i] = t + d
      slices[i] = Math.floor(r() * 5)
      sliceStart[i + 1] = i + 1
      t += d
    }
    const base = buildInput(5, 1, 2).input
    const gazeSource: ScarfGazeSource = {
      ...base.data.gazeSource,
      reader: { startMs, endMs, category, range: () => ({ startIndex: 0, endIndex: n }) },
      participantIds: [100],
      projOffsets: Uint32Array.of(0, 1),
      projPieces: Float64Array.of(0, t, 0),
      projScale: Float32Array.of(1 / t),
      resolvedSlotBase: Int32Array.of(0),
      resolvedSliceStart: sliceStart,
      resolvedSliceStyles: slices,
    }
    const input: ScarfRowsInput = { data: { ...base.data, gazeSource, timeline: { minValue: 0, maxValue: t } } }

    // packSpans alone, as the kit feeds it.
    const rows: SpanRows = {
      rowStart: Uint32Array.of(0, n), start: startMs, end: endMs, style: Uint8Array.from(slices),
      styles: new Float32Array(0), styleCount: 0, slotCount: 0, base: 0, ticksPerUnit: ticksPerUnitFor(t, TIME_TICKS_PER_MS),
    }
    const styles = new Float32Array(5 * 2 + 5 * 4)
    for (let s = 0; s < 5; s++) {
      styles[s * 2] = s
      styles[s * 2 + 1] = 1
      styles.set([s, 0, 1, SPAN_WEIGHT_STEPS], 10 + s * 4)
    }
    let t0 = performance.now()
    packSpans({ ...rows, styles, styleCount: 5, slotCount: 5 })
    const packMs = performance.now() - t0

    t0 = performance.now()
    const still = plotStill(scarfRowsKit, input, text, 420, 300, 2)
    const stillMs = performance.now() - t0
    t0 = performance.now()
    const png = await render(encodeScene(still.scene, still.placement), { format: 'png', width: 420, height: 300, scale: 2, font, background: WHITE })
    const renderMs = performance.now() - t0
    console.log(`one million segments: packSpans ${packMs.toFixed(1)} ms, plotStill ${stillMs.toFixed(1)} ms, render PNG ${renderMs.toFixed(1)} ms`)

    const img = decodePng(png)
    const rowsBox = box(still.placement, BOX_ROWS)
    // A dense column: its time span in ms, the dwell per AOI inside it, and the colour mean down the bar.
    const px = Math.floor(rowsBox.x + rowsBox.w / 2)
    const ta = ((px - rowsBox.x) / rowsBox.w) * t
    const tb = ((px + 1 - rowsBox.x) / rowsBox.w) * t
    const dwell = new Float64Array(5)
    for (let i = 0; i < n; i++) {
      const o = Math.min(endMs[i], tb) - Math.max(startMs[i], ta)
      if (o > 0) dwell[slices[i]] += o
    }
    const expected = [0, 0, 0]
    for (let a = 0; a < 5; a++) {
      const c = colorBytes(AOI_COLORS[a])
      for (let k = 0; k < 3; k++) expected[k] += (c[k] / 255) * (dwell[a] / (tb - ta))
    }
    // Down the bar, edge pixels included: each pixel is the bar's colour over white by its coverage.
    const y0 = rowsBox.y
    const y1 = rowsBox.y + rowsBox.h * 0.8
    const mean = [0, 0, 0]
    let covered = 0
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
      const cov = Math.min(Math.max(Math.min(y1, y + 1) - Math.max(y0, y), 0), 1)
      const p = pixel(img, px, y)
      for (let k = 0; k < 3; k++) mean[k] += p[k] / 255 - (1 - cov)
      covered += cov
    }
    for (let k = 0; k < 3; k++) mean[k] /= covered
    for (let k = 0; k < 3; k++) expect(Math.abs(mean[k] - expected[k]) * 255).toBeLessThanOrEqual(2)
  }, 60_000)
})
