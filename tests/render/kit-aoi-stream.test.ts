import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { migrateColorList } from '$lib/color/scale'
import { highlightRef } from '$lib/data/highlightRef'
import {
  aoiStreamSceneKit as kit, type AoiStreamDecision, type AoiStreamState,
} from '$lib/plots/aoi-stream/core/sceneKit'
import { prepare } from '$lib/plots/aoi-stream/core/scenePrepare'
import type { AoiStreamInput } from '$lib/plots/aoi-stream/core/view'
import type { AoiStreamPlotResult, AoiStreamPlotSettings } from '$lib/plots/aoi-stream/types'
import { NO_CURSOR } from '$lib/render/chrome/hover'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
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
  BANDS_LINES, BANDS_PALETTE_BASE, BANDS_POINTS, BOX_STRIDE, FIELD_BANDS, FIELD_GRID, FIELD_KIND, FIELD_STRIDE, GRID_COLS, GRID_ROWS,
  HEAD, MARK, MARK_F_STRIDE, MARK_I_STRIDE, P0, P1, P2, ROLE, SEM_ID, SEM_ROLE, SEMANTIC_STRIDE, STYLE, headBox, headKind, stylePalette,
  type Scene,
} from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE } from '$lib/render/chrome/frame'
import { CHROME_COLOR_COUNT, chromeInks, INK, parseCssColor } from '$lib/render/chrome/tokens'
import { INACTIVE_COLOR } from '$lib/color/palettes'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set AOI_STREAM_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.AOI_STREAM_STILLS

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
const tintOf = required(kit.tint, 'the kit tint')

// ---------------------------------------------------------------------------------------------
// Inputs: a small study and a dense one
// ---------------------------------------------------------------------------------------------

const COLORS = ['#e5484d', '#f7851b', '#f5c518', '#a3d64a', '#30a46c', '#3cc0e0', '#3e63dd', '#8e4ec6', '#d6409f', '#8c2a3c', '#a8703f', '#8a8f2a']

function result(values: number[][], over: Partial<AoiStreamPlotResult> = {}, names?: string[], window = 100, step = 100): AoiStreamPlotResult {
  let maxValue = 0
  let maxTotal = 0
  const binCount = values[0]?.length ?? 0
  for (let b = 0; b < binCount; b++) {
    let total = 0
    for (const row of values) {
      total += row[b]
      if (row[b] > maxValue) maxValue = row[b]
    }
    if (total > maxTotal) maxTotal = total
  }
  const span = binCount > 0 ? (binCount - 1) * step + window : 100
  return {
    series: values.map((row, i) => ({
      id: i + 1,
      label: names?.[i] ?? `AOI ${i + 1}`,
      color: COLORS[i % COLORS.length],
      values: Float32Array.from(row),
    })),
    entries: [],
    listed: new Set(),
    timeline: timelineDomain(0, span),
    binCount,
    windowSize: window,
    stepSize: step,
    maxTime: span,
    participants: 3,
    maxTotal,
    maxValue,
    topPeak: Math.max(0, ...(values[0] ?? [])),
    yAxisLabel: 'Dwell time / ms',
    unit: 'ms',
    windowLabel: `${window} ms bins`,
    timeAxisTitle: `Elapsed time / ms (${window} ms bins)`,
    ...over,
  }
}

function input(data: AoiStreamPlotResult, settings: Partial<AoiStreamPlotSettings> = {}, over: Partial<AoiStreamInput> = {}): AoiStreamInput {
  return {
    data,
    settings: { belowMinColor: '#111111', aboveMaxColor: '#eeeeee', ...settings } as AoiStreamPlotSettings,
    colorValueRange: [0, 0],
    ...over,
  }
}

/** Smooth bumps per AOI, some bins empty, seeded. */
function bumps(n: number, bins: number, seed: number, peak: number): number[][] {
  const r = rng(seed)
  return Array.from({ length: n }, (_, s) => {
    const centre = r() * bins
    const width = bins * (0.08 + r() * 0.25)
    const height = peak * (0.3 + r() * 0.7)
    return Array.from({ length: bins }, (_, i) => {
      const v = height * Math.exp(-(((i - centre) / width) ** 2)) + (r() < 0.2 ? 0 : r() * peak * 0.08) - s * 0.2
      return v > peak * 0.02 ? Math.round(v * 10) / 10 : 0
    })
  })
}

const LONG = ['Product shelf, upper left', 'Price label', 'Brand logo on the packaging front', 'Nutrition table', 'Model face', 'Call to action button']
const denseNames = (n: number) => Array.from({ length: n }, (_, i) => `${LONG[i % LONG.length]} ${i + 1}`)

const SMALL_NAMES = ['Logo', 'Price label', 'Headline', 'Product photo']
const SMALL_DATA = result(bumps(4, 24, 3, 60), {}, SMALL_NAMES)
/** 24 AOIs with long names over 120 sliding windows, with joins of a covered time axis. */
const DENSE_DATA = result(bumps(24, 120, 11, 400), { joins: Float64Array.of(-5, 1500, 4210.5, 9000, 20000) }, denseNames(24), 500, 100)

const FORMS = ['stream', 'distribution', 'ridgeline', 'heatmap'] as const
type Form = (typeof FORMS)[number]
const small = (alignment: Form, over: Partial<AoiStreamPlotSettings> = {}) => input(SMALL_DATA, { alignment, ...over })
const dense = (alignment: Form, over: Partial<AoiStreamPlotSettings> = {}) => input(DENSE_DATA, { alignment, ...over })

const NO_STATE: AoiStreamState = { hover: null, highlights: [], cursor: NO_CURSOR, playback: PARKED_PLAYBACK }

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function decideAny(i: AoiStreamInput, width: number, height: number): AoiStreamDecision | Refusal {
  return kit.decide(i, { width, height, text })
}

function decideAt(i: AoiStreamInput, width: number, height: number): AoiStreamDecision {
  return drawn(decideAny(i, width, height))
}

function sceneOf(i: AoiStreamInput, d: AoiStreamDecision | Refusal): Scene {
  const b = createSceneBuilder(text)
  kit.emit(i, d, b)
  return b.finish()
}

function marksOf(scene: Scene, kind: number): number[] {
  const out: number[] = []
  for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === kind) out.push(m)
  return out
}

const colorOf = (scene: Scene, m: number) => stylePalette(scene.markI[m * MARK_I_STRIDE + STYLE])

function semantics(scene: Scene, role: number): number[] {
  const ids: number[] = []
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) {
    if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role) ids.push(scene.semantic[e * SEMANTIC_STRIDE + SEM_ID])
  }
  return ids
}

function boxOf(p: PlotPlacement, b: number): { x: number; y: number; w: number; h: number } {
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
  return Array.from(img.rgba.subarray(at, at + 3))
}

function cssBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  return Array.from(out.subarray(0, 3), v => Math.round(v * 255))
}

function near(actual: number[], expected: number[], tolerance: number, what: string): void {
  for (let k = 0; k < 3; k++) expect(Math.abs(actual[k] - expected[k]), `${what}: channel ${k} of ${actual} against ${expected}`).toBeLessThanOrEqual(tolerance)
}

async function still(name: string, i: AoiStreamInput, width: number, height: number, scale: number, state: AoiStreamState = NO_STATE) {
  const s = plotStill(kit, i, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene }
}

/** Marks of a band field, with their first layer and count. */
function bandMarks(scene: Scene): { field: number; first: number; count: number }[] {
  return marksOf(scene, MARK.FIELD)
    .filter(m => scene.fields[scene.markF[m * MARK_F_STRIDE + P0] * FIELD_STRIDE + FIELD_KIND] === FIELD_BANDS)
    .map(m => ({ field: scene.markF[m * MARK_F_STRIDE + P0], first: scene.markF[m * MARK_F_STRIDE + P1], count: scene.markF[m * MARK_F_STRIDE + P2] }))
}

/** A polyline straight between its points, read at x. */
function lineAt(xs: ArrayLike<number>, ys: ArrayLike<number>, at: number, x: number): number {
  let k = 0
  while (k + 2 < xs.length && xs[k + 1] <= x) k++
  const t = (x - xs[k]) / (xs[k + 1] - xs[k])
  return ys[at + k] + (ys[at + k + 1] - ys[at + k]) * t
}

// ---------------------------------------------------------------------------------------------

describe('aoi stream kit: the rules', { timeout: 60_000 }, () => {
  for (const form of FORMS) {
    it(`keeps every kit rule as a ${form}, small and dense`, () => {
      expect(checkKit(kit, small(form), text)).toEqual([])
      expect(checkKit(kit, dense(form), text)).toEqual([])
    })
  }

  it('keeps every kit rule with a stepped scale and both caps, a synced scale, an event range, a reason and no bins', () => {
    const stepped = { ...migrateColorList(['#ffffcc', '#fd8d3c', '#800026']), steps: 5 }
    expect(checkKit(kit, input(DENSE_DATA, { alignment: 'heatmap', colorScale: stepped }, { colorValueRange: [20, 250] }), text)).toEqual([])
    expect(checkKit(kit, input(SMALL_DATA, { alignment: 'ridgeline', ridgelineScale: 4 }, { groupMax: 200, groupTopPeak: 150 }), text)).toEqual([])
    const locked = result(bumps(4, 30, 5, 80), { timeline: eventLockedDomain(-1000, 2000), joins: Float64Array.of(-200, 400) }, SMALL_NAMES)
    for (const form of FORMS) expect(checkKit(kit, input(locked, { alignment: form }), text)).toEqual([])
    expect(checkKit(kit, input(result([], { refusal: METRIC_MISSING_MESSAGE })), text)).toEqual([])
    expect(checkKit(kit, input(result([])), text)).toEqual([])
  })
})

describe('aoi stream kit: geometry against the input', { timeout: 60_000 }, () => {
  it('draws the stream as one band field, a layer per AOI in its legend colour', () => {
    for (const i of [small('stream'), dense('stream')]) {
      const p = prepare(i)
      const s = sceneOf(i, decideAt(i, 720, 480))
      const bands = bandMarks(s)
      expect(bands.map(m => [m.first, m.count])).toEqual([[0, p.n]])
      const f = bands[0].field * FIELD_STRIDE
      expect([s.fields[f + BANDS_LINES], s.fields[f + BANDS_POINTS], s.fields[f + BANDS_PALETTE_BASE]]).toEqual([p.n + 1, p.knots, chromeInks({ legend: p.legend }).legend])
      expect(semantics(s, ROLE.LEGEND_ENTRY).length).toBe(p.n)
    }
  })

  it('draws the distribution as one block per positive value and a sheet per bin', () => {
    for (const i of [small('distribution'), dense('distribution')]) {
      const p = prepare(i)
      const s = sceneOf(i, decideAt(i, 720, 480))
      let blocks = 0
      for (let k = 0; k < p.values.length; k++) if (p.values[k] > 0) blocks++
      const data = marksOf(s, MARK.RECT).filter(m => headBox(s.markI[m * MARK_I_STRIDE + HEAD]) === BOX.UNIT)
      expect(data.filter(m => colorOf(s, m) >= CHROME_COLOR_COUNT && colorOf(s, m) < CHROME_COLOR_COUNT + p.n).length).toBe(blocks)
      expect(data.filter(m => colorOf(s, m) === INK.SHEET).length).toBe(p.bins)
    }
  })

  it('draws a ridge and a baseline per AOI, and a relief only where a later ridge reaches an earlier strip', () => {
    for (const i of [small('ridgeline'), dense('ridgeline')]) {
      const p = prepare(i)
      const ridge = required(p.ridge, 'the ridges')
      const s = sceneOf(i, decideAt(i, 720, 480))
      expect(marksOf(s, MARK.LINE).filter(m => colorOf(s, m) === INK.GRID).length).toBe(p.n)
      // The baselines step by the strip's offset and the last one is the data's bottom edge.
      expect(ridge.baselines[p.n - 1]).toBeCloseTo(1, 6)
      const pairs: number[] = []
      for (let a = 0; a < p.n - 1; a++) for (let c = a + 1; c < p.n; c++) if (ridge.crests[c] < ridge.baselines[a]) pairs.push(a, c)
      expect(Array.from(ridge.pairs)).toEqual(pairs)
      // A mark per ridge in order, then one per relief in the canvas kit's pair order.
      const layers = bandMarks(s).map(m => [m.first, m.count])
      const expected = [...Array.from({ length: p.n }, (_, r) => [2 * r, 1]), ...Array.from({ length: pairs.length / 2 }, (_, q) => [2 * p.n + 2 * q, 1])]
      expect(layers).toEqual(expected)
    }
  })

  it('bounds each relief exactly by the two ridges and the earlier baseline, between the knots too', () => {
    const i = dense('ridgeline')
    const p = prepare(i)
    const ridge = required(p.ridge, 'the ridges')
    const { xs, ys } = ridge.band
    const X = xs.length
    expect(ridge.pairs.length).toBeGreaterThan(0)
    const r = rng(7)
    let worst = 0
    for (let k = 0; k < 2000; k++) {
      const x = r()
      for (let s = 0; s < p.n; s++) worst = Math.max(worst, Math.abs(lineAt(xs, ys, 2 * s * X, x) - lineAt(p.xs, p.lines, s * p.knots, x)))
      for (let q = 0; q < ridge.pairs.length; q += 2) {
        const a = ridge.pairs[q]
        const c = ridge.pairs[q + 1]
        const top = Math.min(Math.max(lineAt(p.xs, p.lines, a * p.knots, x), lineAt(p.xs, p.lines, c * p.knots, x)), ridge.baselines[a])
        worst = Math.max(worst, Math.abs(lineAt(xs, ys, (2 * p.n + q) * X, x) - top), Math.abs(lineAt(xs, ys, (2 * p.n + q + 1) * X, x) - ridge.baselines[a]))
      }
    }
    // Float32 lines: a few ulps of the unit height.
    expect(worst).toBeLessThan(1e-6)
  })

  it('draws the heatmap as one grid field, a cell per AOI and bin, values normalised to the range', () => {
    for (const i of [small('heatmap'), dense('heatmap')]) {
      const p = prepare(i)
      const s = sceneOf(i, decideAt(i, 720, 480))
      const grids: number[] = []
      for (let f = 0; f * FIELD_STRIDE < s.fields.length; f++) if (s.fields[f * FIELD_STRIDE + FIELD_KIND] === FIELD_GRID) grids.push(f)
      // The heatmap's field and the colour bar's.
      expect(grids.length).toBe(2)
      const f = grids[0] * FIELD_STRIDE
      expect([s.fields[f + GRID_COLS], s.fields[f + GRID_ROWS]]).toEqual([p.bins, p.n])
      const heat = required(p.heat, 'the heat')
      expect(heat.cells.length).toBe(p.n * p.bins)
      for (let k = 0; k < p.values.length; k++) {
        if (!(p.values[k] > 0)) expect(Number.isNaN(heat.cells[k])).toBe(true)
        else expect(heat.cells[k]).toBeCloseTo(p.values[k] / p.scaleMax, 5)
      }
      expect(semantics(s, ROLE.LEGEND_ENTRY).length).toBe(0)
    }
  })

  it('takes out-of-range values to the caps and a stepped scale to its class centres', () => {
    const stepped = { ...migrateColorList(['#ffffcc', '#fd8d3c', '#800026']), steps: 5 }
    const i = input(SMALL_DATA, { alignment: 'heatmap', colorScale: stepped }, { colorValueRange: [10, 40] })
    const heat = required(prepare(i).heat, 'the heat')
    const values = prepare(i).values
    for (let k = 0; k < values.length; k++) {
      const v = values[k]
      const c = heat.cells[k]
      if (!(v > 0)) expect(Number.isNaN(c)).toBe(true)
      else if (v < 10) expect(c).toBe(-1)
      else if (v > 40) expect(c).toBe(2)
      else expect(Math.abs(c * 5 - 0.5 - Math.round(c * 5 - 0.5))).toBeLessThan(1e-5)
    }
    expect(heat.colorbar.below).not.toBeNull()
    expect(heat.colorbar.above).not.toBeNull()
    // Auto range: no caps on the bar, the scale max at its end.
    const auto = required(prepare(small('heatmap')).heat, 'the auto heat')
    expect([auto.colorbar.below, auto.colorbar.above, auto.colorbar.hi]).toEqual([null, null, SMALL_DATA.maxValue])
  })
})

describe('aoi stream kit: hit, overlay, tint, placeholders and semantics', { timeout: 60_000 }, () => {
  it('answers every bin with its span, its values and its centre time, in every form', () => {
    for (const make of [small, dense]) {
      for (const form of FORMS) {
        const i = make(form)
        const width = 900
        const height = 700
        const s = plotStill(kit, i, text, width, height, 2)
        const d = decideAt(i, width, height)
        const box = boxOf(s.placement, BOX.DATA)
        const { binCount, timeline } = i.data
        const r = rng(form.length)
        for (let k = 0; k < 40; k++) {
          const x = box.x + r() * box.w
          const y = box.y + r() * box.h
          const h = hitOf(i, d, { scene: s.scene, placement: s.placement, text, x, y })
          const binIndex = Math.min(Math.floor(((x - box.x) / box.w) * binCount), binCount - 1)
          const time = timeline.minValue + ((binIndex + 0.5) / binCount) * (timeline.maxValue - timeline.minValue)
          expect(h?.target).toEqual({ kind: 'bin', binIndex, time })
          expect(h?.cursor).toEqual({ times: [time] })
          expect(h?.toggle).toBeUndefined()
          expect([h?.x, h?.y]).toEqual([x, y])
          expect(h?.rows[0].key).toBe('Bin')
          const values = i.data.series.map(t => t.values[binIndex]).filter(v => v > 0)
          expect(h?.rows.length).toBe(1 + Math.min(values.length, 5))
        }
        // Left of the data, in the band before its gap: the heatmap's row names, nothing in the other forms.
        const left = boxOf(s.placement, BOX.LEFT)
        const beside = hitOf(i, d, { scene: s.scene, placement: s.placement, text, x: left.x + left.w - 4, y: box.y + 4 })
        if (form === 'heatmap') expect(beside?.target).toEqual({ kind: 'name', axis: 0, item: 0 })
        else expect(beside).toBeNull()
      }
    }
  })

  it('answers nothing under the placeholder, with a reason or without bins', () => {
    const crowded = dense('ridgeline')
    // The bands give way first: the placeholder shows where the rows do not fit the sheet alone.
    const d = decideAt(crowded, 360, 160)
    expect(d.fades[FADE.PLACEHOLDER]).toBe(1)
    expect(d.fades[FADE.PLACEHOLDER_TEXT]).toBe(1)
    expect(d.fit).toMatchObject({ steps: ['Extend the height of the plot', 'Join some AOIs in Prepare'] })
    const s = plotStill(kit, crowded, text, 360, 164, 1)
    const box = boxOf(s.placement, BOX.DATA)
    expect(hitOf(crowded, d, { scene: s.scene, placement: s.placement, text, x: box.x + 5, y: box.y + 5 })).toBeNull()
    expect(decideAt(dense('stream'), 360, 256).fades[FADE.PLACEHOLDER]).toBe(0)
    const refused = input(result([], { refusal: METRIC_MISSING_MESSAGE }))
    const r = decideAny(refused, 400, 304)
    expect(refusalOf(r)).toBe(METRIC_MISSING_MESSAGE)
    expect(marksOf(sceneOf(refused, r), MARK.GLYPH).length).toBeGreaterThan(20)
    const left = input(result([[1, 2]], { participants: 0, leftOut: { reason: 'nobody saw the event', count: 3 } }))
    expect(refusalOf(decideAny(left, 400, 304))).toMatchObject({ message: expect.stringContaining('nobody saw the event') })
    const empty = input(result([]))
    const e = decideAny(empty, 400, 304)
    expect(refusalOf(e)).toBeNull()
    expect(sceneOf(empty, e).markCount).toBe(0)
  })

  it('writes the hovered window and bin, the guide and the cursor in the overlay', () => {
    const i = dense('stream')
    const d = decideAt(i, 720, 480)
    const b = createSceneBuilder(text)
    overlayOf(i, d, { ...NO_STATE, hover: { kind: 'bin', binIndex: 7, time: 1234 }, cursor: { times: [300, 999999], participants: [] } }, b)
    const top = b.finish()
    expect(validateScene(top)).toEqual([])
    // The window (5 bins of a 500 ms window at 100 ms steps) and the bin; the guide and one cursor time.
    expect(marksOf(top, MARK.RECT).length).toBe(2)
    expect(marksOf(top, MARK.LINE).length).toBe(2)
    const none = createSceneBuilder(text)
    overlayOf(i, d, NO_STATE, none)
    expect(marksOf(none.finish(), MARK.RECT).length).toBe(0)
    // A hovered legend item draws no bin.
    const legend = createSceneBuilder(text)
    overlayOf(i, d, { ...NO_STATE, hover: { kind: 'legend', item: 0 } }, legend)
    expect(marksOf(legend.finish(), MARK.RECT).length).toBe(0)
  })

  it('dims every AOI but the highlighted ones, in the legend, the ridges and the relief, and toggles the AOI of a legend item', () => {
    const i = small('ridgeline')
    const p = prepare(i)
    const ridge = required(p.ridge, 'the ridges')
    const d = decideAt(i, 720, 480)
    const s = plotStill(kit, i, text, 720, 480, 1)
    const plain = Float32Array.from(s.placement.palette)
    const lit = Float32Array.from(plain)
    tintOf(i, d, { ...NO_STATE, highlights: [highlightRef('aoi', 2)] }, lit)
    const dimmed = (k: number) => lit[k * 4] !== plain[k * 4] || lit[k * 4 + 1] !== plain[k * 4 + 1] || lit[k * 4 + 2] !== plain[k * 4 + 2]
    const legend = chromeInks({ legend: p.legend }).legend
    for (let a = 0; a < p.n; a++) {
      expect(dimmed(legend + a), `swatch ${a}`).toBe(a !== 1)
      expect(lit[(legend + a) * 4]).toBeCloseTo(a === 1 ? plain[(legend + a) * 4] : plain[(legend + a) * 4] + (1 - plain[(legend + a) * 4]) * 0.85, 5)
    }
    // The band layers follow the legend's swatches, labels and outlines, then the divider; a relief dims by its cover.
    const band = legend + 3 * p.n + 1
    expect(Array.from(plain.subarray(band * 4, (band + ridge.band.lines) * 4))).toEqual(Array.from(ridge.band.colors))
    for (let l = 0; l < ridge.band.lines; l++) expect(dimmed(band + l), `layer ${l}`).toBe(ridge.band.refs[l] !== highlightRef('aoi', 2))
    for (let q = 0; q < ridge.pairs.length; q += 2) expect(ridge.band.refs[2 * p.n + q]).toBe(p.refs[ridge.pairs[q + 1]])
    // A highlight of an AOI not drawn here dims nothing.
    const other = Float32Array.from(plain)
    tintOf(i, d, { ...NO_STATE, highlights: [highlightRef('aoi', 99)] }, other)
    expect(other).toEqual(plain)
    // The legend under the pointer is chrome: its item toggles that AOI's highlight.
    const box = boxOf(s.placement, BOX.LEGEND)
    let found = false
    for (let y = box.y; y < box.y + box.h && !found; y += 2) {
      for (let x = box.x; x < box.x + box.w && !found; x += 2) {
        const h = hitOf(i, d, { scene: s.scene, placement: s.placement, text, x, y })
        if (h === null || h.target.kind !== 'legend') continue
        found = true
        expect(h.toggle).toEqual({ ref: p.refs[h.target.item], name: p.labels[h.target.item] })
      }
    }
    expect(found).toBe(true)
  })

  it('names every heatmap row, or every k-th when they crowd, and tells a crowded name under the pointer', () => {
    const i = dense('heatmap')
    expect(decideAt(i, 1200, 760).names?.stride).toBe(1)
    const crowded = decideAt(i, 720, 400)
    expect(crowded.fades[FADE.PLACEHOLDER]).toBe(0)
    expect(crowded.names?.stride).toBeGreaterThan(1)
    const s = plotStill(kit, i, text, 720, 400, 1)
    const left = boxOf(s.placement, BOX.LEFT)
    const data = boxOf(s.placement, BOX.DATA)
    const h = hitOf(i, crowded, { scene: s.scene, placement: s.placement, text, x: left.x + left.w - 2, y: data.y + data.h * (2.5 / 24) })
    expect(h?.target).toEqual({ kind: 'name', axis: 0, item: 2 })
    expect(h?.rows).toEqual([{ key: '', value: prepare(i).labels[2] }])
  })

  it('cuts a legend that does not fit with a count of what it leaves out', () => {
    const d = decideAt(dense('stream'), 720, 400)
    expect(d.legend?.hidden).toBeGreaterThan(0)
    expect(d.fades[FADE.PLACEHOLDER]).toBe(0)
    expect(decideAt(small('stream'), 720, 480).legend?.hidden).toBe(0)
  })

  it('names the axes, ticks, AOIs and legend for machine readers', async () => {
    for (const form of FORMS) {
      const st = plotStill(kit, small(form), text, 720, 480, 1, NO_STATE)
      const roles = new Set<number>()
      for (let e = 0; e * SEMANTIC_STRIDE < st.scene.semantic.length; e++) roles.add(st.scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE])
      for (const role of [ROLE.AXIS_X, ROLE.AXIS_Y, ROLE.DATA, ROLE.AXIS_TITLE, ROLE.LEGEND]) expect(roles.has(role), `${form} role ${role}`).toBe(true)
      const svg = new TextDecoder().decode(await render(encodeScene(st.scene, st.placement), { format: 'svg', width: 720, height: 480, scale: 1, font, background: WHITE }))
      expect(svg).toContain('data-role="axis-x"')
      expect(svg).toContain('aria-label="Elapsed time / ms (100 ms bins)"')
      if (form === 'heatmap') expect(svg).toContain('aria-label="Headline"')
      else expect(svg).toContain('data-role="legend-entry"')
      if (form !== 'heatmap') expect(svg).toContain('aria-label="Dwell time / ms"')
    }
  })
})

describe('aoi stream kit: stills', { timeout: 600_000 }, () => {
  const SIZES: [number, number][] = [[360, 260], [720, 480], [1200, 760]]

  for (const form of FORMS) {
    it(`renders the ${form} small and dense at three sizes`, async () => {
      for (const [name, make] of [['small', small], ['dense', dense]] as const) {
        for (const [w, h] of SIZES) await still(`${form}-${name}-${w}x${h}`, make(form), w, h, 2)
      }
    }, 600_000)
  }

  it('paints each band in its colour where the input puts it', async () => {
    const i = small('stream')
    const p = prepare(i)
    const { img, placement } = await still('stream-probe', i, 720, 480, 1)
    const box = boxOf(placement, BOX.DATA)
    // Halfway between two knots, where the band's edges are straight lines between them.
    const mid = (line: number, k: number) => (p.lines[line * p.knots + k] + p.lines[line * p.knots + k + 1]) / 2
    for (let k = 1; k + 2 < p.knots; k++) {
      for (let s = 0; s < p.n; s++) {
        const lo = mid(s, k)
        const hi = mid(s + 1, k)
        if ((lo - hi) * box.h < 8) continue
        near(pixel(img, box.x + ((p.xs[k] + p.xs[k + 1]) / 2) * box.w, box.y + ((lo + hi) / 2) * box.h), cssBytes(COLORS[s]), 3, `stream bins ${k - 1}, ${k} AOI ${s + 1}`)
      }
    }
    // Above and below the stream, the sheet.
    near(pixel(img, box.x + box.w / 2, box.y + 2), [255, 255, 255], 0, 'above the stream')
    near(pixel(img, box.x + box.w / 2, box.y + box.h - 2), [255, 255, 255], 0, 'below the stream')
  })

  it('paints each distribution block and heatmap cell in its colour', async () => {
    const d = small('distribution')
    const p = prepare(d)
    const stack = required(p.stack, 'the stack')
    const { img, placement } = await still('distribution-probe', d, 720, 480, 1)
    const box = boxOf(placement, BOX.DATA)
    for (let i = 0; i < p.bins; i++) {
      for (let r = 0; r < p.n; r++) {
        const lo = stack.heights[i * (p.n + 1) + r]
        const hi = stack.heights[i * (p.n + 1) + r + 1]
        if ((lo - hi) * box.h < 6) continue
        near(pixel(img, box.x + ((i + 0.5) / p.bins) * box.w, box.y + ((lo + hi) / 2) * box.h), cssBytes(COLORS[stack.order[i * p.n + r]]), 3, `bin ${i} rank ${r}`)
      }
    }
    const h = small('heatmap')
    const q = prepare(h)
    const heat = await still('heatmap-probe', h, 720, 480, 1)
    const hb = boxOf(heat.placement, BOX.DATA)
    for (let s = 0; s < q.n; s++) {
      for (let i = 0; i < q.bins; i++) {
        if (q.values[s * q.bins + i] > 0) continue
        near(pixel(heat.img, hb.x + ((i + 0.5) / q.bins) * hb.w, hb.y + ((s + 0.5) / q.n) * hb.h), cssBytes(INACTIVE_COLOR), 3, `empty cell ${s} ${i}`)
      }
    }
  })

  it('renders a highlight and a hover', async () => {
    const state: AoiStreamState = { ...NO_STATE, hover: { kind: 'bin', binIndex: 40, time: 4300 }, cursor: { times: [2000], participants: [] }, highlights: [highlightRef('aoi', 3)] }
    for (const form of ['stream', 'ridgeline'] as const) await still(`${form}-dense-highlight`, dense(form), 720, 480, 2, state)
  }, 600_000)
})
