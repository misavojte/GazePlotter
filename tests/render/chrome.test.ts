import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { validateScene } from '$lib/render/build/validate'
import { PLACE_FORBIDDEN, ticksPerUnitFor, type Decision, type DecideFrame, type PlotKit } from '$lib/render/kit'
import { paintStill } from '../helpers/plotStills'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { contentScaleAt, createPlacement, markPoints, steppedSize, type PlotPlacement } from '$lib/render/placement'
import { createSceneBuilder } from '$lib/render/build/builder'
import { keepInside } from '$lib/render/coverage'
import {
  BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, NONE8, O1Y, P2, P3, PLACE_CHANNELS, ROLE, TIME_TICKS_PER_MS, type SceneBuilder,
} from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import {
  alignAxes, axisReserve, decideAxis, emitAxis, emitGrid, formatTick, ladderStep, rungTicks,
  axisTitle, labelsReserve, TICK_LEVELS, titleRun, type AxisDecision, type AxisSpec,
} from '$lib/render/chrome/axes'
import {
  type PlaybackState,
} from '$lib/render/chrome/playback'
import {
  BARE_FRAME, BOX, CHANNEL, declareFrame, FADE, fitFrame, frameBoxes, giveWay, insideBox, KIT_BOX, KIT_CHANNEL, legendHeightAt,
  NAME_STRIDES, namedItems, nameStride, placeFrame, boxValue, SIDE_SHARE, type FrameLayout,
} from '$lib/render/chrome/frame'
import { emitRing, hitChrome, overlayTimeCursor, type ChromeTarget, type PlotHit } from '$lib/render/chrome/hover'
import {
  decideColorbar, decideLegend, emitColorbar, emitLegend, LEGEND_FADES, LEGEND_MORE, LEGEND_REGION, legendBand, legendItemAt, SWATCH,
  type ColorbarSpec, type LegendDecision, type LegendSpec,
} from '$lib/render/chrome/legend'
import {
  decideNames, emitNames, namesBand, namesReserve, namesSpill, NAMES_CHANNELS, type NamesDecision, type NamesSpec,
} from '$lib/render/chrome/names'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { emitPlaceholder, fitGuard, placeholderSaid } from '$lib/render/chrome/placeholder'
import { dimExcept, dimLegend } from '$lib/render/chrome/tint'
import { ascent, AXIS_TITLE_GAP, capHeight, chromeInks, descent, emitChromeColors, FACE, formatNumber, INK, LEGEND_GAP, NAME_MAX, PAD_BOTTOM, PAD_SIDE, parseCssColor } from '$lib/render/chrome/tokens'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set CHROME_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.CHROME_STILLS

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

// ---------------------------------------------------------------------------------------------
// A kit made of every chrome helper: what a ported kit looks like, and the sweep that proves the
// helpers compose.
// ---------------------------------------------------------------------------------------------

interface ShowInput {
  /** A time series in DATA: x in ms, y in the value axis's units. */
  xs: Float64Array
  ys: Float64Array
  x: AxisSpec | null
  y: AxisSpec | null
  /** Row names on the left (instead of y). */
  names: NamesSpec | null
  /** Column names on top or at the bottom (instead of x). */
  columns: NamesSpec | null
  legend: LegendSpec | null
  colorbar: ColorbarSpec | null
  placeholder: PlotPlaceholderContent
  /** The fit guard: the placeholder shows when DATA is lower than this, content px. */
  minDataHeight: number
  aspect: number
  maxDataHeight: number
}

interface ShowState {
  playback: PlaybackState
  highlighted: number[]
  /** A time under the pointer, ms, or null. */
  cursor: number | null
}

interface ShowDecision extends Decision {
  frame: FrameLayout
  x: AxisDecision | null
  y: AxisDecision | null
  names: NamesDecision | null
  columns: NamesDecision | null
  legend: LegendDecision | null
}

const FADE_COLUMNS = FADE.X
/** A kit box: DATA's rectangle, unscaled, for names standing on its columns. */
const CELLS = KIT_BOX + 1
const NAME_REFS = (n: number) => Int32Array.from({ length: n }, (_, i) => i * 8 + 3)

function decideShow(input: ShowInput, frame: DecideFrame): ShowDecision {
  const fades = new Float32Array(FADE_CHANNELS)
  const c = input.columns
  const reserved: FrameLayout = {
    ...BARE_FRAME,
    left: input.y !== null ? axisReserve(input.y, frame.text) : input.names !== null ? namesReserve(input.names, frame.text) : 0,
    bottom: input.x !== null ? axisReserve(input.x, frame.text) : c !== null && c.side === 'bottom' ? namesReserve(c, frame.text) : 0,
    top: c !== null && c.side === 'top' ? namesReserve(c, frame.text) : 0,
    spillRight: c !== null ? namesSpill(c, frame.text) : 0,
    titles: { bottom: axisTitle(frame.text, input.x?.title ?? ''), left: axisTitle(frame.text, input.y?.title ?? '') },
    rows: input.y === null && input.names !== null ? namesBand(input.names, frame.text, Infinity) : null,
    columns: c === null ? null : namesBand(c, frame.text),
    aspect: input.aspect,
    maxDataHeight: input.maxDataHeight / frame.height,
    minDataHeight: input.minDataHeight,
    colorbar: input.colorbar === null ? null : decideColorbar(input.colorbar, frame.text),
    legend: input.legend === null ? null : legendBand(input.legend, frame.text),
  }
  const y = input.y === null ? null : decideAxis(input.y, boxValue(frameBoxes(reserved, frame.width, frame.height), BOX.DATA, 3), frame.text, fades, FADE.Y)
  const layout = input.y === null || y === null ? reserved : { ...reserved, left: labelsReserve(input.y, y, frame.text) }
  const boxes = frameBoxes(layout, frame.width, frame.height)
  const dataW = boxValue(boxes, BOX.DATA, 2)
  const dataH = boxValue(boxes, BOX.DATA, 3)
  const legend = input.legend === null ? null : decideLegend(input.legend, frame.width, frame.text, fades, FADE.LEGEND, boxValue(boxes, BOX.LEGEND, 3))
  const x = input.x === null ? null : decideAxis(input.x, dataW, frame.text, fades, FADE.X)
  const fitted = fitFrame(layout, frame.width, frame.height)
  const names = input.names === null ? null : decideNames(input.names, dataH, frame.text, fades, FADE.Y, fitted.rows)
  const columns = c === null ? null : decideNames(c, dataW, frame.text, fades, FADE_COLUMNS, fitted.columns)
  fitGuard(fades, frame, input.placeholder, (w, h) => boxValue(frameBoxes(layout, w, h), BOX.DATA, 3) < input.minDataHeight - 1e-9)
  const emitKey = [x?.key, y?.key, names?.key, columns?.key, legend?.key].join('|')
  const fit = fitFrame(layout, frame.width, frame.height)
  giveWay(layout, fit, fades, frame.width)
  return { emitKey, fades, frame: fit, x, y, names, columns, legend }
}

function placeShow(d: ShowDecision, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  placeFrame(d, width, height, cs, boxes, channels)
  // A kit box of its own: the right half of the data.
  const o = KIT_BOX * BOX_STRIDE
  const data = BOX.DATA * BOX_STRIDE
  boxes[o] = boxes[data] + boxes[data + 2] / 2
  boxes[o + 1] = boxes[data + 1]
  boxes[o + 2] = boxes[data + 2] / 2
  boxes[o + 3] = boxes[data + 3]
  // The cells column names stand on: DATA's rectangle without its scales.
  for (let k = 0; k < 4; k++) boxes[CELLS * BOX_STRIDE + k] = boxes[data + k]
}

function emitShow(input: ShowInput, d: ShowDecision, b: SceneBuilder): void {
  const inks = emitChromeColors(b, { names: [input.names, input.columns], legend: input.legend })
  const line = b.color(0.24, 0.39, 0.87, 1)
  declareFrame(b, input.x === null ? NONE8 : 0, input.y === null ? NONE8 : 1)
  b.box(KIT_BOX, ROLE.DATA)
  b.box(CELLS, ROLE.DATA)
  declareScales(input, b)
  if (input.y !== null && d.y !== null) emitGrid(b, input.y, d.y, FADE.Y)
  b.begin(ROLE.DATA)
  // The line needs both scales: without one its values are no positions in DATA.
  for (let i = 1; i < input.xs.length && input.x !== null && input.y !== null; i++) {
    b.line(BOX.DATA, input.xs[i - 1], input.ys[i - 1], input.xs[i], input.ys[i], 0, 0, 0, 0, 1.5, line, 0, 0, true)
  }
  b.rect(KIT_BOX, 0, 0, 1, 1, 0, 0, 0, 0, INK.RULE, 0, 1)
  b.end()
  if (input.x !== null && d.x !== null) emitAxis(b, input.x, d.x, FADE.X)
  if (input.y !== null && d.y !== null) emitAxis(b, input.y, d.y, FADE.Y)
  if (input.names !== null && d.names !== null) emitNames(b, input.names, d.names, inks.names[0], FADE.Y)
  if (input.columns !== null && d.columns !== null) emitNames(b, input.columns, d.columns, inks.names[1], FADE_COLUMNS)
  if (input.colorbar !== null && d.frame.colorbar !== null) emitColorbar(b, input.colorbar, d.frame.colorbar)
  if (input.legend !== null && d.legend !== null) emitLegend(b, input.legend, d.legend, inks.legend, FADE.LEGEND)
  emitPlaceholder(b, input.placeholder)
}

function overlayShow(input: ShowInput, d: ShowDecision, state: ShowState, b: SceneBuilder): void {
  emitChromeColors(b)
  declareFrame(b, input.x === null ? NONE8 : 0, input.y === null ? NONE8 : 1)
  declareScales(input, b)
  if (state.cursor !== null && input.x !== null && input.y !== null) {
    overlayTimeCursor(b, input.x, [state.cursor], formatTick(state.cursor, 100, 'seconds') + ' s')
    const i = Math.round((state.cursor / 8000) * (input.xs.length - 1))
    // A ring of 400 ms by 2 mm about the point, plus 3 content px: it follows a zoom of the data.
    emitRing(b, BOX.DATA, input.xs[i], input.ys[i], 400, 2, 3, 1.5, INK.CURSOR, true)
  }
}

/** Scales from 0 (the data's base) over the axes' extents. */
function declareScales(input: ShowInput, b: SceneBuilder): void {
  const x = input.x ?? { lo: 0, hi: 8000 }
  b.scale(0, 0, ticksPerUnitFor(x.hi, 64), x.lo, x.hi - x.lo)
  if (input.y !== null) b.scale(1, 0, ticksPerUnitFor(input.y.hi, 1 << 16), input.y.hi, input.y.lo - input.y.hi)
}

function tintShow(input: ShowInput, _d: ShowDecision, state: ShowState, palette: Float32Array): void {
  const inks = chromeInks({ names: [input.names, input.columns], legend: input.legend })
  if (input.legend !== null) dimLegend(palette, input.legend, inks.legend, state.highlighted)
  if (input.names !== null) dimExcept(palette, inks.names[0], NAME_REFS(input.names.labels.length), state.highlighted)
}

function hitShow(input: ShowInput, d: ShowDecision, probe: Parameters<NonNullable<PlotKit<ShowInput>['hit']>>[2]): PlotHit<ChromeTarget> | null {
  return hitChrome(probe, {
    legend: input.legend,
    names: [
      input.names === null || d.names === null ? null : { spec: input.names, decision: d.names, refs: NAME_REFS(input.names.labels.length) },
      input.columns === null || d.columns === null ? null : { spec: input.columns, decision: d.columns },
    ],
  })
}

const showKit: PlotKit<ShowInput, ShowDecision, PlotHit<ChromeTarget>, ShowState> = {
  name: 'chrome-show',
  decide: decideShow,
  place: placeShow,
  emit: emitShow,
  overlay: overlayShow,
  tint: tintShow,
  hit: hitShow,
}

const AOI = ['#e5484d', '#f7851b', '#f5c518', '#a3d64a', '#30a46c', '#3cc0e0', '#3e63dd', '#8e4ec6', '#d6409f', '#8c2a3c', '#a8703f', '#8a8f2a']

function legendSpec(): LegendSpec {
  const labels = [...AOI.map((_, i) => `AOI ${i + 1}${i % 3 === 0 ? ' with a longer name' : ''}`), 'Saccade', 'Blink', 'Stimulus onset']
  const colors = new Float32Array(labels.length * 4)
  AOI.forEach((c, i) => parseCssColor(c, colors, i * 4))
  parseCssColor('#616161', colors, AOI.length * 4)
  parseCssColor('#9e9e9e', colors, (AOI.length + 1) * 4)
  parseCssColor('#d6336c', colors, (AOI.length + 2) * 4)
  const shapes = new Uint8Array(labels.length)
  shapes[AOI.length] = SWATCH.THIN
  shapes[AOI.length + 1] = SWATCH.THIN
  shapes[AOI.length + 2] = SWATCH.STRIP
  return {
    labels,
    colors,
    refs: Int32Array.from(labels, (_, i) => i * 8),
    shapes,
    groups: Uint32Array.of(0, AOI.length, AOI.length + 2),
    titles: ['AOIs', 'Eye movements', 'Events'],
  }
}

function colorbarSpec(): ColorbarSpec {
  const stops = new Float32Array(3 * 4)
  parseCssColor('#f7fbff', stops, 0)
  parseCssColor('#6baed6', stops, 4)
  parseCssColor('#08306b', stops, 8)
  const above = new Float32Array(4)
  parseCssColor('#d62728', above, 0)
  return { title: 'Dwell time / s (mean per participant)', titleInk: INK.SCALE, lo: 0, hi: 14766.52, stops, stepped: false, below: null, above }
}

function participants(n: number, title = 'Participants'): NamesSpec {
  return {
    side: 'left',
    labels: Array.from({ length: n }, (_, i) => `Participant ${i + 1}${i % 7 === 0 ? ' (second session, eye tracker B)' : ''}`),
    centers: null, box: BOX.DATA, title, face: 0,
  }
}

function aois(n: number, side: 'top' | 'bottom'): NamesSpec {
  return { side, labels: Array.from({ length: n }, (_, i) => `AOI ${i + 1}${i % 4 === 0 ? ' long name' : ''}`), centers: null, box: CELLS, title: 'AOIs', face: 0 }
}

function showInput(over: Partial<ShowInput> = {}): ShowInput {
  const r = rng(7)
  const n = 60
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    xs[i] = (i / (n - 1)) * 8000
    ys[i] = 18 + 15 * Math.sin(i / 7) + r() * 4
  }
  return {
    xs,
    ys,
    x: { side: 'bottom', format: 'seconds', lo: 0, hi: 8000, scale: 0, title: 'Time / s' },
    y: { side: 'left', format: 'number', lo: 0, hi: 37.5, scale: 1, title: 'Pupil size / mm' },
    names: null,
    columns: null,
    legend: legendSpec(),
    colorbar: colorbarSpec(),
    placeholder: { message: 'The plot cannot fit the current height. Either:', steps: ['Extend the height of the plot', 'Show fewer participants'], kind: 'warning' },
    minDataHeight: 0,
    aspect: 0,
    maxDataHeight: 0,
    ...over,
  }
}

const PARKED: ShowState = { playback: { time: null, playing: false, trail: 0 }, highlighted: [], cursor: null }

// ---------------------------------------------------------------------------------------------
// PNG helpers
// ---------------------------------------------------------------------------------------------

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

function boxOf(p: PlotPlacement | Float32Array, b: number): { x: number; y: number; w: number; h: number } {
  const boxes = p instanceof Float32Array ? p : p.boxes
  const o = b * BOX_STRIDE
  return { x: boxes[o], y: boxes[o + 1], w: boxes[o + 2], h: boxes[o + 3] }
}

function inkIn(img: Img, b: { x: number; y: number; w: number; h: number }): number {
  let n = 0
  for (let y = Math.max(Math.ceil(b.y), 0); y < Math.min(b.y + b.h - 1, img.height); y++) {
    for (let x = Math.max(Math.ceil(b.x), 0); x < Math.min(b.x + b.w - 1, img.width); x++) {
      const p = pixel(img, x, y)
      if (p[0] < 200 || p[1] < 200 || p[2] < 200) n++
    }
  }
  return n
}

function cssBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  return Array.from(out, v => Math.round(v * 255))
}

function near(actual: number[], expected: number[], tolerance: number): void {
  for (let k = 0; k < 3; k++) expect(Math.abs(actual[k] - expected[k]), `channel ${k} of ${actual} against ${expected}`).toBeLessThanOrEqual(tolerance)
}

async function still(name: string, input: ShowInput, width: number, height: number, scale: number, state: ShowState = PARKED) {
  const s = plotStill(showKit, input, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const png = await paintStill(s, { format: 'png', width, height, scale, font, background: WHITE, overlay: true })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene }
}

async function svgOf(input: ShowInput, width: number, height: number): Promise<string> {
  const s = plotStill(showKit, input, text, width, height, 1, PARKED)
  return new TextDecoder().decode(await paintStill(s, { format: 'svg', width, height, scale: 1, font, background: WHITE }))
}

/** The frame's boxes at a device size and board zoom, as the engine places them. */
function placedAt(layout: FrameLayout, width: number, height: number, cs: number): Float32Array {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeFrame({ frame: layout }, width, height, cs, boxes, new Float32Array(KIT_CHANNEL))
  return boxes
}

// ---------------------------------------------------------------------------------------------

describe('chrome: the rules', () => {
  it('keeps every kit rule with axes, legend, colour bar and placeholder', () => {
    expect(checkKit(showKit, showInput(), text)).toEqual([])
  })

  it('keeps every kit rule with names on the left, a fixed aspect and a height cap', () => {
    expect(checkKit(showKit, showInput({ y: null, names: participants(40), aspect: 1.5 }), text)).toEqual([])
    expect(checkKit(showKit, showInput({ y: null, names: participants(40), maxDataHeight: 120, colorbar: null }), text)).toEqual([])
    expect(checkKit(showKit, showInput({ y: null, names: participants(12), maxDataHeight: 200, minDataHeight: 60 }), text)).toEqual([])
  })

  it('keeps every kit rule with column names on top and at the bottom, turning', () => {
    // At the default least size (240 by 160 content px) the frame leaves this plot no data at all:
    // DATA's emergence, the content scale's stop at zoom 1 and the names' give meet in one sweep.
    const sizes: [number, number][] = [[300, 220], [600, 440], [1200, 800]]
    expect(checkKit(showKit, showInput({ x: null, columns: aois(24, 'top'), aspect: 1, legend: null }), text, { sizes })).toEqual([])
    expect(checkKit(showKit, showInput({ x: null, y: null, names: participants(24), columns: aois(24, 'bottom'), aspect: 1, legend: null }), text)).toEqual([])
  })

  it('keeps every kit rule with an aspect, a legend and a colour bar together', () => {
    expect(checkKit(showKit, showInput({ aspect: 16 / 9 }), text)).toEqual([])
    expect(checkKit(showKit, showInput({ aspect: 0.6, minDataHeight: 40 }), text)).toEqual([])
  })

  it('keeps every kit rule with a bare frame', () => {
    expect(checkKit(showKit, showInput({ y: null, legend: null, colorbar: null }), text)).toEqual([])
    expect(checkKit(showKit, showInput({ legend: null, colorbar: null }), text)).toEqual([])
  })

  it('places with arithmetic only', () => {
    for (const fn of [placeFrame, legendHeightAt]) {
      const source = fn.toString().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      for (const pattern of PLACE_FORBIDDEN) expect(new RegExp(pattern).exec(source), `${fn.name}: ${pattern}`).toBeNull()
    }
  })

  it('gives the legend the height its chosen layout needs at every width', () => {
    const spec = legendSpec()
    // The first row's line box above its 10 px swatch row, the last one's below.
    const baseline = 5 + (capHeight(text, FACE.REGULAR) * 12) / 2
    const pad = Math.max(ascent(text, FACE.REGULAR) * 12 - baseline, 0) + Math.max(baseline + descent(text, FACE.REGULAR) * 12 - 10, 0)
    const rowsAt = (columns: number) => {
      let rows = 0
      for (let g = 0; g < spec.groups.length; g++) {
        const end = g + 1 < spec.groups.length ? spec.groups[g + 1] : spec.labels.length
        rows += Math.ceil((end - spec.groups[g]) / columns)
      }
      return rows * 17 - 5 + (spec.groups.length - 1) * 7 + pad
    }
    const fades = new Float32Array(FADE_CHANNELS)
    for (let w = 120; w <= 1600; w += 0.25) {
      const d = decideLegend(spec, steppedSize(w), text, fades, FADE.LEGEND)
      const h = legendHeightAt(d.band, steppedSize(w) - 2 * PAD_SIDE, Infinity)
      expect(h, `at ${w}`).toBeCloseTo(rowsAt(d.columns), 9)
      // In less room it is as tall as the rows that show, and never a part of a row.
      const cut = legendHeightAt(d.band, steppedSize(w) - 2 * PAD_SIDE, h - 1)
      expect((h - cut - 17) % 7, `at ${w}`).toBeCloseTo(0, 9)
      expect(decideLegend(spec, steppedSize(w), text, fades, FADE.LEGEND, cut).rows).toBe(decideLegend(spec, steppedSize(w), text, fades, FADE.LEGEND, h - 1).rows)
    }
  })

  it('cross-fades legend layouts: one layout on, its neighbours emitted hidden', () => {
    const spec = legendSpec()
    const fades = new Float32Array(FADE_CHANNELS)
    const d = decideLegend(spec, 600, text, fades, FADE.LEGEND)
    expect(Array.from(fades.subarray(FADE.LEGEND, FADE.LEGEND + 3)).filter(v => v === 1)).toHaveLength(1)
    expect(fades[FADE.LEGEND + (d.columns % 3)]).toBe(1)
    // One row count's tail on: the chosen layout's.
    expect(Array.from(fades.subarray(FADE.LEGEND + 3, FADE.LEGEND + LEGEND_FADES)).filter(v => v === 1)).toHaveLength(1)
    expect(fades[FADE.LEGEND + 3 + (d.columns % 3) * 3 + (d.rows % 3)]).toBe(1)
    const s = plotStill(showKit, showInput(), text, 600, 420, 1)
    const ids: number[] = []
    for (let r = 0; r * 3 < s.scene.hitI.length; r++) ids.push(s.scene.hitI[r * 3])
    // Regions for the items shown, and the count's when some are left out.
    const decided = showKit.decide(showInput(), { width: 600, height: 420, text })
    const shown = spec.labels.length - (decided.legend?.hidden ?? 0)
    const items = ids.filter(id => id >= LEGEND_REGION && id < LEGEND_REGION + 0x10000)
    expect(items).toEqual(spec.labels.slice(0, shown).map((_, i) => LEGEND_REGION + i))
    expect(ids.includes(LEGEND_MORE)).toBe(shown < spec.labels.length)
    expect(legendItemAt(LEGEND_REGION + 4, spec)).toBe(4)
    expect(legendItemAt(LEGEND_MORE, spec)).toBe(-1)
    const legendBox = boxOf(s.placement, BOX.LEGEND)
    expect(insideBox(s.placement.boxes, BOX.LEGEND, legendBox.x + 1, legendBox.y + legendBox.h - 1)).toBe(true)
    expect(insideBox(s.placement.boxes, BOX.LEGEND, legendBox.x + 1, legendBox.y + legendBox.h + 1)).toBe(false)
  })

  it('nests the tick ladder and keeps a step on its channel when a longer axis shifts the levels', () => {
    for (let k = -6; k < 10; k++) expect([2, 5]).toContain(Math.round(ladderStep(k + 1) / ladderStep(k)))
    const spec: AxisSpec = { side: 'bottom', format: 'seconds', lo: 0, hi: 60000, scale: 0, title: '' }
    const fades = new Float32Array(FADE_CHANNELS)
    const wide = decideAxis(spec, 800, text, fades, FADE.X)
    const channelOf = (d: AxisDecision, step: number) => {
      const k = Array.from(d.rungs).find(r => Math.abs(ladderStep(r) - step) < 1e-9)
      return k === undefined ? -1 : ((k % TICK_LEVELS) + TICK_LEVELS) % TICK_LEVELS
    }
    const zoomed = decideAxis(spec, 1600, text, fades, FADE.X)
    for (const k of wide.rungs) {
      const c = channelOf(zoomed, ladderStep(k))
      if (c >= 0) expect(c).toBe(((k % TICK_LEVELS) + TICK_LEVELS) % TICK_LEVELS)
    }
    for (let l = 1; l < wide.rungs.length; l++) {
      const fine = ladderStep(wide.rungs[l])
      const coarse = ladderStep(wide.rungs[l - 1])
      for (const v of rungTicks(0, 60000, wide.rungs[l], false)) expect(Math.abs(v / coarse - Math.round(v / coarse))).toBeGreaterThan(1e-9)
      for (const v of rungTicks(0, 60000, wide.rungs[l - 1], true)) expect(Math.abs(v / fine - Math.round(v / fine))).toBeLessThan(1e-9)
    }
    expect(Array.from(fades).every(v => v === 0 || v === 1)).toBe(true)
    expect(fades.subarray(FADE.X, FADE.X + TICK_LEVELS).some(v => v === 1)).toBe(true)
  })
})

describe('chrome: numbers and ticks', () => {
  it('groups digits with a glyph the font has and writes a true minus', () => {
    expect(formatNumber(12000, 0)).toBe('12 000')
    expect(formatNumber(1234, 0)).toBe('1234')
    expect(formatNumber(-1476.652, 1)).toBe('−1476.7')
    expect(formatNumber(-0.0001, 2)).toBe('0.00')
    expect(formatTick(120000, 10000, 'seconds')).toBe('120')
    for (const s of [formatNumber(1234567.5, 1), formatNumber(-42, 0)]) for (const ch of s) expect(text.measure(ch, 0), ch).toBeGreaterThan(0)
  })

  it('draws no glyph the font lacks for thousands on an axis and a colour bar', () => {
    const input = showInput({ y: { side: 'left', format: 'number', lo: 0, hi: 250000, scale: 1, title: 'Count' } })
    // checkKit reports every missing glyph (rule emit-glyphs).
    expect(checkKit(showKit, input, text, { sizes: [[480, 320]], contentScales: [1] })).toEqual([])
  })

  it('shows a coarser level alone rather than crowded labels', () => {
    const spec: AxisSpec = { side: 'bottom', format: 'number', lo: 0, hi: 1_000_000, scale: 0, title: '' }
    const fades = new Float32Array(FADE_CHANNELS)
    for (const length of [60, 90, 140, 200, 360]) {
      const d = decideAxis(spec, length, text, fades, FADE.X)
      const k = d.rungs[0]
      const ticks = rungTicks(d.from, d.to, k, true)
      let widest = 0
      for (const v of ticks) widest = Math.max(widest, text.measure(formatTick(v, ladderStep(k), 'number'), 0) * 12)
      const pitch = (ladderStep(k) / (spec.hi - spec.lo)) * length
      if (ticks.length > 1) expect(pitch, `at ${length}`).toBeGreaterThanOrEqual(widest)
    }
  })

  it('labels the first value always and lets crowding labels give way to it', async () => {
    const y: AxisSpec = { side: 'bottom', format: 'integer', lo: 1, hi: 97, scale: 0, title: 'Lag', first: true }
    const fades = new Float32Array(FADE_CHANNELS)
    const d = decideAxis(y, 300, text, fades, FADE.X)
    expect(d.crowd).toBeGreaterThan(1)
    const svg = await svgOf(showInput({ x: y, legend: null, colorbar: null }), 480, 320)
    expect(svg).toContain('aria-label="1"')
  })

  it('makes the two axes of a square lattice show the same levels', () => {
    const fades = new Float32Array(FADE_CHANNELS)
    const xs: AxisSpec = { side: 'bottom', format: 'integer', lo: 0, hi: 400, scale: 0, title: '' }
    const ys: AxisSpec = { ...xs, side: 'left', scale: 1 }
    const a = decideAxis(xs, 600, text, fades, FADE.X)
    const b = decideAxis(ys, 140, text, fades, FADE.Y)
    expect(a.shown).not.toBe(b.shown)
    const [ax, by] = alignAxes(a, b, fades, FADE.X, FADE.Y)
    expect(ax.shown).toBe(by.shown)
    expect(Array.from(ax.rungs.subarray(0, ax.shown))).toEqual(Array.from(by.rungs.subarray(0, by.shown)))
    expect(Array.from(fades.subarray(FADE.X, FADE.X + TICK_LEVELS))).toEqual(Array.from(fades.subarray(FADE.Y, FADE.Y + TICK_LEVELS)))
  })

  it('keeps the end labels of a bottom axis inside the data width, holding no room past it', async () => {
    const input = showInput({ legend: null, colorbar: null, x: { side: 'bottom', format: 'number', lo: 0, hi: 123456, scale: 0, title: '' } })
    for (const [w, h] of [[360, 240], [480, 320]] as const) {
      const { img, placement } = await still(`end-labels-${w}`, input, w, h, 1)
      const data = boxOf(placement, BOX.DATA)
      const band = boxOf(placement, BOX.BOTTOM)
      // DATA reaches the side pad on the right: no room is held for a label there.
      expect(data.x + data.w, `right at ${w}`).toBeCloseTo(w - PAD_SIDE, 6)
      expect(inkIn(img, { x: data.x + data.w + 1, y: band.y + 4, w: w - data.x - data.w - 1, h: band.h - 4 }), `past the right at ${w}`).toBe(0)
      expect(inkIn(img, { x: data.x, y: band.y + 4, w: data.w, h: band.h - 4 }), `labels at ${w}`).toBeGreaterThan(100)
    }
  })
})

describe('chrome: the frame under zoom', () => {
  const zooms = Array.from({ length: 121 }, (_, i) => 0.6 + i * 0.01)

  it('centres an aspect-held DATA in its room and moves its edges outward only', () => {
    for (const [W, H, a] of [[720, 480, 16 / 9], [720, 560, 1], [480, 900, 0.6]] as const) {
      const input = showInput({ aspect: a })
      const d = decideShow(input, { width: W, height: H, text })
      let prev: { x: number; y: number; w: number; h: number } | null = null
      for (const z of zooms) {
        const cs = contentScaleAt(z)
        const boxes = placedAt(d.frame, W * z, H * z, cs)
        const data = boxOf(boxes, BOX.DATA)
        expect(data.h, `DATA at ${W} by ${H}, zoom ${z}`).toBeGreaterThan(20)
        expect(data.w / data.h).toBeCloseTo(a, 4)
        if (prev !== null) {
          // In plot units (box over plot size), an edge never comes back.
          const s = (v: number, k: number) => v / k
          expect(s(data.x, W * z)).toBeLessThanOrEqual(s(prev.x, W * (z - 0.01)) + 1e-6)
          expect(s(data.x + data.w, W * z)).toBeGreaterThanOrEqual(s(prev.x + prev.w, W * (z - 0.01)) - 1e-6)
        }
        prev = data
      }
    }
  })

  it('stands a capped DATA at the top with the legend right under its axis', () => {
    const input = showInput({ maxDataHeight: 160 })
    const d = decideShow(input, { width: 720, height: 900, text })
    const boxes = placedAt(d.frame, 720, 900, 1)
    const data = boxOf(boxes, BOX.DATA)
    const legend = boxOf(boxes, BOX.LEGEND)
    const bottom = boxOf(boxes, BOX.BOTTOM)
    expect(data.h).toBeCloseTo(160, 6)
    // Axis, colour bar band and the gaps, then the legend: no dead band.
    const colorbarBlock = 12 * 1.25 + 3 + 12 + LEGEND_GAP
    expect(legend.y - (bottom.y + bottom.h)).toBeCloseTo(colorbarBlock + LEGEND_GAP, 6)
  })

  it('lets the legend give way to the data before the placeholder shows', () => {
    const input = showInput({ y: null, names: participants(12), minDataHeight: 12 * 14 })
    let cut = 0
    for (let h = 360; h <= 900; h += 8) {
      const d = decideShow(input, { width: 480, height: h, text })
      const boxes = placedAt(d.frame, 480, h, 1)
      const data = boxOf(boxes, BOX.DATA)
      const legend = boxOf(boxes, BOX.LEGEND)
      if (legend.h > 0) expect(data.h, `at ${h}`).toBeGreaterThanOrEqual(input.minDataHeight - 1e-4)
      if ((d.legend?.hidden ?? 0) > 0 && d.fades[FADE.PLACEHOLDER] === 0) cut++
    }
    // Heights where the legend is cut and counted while the data still reads.
    expect(cut).toBeGreaterThan(3)
  })

  it('shows one placeholder form at a time: the text where it fits, else the sign, the zoom-in sign where only the zoom is short', () => {
    const input = showInput({ minDataHeight: 200 })
    const forms = (frame: DecideFrame) => {
      const f = decideShow(input, frame).fades
      return [f[FADE.PLACEHOLDER], f[FADE.PLACEHOLDER_TEXT], f[FADE.PLACEHOLDER_SIGN], f[FADE.PLACEHOLDER_ZOOM]]
    }
    const at = (width: number, height: number, atZoomOne?: { width: number; height: number }): DecideFrame => ({ width, height, text, atZoomOne })
    expect(forms(at(640, 480))).toEqual([0, 0, 0, 0])
    // Too small at zoom 1 too: the text where its block fits, else the sign, never clipped text.
    // The bands give way first: the data reads where it has its least with none of them.
    expect(forms(at(400, 240))).toEqual([0, 0, 0, 0])
    expect(forms(at(400, 200))).toEqual([1, 1, 0, 0])
    expect(forms(at(200, 120))).toEqual([1, 0, 1, 0])
    expect(forms(at(400, 200, { width: 400, height: 200 }))).toEqual([1, 1, 0, 0])
    // Reads at its zoom 1 size: only the zoom is short.
    expect(forms(at(200, 120, { width: 640, height: 480 }))).toEqual([1, 0, 0, 1])
    // Too small at zoom 1 as well: zooming in would not help.
    expect(forms(at(200, 120, { width: 400, height: 200 }))).toEqual([1, 0, 1, 0])
  })

  it('gives the bands way to the data below its least size, their labels faded and the data alone at the last', () => {
    const input = showInput({ minDataHeight: 120 })
    let given = 0
    let colorbarOnly = 0
    for (let h = 400; h >= 140; h -= 8) {
      const d = decideShow(input, { width: 480, height: h, text })
      const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
      placeShow(d, 480, h, 1, boxes, new Float32Array(PLACE_CHANNELS))
      const colorbar = d.frame.colorbar !== null
      const bottom = d.frame.bottom > 0
      const data = boxOf(boxes, BOX.DATA)
      // DATA holds its least while a band stands, and takes the sheet once they are gone.
      if (bottom) expect(data.h, `at ${h}`).toBeGreaterThanOrEqual(120 - 1e-4)
      if (!bottom) expect(data.y + data.h, `at ${h}`).toBeCloseTo(h - PAD_BOTTOM, 4)
      // The outermost band gives way first, each whole or not at all, and its labels with it.
      if (!bottom) expect(colorbar, `at ${h}`).toBe(false)
      if (!colorbar) colorbarOnly += bottom ? 1 : 0
      expect(d.fades[FADE.COLORBAR], `at ${h}`).toBe(colorbar ? 1 : 0)
      if (!colorbar) expect(d.fades[FADE.TITLE_COLORBAR] + d.fades[FADE.TITLE_COLORBAR + 1], `at ${h}`).toBe(0)
      if (!bottom) {
        given++
        expect(Array.from(d.fades.subarray(FADE.X, FADE.Y)), `at ${h}`).toEqual([0, 0, 0, 0, 0])
        expect(d.fades[FADE.TITLE_BOTTOM] + d.fades[FADE.TITLE_BOTTOM + 1], `at ${h}`).toBe(0)
      }
    }
    expect(given).toBeGreaterThan(3)
    expect(colorbarOnly).toBeGreaterThan(3)
  })

  it('says what the placeholder says to assistive technology, read from the scene', () => {
    const input = showInput({ minDataHeight: 200 })
    const small = plotStill(showKit, input, text, 200, 120, 1)
    const said = placeholderSaid(small.scene, small.placement)
    expect(said).toBe('The plot cannot fit the current height. Either: Extend the height of the plot Show fewer participants')
    const roomy = plotStill(showKit, input, text, 640, 480, 1)
    expect(placeholderSaid(roomy.scene, roomy.placement)).toBeNull()
  })
})

describe('chrome: titles', () => {
  it('shows a title without its qualifiers where the whole one does not fit', () => {
    const title = 'Fixation duration share / % (R = 75; N = 13)'
    const colorbar = { lowText: '0', highText: '9', low: 8, high: 8, below: false, above: false, title: titleRun(text, 'Count'), titleWhole: titleRun(text, 'Count') }
    const layout: FrameLayout = { ...BARE_FRAME, colorbar, titles: { bottom: axisTitle(text, title), left: axisTitle(text, title) } }
    const at = (w: number, h: number) => {
      const fades = new Float32Array(FADE_CHANNELS)
      const f = fitFrame(layout, w, h)
      giveWay(layout, f, fades, w)
      return { fades: Array.from(fades.subarray(FADE.TITLE_BOTTOM, FADE.TITLE_COLORBAR + 2)), leftTitle: f.leftTitle }
    }
    const roomy = at(900, 600)
    expect(roomy.fades).toEqual([1, 0, 1, 0, 1, 0])
    expect(roomy.leftTitle).toBeCloseTo(titleRun(text, title), 6)
    // Narrow: the bottom title loses its qualifiers, the turned one does not fit even without them
    // and shows not at all (a cut title would cut its unit); a title without any stays whole.
    const tight = at(200, 320)
    expect(tight.fades).toEqual([0, 1, 0, 0, 1, 0])
    expect(tight.leftTitle).toBe(0)
    // Low: the bottom title's line would take more than 1 - TITLE_KEEP of DATA's height, so it gives
    // way though it fits across, and a lower plot never takes it back.
    const shown = [400, 300, 200, 160, 120].map(h => at(900, h).fades[0] + at(900, h).fades[1])
    expect(shown[0]).toBe(1)
    expect(shown[shown.length - 1]).toBe(0)
    for (let i = 1; i < shown.length; i++) expect(shown[i]).toBeLessThanOrEqual(shown[i - 1])
  })
})

describe('chrome: names', () => {
  it('shows every name where they all stand, and every k-th of NAME_STRIDES where they crowd', () => {
    const spec = participants(64)
    const fades = new Float32Array(FADE_CHANNELS)
    const roomy = decideNames(spec, 64 * 16, text, fades, FADE.Y)
    expect(roomy.stride).toBe(1)
    expect(fades[FADE.Y]).toBe(1)
    const dense = decideNames(spec, 64 * 4, text, fades, FADE.Y)
    expect(dense.stride).toBeGreaterThan(1)
    expect(NAME_STRIDES).toContain(dense.stride)
    expect(fades[FADE.Y]).toBe(1)
    expect(dense.key).not.toBe(roomy.key)
  })

  it('names the last item at every stride, the one before it giving way only where the two touch, and a finer stride only adds', () => {
    expect(namedItems(31, 4, 5, 14)).toEqual([0, 4, 8, 12, 16, 20, 24, 30])
    expect(namedItems(32, 4, 5, 14)).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 31])
    expect(namedItems(3, 0, 5, 14)).toEqual([])
    for (let n = 1; n <= 80; n++) {
      let before: number[] = []
      for (let pitch = 0.5; pitch <= 16; pitch += 0.25) {
        const items = namedItems(n, nameStride(pitch, 14), pitch, 14)
        // An axis shorter than a line holds one name alone.
        if ((n - 1) * pitch >= 14) expect(items[0]).toBe(0)
        expect(items[items.length - 1]).toBe(n - 1)
        expect(items).toEqual(expect.arrayContaining(before))
        for (let i = 1; i < items.length; i++) expect((items[i] - items[i - 1]) * pitch).toBeGreaterThanOrEqual(14)
        before = items
      }
    }
  })

  it('reserves at most NAME_MAX for a name and a share of the plot', () => {
    const spec = participants(10)
    expect(namesReserve(spec, text)).toBeLessThanOrEqual(NAME_MAX + AXIS_TITLE_GAP + 15 + 1e-9)
    const d = decideShow(showInput({ y: null, names: spec }), { width: 360, height: 400, text })
    const boxes = placedAt(d.frame, 360, 400, 1)
    expect(boxOf(boxes, BOX.LEFT).w).toBeLessThanOrEqual(SIDE_SHARE * 360 + 1e-6)
  })

  it('turns column names with the column width, upright once they have room', () => {
    const spec = aois(24, 'top')
    const input = showInput({ x: null, columns: spec, aspect: 1, legend: null })
    let prev = 0
    let prevTop = -1
    for (let w = 300; w <= 4400; w += 10) {
      const d = decideShow(input, { width: w, height: w, text })
      const channels = new Float32Array(KIT_CHANNEL)
      placeFrame(d, w, w, 1, new Float32Array(BOX_LIMIT * BOX_STRIDE), channels)
      const turn = -channels[CHANNEL.COLUMN_TURN]
      expect(turn).toBeGreaterThanOrEqual(0)
      expect(turn).toBeLessThanOrEqual(Math.PI / 2 + 1e-6)
      // Under one band of names (their reserve standing) a wider plot only turns them less.
      if (w > 300 && d.frame.top === prevTop) expect(turn).toBeLessThanOrEqual(prev + 1e-6)
      prev = turn
      prevTop = d.frame.top
    }
    expect(prev).toBe(0)
  })

  it('answers the name, the index and the legend item under the pointer', () => {
    const input = showInput({ y: null, names: participants(12) })
    const s = plotStill(showKit, input, text, 640, 600, 1, PARKED)
    const d = showKit.decide(input, { width: 640, height: 600, text })
    const left = boxOf(s.placement, BOX.LEFT)
    const data = boxOf(s.placement, BOX.DATA)
    const probe = (x: number, y: number) => showKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x, y }) ?? null
    const row = probe(left.x + 40, data.y + (data.h * 2.5) / 12)
    expect(row?.target).toEqual({ kind: 'name', axis: 0, item: 2 })
    expect(row?.rows).toEqual([])
    expect(row?.toggle).toEqual({ ref: 19, name: 'Participant 3' })
    const legend = boxOf(s.placement, BOX.LEGEND)
    const at = findRegion(s.scene.hitF, s.scene.hitI, LEGEND_REGION + 1)
    const item = probe(legend.x + legend.w / 2 + at[4] + 4, legend.y + at[5] + 8)
    expect(item?.target).toEqual({ kind: 'legend', item: 1 })
    expect(item?.toggle).toEqual({ ref: 8, name: input.legend?.labels[1] })
  })
})

describe('chrome: legend', () => {
  it('counts the items a short legend leaves out', async () => {
    const input = showInput({ minDataHeight: 100 })
    const d = decideShow(input, { width: 480, height: 400, text })
    const hidden = d.legend?.hidden ?? 0
    expect(hidden).toBeGreaterThan(0)
    expect(d.emitKey).toContain(`legend ${d.legend?.columns} ${d.legend?.rows}`)
    const svg = await svgOf(input, 480, 400)
    expect(svg).toContain(`aria-label="+${hidden} more"`)
  })

  it('shows only whole rows, the count as the cell after the last item, at every size of the step', () => {
    const input = showInput({ minDataHeight: 100 })
    let cut = 0
    for (let h = 300; h <= 700; h += 3.25) {
      const s = plotStill(showKit, input, text, 480, h, 1)
      const d = showKit.decide(input, { width: 480, height: steppedSize(h), text })
      // A legend given way to the data shows nothing.
      if (d.frame.legend === null) continue
      const legend = boxOf(s.placement, BOX.LEGEND)
      const hidden = d.legend?.hidden ?? 0
      // Region id, then its offset rect (x0, y0, x1, y1) from the legend's top centre.
      const regions: number[][] = []
      for (let r = 0; r * 3 < s.scene.hitI.length; r++) {
        const id = s.scene.hitI[r * 3]
        if ((id >= LEGEND_REGION && id < LEGEND_REGION + 0x10000) || id === LEGEND_MORE) regions.push([id, ...s.scene.hitF.subarray(r * 8 + 4, r * 8 + 8)])
      }
      // Every region shown ends inside the box: the region reaches half a row pad under its swatches.
      for (const [id, , , , y1] of regions) expect(y1 - 2.5, `${id} at ${h}`).toBeLessThanOrEqual(legend.h + 1e-6)
      const items = regions.filter(r => r[0] !== LEGEND_MORE)
      expect(items.length, `at ${h}`).toBe((input.legend?.labels.length ?? 0) - hidden)
      const more = regions.find(r => r[0] === LEGEND_MORE)
      expect(more !== undefined, `at ${h}`).toBe(hidden > 0)
      if (more !== undefined && items.length > 0) {
        // On the last item's row, after it.
        const last = items[items.length - 1]
        expect(more[2]).toBeCloseTo(last[2], 6)
        expect(more[1]).toBeGreaterThan(last[1])
        cut++
      }
    }
    expect(cut).toBeGreaterThan(3)
  })
})

describe('chrome: stills', () => {
  it('draws the frame with value and time axes, titles and a kit box', async () => {
    const { img, placement } = await still('axes', showInput({ legend: null, colorbar: null }), 480, 320, 2)
    expect(inkIn(img, boxOf(placement, BOX.LEFT))).toBeGreaterThan(200)
    expect(inkIn(img, boxOf(placement, BOX.BOTTOM))).toBeGreaterThan(200)
    expect(inkIn(img, boxOf(placement, BOX.DATA))).toBeGreaterThan(200)
  })

  it('draws names on the left with their title, one dimmed apart', async () => {
    const { img, placement } = await still('names', showInput({ y: null, names: participants(12), legend: null, colorbar: null }), 480, 320, 2, { ...PARKED, highlighted: [2 * 8 + 3] })
    expect(inkIn(img, boxOf(placement, BOX.LEFT))).toBeGreaterThan(400)
  })

  it('draws every k-th name where names are too dense, never order indices', async () => {
    const { img, placement } = await still('names-thinned', showInput({ y: null, names: participants(120), legend: null, colorbar: null }), 480, 320, 2)
    expect(inkIn(img, boxOf(placement, BOX.LEFT))).toBeGreaterThan(200)
    const svg = await svgOf(showInput({ y: null, names: participants(120), legend: null, colorbar: null }), 480, 320)
    expect(svg).not.toContain('order indices')
  })

  it('draws turned column names on top and at the bottom', async () => {
    const top = await still('columns-top', showInput({ x: null, columns: aois(24, 'top'), aspect: 1, legend: null, colorbar: null }), 480, 480, 2)
    expect(inkIn(top.img, boxOf(top.placement, BOX.TOP))).toBeGreaterThan(300)
    // Rows and turned columns together hold their room only from a larger plot.
    const bottom = await still('columns-bottom', showInput({ x: null, y: null, names: participants(24), columns: aois(24, 'bottom'), aspect: 1, legend: null, colorbar: null }), 720, 720, 2)
    expect(inkIn(bottom.img, boxOf(bottom.placement, BOX.BOTTOM))).toBeGreaterThan(300)
    await still('columns-wide', showInput({ x: null, columns: aois(6, 'top'), aspect: 1, legend: null, colorbar: null }), 640, 480, 2)
    const named = await still('columns-bottom-names', showInput({ x: null, y: null, names: participants(8), columns: aois(8, 'bottom'), aspect: 1, legend: null, colorbar: null }), 640, 560, 2)
    expect(inkIn(named.img, boxOf(named.placement, BOX.BOTTOM))).toBeGreaterThan(300)
  })

  it('draws the categorical legend in its colours, and its count when cut', async () => {
    const { img, placement, scene } = await still('legend', showInput({ colorbar: null }), 640, 420, 2)
    const legend = boxOf(placement, BOX.LEGEND)
    expect(inkIn(img, legend)).toBeGreaterThan(400)
    const at = findRegion(scene.hitF, scene.hitI, LEGEND_REGION)
    const x = legend.x + legend.w * 0.5 + (at[4] + 5) * 2
    const y = legend.y + (at[5] + 2.5 + 5) * 2
    near(pixel(img, x, y), cssBytes(AOI[0]), 2)
    await still('legend-more', showInput({ minDataHeight: 100 }), 480, 400, 2)
  })

  it('dims the legend items not highlighted', async () => {
    const plain = await still('tint-off', showInput({ colorbar: null }), 640, 420, 2)
    const lit = await still('tint-on', showInput({ colorbar: null }), 640, 420, 2, { ...PARKED, highlighted: [8] })
    const legend = boxOf(plain.placement, BOX.LEGEND)
    const swatch = (item: number) => {
      const at = findRegion(plain.scene.hitF, plain.scene.hitI, LEGEND_REGION + item)
      return [legend.x + legend.w * 0.5 + (at[4] + 5) * 2, legend.y + (at[5] + 2.5 + 5) * 2] as const
    }
    near(pixel(lit.img, ...swatch(1)), pixel(plain.img, ...swatch(1)), 1)
    const c = cssBytes(AOI[0])
    near(pixel(lit.img, ...swatch(0)), c.map(v => v + (255 - v) * 0.85), 2)
  })

  it('draws the slim gradient bar centred on the plot with its ends and caps', async () => {
    const { img, placement } = await still('colorbar', showInput({ legend: null, aspect: 1 }), 480, 400, 2)
    const bar = boxOf(placement, BOX.COLORBAR)
    expect(bar.w).toBeGreaterThan(60)
    near(pixel(img, bar.x + 2, bar.y + bar.h / 2), cssBytes('#f7fbff'), 3)
    near(pixel(img, bar.x + bar.w / 2, bar.y + bar.h / 2), cssBytes('#6baed6'), 3)
    near(pixel(img, bar.x + bar.w - 2, bar.y + bar.h / 2), cssBytes('#08306b'), 3)
    near(pixel(img, bar.x + bar.w + 15, bar.y + bar.h / 2), cssBytes('#d62728'), 2)
    // The bar with its values and cap: one group centred on the plot (on the ink, which stands centred).
    const band = decideColorbar(colorbarSpec(), text)
    const from = bar.x - (band.low + 6) * 2
    const to = bar.x + bar.w + (band.high + 6 + 15) * 2
    expect((from + to) / 2).toBeCloseTo(480, 3)
    expect(inkIn(img, { x: bar.x - 80, y: bar.y - 8, w: 70, h: bar.h + 16 })).toBeGreaterThan(20)
  })

  it('draws the time cursor and the ring', async () => {
    const state: ShowState = { ...PARKED, cursor: 3000 }
    const parked = await still('cursor-parked', showInput({ legend: null, colorbar: null }), 480, 320, 2)
    const { img, placement } = await still('cursor', showInput({ legend: null, colorbar: null }), 480, 320, 2, state)
    expect(inkIn(img, boxOf(placement, BOX.DATA))).toBeGreaterThan(inkIn(parked.img, boxOf(parked.placement, BOX.DATA)))
  })

  it('tints the whole sheet for the placeholder and says why', async () => {
    const { img, placement } = await still('placeholder', showInput({ minDataHeight: 10000 }), 360, 240, 2)
    // The tint has the sheet's rounded corners: the samples stand past the radius.
    near(pixel(img, 40, 2), cssBytes('#fff5d6'), 1)
    near(pixel(img, placement.width - 40, placement.height - 3), cssBytes('#fff5d6'), 1)
    near(pixel(img, 3, placement.height - 36), cssBytes('#fff5d6'), 1)
    let dark = 0
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (pixel(img, x, y)[2] < 120) dark++
    expect(dark).toBeGreaterThan(300)
  })

  it('writes an SVG with axis groups, ticks and legend entries', async () => {
    const svg = await svgOf(showInput(), 640, 420)
    expect(svg).toContain('data-role="axis-x"')
    expect(svg).toContain('data-role="axis-y"')
    expect(svg).toContain('data-role="legend-entry"')
    expect(svg).toContain('aria-label="Time / s"')
  })
})

/** The floats of the hit region with an id: unit rect then offset rect. */
function findRegion(hitF: Float32Array, hitI: Uint32Array, id: number): Float32Array {
  for (let r = 0; r * 3 < hitI.length; r++) if (hitI[r * 3] === id) return hitF.subarray(r * 8, r * 8 + 8)
  throw new Error(`no region ${id}`)
}


describe('chrome: labels kept inside their room', () => {
  it('moves an end tick label in to stand whole while its tick is in the room, and lets it leave with the tick', () => {
    const b = createSceneBuilder(text)
    const ink = b.colors(Float32Array.of(0, 0, 0, 1))
    b.box(0, ROLE.PLOT)
    b.box(1, ROLE.AXIS_X, 0)
    b.scale(0, 0, ticksPerUnitFor(20000, TIME_TICKS_PER_MS), 0, 20000)
    b.clip(1, true, true)
    b.label('20 000', FACE.REGULAR, 12, 1, 20000, 1, 0, 14, ink, 0.5)
    b.plain()
    const scene = b.finish()
    const placement = createPlacement(scene)
    const cs = 1.5
    placement.contentScale = cs
    placement.boxes.set([0, 0, 600, 200], 0)
    placement.boxes.set([60, 20, 420, 120], BOX_STRIDE)
    const F = scene.markF
    const out = new Float64Array(4)
    let before = NaN
    let inside = 0
    let left = 0
    // The window slides so that the tick at 20 000 moves from inside the box out past its right edge.
    for (let origin = 0; origin <= 12000; origin += 25) {
      placement.view[0] = origin
      placement.view[1] = 10000
      markPoints(scene, placement, 0, out)
      const start = out[0] + (F[P2] + F[O1Y]) * cs
      const end = out[0] + (F[P3] + F[O1Y]) * cs
      const tick = 60 + ((20000 - origin) / 10000) * 420
      if (tick <= 480) {
        expect(start, `at ${origin}`).toBeGreaterThanOrEqual(60 - 1e-6)
        expect(end, `at ${origin}`).toBeLessThanOrEqual(480 + 1e-6)
        inside++
      } else {
        // Past the edge it keeps the move it had there: it ends at its tick, as it ended at the edge.
        expect(end - tick, `at ${origin}`).toBeCloseTo(0, 6)
        left++
      }
      if (!Number.isNaN(before)) expect(Math.abs(out[0] - before), `at ${origin}`).toBeLessThanOrEqual((25 / 10000) * 420 + 1e-6)
      before = out[0]
    }
    expect(inside).toBeGreaterThan(10)
    expect(left).toBeGreaterThan(10)
    expect(keepInside(70, 60, 480, -20, 20)).toBe(10)
    expect(keepInside(470, 60, 480, -20, 20)).toBe(-10)
    expect(keepInside(500, 60, 480, -20, 20)).toBe(-20)
  })
})
