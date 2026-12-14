import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { highlightRef, type HighlightRef } from '$lib/data/highlightRef'
import {
  FADE_COMPACT, FADE_SPACIOUS, scarfSceneKit,
  type ScarfSceneHit, type ScarfSceneState,
} from '$lib/plots/scarf/core/sceneKit'
import { paintedPieces, prepareScarf } from '$lib/plots/scarf/core/scenePrepare'
import { highlightRings } from '$lib/plots/scarf/core/sceneRings'
import { rowGeometry, rowPx } from '$lib/plots/scarf/core/sceneRows'
import { deriveScarfView, getScarfData, type ScarfInput } from '$lib/plots/scarf/core/view'
import type { ScarfData, ScarfGazeSource, ScarfPlotSettings, ScarfStyleItem } from '$lib/plots/scarf/types'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { checkKit } from '$lib/render/kit/rules'
import { render } from '$lib/render/kit/render'
import { plotStill } from '$lib/render/kit/still'
import { drawn } from './refusal'
import type { PlotPlacement } from '$lib/render/placement'
import { BOX_STRIDE, HEAD, MARK, SPAN_WEIGHT_STEPS, MARK_I_STRIDE, ROLE, SEM_ROLE, SEMANTIC_STRIDE, SPAN_ROW_STRIDE, headBox, headKind, type Scene } from '$lib/render/scene'
import { BOX, FADE } from '$lib/render/chrome/frame'
import { PAD_BOTTOM, PAD_SIDE, parseCssColor } from '$lib/render/chrome/tokens'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { makeTestEngine } from '../helpers/testEngine'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set KIT_SHOTS to a folder to keep the PNGs this file renders. */
const SHOTS = process.env.KIT_SHOTS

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

const SETTINGS: ScarfPlotSettings = { stimulusId: 1, timeline: 'absolute', timelineStart: 0, timelineEnd: 0 }

/** The host's state with nothing hovered, highlighted, under the PLOT CURSOR or playing. */
const QUIET: ScarfSceneState = { hover: null, highlights: [], cursor: { times: [], participants: [] }, playback: { time: null, playing: false, trail: 0 } }

function inputOf(data: ScarfData, settings: ScarfPlotSettings = SETTINGS): ScarfInput {
  return {
    data,
    settings,
    getTooltipContent: (pid, order, drawnAs) => [{ key: 'Segment', value: `${pid}:${order}:${drawnAs}` }],
  }
}

// ---------------------------------------------------------------------------------------------
// Inputs: the app's own transform over a small engine, and a seeded synthetic study
// ---------------------------------------------------------------------------------------------

/** Two participants over [0, 400] ms; participant 0 has one event [50, 150] (tests/scarfKit.test.ts). */
function engineData(withEvents: boolean, settings: ScarfPlotSettings = SETTINGS): ScarfData {
  const engine = makeTestEngine([[], [
    [[0, 100, FIXATION_CATEGORY_ID, 1], [110, 210, 1], [220, 400, FIXATION_CATEGORY_ID, 2]],
    [[0, 200, FIXATION_CATEGORY_ID, 2], [300, 400, FIXATION_CATEGORY_ID]],
  ]], {
    aoiData: [[], [null, ['A1', 'A1', '#e41a1c'], ['A2', 'A2', '#377eb8']]],
    aoiOrderVector: [[], [1, 2]],
    categories: [['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#cccccc']],
    ...(withEvents
      ? { eventData: [[], [['Ev', 'Ev', '#3366cc']]], eventOrderVector: [[], [0]], events: [[], [[[50, 100], []]]] }
      : {}),
  })
  const data = getScarfData(engine, settings)
  if (!data) throw new Error('no scarf data')
  return data
}

const AOI_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324']
const SACCADE = 1

interface SynthOptions {
  rows: number
  perRow: number
  aois: number
  events: boolean
  /** Row 1 shows its window in two pieces (covered time): rows are then laid out in unit space. */
  pieces: boolean
  longNames: boolean
  /** Most AOIs one fixation is in at once (default 2). */
  slices?: number
}

/** A seeded study: fixations in one or two AOIs, saccades, No AOI, two event channels in lanes, points. */
function synthData(seed: number, o: SynthOptions): ScarfData {
  const r = rng(seed)
  const K = o.aois
  const aoi = (i: number, name: string, color: string): ScarfStyleItem => ({ identifier: highlightRef('aoi', i), name, color })
  const aoiItems = [...Array.from({ length: K }, (_, i) => aoi(i, `AOI ${i + 1}`, AOI_COLORS[i % AOI_COLORS.length])), aoi(-1, 'No AOI', '#a0a0a0')]
  const category: ScarfStyleItem[] = [{ identifier: highlightRef('category', SACCADE), name: 'Saccade', color: '#555555' }]
  const event: ScarfStyleItem[] = o.events
    ? [{ identifier: highlightRef('event', 0), name: 'Task start', color: '#d6336c' }, { identifier: highlightRef('event', 1), name: 'Speech', color: '#0b7285' }]
    : []
  const styleCount = aoiItems.length + category.length + event.length
  const eventBase = aoiItems.length + category.length
  const startMs: number[] = []
  const endMs: number[] = []
  const cat: number[] = []
  const sliceStart: number[] = [0]
  const sliceStyles: number[] = []
  const ranges: [number, number][] = []
  for (let p = 0; p < o.rows; p++) {
    const first = startMs.length
    let t = r() * 80
    for (let k = 0; k < o.perRow; k++) {
      const fixation = k % 2 === 0
      const d = fixation ? 120 + r() * 380 : 20 + r() * 40
      startMs.push(t)
      endMs.push(t + d)
      cat.push(fixation ? FIXATION_CATEGORY_ID : SACCADE)
      if (fixation) {
        const u = r()
        const a = Math.floor(r() * K)
        const b = Math.floor(r() * K)
        const many = Array.from(new Set(Array.from({ length: 1 + Math.floor(r() * (o.slices ?? 2)) }, () => Math.floor(r() * K)))).sort((x, y) => x - y)
        const slices = o.slices !== undefined ? many : u < 0.12 ? [K] : u < 0.3 && a !== b ? [Math.min(a, b), Math.max(a, b)] : [a]
        sliceStyles.push(...slices)
      }
      sliceStart.push(sliceStyles.length)
      t += d + (r() < 0.05 ? 400 : 0)
    }
    ranges.push([first, startMs.length])
  }
  const max = Math.max(...endMs)
  const projOffsets = new Uint32Array(o.rows + 1)
  const pieces: number[] = []
  const projScale = new Float32Array(o.rows)
  for (let p = 0; p < o.rows; p++) {
    projOffsets[p] = pieces.length / 3
    if (o.pieces && p === 1) {
      const scale = 1 / (max - max / 4)
      pieces.push(0, max / 4, 0, max / 2, max, (max / 4) * scale)
      projScale[p] = scale
    } else {
      pieces.push(0, max, 0)
      projScale[p] = 1 / max
    }
  }
  projOffsets[o.rows] = pieces.length / 3

  // The transpose of the slices (resolvedOccStart, resolvedOccSlot), as the transformer builds it.
  const P = o.rows
  const occCount = new Uint32Array(styleCount * P + 1)
  const occ: number[][] = Array.from({ length: styleCount * P }, () => [])
  for (let p = 0; p < P; p++) {
    for (let i = ranges[p][0]; i < ranges[p][1]; i++) {
      if (cat[i] !== FIXATION_CATEGORY_ID) occ[(K + 1) * P + p].push(i)
      else for (let s = sliceStart[i]; s < sliceStart[i + 1]; s++) occ[sliceStyles[s] * P + p].push(i)
    }
  }
  const occSlot: number[] = []
  for (let b = 0; b < styleCount * P; b++) {
    occCount[b] = occSlot.length
    occSlot.push(...occ[b])
  }
  occCount[styleCount * P] = occSlot.length

  // Events: per row a few intervals of each channel and a point, in lanes (greedy, first free).
  const buckets: number[][] = Array.from({ length: styleCount }, () => [])
  let concurrency = 0
  if (o.events) {
    for (let p = 0; p < P; p++) {
      const evs: { s: number; a: number; b: number; point: boolean }[] = []
      for (let c = 0; c < 2; c++) {
        let t = r() * max * 0.2
        while (t < max * 0.9) {
          const d = 200 + r() * 1500
          evs.push({ s: eventBase + c, a: t, b: Math.min(t + d, max), point: false })
          t += d + 300 + r() * 2500
        }
      }
      evs.push({ s: eventBase, a: max * (0.3 + 0.4 * r()), b: 0, point: true })
      evs.sort((x, y) => x.a - y.a)
      const laneEnds: number[] = []
      for (const e of evs) {
        const end = e.point ? e.a : e.b
        let lane = laneEnds.findIndex(x => x < e.a)
        if (lane < 0) {
          lane = laneEnds.length
          laneEnds.push(end)
        } else laneEnds[lane] = end
        buckets[e.s].push(e.a / max, p, e.point ? 0 : (e.b - e.a) / max, lane, e.point ? 1 : 0)
      }
      concurrency = Math.max(concurrency, laneEnds.length)
    }
  }

  const participantIds = Array.from({ length: P }, (_, p) => 200 + p)
  const gazeSource: ScarfGazeSource = {
    reader: {
      startMs: Float64Array.from(startMs),
      endMs: Float64Array.from(endMs),
      category: Uint32Array.from(cat),
      range: (_s, pid) => ({ startIndex: ranges[pid - 200][0], endIndex: ranges[pid - 200][1] }),
    },
    participantIds,
    stimulusId: 1,
    isOrdinal: false,
    projOffsets,
    projPieces: Float64Array.from(pieces),
    projScale,
    categoryStyleIdxMap: Int16Array.of(-1, K + 1),
    resolvedSlotBase: Int32Array.from(ranges.map(([a]) => a)),
    resolvedSliceStart: Uint32Array.from(sliceStart),
    resolvedSliceStyles: Int16Array.from(sliceStyles),
    resolvedOccStart: occCount,
    resolvedOccSlot: Uint32Array.from(occSlot),
  }
  const name = (p: number) => (o.longNames && p % 3 === 0 ? `Participant ${p + 1} of the second recording session` : `P${String(p + 1).padStart(2, '0')}`)
  const all = [...aoiItems, ...category, ...event]
  return {
    id: 1,
    stimulusId: 1,
    participants: participantIds.map((id, p) => ({ id, label: name(p), width: 1 })),
    timeline: { minValue: 0, maxValue: max },
    stylingAndLegend: { aoi: aoiItems, category, event, shown: [] },
    legendData: {
      groups: [
        { title: 'Fixations', items: aoiItems.map(i => ({ ...i, styleType: 'fixation' as const })) },
        { title: 'Non-fixations', items: category.map(i => ({ ...i, styleType: 'nonFixation' as const })) },
        ...(o.events ? [{ title: 'Events', items: event.map(i => ({ ...i, styleType: 'event' as const })) }] : []),
      ],
    },
    listed: new Set(all.map(i => i.identifier)),
    visualEventBuckets: buckets.map(b => Float32Array.from(b)),
    gazeSource,
    isOverlay: o.events,
    eventZoneConcurrency: concurrency,
  }
}

const SMALL = engineData(true)
const DENSE = synthData(11, { rows: 26, perRow: 60, aois: 8, events: true, pieces: false, longNames: true })
const TALL = synthData(14, { rows: 44, perRow: 80, aois: 6, events: false, pieces: false, longNames: true })
const PIECES = synthData(12, { rows: 6, perRow: 30, aois: 4, events: false, pieces: true, longNames: false })

// ---------------------------------------------------------------------------------------------
// Helpers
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

function cssBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  return Array.from(out, v => Math.round(v * 255))
}

function near(actual: number[], expected: number[], tolerance: number): void {
  for (let k = 0; k < 3; k++) expect(Math.abs(actual[k] - expected[k]), `channel ${k} of ${actual} against ${expected}`).toBeLessThanOrEqual(tolerance)
}

function boxOf(p: PlotPlacement, b: number): { x: number; y: number; w: number; h: number } {
  const o = b * BOX_STRIDE
  return { x: p.boxes[o], y: p.boxes[o + 1], w: p.boxes[o + 2], h: p.boxes[o + 3] }
}

async function still(name: string, input: ScarfInput, width: number, height: number, scale = 2, state: ScarfSceneState = QUIET) {
  const s = plotStill(scarfSceneKit, input, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true })
    writeFileSync(join(SHOTS, `${name}.png`), png)
  }
  return { img: decodePng(png), ...s }
}

/** Device x of a time on a shared row, and the centre of row p's bar (spacious layout unless compact). */
function rowsPoint(input: ScarfInput, p: PlotPlacement, row: number, t: number, compact = false): [number, number] {
  const prep = prepareScarf(input.data)
  const rows = boxOf(p, BOX.DATA)
  const { minValue, maxValue } = input.data.timeline
  const g = rowGeometry(prep.overlay, prep.lanes, compact)
  const pitch = rows.h / prep.n / p.contentScale
  const cy = rowPx(g, (g.barTop + g.barBottom) / 2, 0, pitch) * p.contentScale
  return [rows.x + ((t - minValue) / (maxValue - minValue)) * rows.w, rows.y + row * (rows.h / prep.n) + cy]
}

function kinds(scene: Scene): Map<number, number> {
  const out = new Map<number, number>()
  for (let m = 0; m < scene.markCount; m++) {
    const head = scene.markI[m * MARK_I_STRIDE + HEAD]
    if (headBox(head) !== BOX.DATA && headBox(head) !== BOX.UNIT) continue
    out.set(headKind(head), (out.get(headKind(head)) ?? 0) + 1)
  }
  return out
}

function semanticCount(scene: Scene, role: number): number {
  let n = 0
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role) n++
  return n
}

// ---------------------------------------------------------------------------------------------
// Hits at data points, against answers recorded from the canvas kit this kit replaced
// ---------------------------------------------------------------------------------------------

type Probe = { row: number; xn: number; at: 'bar' | number }
type Answer = { row: number; rows: readonly { key: string; value: string }[] }

/**
 * Recorded answers over one probe set: how many probes, how many hit and missed, how many hits
 * carry no tooltip rows (a gap in a row), and the exact answer at chosen probes, given as
 * [probe index, probe row, probe place, answer]. The chosen probes cover every kind: a fixation
 * on the bar, a non-fixation segment, an event lane, and gaps.
 */
interface RecordedAnswers {
  probes: number
  hits: number
  misses: number
  empty: number
  at: [number, number, 'bar' | number, Answer][]
}

/** The kit's answer at each data point: row, time (or the row's normalized x), and a y inside the row. */
function answersAt(input: ScarfInput, probes: Probe[], w = 900, h = 600): (Answer | null)[] {
  const s = plotStill(scarfSceneKit, input, text, w, h, 1)
  const d = drawn(scarfSceneKit.decide(input, { width: w, height: h, text }))
  const prep = prepareScarf(input.data)
  const rows = boxOf(s.placement, BOX.DATA)
  const pitch = rows.h / prep.n
  const g = rowGeometry(prep.overlay, prep.lanes, d.compact)
  return probes.map(({ row, xn, at }) => {
    const y = at === 'bar'
      ? rows.y + row * pitch + rowPx(g, (g.barTop + g.barBottom) / 2, 0, pitch)
      : rows.y + row * pitch + rowPx(g, g.laneTop + (at + 0.5) * g.laneShare, g.laneOffset + (at + 0.5) * g.laneFixed, pitch)
    const hit = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x: rows.x + xn * rows.w, y }) ?? null
    return hit === null ? null : { row: 'row' in hit.target ? hit.target.row : -1, rows: hit.rows }
  })
}

/** Checks the kit's answers over a probe set against the recorded ones. */
function expectAnswers(input: ScarfInput, probes: Probe[], recorded: RecordedAnswers, w = 900, h = 600): void {
  const got = answersAt(input, probes, w, h)
  expect(got.length).toBe(recorded.probes)
  expect(got.filter(a => a !== null).length).toBe(recorded.hits)
  expect(got.filter(a => a === null).length).toBe(recorded.misses)
  expect(got.filter(a => a !== null && a.rows.length === 0).length).toBe(recorded.empty)
  for (const [k, row, at, answer] of recorded.at) {
    expect([probes[k].row, probes[k].at], `probe ${k}`).toEqual([row, at])
    expect(got[k], `answer at probe ${k}: row ${row}, x ${probes[k].xn}, ${at}`).toEqual(answer)
  }
}

const SMALL_ANSWERS: RecordedAnswers = {
  probes: 206,
  hits: 206,
  misses: 0,
  empty: 29,
  at: [
    [0, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:0:A1' }] }],
    [1, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:1:' }] }],
    [6, 1, 0, { row: 1, rows: [{ key: 'Segment', value: '1:1:Outside' }] }],
    [8, 0, 0, { row: 0, rows: [{ key: 'Segment', value: '0:1:' }] }],
    [9, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
    [16, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
    [24, 1, 0, { row: 1, rows: [] }],
    [42, 1, 'bar', { row: 1, rows: [] }],
    [51, 1, 0, { row: 1, rows: [] }],
    [69, 1, 'bar', { row: 1, rows: [] }],
    [81, 1, 'bar', { row: 1, rows: [{ key: 'Segment', value: '1:0:A2' }] }],
    [103, 1, 'bar', { row: 1, rows: [] }],
    [111, 0, 0, { row: 0, rows: [{ key: 'Segment', value: '0:2:A2' }] }],
    [120, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
    [137, 0, 0, { row: 0, rows: [] }],
    [150, 1, 'bar', { row: 1, rows: [] }],
    [193, 1, 0, { row: 1, rows: [] }],
    [201, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:1:' }] }],
    [204, 1, 0, { row: 1, rows: [{ key: 'Segment', value: '1:0:A2' }] }],
    [205, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
  ],
}

const ORDINAL_ANSWERS: RecordedAnswers = {
  probes: 205,
  hits: 205,
  misses: 0,
  empty: 31,
  at: [
    [0, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:0:A1' }] }],
    [1, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:1:' }] }],
    [23, 1, 'bar', { row: 1, rows: [] }],
    [28, 1, 'bar', { row: 1, rows: [] }],
    [88, 1, 'bar', { row: 1, rows: [] }],
    [107, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:1:' }] }],
    [203, 1, 'bar', { row: 1, rows: [] }],
    [204, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:0:A1' }] }],
  ],
}

const RELATIVE_ANSWERS: RecordedAnswers = {
  probes: 206,
  hits: 206,
  misses: 0,
  empty: 33,
  at: [
    [0, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:0:A1' }] }],
    [1, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '0:1:' }] }],
    [5, 1, 0, { row: 1, rows: [{ key: 'Segment', value: '1:0:A2' }] }],
    [6, 1, 0, { row: 1, rows: [{ key: 'Segment', value: '1:0:A2' }] }],
    [11, 1, 0, { row: 1, rows: [] }],
    [15, 1, 'bar', { row: 1, rows: [] }],
    [16, 1, 'bar', { row: 1, rows: [] }],
    [38, 1, 0, { row: 1, rows: [] }],
    [41, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
    [51, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
    [73, 1, 'bar', { row: 1, rows: [] }],
    [98, 1, 0, { row: 1, rows: [] }],
    [103, 0, 0, { row: 0, rows: [{ key: 'Segment', value: '0:2:A2' }] }],
    [120, 1, 'bar', { row: 1, rows: [{ key: 'Segment', value: '1:0:A2' }] }],
    [135, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
    [196, 1, 0, { row: 1, rows: [] }],
    [200, 1, 'bar', { row: 1, rows: [] }],
    [203, 1, 'bar', { row: 1, rows: [{ key: 'Segment', value: '1:0:A2' }] }],
    [204, 1, 0, { row: 1, rows: [{ key: 'Segment', value: '1:1:Outside' }] }],
    [205, 0, 0, { row: 0, rows: [{ key: 'Participant', value: 'P0' }, { key: 'Event', value: 'Ev' }, { key: 'Start', value: '50 ms' }, { key: 'End', value: '150 ms' }, { key: 'Duration', value: '100 ms' }] }],
  ],
}

const DENSE_ANSWERS: RecordedAnswers = {
  probes: 2237,
  hits: 2237,
  misses: 0,
  empty: 72,
  at: [
    [0, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '200:0:AOI 5' }] }],
    [1, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '200:1:' }] }],
    [861, 14, 'bar', { row: 14, rows: [{ key: 'Segment', value: '214:21:' }] }],
    [1560, 24, 0, { row: 24, rows: [{ key: 'Segment', value: '224:22:AOI 7' }] }],
    [1561, 6, 2, { row: 6, rows: [{ key: 'Segment', value: '206:36:AOI 4' }] }],
    [1563, 9, 'bar', { row: 9, rows: [] }],
    [1565, 19, 'bar', { row: 19, rows: [] }],
    [1577, 7, 1, { row: 7, rows: [{ key: 'Participant', value: 'P08' }, { key: 'Event', value: 'Task start' }, { key: 'Start', value: '10079 ms' }, { key: 'End', value: '10290 ms' }, { key: 'Duration', value: '210 ms' }] }],
    [1579, 20, 1, { row: 20, rows: [{ key: 'Participant', value: 'P21' }, { key: 'Event', value: 'Speech' }, { key: 'Start', value: '10662 ms' }, { key: 'End', value: '11482 ms' }, { key: 'Duration', value: '820 ms' }] }],
    [1583, 4, 2, { row: 4, rows: [] }],
    [1602, 20, 1, { row: 20, rows: [] }],
    [1713, 4, 'bar', { row: 4, rows: [] }],
    [1740, 19, 1, { row: 19, rows: [] }],
    [1756, 21, 1, { row: 21, rows: [{ key: 'Segment', value: '221:8:AOI 4' }] }],
    [1950, 11, 1, { row: 11, rows: [{ key: 'Segment', value: '211:22:AOI 6' }] }],
    [1957, 19, 'bar', { row: 19, rows: [] }],
    [1958, 20, 'bar', { row: 20, rows: [{ key: 'Segment', value: '220:54:AOI 8' }] }],
    [1959, 20, 2, { row: 20, rows: [] }],
    [2077, 20, 0, { row: 20, rows: [{ key: 'Participant', value: 'P21' }, { key: 'Event', value: 'Task start' }, { key: 'Start', value: '333 ms' }, { key: 'End', value: '553 ms' }, { key: 'Duration', value: '220 ms' }] }],
    [2236, 25, 0, { row: 25, rows: [{ key: 'Participant', value: 'P26' }, { key: 'Event', value: 'Speech' }, { key: 'Start', value: '11840 ms' }, { key: 'End', value: '12136 ms' }, { key: 'Duration', value: '295 ms' }] }],
  ],
}

const PIECES_ANSWERS: RecordedAnswers = {
  probes: 380,
  hits: 380,
  misses: 0,
  empty: 69,
  at: [
    [0, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '200:0:AOI 4' }] }],
    [1, 0, 'bar', { row: 0, rows: [{ key: 'Segment', value: '200:1:' }] }],
    [48, 1, 'bar', { row: 1, rows: [] }],
    [49, 1, 'bar', { row: 1, rows: [] }],
    [167, 5, 'bar', { row: 5, rows: [{ key: 'Segment', value: '205:17:' }] }],
    [258, 1, 'bar', { row: 1, rows: [] }],
    [377, 0, 'bar', { row: 0, rows: [] }],
    [379, 4, 'bar', { row: 4, rows: [{ key: 'Segment', value: '204:8:AOI 4' }] }],
  ],
}

/** Probes at every segment's middle and at seeded random places, on bars and in lanes. */
function probesOf(data: ScarfData, seed: number, count: number) {
  const r = rng(seed)
  const gs = data.gazeSource
  const out: Probe[] = []
  for (let p = 0; p < gs.participantIds.length; p++) {
    const { startIndex, endIndex } = gs.reader.range(gs.stimulusId, gs.participantIds[p])
    const k = gs.projOffsets[p] * 3
    for (let i = startIndex; i < endIndex; i++) {
      const a = gs.isOrdinal ? i - startIndex : gs.reader.startMs[i]
      const b = gs.isOrdinal ? i - startIndex + 1 : gs.reader.endMs[i]
      const xn = gs.projPieces[k + 2] + ((a + b) / 2 - gs.projPieces[k]) * gs.projScale[p]
      if (xn > 0.001 && xn < 0.999) out.push({ row: p, xn, at: 'bar' })
    }
  }
  const lanes = data.eventZoneConcurrency ?? 0
  for (let i = 0; i < count; i++) {
    const row = Math.floor(r() * gs.participantIds.length)
    out.push({ row, xn: 0.002 + r() * 0.996, at: lanes > 0 && r() < 0.5 ? Math.floor(r() * lanes) : 'bar' })
  }
  for (let s = 0; s < data.visualEventBuckets.length; s++) {
    const b = data.visualEventBuckets[s]
    for (let i = 0; i < b.length; i += 5) out.push({ row: b[i + 1], xn: b[i] + b[i + 2] / 2, at: b[i + 3] })
  }
  return out
}

// ---------------------------------------------------------------------------------------------

describe('scarf scene kit: the rules', () => {
  it('keeps every kit rule with events, legend and names', () => {
    expect(checkKit(scarfSceneKit, inputOf(SMALL), text)).toEqual([])
    expect(checkKit(scarfSceneKit, inputOf(DENSE), text)).toEqual([])
  }, 120_000)

  it('keeps every kit rule on ordinal, relative, windowed and pieced timelines', () => {
    expect(checkKit(scarfSceneKit, inputOf(engineData(false, { ...SETTINGS, timeline: 'ordinal' }), { ...SETTINGS, timeline: 'ordinal' }), text)).toEqual([])
    const relative = { ...SETTINGS, timeline: 'relative' as const }
    expect(checkKit(scarfSceneKit, inputOf(engineData(true, relative), relative), text)).toEqual([])
    const ranged = { ...SETTINGS, timelineStart: 100, timelineEnd: 300 }
    expect(checkKit(scarfSceneKit, inputOf(engineData(true, ranged), ranged), text)).toEqual([])
    expect(checkKit(scarfSceneKit, inputOf(PIECES), text)).toEqual([])
  }, 120_000)

  it('keeps every kit rule for the no-range placeholder', () => {
    const empty: ScarfData = { ...SMALL, participants: [], leftOut: { count: 2, reason: 'no Task start' }, gazeSource: { ...SMALL.gazeSource, participantIds: [], projOffsets: Uint32Array.of(0), projScale: new Float32Array(0), resolvedSlotBase: new Int32Array(0) } }
    const input = inputOf(empty)
    expect(checkKit(scarfSceneKit, input, text)).toEqual([])
    const s = plotStill(scarfSceneKit, input, text, 400, 300, 1)
    expect(semanticCount(s.scene, ROLE.ANNOTATION)).toBe(1)
    expect(semanticCount(s.scene, ROLE.AXIS_X)).toBe(0)
  }, 60_000)
})

describe('scarf scene kit: nothing dropped', () => {
  it('draws every drawable segment, part, strip, point and join once per row layout', () => {
    for (const data of [SMALL, DENSE, PIECES]) {
      const input = inputOf(data)
      const prep = prepareScarf(data)
      const gs = data.gazeSource
      // Segments and parts from the input, independently of prepare.
      let segments = 0
      let parts = 0
      for (let p = 0; p < gs.participantIds.length; p++) {
        const { startIndex, endIndex } = gs.reader.range(1, gs.participantIds[p])
        for (let i = startIndex; i < endIndex; i++) {
          if (gs.reader.category[i] !== FIXATION_CATEGORY_ID) {
            if (gs.categoryStyleIdxMap[gs.reader.category[i]] >= 0) {
              segments++
              parts++
            }
          } else {
            const slot = gs.resolvedSlotBase[p] + i - startIndex
            const k = gs.resolvedSliceStart[slot + 1] - gs.resolvedSliceStart[slot]
            if (k > 0) segments++
            parts += k
          }
        }
      }
      expect(prep.segments).toBe(segments)
      expect(prep.parts).toBe(parts)
      // Every segment lands in the field (a long one may be stored as several).
      const field = prep.field
      if (field === null) throw new Error('no field')
      let stored = 0
      for (let r = 0; r < prep.n; r++) stored += field.rows[r * SPAN_ROW_STRIDE + 1]
      expect(stored).toBeGreaterThanOrEqual(segments)
      expect(field.rows.length / SPAN_ROW_STRIDE).toBe(gs.participantIds.length)

      let intervals = 0
      let points = 0
      for (const b of data.visualEventBuckets) for (let i = 0; i < b.length; i += 5) (b[i + 4] === 1 ? points++ : intervals++)
      const pieces = gs.projOffsets[gs.participantIds.length]
      const joins = pieces - gs.participantIds.length
      const s = plotStill(scarfSceneKit, input, text, 720, 480, 1)
      const k = kinds(s.scene)
      // Two row layouts (spacious and compact), cross-faded.
      expect(k.get(MARK.FIELD) ?? 0).toBe(2 * (prep.shared ? prep.n : pieces))
      expect(k.get(MARK.RECT) ?? 0).toBe(2 * intervals)
      expect(k.get(MARK.TRIANGLE) ?? 0).toBe(2 * 2 * points)
      // Dividers in the spacious layout, a start line per interval and a tick per join in both.
      expect(k.get(MARK.LINE) ?? 0).toBe(prep.n - 1 + 2 * intervals + 2 * joins)
      // The legend's whole rows: every item, less those the count stands for.
      const d = drawn(scarfSceneKit.decide(input, { width: 720, height: 480, text }))
      expect(semanticCount(s.scene, ROLE.LEGEND_ENTRY)).toBe(prep.legend.labels.length - (d.legend?.hidden ?? 0))
      expect(semanticCount(s.scene, ROLE.TICK_LABEL)).toBe(prep.n)
      expect(semanticCount(s.scene, ROLE.TICK)).toBeGreaterThan(1)
    }
  })

  it('lists the legend as the app does, by group, in its colours and shapes', () => {
    const prep = prepareScarf(SMALL)
    expect(prep.legend.titles).toEqual(['Fixations', 'Non-fixations', 'Events'])
    expect(Array.from(prep.legend.refs)).toEqual([highlightRef('aoi', 0), highlightRef('aoi', 1), highlightRef('aoi', -1), highlightRef('category', 1), highlightRef('event', 0)])
    expect(Array.from(prep.legend.shapes)).toEqual([0, 0, 0, 1, 2])
  })
})

describe('scarf scene kit: dwell weights and size', () => {
  it('gives every slice of a fixation an equal share of its time and a thin band all of it', () => {
    const data = synthData(31, { rows: 8, perRow: 200, aois: 9, events: false, pieces: false, longNames: false, slices: 7 })
    const prep = prepareScarf(data)
    const field = prep.field
    if (field === null) throw new Error('no field')
    const looks = field.styleCount
    let thin = 0
    let sliced = 0
    for (let s = 0; s < looks; s++) {
      const first = field.styles[s * 2]
      const count = field.styles[s * 2 + 1]
      const weights: number[] = []
      for (let j = 0; j < count; j++) weights.push(field.styles[looks * 2 + (first + j) * 4 + 3])
      expect(weights.reduce((a, w) => a + w, 0)).toBe(SPAN_WEIGHT_STEPS)
      // Every count up to 16 divides the steps: the shares are exactly equal.
      for (const w of weights) expect(w).toBe(SPAN_WEIGHT_STEPS / count)
      const y0 = field.styles[looks * 2 + first * 4 + 1]
      const y1 = field.styles[looks * 2 + first * 4 + 2]
      if (count === 1 && y1 - y0 < 0.5) thin++
      if (count > 2) sliced++
    }
    expect(thin).toBeGreaterThan(0)
    expect(sliced).toBeGreaterThan(0)
  })

  it('draws a study with 100 AOIs and hundreds of slice combinations', async () => {
    const data = synthData(32, { rows: 30, perRow: 400, aois: 100, events: false, pieces: false, longNames: false, slices: 3 })
    const prep = prepareScarf(data)
    expect(prep.field?.styleCount ?? 0).toBeGreaterThan(300)
    expect(prep.field?.slotCount ?? 0).toBeGreaterThan(64)
    const { img } = await still('many-aois-1200x760', inputOf(data), 1200, 760, 1)
    expect(img.width).toBe(1200)
  }, 60_000)

  it('lets the legend give way before the fit guard trips', () => {
    const input = inputOf(SMALL)
    const d = drawn(scarfSceneKit.decide(input, { width: 360, height: 184, text }))
    expect(d.fades[FADE.PLACEHOLDER]).toBe(0)
    expect(d.legend?.hidden ?? 0).toBeGreaterThan(0)
  })

  it('gives the legend gap to the rows when the legend gives way whole', () => {
    // A small tile: DATA below minDataHeight, so the legend takes nothing and the axis ends on the bottom pad.
    for (const [w, h] of [[300, 156], [420, 219]] as const) {
      const d = drawn(scarfSceneKit.decide(inputOf(DENSE), { width: w, height: h, text }))
      const boxes = new Float32Array(BOX_STRIDE * 64)
      scarfSceneKit.place(d, w, h, 1, boxes, new Float32Array(64))
      expect(d.legend?.rows).toBe(0)
      expect(boxes[BOX.BOTTOM * BOX_STRIDE + 1] + boxes[BOX.BOTTOM * BOX_STRIDE + 3]).toBeCloseTo(h - PAD_BOTTOM, 3)
    }
  })
})

describe('scarf scene kit: hit at data points', () => {
  it('answers the app transform, absolute with events, as recorded', () => {
    expectAnswers(inputOf(SMALL), probesOf(SMALL, 1, 200), SMALL_ANSWERS)
  })

  it('answers ordinal and relative timelines as recorded', () => {
    const ordinal = { ...SETTINGS, timeline: 'ordinal' as const }
    const od = engineData(false, ordinal)
    expectAnswers(inputOf(od, ordinal), probesOf(od, 2, 200), ORDINAL_ANSWERS)
    const relative = { ...SETTINGS, timeline: 'relative' as const }
    const rd = engineData(true, relative)
    expectAnswers(inputOf(rd, relative), probesOf(rd, 3, 200), RELATIVE_ANSWERS)
  })

  it('answers a dense seeded study with lanes and rows in pieces as recorded', () => {
    expectAnswers(inputOf(DENSE), probesOf(DENSE, 4, 400), DENSE_ANSWERS, 1100, 1400)
    expectAnswers(inputOf(PIECES), probesOf(PIECES, 5, 200), PIECES_ANSWERS)
  })

  it('answers only the placeholder while it shows, and finds legend items and names through the shared chrome', () => {
    const input = inputOf(DENSE)
    const s = plotStill(scarfSceneKit, input, text, 360, 160, 1)
    const d = drawn(scarfSceneKit.decide(input, { width: 360, height: 160, text }))
    // The message does not fit this tile: the sign stands for it and the hover says it.
    expect(d.fades[FADE.PLACEHOLDER]).toBe(1)
    expect(d.fades[FADE.PLACEHOLDER_SIGN]).toBe(1)
    expect(d.fades[FADE.PLACEHOLDER_TEXT]).toBe(0)
    const rows = boxOf(s.placement, BOX.DATA)
    const under = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x: rows.x + rows.w / 2, y: rows.y + rows.h / 2 })
    expect(under?.target).toEqual({ kind: 'placeholder' })
    expect(under?.rows.length ?? 0).toBeGreaterThan(0)
    const big = plotStill(scarfSceneKit, input, text, 900, 900, 1)
    const bd = drawn(scarfSceneKit.decide(input, { width: 900, height: 900, text }))
    const hitAt = (x: number, y: number): ScarfSceneHit | null => scarfSceneKit.hit?.(input, bd, { scene: big.scene, placement: big.placement, text, x, y }) ?? null
    const legend = boxOf(big.placement, BOX.LEGEND)
    const items = new Set<number>()
    for (let y = legend.y + 1; y < legend.y + legend.h; y += 3) {
      for (let x = legend.x + 1; x < legend.x + legend.w; x += 3) {
        const t = hitAt(x, y)?.target
        if (t?.kind === 'legend') items.add(t.item)
      }
    }
    expect(items.size).toBeGreaterThan(3)
    // A participant's name answers with the name.
    const left = boxOf(big.placement, BOX.LEFT)
    const bigRows = boxOf(big.placement, BOX.DATA)
    const name = hitAt(left.x + 2, bigRows.y + bigRows.h / prepareScarf(DENSE).n / 2)
    expect(name?.target).toEqual({ kind: 'name', axis: 0, item: 0 })
    expect(name?.rows[0].value).toBe(DENSE.participants[0].label)
  })

  it('paints overlapping segments in recording order, the later over the earlier', () => {
    // A blink inside its saccade, a segment from a second session reaching past both, a reversed one.
    const pieces = paintedPieces([0, 20, 80, 300], [100, 60, 150, 290], [0, 1, 2, 3])
    expect(pieces).toEqual({ start: [0, 20, 60, 80], end: [20, 60, 80, 150], look: [0, 1, 0, 2] })
    // Disjoint rows come back as they are, touching pieces of one segment as one.
    expect(paintedPieces([0, 10], [10, 20], [4, 5])).toEqual({ start: [0, 10], end: [10, 20], look: [4, 5] })
  })

  it('draws and hovers a row whose segments overlap', () => {
    const engine = makeTestEngine([[], [
      [[0, 100, SACCADE], [20, 60, FIXATION_CATEGORY_ID, 1], [120, 200, FIXATION_CATEGORY_ID, 2]],
    ]], {
      aoiData: [[], [null, ['A1', 'A1', '#e41a1c'], ['A2', 'A2', '#377eb8']]],
      aoiOrderVector: [[], [1, 2]],
      categories: [['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#cccccc']],
    })
    const data = getScarfData(engine, SETTINGS)
    if (!data) throw new Error('no scarf data')
    const input = inputOf(data)
    expect(prepareScarf(data).segments).toBe(4)
    const s = plotStill(scarfSceneKit, input, text, 720, 480, 1)
    const d = drawn(scarfSceneKit.decide(input, { width: 720, height: 480, text }))
    const at = (t: number) => {
      const [x, y] = rowsPoint(input, s.placement, 0, t)
      const target = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x, y })?.target
      return target?.kind === 'segment' ? target.orderId : null
    }
    // The fixation inside the saccade, then the saccade again after it.
    expect(at(40)).toBe(1)
    expect(at(80)).toBe(0)
    expect(at(150)).toBe(2)
  })

  it('reads the axis value under the pointer for the PLOT CURSOR', () => {
    const input = inputOf(SMALL)
    const s = plotStill(scarfSceneKit, input, text, 720, 480, 1)
    const d = drawn(scarfSceneKit.decide(input, { width: 720, height: 480, text }))
    const [x, y] = rowsPoint(input, s.placement, 0, 105)
    const hit: ScarfSceneHit | null = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x, y }) ?? null
    const target = hit?.target
    expect(target?.kind).toBe('track')
    expect(target !== undefined && 'value' in target ? target.value : NaN).toBeCloseTo(105, 6)
    // Hovering the rows publishes the value and the row's participant, as the old hover did.
    expect(hit?.cursor?.participants).toEqual([SMALL.gazeSource.participantIds[0]])
    expect(hit?.cursor?.times?.[0]).toBeCloseTo(105, 6)
    const [sx, sy] = rowsPoint(input, s.placement, 0, 30)
    const segment = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x: sx, y: sy }) ?? null
    expect(segment?.target.kind).toBe('segment')
    expect(segment?.cursor?.participants).toEqual([SMALL.gazeSource.participantIds[0]])
  })

  it('makes a legend item toggle its highlight ref and gives names no toggle', () => {
    const input = inputOf(DENSE)
    const s = plotStill(scarfSceneKit, input, text, 900, 900, 1)
    const d = drawn(scarfSceneKit.decide(input, { width: 900, height: 900, text }))
    const prep = prepareScarf(DENSE)
    const legend = boxOf(s.placement, BOX.LEGEND)
    let checked = 0
    for (let y = legend.y + 1; y < legend.y + legend.h; y += 3) {
      for (let x = legend.x + 1; x < legend.x + legend.w; x += 3) {
        const hit = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x, y }) ?? null
        if (hit?.target.kind !== 'legend') continue
        const item = hit.target.item
        expect(hit.toggle).toEqual({ ref: prep.legend.refs[item], name: prep.legend.labels[item] })
        checked++
      }
    }
    expect(checked).toBeGreaterThan(0)
    const left = boxOf(s.placement, BOX.LEFT)
    const rows = boxOf(s.placement, BOX.DATA)
    const name = scarfSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x: left.x + 2, y: rows.y + rows.h / prep.n / 2 }) ?? null
    expect(name?.target.kind).toBe('name')
    expect(name?.toggle).toBeUndefined()
  })
})

describe('scarf view: the host contract', () => {
  function engineOf(): Parameters<typeof deriveScarfView>[0] {
    return makeTestEngine([[], [
      [[0, 100, FIXATION_CATEGORY_ID, 1], [110, 210, 1], [220, 400, FIXATION_CATEGORY_ID, 2]],
      [[0, 200, FIXATION_CATEGORY_ID, 2], [300, 400, FIXATION_CATEGORY_ID]],
    ]], {
      aoiData: [[], [null, ['A1', 'A1', '#e41a1c'], ['A2', 'A2', '#377eb8']]],
      aoiOrderVector: [[], [1, 2]],
      categories: [['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#cccccc']],
      eventData: [[], [['Ev', 'Ev', '#3366cc']]], events: [[], [[[50, 100], []]]],
    })
  }

  it('hands over the scene kit and an input without highlights', () => {
    const view = deriveScarfView(engineOf(), SETTINGS)
    if (view === null) throw new Error('no scarf view')
    expect(view.kit).toBe(scarfSceneKit)
    expect('highlights' in view.input).toBe(false)
  })

  it('cuts the strips to a window and lists only those inside it', () => {
    // The event spans 50 to 150 ms; the window 200 to 400 ms leaves it outside.
    const ranged = { ...SETTINGS, timelineStart: 200, timelineEnd: 400 }
    const data = engineData(true, ranged)
    const prep = prepareScarf(data)
    const event = prep.styleItems[prep.eventBase]
    expect(data.visualEventBuckets[prep.eventBase].length).toBe(0)
    expect(data.listed.has(event.identifier)).toBe(false)
    // A window holding the event keeps it, cut to the window.
    const holding = engineData(true, { ...SETTINGS, timelineStart: 100, timelineEnd: 400 })
    const hp = prepareScarf(holding)
    const strips = holding.visualEventBuckets[hp.eventBase]
    expect(strips.length).toBe(5)
    expect(strips[2] * (holding.timeline.maxValue - holding.timeline.minValue)).toBeCloseTo(50, 4)
    expect(holding.listed.has(hp.styleItems[hp.eventBase].identifier)).toBe(true)
    // Rows on their own windows keep their strips cut to them.
    const relative = { ...SETTINGS, timeline: 'relative' as const, timelineStart: 200, timelineEnd: 400 }
    const rd = engineData(true, relative)
    expect(rd.visualEventBuckets.every(b => b.length === 0)).toBe(true)
  })
})

/** The rows' width in the canvas renderer's plot (RINGS), px: it kept half its widest time label past their right end. */
const CANVAS_ROWS = 639.85414

describe('scarf scene kit: stills', () => {
  const SIZES = [[360, 260], [720, 480], [1200, 760]] as const

  it('renders the small and the dense study at three sizes', async () => {
    for (const [name, data] of [['small', SMALL], ['dense', DENSE], ['tall', TALL], ['pieces', PIECES]] as const) {
      for (const [w, h] of SIZES) {
        const { img, placement } = await still(`${name}-${w}x${h}`, inputOf(data), w, h)
        expect([img.width, img.height]).toEqual([w * 2, h * 2])
        const rows = boxOf(placement, BOX.DATA)
        expect(rows.w).toBeGreaterThan(0)
      }
    }
  }, 120_000)

  it('paints a known fixation in its AOI colour and the event strip in its lane', async () => {
    const input = inputOf(SMALL)
    const { img, placement } = await still('small-colours', input, 720, 480)
    // Participant 0: A1 over 0 to 100 ms, Ev over 50 to 150 ms in lane 0.
    near(pixel(img, ...rowsPoint(input, placement, 0, 30)), cssBytes('#e41a1c'), 2)
    const prep = prepareScarf(SMALL)
    const g = rowGeometry(prep.overlay, prep.lanes, false)
    const rows = boxOf(placement, BOX.DATA)
    const pitch = rows.h / prep.n / 2
    const laneMid = rowPx(g, g.laneTop + g.laneShare / 2, g.laneOffset + g.laneFixed / 2, pitch) * 2 + 1
    const [x] = rowsPoint(input, placement, 0, 100)
    near(pixel(img, x, rows.y + laneMid), cssBytes('#3366cc'), 3)
    // The 100 to 110 ms gap is the sheet.
    near(pixel(img, ...rowsPoint(input, placement, 0, 105)), [255, 255, 255], 0)
    // The divider between the two rows runs the whole width.
    for (const share of [0.1, 0.5, 0.9]) {
      const x = rows.x + rows.w * share
      let lightest = 255
      for (let y = rows.y + rows.h / 2 - 2; y < rows.y + rows.h / 2 + 2; y++) lightest = Math.min(lightest, pixel(img, x, y)[0])
      expect(lightest, `divider at ${share}`).toBeLessThan(250)
    }
  })

  it('dims what is not highlighted, legend and bars alike, and rings faint highlighted segments', async () => {
    const input = inputOf(DENSE)
    const lit: ScarfSceneState = { ...QUIET, highlights: [highlightRef('aoi', 2) as HighlightRef] }
    const plain = await still('dense-plain', input, 1200, 760)
    const tinted = await still('dense-highlight', input, 1200, 760, 2, lit)
    const { compact } = drawn(scarfSceneKit.decide(input, { width: 1200, height: 760, text }))
    // A fixation of AOI 1 only, wide enough for a clean pixel: toward white by 0.85.
    const gs = DENSE.gazeSource
    let probe: [number, number] | null = null
    for (let p = 0; p < 4 && probe === null; p++) {
      const { startIndex, endIndex } = gs.reader.range(1, gs.participantIds[p])
      for (let i = startIndex; i < endIndex; i++) {
        const slot = gs.resolvedSlotBase[p] + i - startIndex
        if (gs.reader.category[i] !== FIXATION_CATEGORY_ID || gs.resolvedSliceStart[slot + 1] - gs.resolvedSliceStart[slot] !== 1) continue
        if (gs.resolvedSliceStyles[gs.resolvedSliceStart[slot]] !== 0 || gs.reader.endMs[i] - gs.reader.startMs[i] < 300) continue
        probe = rowsPoint(input, plain.placement, p, (gs.reader.startMs[i] + gs.reader.endMs[i]) / 2, compact)
        break
      }
    }
    if (probe === null) throw new Error('no wide AOI 1 fixation')
    const c = cssBytes(AOI_COLORS[0])
    near(pixel(plain.img, ...probe), c, 2)
    near(pixel(tinted.img, ...probe), c.map(v => v + (255 - v) * 0.85), 3)
  })

  /** The highlight rings per style as [row, end x in data px], recorded from the canvas renderer this kit replaced. */
  const RINGS: Record<number, [number, number][]> = {
    0: [
      [0, 294.29773], [0, 376.39572], [0, 506.3353], [0, 607.55994], [1, 24.67791], [1, 70.0562],
      [1, 161.04463], [1, 289.6691], [1, 363.53766], [1, 456.77158], [1, 502.10953], [1, 549.64618],
      [1, 628.91388], [2, 79.98866], [2, 590.85675], [2, 615.98187], [3, 31.08251], [3, 82.4353],
      [3, 133.7663], [3, 367.68143], [3, 630.15424], [4, 109.21992], [4, 233.17828], [4, 298.28952],
      [4, 460.58514], [4, 585.69324], [4, 633.52405], [5, 361.17715], [5, 496.1496], [5, 572.52191],
      [5, 631.88281],
    ],
    2: [
      [0, 285.48648], [0, 324.5542], [0, 367.88406], [0, 538.96118], [0, 602.70294], [1, 199.94398],
      [1, 578.79559], [1, 632.86871], [2, 104.23503], [2, 268.28778], [2, 609.83044], [3, 28.54289],
      [3, 117.68118], [3, 357.52725], [3, 458.4325], [3, 635.88885], [4, 3.01803], [4, 123.78636],
      [4, 162.36107], [4, 562.17493], [4, 639.33429], [5, 244.00388], [5, 354.6669], [5, 427.05484],
      [5, 632.56677],
    ],
    5: [
      [0, 607.92755], [1, 633.43311], [2, 616.84369], [3, 637.25549], [4, 638.79639], [5, 634.92694],
    ],
  }

  it('rings the faint highlighted stretches where the canvas renderer did', async () => {
    const data = synthData(13, { rows: 6, perRow: 1500, aois: 4, events: false, pieces: false, longNames: false })
    const input = inputOf(data)
    // The plot 720 px wide as the canvas renderer drew it; the side pad is now 20.
    const w = 720 + 2 * (PAD_SIDE - 12)
    const h = 480
    const d = drawn(scarfSceneKit.decide(input, { width: w, height: h, text }))
    const prep = prepareScarf(data)
    for (const style of [0, 2, 5]) {
      const ref = prep.styleItems[style].identifier
      const overlay = plotStill(scarfSceneKit, input, text, w, h, 1, { ...QUIET, highlights: [ref] }).overlay
      const pitch = d.pitch
      const mask = new Uint8Array(prep.styleItems.length)
      mask[style] = 1
      const mine: number[][] = []
      const gap = Math.min(8, Math.floor(pitch / 2))
      highlightRings(data.gazeSource, mask, prep.eventBase, CANVAS_ROWS, gap, (_s, row, _from, to) => mine.push([row, to]))
      const recorded = RINGS[style]
      expect(mine.length, `rings of style ${style}`).toBe(recorded.length)
      mine.forEach(([row, x], i) => {
        expect(row).toBe(recorded[i][0])
        expect(x).toBeCloseTo(recorded[i][1], 4)
      })
      let rings = 0
      for (let m = 0; m < (overlay?.markCount ?? 0); m++) if (headKind(overlay?.markI[m * MARK_I_STRIDE + HEAD] ?? 0) === MARK.RECT) rings++
      let count = 0
      highlightRings(data.gazeSource, mask, prep.eventBase, d.dataWidth, gap, () => count++)
      expect(rings).toBe(count)
    }
    await still('subpixel-highlight', input, w, h, 2, { ...QUIET, highlights: [prep.styleItems[2].identifier] })
  }, 60_000)

  it('draws the hover strip, guide and cursor guides in the overlay', async () => {
    const input = inputOf(DENSE)
    const hover = { kind: 'track', row: 3, participantId: DENSE.gazeSource.participantIds[3], value: 4000 } as const
    const state: ScarfSceneState = { ...QUIET, hover, cursor: { times: [2000], participants: [205] } }
    const { img, placement, overlay } = await still('dense-hover', input, 900, 760, 2, state)
    expect(overlay?.markCount).toBe(4)
    const data = boxOf(placement, BOX.DATA)
    const span = DENSE.timeline.maxValue
    // The dashed guide at 2000 ms runs down the data: some of its pixels are the crosshair blue.
    const gx = data.x + (2000 / span) * data.w
    let blue = 0
    for (let y = Math.ceil(data.y); y < data.y + data.h; y++) if (pixel(img, gx, y)[2] > pixel(img, gx, y)[0] + 60) blue++
    expect(blue).toBeGreaterThan(10)
  })

  it('cross-fades the compact rows in when the rows get thin', () => {
    const input = inputOf(DENSE)
    const roomy = drawn(scarfSceneKit.decide(input, { width: 1200, height: 1400, text }))
    const tight = drawn(scarfSceneKit.decide(input, { width: 1200, height: 480, text }))
    expect([roomy.fades[FADE_SPACIOUS], roomy.fades[FADE_COMPACT]]).toEqual([1, 0])
    expect([tight.fades[FADE_SPACIOUS], tight.fades[FADE_COMPACT]]).toEqual([0, 1])
  })
})
