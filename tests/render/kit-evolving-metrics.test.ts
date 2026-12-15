import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { migrateColorList, resolveScale, sampleRamp } from '$lib/color/scale'
import {
  evolvingMetricsSceneKit as kit, type EvolvingMetricsDecision, type EvolvingMetricsState,
} from '$lib/plots/evolving-metrics/core/sceneKit'
import { aggregates, cohortOf, countLines, heatOf, overlayLattice, OVERLAY_MAX_CELLS, OVERLAY_MIN, seriesOf } from '$lib/plots/evolving-metrics/core/scenePrepare'
import type { EvolvingMetricsInput } from '$lib/plots/evolving-metrics/core/view'
import { fixationWindowSpans, timeWindowSpans } from '$lib/plots/evolving-metrics/core/windowSpans'
import type { EvolvingMetricsParticipant, EvolvingMetricsResult, EvolvingMetricsSettings, EvolvingMetricsWindow } from '$lib/plots/evolving-metrics/types'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/placeholderContent'
import { eventLockedDomain, timelineDomain } from '$lib/plots/shared/timelineUtils'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { createSceneBuilder } from '$lib/render/build/builder'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import type { Refusal } from '$lib/render/chrome/placeholder'
import { drawn, refusalOf } from './refusal'
import type { PlotPlacement } from '$lib/render/placement'
import {
  BOX_STRIDE, FIELD_BANDS, FIELD_FLAGS, FIELD_GRID, FIELD_KIND, FIELD_SPANS, FIELD_STRIDE, GRID_COLS, GRID_ROWS, HEAD, MARK,
  MARK_F_STRIDE, MARK_I_STRIDE, P0, RAMP_FLAGS, RAMP_STEPPED, RAMP_STRIDE, ROLE, SEM_ROLE, SEMANTIC_STRIDE, SPANS_ROW_COUNT,
  SPANS_VALUES, headKind, type Scene,
} from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE } from '$lib/render/chrome/frame'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { NO_CURSOR } from '$lib/render/chrome/hover'
import { parseCssColor } from '$lib/render/chrome/tokens'
import { INACTIVE_COLOR } from '$lib/color/palettes'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set EVOLVING_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.EVOLVING_STILLS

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

function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`${what} is missing`)
  return value
}
const hitOf = required(kit.hit, 'the kit hit')
const overlayOf = required(kit.overlay, 'the kit overlay')

// ---------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------

const win = (startMs: number, endMs: number, value: number): EvolvingMetricsWindow => ({
  startMs, endMs, centerMs: (startMs + endMs) / 2, value, windowStartMs: startMs - 50, windowEndMs: endMs + 50,
})

/** The old kit test's three participants: Cy has only early data. */
function small(over: Partial<EvolvingMetricsResult> = {}): EvolvingMetricsResult {
  return {
    participants: [
      { id: 10, label: 'Ana', windows: [win(0, 500, 2), win(500, 1000, 4)] },
      { id: 20, label: 'Ben', windows: [win(0, 500, 6), win(500, 1000, 8)] },
      { id: 30, label: 'Cy', windows: [win(0, 250, 1)] },
    ],
    timeline: timelineDomain(0, 1000),
    xAxisLabel: 'Elapsed time / ms',
    yAxisLabel: 'Average fixation duration / ms',
    maxTime: 1000,
    valueMin: 1,
    valueMax: 8,
    ...over,
  }
}

/**
 * Participants with long names over 60 s. Even rows: a time-windowed metric (1000 ms window,
 * 100 ms step, dropped windows where the metric saw nothing). Odd rows: a fixation-windowed one
 * on random fixations. Built through the transformer's own span rules.
 */
function dense(seed: number, rows = 28): EvolvingMetricsResult {
  const r = rng(seed)
  const participants: EvolvingMetricsParticipant[] = []
  const span = 60000
  let lo = Infinity
  let hi = -Infinity
  for (let p = 0; p < rows; p++) {
    const end = span * (0.7 + 0.3 * r())
    let windows: EvolvingMetricsWindow[]
    const level = 180 + 120 * r()
    if (p % 2 === 0) {
      const step = 100
      const count = Math.floor((end - 1000) / step) + 1
      const timeline = new Float64Array(count)
      const values = new Float64Array(count)
      let drift = level
      for (let i = 0; i < count; i++) {
        timeline[i] = i * step
        drift += (r() - 0.5) * 30
        values[i] = r() < 0.04 ? NaN : Math.max(drift, 20)
      }
      windows = timeWindowSpans(timeline, values, 1000)
    } else {
      const fixations = Math.floor(end / 280)
      const ts = new Float64Array(fixations)
      const te = new Float64Array(fixations)
      let t = r() * 200
      for (let i = 0; i < fixations; i++) {
        ts[i] = t
        te[i] = t + 120 + r() * 300
        t = te[i] + 20 + r() * 60
      }
      const size = 8
      const step = 2
      const count = Math.floor((fixations - size) / step) + 1
      const timeline = new Float64Array(count)
      const values = new Float64Array(count)
      for (let i = 0; i < count; i++) {
        timeline[i] = i * step
        values[i] = level + 80 * Math.sin(i / 9 + p) + 30 * r()
      }
      windows = fixationWindowSpans(timeline, values, ts, te, size, step, Math.floor(size / 2))
    }
    for (const w of windows) {
      lo = Math.min(lo, w.value)
      hi = Math.max(hi, w.value)
    }
    const name = p % 5 === 0 ? `Participant ${p + 1} of the second recording session` : `Participant ${p + 1}`
    participants.push({ id: 100 + p, label: name, windows })
  }
  return {
    participants,
    timeline: timelineDomain(0, span),
    xAxisLabel: 'Elapsed time / ms (1000 ms window; 100 ms step)',
    yAxisLabel: 'Average fixation duration / ms',
    maxTime: span,
    valueMin: lo,
    valueMax: hi,
  }
}

/** Over every occurrence of an event, time from it: a negative start and joins on the axis. */
function locked(): EvolvingMetricsResult {
  const base = dense(5, 6)
  const shift = (w: EvolvingMetricsWindow): EvolvingMetricsWindow => ({
    startMs: w.startMs - 2000, endMs: w.endMs - 2000, centerMs: w.centerMs - 2000, value: w.value,
    windowStartMs: w.windowStartMs - 2000, windowEndMs: w.windowEndMs - 2000,
  })
  const participants = base.participants.map(p => ({ ...p, windows: p.windows.map(shift) }))
  return { ...base, participants, timeline: eventLockedDomain(-2000, 58000), joins: Float64Array.of(-3000, 10000, 25000, 40000, 70000) }
}

const input = (data: EvolvingMetricsResult, settings: Partial<EvolvingMetricsSettings> = {}): EvolvingMetricsInput => ({
  data,
  settings: { presentation: 'heatmap', stimulusId: 0, metricInstanceIds: [], ...settings },
})

const SMALL_HEAT = input(small())
const SMALL_OVER = input(small(), { presentation: 'overlay' })
const DENSE_HEAT = input(dense(11))
const DENSE_OVER = input(dense(11), { presentation: 'overlay' })

const NO_STATE: EvolvingMetricsState = { hover: null, highlights: [], cursor: NO_CURSOR, playback: PARKED_PLAYBACK }

/** The state with a hovered instant on row `p` and the plot cursor at `times` and `participants`. */
function hovered(t: number, p: number, times: number[], participants: number[]): EvolvingMetricsState {
  return { ...NO_STATE, hover: { kind: 'instant', t, participantIdx: p, window: -1 }, cursor: { times, participants } }
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function sceneOf(i: EvolvingMetricsInput, d: EvolvingMetricsDecision | Refusal): Scene {
  const b = createSceneBuilder(text)
  kit.emit(i, d, b)
  return b.finish()
}

function decideAny(i: EvolvingMetricsInput, w: number, h: number): EvolvingMetricsDecision | Refusal {
  return kit.decide(i, { width: w, height: h, text })
}

function decideAt(i: EvolvingMetricsInput, w: number, h: number): EvolvingMetricsDecision {
  return drawn(decideAny(i, w, h))
}

function marksOf(scene: Scene, kind: number): number[] {
  const out: number[] = []
  for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === kind) out.push(m)
  return out
}

function boxOf(p: PlotPlacement, b: number) {
  const o = b * BOX_STRIDE
  return { x: p.boxes[o], y: p.boxes[o + 1], w: p.boxes[o + 2], h: p.boxes[o + 3] }
}

function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let at = 8
  let width = 0
  let height = 0
  const idat: Uint8Array[] = []
  while (at < png.length) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
    }
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) rgba.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4)
  return { width, height, rgba }
}

type Img = ReturnType<typeof decodePng>

function pixel(img: Img, x: number, y: number): number[] {
  const at = (Math.floor(y) * img.width + Math.floor(x)) * 4
  return Array.from(img.rgba.subarray(at, at + 4))
}

function cssBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  return Array.from(out, v => Math.round(v * 255))
}

async function still(name: string, i: EvolvingMetricsInput, width: number, height: number, scale = 2, state: EvolvingMetricsState = NO_STATE) {
  const s = plotStill(kit, i, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  if (s.overlay) expect(validateScene(s.overlay)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene }
}

// ---------------------------------------------------------------------------------------------

describe('evolving metrics kit: the rules', () => {
  it('keeps every kit rule in the heatmap, small and dense', { timeout: 120000 }, () => {
    expect(checkKit(kit, SMALL_HEAT, text)).toEqual([])
    expect(checkKit(kit, DENSE_HEAT, text)).toEqual([])
  })

  it('keeps every kit rule in the overlay, small and dense', { timeout: 120000 }, () => {
    expect(checkKit(kit, SMALL_OVER, text)).toEqual([])
    expect(checkKit(kit, DENSE_OVER, text)).toEqual([])
  })

  it('keeps every kit rule with a stepped scale, an event range with joins, a reason and nobody', { timeout: 120000 }, () => {
    const stepped = { ...migrateColorList(['#ffffcc', '#fd8d3c', '#800026']), steps: 5 }
    expect(checkKit(kit, input(dense(3, 8), { colorScale: stepped }), text)).toEqual([])
    expect(checkKit(kit, input(locked()), text)).toEqual([])
    expect(checkKit(kit, input(locked(), { presentation: 'overlay' }), text)).toEqual([])
    expect(checkKit(kit, input({ ...small({ participants: [] }), refusal: METRIC_MISSING_MESSAGE }), text)).toEqual([])
    expect(checkKit(kit, input(small({ participants: [] })), text)).toEqual([])
  })
})

describe('evolving metrics kit: nothing dropped', () => {
  function fieldsOf(scene: Scene, kind: number): number[] {
    const out: number[] = []
    for (let f = 0; f * FIELD_STRIDE < scene.fields.length; f++) if (scene.fields[f * FIELD_STRIDE + FIELD_KIND] === kind) out.push(f)
    return out
  }

  it('gives every window its value at its span, and every row a span row', () => {
    for (const i of [SMALL_HEAT, DENSE_HEAT]) {
      const scene = sceneOf(i, decideAt(i, 720, 480))
      const s = seriesOf(i)
      const heat = heatOf(i)
      const kept: number[] = []
      for (let k = 0; k < s.value.length; k++) if (s.end[k] > s.start[k]) kept.push(Number.isFinite(s.value[k]) ? Math.fround(s.value[k]) : NaN)
      // No window is long enough to be split: one stored segment per window, its value exact.
      expect(Array.from(heat.field.values)).toEqual(kept)
      const spans = fieldsOf(scene, FIELD_SPANS)
      expect(spans).toHaveLength(1)
      expect(scene.fields[spans[0] * FIELD_STRIDE + FIELD_FLAGS] & SPANS_VALUES).toBe(SPANS_VALUES)
      expect(scene.fields[spans[0] * FIELD_STRIDE + SPANS_ROW_COUNT]).toBe(s.n)
      // The rows and the colour bar.
      expect(marksOf(scene, MARK.FIELD)).toHaveLength(s.n + 1)
    }
  })

  it('colours through the scale itself: stepped bands exact, a continuous scale unbinned', () => {
    const stepped = input(dense(3, 8), { colorScale: { ...migrateColorList(['#ffffcc', '#fd8d3c', '#800026']), steps: 5 } })
    const ramp = resolveScale(stepped.settings.colorScale, 'ylorrd')
    expect(ramp.stepped).toBe(true)
    const heat = heatOf(stepped)
    expect(heat.stops.length / 4).toBe(ramp.colors.length)
    const scene = sceneOf(stepped, decideAt(stepped, 720, 480))
    let flagged = 0
    for (let r = 0; r * RAMP_STRIDE < scene.ramps.length; r++) if (scene.ramps[r * RAMP_STRIDE + RAMP_FLAGS] & RAMP_STEPPED) flagged++
    // The rows' ramp and the colour bar's, both with exact class edges.
    expect(flagged).toBe(2)
    expect(heatOf(DENSE_HEAT).stops.length / 4).toBe(256)
  })

  it('shows the time-weighted mean of many windows in one pixel, never stacked down the row', async () => {
    // 20 000 windows of 0.1 ms alternating 0 and 1 over a 360 px plot: about 60 windows per pixel,
    // whose mean is 0.5 to within a window's share.
    const windows = Array.from({ length: 20000 }, (_, k) => win(k / 10, (k + 1) / 10, k % 2))
    const many = input(small({ participants: [{ id: 1, label: 'A', windows }, { id: 2, label: 'B', windows: [win(0, 2000, 0.5)] }], timeline: timelineDomain(0, 2000), valueMin: 0, valueMax: 1 }))
    const { img, placement } = await still('heatmap-mean', many, 360, 260, 1)
    const data = boxOf(placement, BOX.DATA)
    const half = cssBytes(sampleRamp(resolveScale(undefined, 'ylorrd'), 0.5))
    for (const u of [0.2, 0.5, 0.8]) {
      const column: number[][] = []
      for (let v = 0.1; v < 0.45; v += 0.05) column.push(pixel(img, data.x + data.w * u, data.y + data.h * v))
      // One colour down the whole row, the mean's.
      for (const px of column) expect(px).toEqual(column[0])
      for (let c = 0; c < 3; c++) expect(Math.abs(column[0][c] - half[c])).toBeLessThanOrEqual(5)
      // The second row holds 0.5 throughout: the same colour.
      const b = pixel(img, data.x + data.w * u, data.y + data.h * 0.75)
      for (let c = 0; c < 3; c++) expect(Math.abs(b[c] - half[c])).toBeLessThanOrEqual(3)
    }
  })

  it('counts each line once per cell it crosses, its riser included, a gap without one', () => {
    const cols = 10
    const rows = 40
    const lines = (participants: EvolvingMetricsParticipant[]) => {
      const s = seriesOf(input(small({ participants }), { presentation: 'overlay' }))
      const counts = new Int32Array(cols * rows)
      const max = countLines(s, cols, rows, counts)
      const cells: number[] = []
      for (let k = 0; k < counts.length; k++) if (counts[k] > 0) cells.push(k)
      const rowOf = (v: number) => Math.floor(rows - ((v - s.vLo) / (s.vHi - s.vLo)) * rows)
      return { max, cells, rowOf }
    }
    // A flat line: one cell per column, in its value's row.
    const flat = lines([{ id: 1, label: 'A', windows: [win(0, 1000, 4)] }])
    expect(flat.max).toBe(1)
    expect(flat.cells).toEqual(Array.from({ length: cols }, (_, x) => flat.rowOf(4) * cols + x))
    // Two equal lines count twice in every cell, never more.
    const twice = lines([{ id: 1, label: 'A', windows: [win(0, 1000, 4)] }, { id: 2, label: 'B', windows: [win(0, 1000, 4)] }])
    expect(twice.max).toBe(2)
    expect(twice.cells).toEqual(flat.cells)
    // A step: runs over columns 0 to 5 and 5 to 9, and the riser at column 5 between their rows, each cell once.
    const step = lines([{ id: 1, label: 'A', windows: [win(0, 500, 2), win(500, 1000, 8)] }])
    const rise = Math.abs(step.rowOf(2) - step.rowOf(8))
    expect(rise).toBeGreaterThan(1)
    expect(step.max).toBe(1)
    expect(step.cells).toHaveLength(6 + 5 + rise + 1 - 2)
    // Windows more than 0.5 ms apart: no riser, so column 5 holds the second run's cell alone.
    const gap = lines([{ id: 1, label: 'A', windows: [win(0, 450, 2), win(550, 1000, 8)] }])
    expect(gap.cells.filter(k => k % cols === 5)).toHaveLength(1)
  })

  it('builds the overlay on a lattice of about one cell per pixel of the data area, at any size', () => {
    const latticeSizes = new Set<string>()
    for (const [w, h] of [[360, 260], [720, 480], [1200, 760]]) {
      const d = decideAt(DENSE_OVER, w, h)
      const lattice = required(d.lattice, 'the overlay lattice')
      const o = cohortOf(DENSE_OVER, lattice)
      const scene = sceneOf(DENSE_OVER, d)
      const placement = plotStill(kit, DENSE_OVER, text, w, h, 1).placement
      const data = boxOf(placement, BOX.DATA)
      // At least one cell per pixel, under 1.2: a line is one pixel wide, never thinned or pooled.
      expect(lattice.cols / data.w).toBeGreaterThanOrEqual(1)
      expect(lattice.cols / data.w).toBeLessThan(1.2)
      expect(lattice.rows / data.h).toBeGreaterThanOrEqual(1)
      expect(lattice.rows / data.h).toBeLessThan(1.2)
      expect(d.emitKey).toContain(`${lattice.cols}x${lattice.rows}`)
      latticeSizes.add(`${lattice.cols}x${lattice.rows}`)
      const g = fieldsOf(scene, FIELD_GRID)
      expect(g).toHaveLength(1)
      expect([scene.fields[g[0] * FIELD_STRIDE + GRID_COLS], scene.fields[g[0] * FIELD_STRIDE + GRID_ROWS]]).toEqual([lattice.cols, lattice.rows])
      expect(scene.blocks).toContain(o.density)
      // The same lattice again is the same arrays: nothing rebuilt or uploaded twice.
      expect(cohortOf(DENSE_OVER, lattice)).toBe(o)
      expect(fieldsOf(scene, FIELD_BANDS)).toHaveLength(1)
      // One mean segment per two neighbouring samples that both have a mean.
      let pairs = 0
      for (let k = 0; k + 1 < o.cols; k++) if (!Number.isNaN(o.mean[k]) && !Number.isNaN(o.mean[k + 1])) pairs++
      expect(marksOf(scene, MARK.LINE).filter(m => scene.markF[m * MARK_F_STRIDE + P0] === 1.5)).toHaveLength(pairs)
    }
    expect(latticeSizes.size).toBe(3)
  })

  it('steps the lattice, keeps it within its bounds, and holds it across small size changes', () => {
    expect(overlayLattice(0, 0)).toEqual({ cols: OVERLAY_MIN, rows: OVERLAY_MIN })
    const huge = overlayLattice(20000, 20000)
    expect(huge.cols * huge.rows).toBeLessThanOrEqual(OVERLAY_MAX_CELLS)
    // A few pixels more or less keep the lattice (no rebuild on every step of a zoom).
    expect(overlayLattice(600, 400)).toEqual(overlayLattice(608, 408))
    for (let px = 64; px < 3000; px += 7) {
      const { cols } = overlayLattice(px, 100)
      expect(cols).toBeGreaterThanOrEqual(px)
      expect(cols / px).toBeLessThan(1.2)
    }
  })

  it('computes the mean and interquartile range of the lines present, and bands every run of them', () => {
    const r = aggregates(seriesOf(SMALL_OVER), 600)
    // Early on all three contribute; later only Ana (4) and Ben (8).
    expect(r.mean[0]).toBeCloseTo((2 + 6 + 1) / 3)
    expect(r.mean[599]).toBeCloseTo(6)
    expect(r.p25[599]).toBeCloseTo(5)
    expect(r.p75[599]).toBeCloseTo(7)
    // A lone line has a mean and no band.
    const lone = aggregates(seriesOf(input(small({ participants: [{ id: 1, label: 'A', windows: [win(0, 1000, 3)] }] }), { presentation: 'overlay' })), 10)
    expect(lone.mean[5]).toBeCloseTo(3)
    expect(Number.isNaN(lone.p25[5])).toBe(true)
    // Every sample with both quartiles is a point of the band at its exact quartiles; nothing else has height.
    for (const i of [SMALL_OVER, DENSE_OVER]) {
      const sr = seriesOf(i)
      const o = cohortOf(i, overlayLattice(900, 500))
      const n = o.bandXs.length
      const unit = (v: number) => (sr.vHi - v) / (sr.vHi - sr.vLo)
      let tall = 0
      for (let j = 0; j < n; j++) {
        const top = o.bandYs[j]
        const bottom = o.bandYs[n + j]
        expect(Number.isNaN(top) || Number.isNaN(bottom)).toBe(false)
        if (top === bottom) continue
        tall++
        const k = Math.round(o.bandXs[j] * o.cols - 0.5)
        expect(top).toBeCloseTo(unit(o.p75[k]), 6)
        expect(bottom).toBeCloseTo(unit(o.p25[k]), 6)
      }
      let valid = 0
      for (let k = 0; k < o.cols; k++) if (!Number.isNaN(o.p25[k]) && o.p25[k] !== o.p75[k]) valid++
      expect(tall).toBe(valid)
    }
  })
})

describe('evolving metrics kit: hits', () => {
  function newHit(i: EvolvingMetricsInput, w: number, h: number, t: number, at: (box: ReturnType<typeof boxOf>) => number) {
    const s = plotStill(kit, i, text, w, h, 1)
    const data = boxOf(s.placement, BOX.DATA)
    const sr = seriesOf(i)
    const x = data.x + ((t - sr.tMin) / sr.duration) * data.w
    const d = decideAt(i, Math.floor(w / 8) * 8, Math.floor(h / 8) * 8)
    const hit = hitOf(i, d, { scene: s.scene, placement: s.placement, text, x, y: at(data) })
    return hit !== null && hit.target.kind === 'instant' ? { ...hit, target: hit.target } : null
  }

  it('answers a heatmap row with its window, and publishes the instant and the participant', () => {
    const now = newHit(SMALL_HEAT, 900, 700, 700, b => b.y + (b.h / 3) * 1.5)
    expect(now?.target.participantIdx).toBe(1)
    expect(now?.target.t).toBeCloseTo(700, 3)
    expect(now?.rows).toEqual([
      { key: 'Participant', value: 'Ben' },
      { key: 'Bin', value: '450 to 1050 ms' },
      { key: 'Average fixation duration / ms', value: '8.00' },
    ])
    expect(now?.cursor?.participants).toEqual([20])
    expect(now?.cursor?.times?.[0]).toBeCloseTo(700, 3)
    expect(now?.toggle).toBeUndefined()
    // A row without a window at that instant still names the time.
    const gap = newHit(SMALL_HEAT, 900, 700, 700, b => b.y + (b.h / 3) * 2.5)
    expect(gap?.rows[1]).toEqual({ key: 'Time', value: '700 ms' })
    expect(gap?.rows[2].value).toBe('No data')
    expect(gap?.cursor?.participants).toEqual([30])
    // Every row of a dense heatmap answers itself, at every instant.
    const s = seriesOf(DENSE_HEAT)
    for (let p = 0; p < s.n; p += 3) {
      for (const t of [s.tMin + 1, s.tMin + s.duration * 0.31, s.tMin + s.duration * 0.97]) {
        const hit = newHit(DENSE_HEAT, 900, 700, t, b => b.y + ((p + 0.5) / s.n) * b.h)
        expect(hit?.target.participantIdx).toBe(p)
        expect(hit?.rows[0]).toEqual({ key: 'Participant', value: s.labels[p] })
        expect(hit?.cursor?.participants).toEqual([s.ids[p]])
      }
    }
  })

  it('answers the overlay with the nearest line, tracking time where there is none', () => {
    const s = seriesOf(SMALL_OVER)
    const at = (v: number) => (b: ReturnType<typeof boxOf>) => b.y + ((s.vHi - v) / (s.vHi - s.vLo)) * b.h
    expect(newHit(SMALL_OVER, 900, 700, 700, at(4.2))?.target.participantIdx).toBe(0)
    const ben = newHit(SMALL_OVER, 900, 700, 700, at(7.5))
    expect(ben?.target.participantIdx).toBe(1)
    expect(ben?.cursor?.participants).toEqual([20])
    // No line with a window: the time only, no tooltip.
    const lone = input(small({ participants: [{ id: 1, label: 'A', windows: [win(0, 100, 1)] }] }), { presentation: 'overlay' })
    const track = newHit(lone, 600, 400, 700, b => b.y + 10)
    expect(track?.target.participantIdx).toBeNull()
    expect(track?.rows).toEqual([])
    expect(track?.cursor?.times?.[0]).toBeCloseTo(700, 3)
    expect(track?.cursor?.participants).toBeUndefined()
  })

  it('answers nothing outside the data, without participants, and under the placeholder', () => {
    expect(newHit(SMALL_HEAT, 600, 400, 500, b => b.y - 4)).toBeNull()
    const nobody = input(small({ participants: [] }))
    const s = plotStill(kit, nobody, text, 600, 400, 1)
    expect(hitOf(nobody, decideAny(nobody, 600, 400), { scene: s.scene, placement: s.placement, text, x: 300, y: 200 })).toBeNull()
    const crowded = input(small({ participants: Array.from({ length: 400 }, (_, p) => ({ id: p, label: `${p}`, windows: [win(0, 1000, 1)] })) }))
    const d = decideAt(crowded, 600, 400)
    expect(d.fades[FADE.PLACEHOLDER]).toBe(1)
    const c = plotStill(kit, crowded, text, 600, 400, 1)
    expect(hitOf(crowded, d, { scene: c.scene, placement: c.placement, text, x: 300, y: 150 })).toBeNull()
    // The overlay never guards.
    expect(decideAt(input(crowded.data, { presentation: 'overlay' }), 600, 400).fades[FADE.PLACEHOLDER]).toBe(0)
  })
})

describe('evolving metrics kit: modes, overlay and semantics', () => {
  it('shows a reason alone, and nothing without participants', () => {
    const refused = input({ ...small({ participants: [] }), refusal: METRIC_MISSING_MESSAGE })
    const d = decideAny(refused, 400, 304)
    expect(refusalOf(d)).toBe(METRIC_MISSING_MESSAGE)
    expect(marksOf(sceneOf(refused, d), MARK.GLYPH).length).toBeGreaterThan(20)
    const left = input(small({ participants: [], leftOut: { reason: 'nobody saw the event', count: 3 } }))
    expect(refusalOf(decideAny(left, 400, 304))).toMatchObject({ message: expect.stringContaining('nobody saw the event') })
    const nobody = input(small({ participants: [] }))
    const e = decideAny(nobody, 400, 304)
    expect(refusalOf(e)).toBeNull()
    expect(sceneOf(nobody, e).markCount).toBe(0)
  })

  it('names the heatmap rows, falls back to indices where they get too thin, and gives the overlay a value axis', () => {
    const heat = decideAt(SMALL_HEAT, 600, 400)
    expect(heat.names?.names).toBe(true)
    expect(heat.y).toBeNull()
    expect(heat.frame.colorbar).not.toBeNull()
    const many = input(small({ participants: Array.from({ length: 120 }, (_, p) => ({ id: p, label: `Participant ${p}`, windows: [win(0, 1000, p % 8)] })) }))
    expect(decideAt(many, 600, 600).names?.names).toBe(false)
    const over = decideAt(input(many.data, { presentation: 'overlay' }), 600, 600)
    expect(over.names).toBeNull()
    expect(over.y).not.toBeNull()
    expect(over.frame.colorbar).toBeNull()
  })

  it('writes the cursor and hover marks in the overlay, ignoring a stale hover row', () => {
    for (const i of [SMALL_HEAT, SMALL_OVER]) {
      const d = decideAt(i, 600, 400)
      const state = hovered(700, 1, [300, 5000], [10])
      const b = createSceneBuilder(text)
      overlayOf(i, d, state, b)
      const top = b.finish()
      expect(validateScene(top)).toEqual([])
      const lines = marksOf(top, MARK.LINE).length
      const rects = marksOf(top, MARK.RECT).length
      if (i === SMALL_HEAT) {
        // Ana's cursor row outlined; rows 0 and 1 share their cells at 700 and Cy has none: one
        // merged outline, and the hovered row's window and heavier cell outline. Two guides.
        expect(rects).toBe(4)
        expect(lines).toBe(2)
      } else {
        // Ben's window bands; two guides, Ana's dashed step line and Ben's solid one (two runs
        // and a riser each).
        expect(rects).toBe(2)
        expect(lines).toBe(2 + 3 + 3)
      }
      const stale = createSceneBuilder(text)
      overlayOf(i, d, hovered(700, 9, [], []), stale)
      expect(validateScene(stale.finish())).toEqual([])
    }
  })

  it('names the axes, ticks, rows and colour bar for machine readers', async () => {
    const heat = plotStill(kit, SMALL_HEAT, text, 720, 480, 1, NO_STATE)
    const roles = new Set<number>()
    for (let e = 0; e * SEMANTIC_STRIDE < heat.scene.semantic.length; e++) roles.add(heat.scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE])
    for (const role of [ROLE.AXIS_X, ROLE.AXIS_Y, ROLE.TICK, ROLE.TICK_LABEL, ROLE.LEGEND, ROLE.DATA, ROLE.AXIS_TITLE]) expect(roles.has(role)).toBe(true)
    const svg = new TextDecoder().decode(await render(encodeScene(heat.scene, heat.placement), { format: 'svg', width: 720, height: 480, scale: 1, font, background: WHITE }))
    expect(svg).toContain('aria-label="Ana"')
    expect(svg).toContain('aria-label="Elapsed time / ms"')
    expect(svg).toContain('aria-label="Average fixation duration / ms"')
    const over = plotStill(kit, SMALL_OVER, text, 720, 480, 1, NO_STATE)
    const overSvg = new TextDecoder().decode(await render(encodeScene(over.scene, over.placement), { format: 'svg', width: 720, height: 480, scale: 1, font, background: WHITE }))
    expect(overSvg).toContain('data-role="axis-y"')
    expect(overSvg).toContain('data-role="tick"')
  })
})

describe('evolving metrics kit: stills', () => {
  const SIZES: [number, number][] = [[360, 260], [720, 480], [1200, 760]]
  const HOVER = (t: number, p: number, ids: number[]) => hovered(t, p, [t * 0.5], ids)

  it('draws the heatmap cells in the colour of their value', async () => {
    for (const [w, h] of SIZES) {
      const { img, placement } = await still(`heatmap-small-${w}x${h}`, SMALL_HEAT, w, h, 2, HOVER(700, 1, [20]))
      const data = boxOf(placement, BOX.DATA)
      // Ana from 0 to 500 ms holds 2 of 1 to 8: the scale's colour at 1 / 7 in the middle of the cell.
      const expected = cssBytes(sampleRamp(resolveScale(undefined, 'ylorrd'), 1 / 7))
      const px = pixel(img, data.x + data.w * 0.25, data.y + data.h / 6)
      for (let k = 0; k < 3; k++) expect(Math.abs(px[k] - expected[k])).toBeLessThanOrEqual(3)
      // Cy has no data after 250 ms: the inactive colour.
      const gap = pixel(img, data.x + data.w * 0.6, data.y + data.h * (2.5 / 3))
      const inactive = cssBytes(INACTIVE_COLOR)
      for (let k = 0; k < 3; k++) expect(Math.abs(gap[k] - inactive[k])).toBeLessThanOrEqual(1)
    }
    for (const [w, h] of SIZES) await still(`heatmap-dense-${w}x${h}`, DENSE_HEAT, w, h, 2, HOVER(31000, 4, [100, 105]))
    await still('heatmap-locked-720x480', input(locked()), 720, 480, 2)
    const stepped = { ...migrateColorList(['#ffffcc', '#fd8d3c', '#800026']), steps: 5 }
    await still('heatmap-stepped-720x480', input(dense(3, 8), { colorScale: stepped }), 720, 480, 2)
  }, 120000)

  it('draws the overlay density, band and mean', async () => {
    for (const [w, h] of SIZES) {
      const { img, placement } = await still(`overlay-small-${w}x${h}`, SMALL_OVER, w, h, 2, HOVER(700, 1, [10]))
      const data = boxOf(placement, BOX.DATA)
      // The mean early on is (2 + 6 + 1) / 3 = 3: the summary red on the line.
      const s = seriesOf(SMALL_OVER)
      const y = data.y + ((s.vHi - 3) / (s.vHi - s.vLo)) * data.h
      let red = 0
      for (let dy = -3; dy <= 3; dy++) {
        const p = pixel(img, data.x + data.w * 0.1, y + dy)
        if (p[0] > 180 && p[1] < 120 && p[2] < 120) red++
      }
      expect(red).toBeGreaterThan(0)
    }
    for (const [w, h] of SIZES) await still(`overlay-dense-${w}x${h}`, DENSE_OVER, w, h, 2, HOVER(31000, 6, [100]))
    await still('overlay-locked-720x480', input(locked(), { presentation: 'overlay' }), 720, 480, 2)
  }, 120000)

  it('draws the placeholders', async () => {
    const crowded = input(small({ participants: Array.from({ length: 400 }, (_, p) => ({ id: p, label: `${p}`, windows: [win(0, 1000, p % 8)] })) }))
    const { img } = await still('placeholder-fit-360x260', crowded, 360, 260)
    const sheet = pixel(img, 40, 4)
    const tint = cssBytes('#fff5d6')
    for (let k = 0; k < 3; k++) expect(Math.abs(sheet[k] - tint[k])).toBeLessThanOrEqual(1)
    await still('placeholder-missing-720x480', input({ ...small({ participants: [] }), refusal: METRIC_MISSING_MESSAGE }), 720, 480)
  }, 60000)
})
