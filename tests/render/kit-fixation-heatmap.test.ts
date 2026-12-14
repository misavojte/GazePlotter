/**
 * The Fixation Heatmap on the plot engine (fixation-heatmap/core/sceneKit.ts): the kit rules, the
 * marks and field cells against the input, hit against recorded answers, playback through the
 * overlay and the tint, placeholders, and stills through the engine's still path.
 */
import { describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { migrateColorList } from '$lib/color/scale'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { drawn } from './refusal'
import type { Refusal } from '$lib/render/chrome/placeholder'
import type { HitProbe } from '$lib/render/kit'
import { overlayPlacement, PARKED, type ImagePixels, type PlotPlacement } from '$lib/render/placement'
import { createSceneBuilder } from '$lib/render/build/builder'
import {
  BOX_STRIDE, FIELD_STRIDE, GRID_COLS, GRID_ROWS, HEAD, MARK, MARK_I_STRIDE, PALETTE_STRIDE, RAMP_FLAGS, RAMP_SHARED,
  RAMP_STRIDE, ROLE, SEM_ID, SEM_MARKS, SEM_ROLE, SEMANTIC_STRIDE, headKind, type Scene,
} from '$lib/render/scene'
import { CHROME_COLOR_COUNT } from '$lib/render/chrome/tokens'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE } from '$lib/render/chrome/frame'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { NO_CURSOR, type PlotState } from '$lib/render/chrome/hover'
import {
  BOX_DESK, fixationHeatmapSceneKit as kit, NOTES_REGION,
  type FixationHeatmapDecision, type FixationHeatmapTarget,
} from '$lib/plots/fixation-heatmap/core/sceneKit'
import { deriveFixationHeatmapView, type FixationHeatmapInput } from '$lib/plots/fixation-heatmap/core/view'
import type { FixationHeatmapPlotSettings } from '$lib/plots/fixation-heatmap/types'
import { cellCentreOf } from '$lib/metrics/core/fixationDensity'
import { makeTestEngine } from '../helpers/testEngine'
import { mediaTable, type TestMedium } from '../helpers/media'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set KIT_STILLS to a folder to keep the PNGs. */
const STILLS = process.env.KIT_STILLS

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value')
  return value
}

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
// Inputs: two participants, and a dense study
// ---------------------------------------------------------------------------------------------

/** [start, end, x, y] */
type Fix = [number, number, number, number]

const P0: Fix[] = [
  [0, 300, 100, 100],
  [300, 500, 110, 105],
  [500, 1500, 300, 200],
]
const P1: Fix[] = [
  [0, 200, 120, 90],
  [200, 900, 290, 210],
]
const IMAGE: TestMedium = { stimulus: 1, width: 400, height: 300 }

function settingsOf(over: Partial<FixationHeatmapPlotSettings>): FixationHeatmapPlotSettings {
  return {
    stimulusId: 1,
    accumulate: 'duration',
    normalization: 'share',
    radius: 30,
    view: 'heatmap',
    colorScale: migrateColorList(['#ffeda0', '#fd8d3c', '#bd0026']),
    scaleMax: 0,
    opacity: 70,
    maskColor: '#000000',
    maskOpacity: 90,
    showFixations: false,
    background: 'image',
    playbackSpeed: 1,
    ...over,
  }
}

function inputFrom(people: Fix[][], over: Partial<FixationHeatmapPlotSettings>, media: TestMedium | null, names?: string[]): FixationHeatmapInput {
  const stimuli = [[], people]
  const engine = makeTestEngine(
    stimuli.map(ps => ps.map(fs => fs.map(([s, e]) => [s, e, 0]))),
    {
      spatial: stimuli.map(ps => ps.map(fs => fs.map(([, , x, y]) => [x, y]))),
      media: mediaTable(media ? [media] : []),
      participants: names?.map(n => [n]),
    },
  )
  return deriveFixationHeatmapView(engine, settingsOf(over)).input
}

const small = (over: Partial<FixationHeatmapPlotSettings> = {}, media: TestMedium | null = IMAGE) => inputFrom([P0, P1], over, media)

const DENSE_MEDIA: TestMedium = { stimulus: 1, width: 1280, height: 720 }

/** 24 participants with long names, 40 fixations each around five hot spots, some off the media. */
function dense(over: Partial<FixationHeatmapPlotSettings> = {}, media: TestMedium | null = DENSE_MEDIA): FixationHeatmapInput {
  const r = rng(11)
  const spots = [[260, 200], [640, 360], [1010, 240], [420, 560], [900, 600]]
  const people: Fix[][] = []
  const names: string[] = []
  for (let p = 0; p < 24; p++) {
    names.push(`Participant ${p + 1} of the afternoon session, second visit`)
    const fixes: Fix[] = []
    let t = 0
    for (let k = 0; k < 40; k++) {
      const spot = spots[Math.floor(r() * spots.length)]
      const d = 120 + r() * 400
      const x = k === 39 && p % 6 === 0 ? 1320 : spot[0] + (r() - 0.5) * 220
      fixes.push([t, t + d, x, spot[1] + (r() - 0.5) * 160])
      t += d + 30
    }
    people.push(fixes)
  }
  return inputFrom(people, { radius: 45, showFixations: true, ...over }, media, names)
}

type State = PlotState<FixationHeatmapTarget>
/** The host's state: the hovered cell (-1 for none), the parked clock with the input's trail, or a moment. */
const stateOf = (cell: number, playback: State['playback']): State => ({
  hover: cell >= 0 ? { kind: 'cell', cell, participants: [] } : null,
  highlights: [],
  cursor: NO_CURSOR,
  playback,
})
const parked = (input: FixationHeatmapInput, hover = -1): State => stateOf(hover, { ...PARKED_PLAYBACK, trail: input.trailLength })
const at = (input: FixationHeatmapInput, time: number, trail = 0, hover = -1): State => stateOf(hover, { time, trail, playing: true })

const hit = (input: FixationHeatmapInput, d: FixationHeatmapDecision | Refusal, probe: HitProbe) => must(kit.hit)(input, d, probe)
/** The cell and participants of a hit on the map, null for anything else. */
function cellHit(input: FixationHeatmapInput, d: FixationHeatmapDecision, probe: HitProbe) {
  const h = hit(input, d, probe)
  if (h === null || h.target.kind !== 'cell') return null
  return { cell: h.target.cell, participants: h.target.participants, rows: h.rows, x: h.x, y: h.y }
}
/** Palette entries of the kit: the map's first stop and the dot (sceneKit.ts, after the chrome's). */
const P_DOT = CHROME_COLOR_COUNT + 2
const P_MAP = CHROME_COLOR_COUNT + 5
const decideAt = (input: FixationHeatmapInput, width: number, height: number) => drawn(kit.decide(input, { width, height, text }))

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function boxOf(p: PlotPlacement, b: number) {
  const o = b * BOX_STRIDE
  return { x: p.boxes[o], y: p.boxes[o + 1], w: p.boxes[o + 2], h: p.boxes[o + 3] }
}

/** Device px of a gaze point in a placement. */
function deviceAt(input: FixationHeatmapInput, p: PlotPlacement, wx: number, wy: number) {
  const data = must(input.data)
  const r = data.radius
  const world = data.clip ?? { x: data.extent.x - r, y: data.extent.y - r, width: data.extent.width + 2 * r, height: data.extent.height + 2 * r }
  const b = boxOf(p, BOX.DATA)
  return { x: b.x + ((wx - world.x) / world.width) * b.w, y: b.y + ((wy - world.y) / world.height) * b.h }
}

function marksOf(scene: Scene, kind: number): number {
  let n = 0
  for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === kind) n++
  return n
}

/** Marks of the semantic entry with a role and id, -1 without one. */
function entryMarks(scene: Scene, role: number, id: number): number {
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) {
    const o = e * SEMANTIC_STRIDE
    if (scene.semantic[o + SEM_ROLE] === role && scene.semantic[o + SEM_ID] === id) return scene.semantic[o + SEM_MARKS]
  }
  return -1
}

function regionIds(scene: Scene): number[] {
  const ids: number[] = []
  for (let r = 0; r * 3 < scene.hitI.length; r++) ids.push(scene.hitI[r * 3])
  return ids
}

function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let pos = 8
  let width = 0
  let height = 0
  const idat: Uint8Array[] = []
  while (pos < png.length) {
    const length = view.getUint32(pos)
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8))
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8)
      height = view.getUint32(pos + 12)
    }
    if (type === 'IDAT') idat.push(png.subarray(pos + 8, pos + 8 + length))
    pos += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) rgba.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4)
  return { width, height, rgba }
}

function pixel(img: ReturnType<typeof decodePng>, x: number, y: number): number[] {
  const o = (Math.floor(y) * img.width + Math.floor(x)) * 4
  return Array.from(img.rgba.subarray(o, o + 4))
}

/** A stimulus picture: a soft two-way gradient, so the map's colours read against it. */
function picture(width: number, height: number): ImagePixels {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      data[o] = 120 + Math.round((x / width) * 100)
      data[o + 1] = 150 + Math.round((y / height) * 80)
      data[o + 2] = 200
      data[o + 3] = 255
    }
  }
  return { width, height, data }
}

async function still(name: string, input: FixationHeatmapInput, width: number, height: number, state: State, scale = 2) {
  const s = plotStill(kit, input, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  if (s.overlay) expect(validateScene(s.overlay)).toEqual([])
  const m = input.medium
  if (m && s.placement.images.length > 0) s.placement.images[0] = picture(m.width, m.height)
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene, overlay: s.overlay }
}

// ---------------------------------------------------------------------------------------------

describe('fixation heatmap kit: the rules', { timeout: 60000 }, () => {
  it('keeps every kit rule with the media, the colour bar and playback', () => {
    expect(checkKit(kit, small(), text)).toEqual([])
    expect(checkKit(kit, dense(), text)).toEqual([])
  })

  it('keeps every kit rule without media, with a stepped scale and a set Scale max, and as an opacity map', () => {
    expect(checkKit(kit, dense({}, null), text)).toEqual([])
    expect(checkKit(kit, dense({ colorScale: { ...migrateColorList(['#ffeda0', '#fd8d3c', '#bd0026']), steps: 5 }, scaleMax: 2 }), text)).toEqual([])
    expect(checkKit(kit, small({ view: 'opacity', background: 'dimmed' }), text)).toEqual([])
  })

  it('keeps every kit rule with the data placeholder', () => {
    expect(checkKit(kit, small({ timelineStart: 5000 }), text)).toEqual([])
  }, 120000)
})

describe('fixation heatmap kit: marks against the input', () => {
  it('draws one smooth field of every grid cell, the picture, and a halo and a dot per fixation', () => {
    for (const input of [small({ showFixations: true }), dense()]) {
      const data = must(input.data)
      const s = plotStill(kit, input, text, 720, 480, 1, parked(input))
      // The map's field: cols x rows over the parked grid (the colour bar has its own).
      const fields = s.scene.fields.length / FIELD_STRIDE
      const grids: number[][] = []
      for (let f = 0; f < fields; f++) grids.push([s.scene.fields[f * FIELD_STRIDE + GRID_COLS], s.scene.fields[f * FIELD_STRIDE + GRID_ROWS]])
      expect(grids).toContainEqual([data.grid.cols, data.grid.rows])
      const block = must(s.scene.blocks.find(b => b.length === data.grid.cols * data.grid.rows))
      // Covered cells keep their value; every empty cell is at or below 0 (the ramp's below entry).
      let covered = 0
      for (let c = 0; c < data.values.length; c++) {
        if (data.values[c] > 0) {
          covered++
          expect(block[c]).toBe(data.values[c])
        } else expect(block[c]).toBeLessThanOrEqual(0)
      }
      expect(covered).toBeGreaterThan(0)
      expect(marksOf(s.scene, MARK.IMAGE)).toBe(1)
      // The stimulus is the first image slot of both scenes, which the host fills.
      expect(s.scene.images.length / 2).toBe(1)
      expect(must(s.overlay).images.length / 2).toBe(1)
      expect(entryMarks(s.scene, ROLE.ANNOTATION, 2)).toBe(2 * data.xs.length)
    }
  })

  it('says what it shows to machine readers: the map, the bar\'s two ends and its title', () => {
    const input = small()
    const s = plotStill(kit, input, text, 720, 480, 1, parked(input))
    expect(entryMarks(s.scene, ROLE.DATA, 1)).toBe(1)
    const ends: number[] = []
    for (let e = 0; e * SEMANTIC_STRIDE < s.scene.semantic.length; e++) {
      if (s.scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === ROLE.TICK_LABEL) ends.push(s.scene.semanticValues[e])
    }
    expect(ends).toEqual([0, input.scaleTop])
    expect(new TextDecoder().decode(s.scene.strings)).toContain(input.legendTitle)
  })

  it('carries no axes, holds DATA at the world\'s shape centred, with the bar under it and the desk around it', () => {
    const input = small()
    for (const [w, h] of [[500, 450], [333, 271], [900, 380]]) {
      const s = plotStill(kit, input, text, w, h, 1, parked(input))
      const data = boxOf(s.placement, BOX.DATA)
      expect(data.w / data.h).toBeCloseTo(400 / 300, 5)
      // Centred across the plot, and the colour bar centred under the picture.
      expect(data.x + data.w / 2).toBeCloseTo(w / 2, 3)
      const bar = boxOf(s.placement, BOX.COLORBAR)
      expect(bar.y).toBeGreaterThan(data.y + data.h)
      expect(bar.w).toBeLessThanOrEqual(data.w + 1e-3)
      const desk = boxOf(s.placement, BOX_DESK)
      expect(desk.x).toBeLessThanOrEqual(data.x)
      expect(desk.x + desk.w).toBeGreaterThanOrEqual(data.x + data.w)
      expect(desk.y + desk.h).toBeGreaterThanOrEqual(data.y + data.h)
      // The desk ends at the band's top, the bar just under it.
      expect(desk.y + desk.h).toBeLessThanOrEqual(bar.y)
      expect(boxOf(s.placement, BOX.LEFT).w).toBe(0)
      expect(boxOf(s.placement, BOX.BOTTOM).h).toBe(0)
    }
  })

  it('gives the sheet to the map: the playback stands under it, on the board', () => {
    const input = small()
    const s = plotStill(kit, input, text, 720, 480, 1, parked(input))
    const plot = boxOf(s.placement, BOX.PLOT)
    const data = boxOf(s.placement, BOX.DATA)
    expect(data.y + data.h).toBeGreaterThan(plot.h - 80)
  })

  it('puts the notes on the colour bar\'s title', () => {
    const input = dense()
    expect(input.notes.length).toBeGreaterThan(0)
    const s = plotStill(kit, input, text, 720, 480, 1, parked(input))
    expect(regionIds(s.scene)).toContain(NOTES_REGION)
    const bar = boxOf(s.placement, BOX.COLORBAR)
    const answer = must(hit(input, decideAt(input, 720, 480), { scene: s.scene, placement: s.placement, text, x: bar.x + bar.w / 2, y: bar.y + bar.h + 12 }))
    expect(answer.target.kind).toBe('notes')
    expect(answer.rows[0]).toEqual({ key: 'Note', value: input.notes[0] })
  })
})

describe('fixation heatmap kit: hit', () => {
  /** A probed cell and its tooltip rows as [key, value] pairs; no rows for an empty cell. */
  type Recorded = [number, [string, string][]][]

  /**
   * Probes every seventh grid cell on the media. Each answers with its own cell; the recorded
   * cells answer with their rows, and the counts of cells with and without rows are as recorded.
   */
  function check(input: FixationHeatmapInput, time: number, trail: number, recorded: Recorded, answered: number, empty: number) {
    const s = plotStill(kit, input, text, 500, 450, 1)
    s.placement.time = time
    s.placement.trail = trail
    const d = decideAt(input, 496, 448)
    const data = must(input.data)
    const g = data.grid
    const clip = data.clip
    const expected = new Map(recorded.map(([cell, rows]) => [cell, rows.map(([key, value]) => ({ key, value }))]))
    let withRows = 0
    let withoutRows = 0
    for (let cell = 0; cell < g.cols * g.rows; cell += 7) {
      const c = cellCentreOf(g, cell)
      if (clip && (c.x < clip.x || c.x > clip.x + clip.width || c.y < clip.y || c.y > clip.y + clip.height)) continue
      const p = deviceAt(input, s.placement, c.x, c.y)
      const answer = cellHit(input, d, { scene: s.scene, placement: s.placement, text, x: p.x, y: p.y })
      expect(answer?.cell).toBe(cell)
      const rows = expected.get(cell)
      if (rows) {
        expect(answer?.rows ?? [], `rows of cell ${cell}`).toEqual(rows)
        expected.delete(cell)
      }
      if ((answer?.rows.length ?? 0) > 0) withRows++
      else withoutRows++
    }
    expect([...expected.keys()], 'recorded cells not probed').toEqual([])
    expect(withRows).toBe(answered)
    expect(withoutRows).toBe(empty)
  }

  it('answers every looked-at cell with its rows, and empty cells with none', () => {
    const smallCells: Recorded = [
    [11886, [["Map value", "0.033 %"], ["Within R = 30", "1 fixation, 200 ms"], ["Share of fixation time", "11.1 %"], ["Participants", "1 of 2 (P1)"], ["Position (x, y)", "117, 61"]]],
    [15575, [["Map value", "13.1 %"], ["Within R = 30", "3 fixations, 700 ms"], ["Share of fixation time", "27.8 %"], ["Participants", "2 of 2"], ["Largest contributor", "P0, 60 %"], ["Position (x, y)", "115, 89"]]],
    [18284, [["Map value", "5.3 %"], ["Within R = 30", "3 fixations, 700 ms"], ["Share of fixation time", "27.8 %"], ["Participants", "2 of 2"], ["Largest contributor", "P0, 60 %"], ["Position (x, y)", "121, 110"]]],
    [27734, [["Map value", "2.2 %"], ["Within R = 30", "1 fixation, 1000 ms"], ["Share of fixation time", "33.3 %"], ["Participants", "1 of 2 (P0)"], ["Position (x, y)", "312, 181"]]],
    [31171, [["Map value", "50.2 %"], ["Within R = 30", "2 fixations, 1700 ms"], ["Share of fixation time", "72.2 %"], ["Participants", "2 of 2"], ["Largest contributor", "P1, 54 %"], ["Position (x, y)", "299, 207"]]],
    [35350, [["Map value", "0.11 %"], ["Within R = 30", "1 fixation, 700 ms"], ["Share of fixation time", "38.9 %"], ["Participants", "1 of 2 (P1)"], ["Position (x, y)", "293, 239"]]],
    [3955, []],
    [23744, []],
    ]
    check(small(), PARKED, Infinity, smallCells, 324, 4545)
    const denseCells: Recorded = [
    [21063, [["Map value", "0.0000063 fixations per participant"], ["Within R = 45", "1 fixation"], ["Share of fixations", "0.1 %"], ["Participants", "1 of 24 (Participant 23 of the afternoon session, second visit)"], ["Position (x, y)", "179, 77"]]],
    [45731, [["Map value", "0.4 fixations per participant"], ["Within R = 45", "33 fixations"], ["Share of fixations", "3.4 %"], ["Participants", "20 of 24"], ["Largest contributor", "Participant 16 of the afternoon session, second visit, 9 %"], ["Position (x, y)", "932, 218"]]],
    [60648, [["Map value", "0.0079 fixations per participant"], ["Within R = 45", "5 fixations"], ["Share of fixations", "0.52 %"], ["Participants", "4 of 24"], ["Largest contributor", "Participant 12 of the afternoon session, second visit, 40 %"], ["Position (x, y)", "339, 305"]]],
    [87143, [["Map value", "0.029 fixations per participant"], ["Within R = 45", "8 fixations"], ["Share of fixations", "0.83 %"], ["Participants", "8 of 24"], ["Largest contributor", "Participant 1 of the afternoon session, second visit, 13 %"], ["Position (x, y)", "741, 457"]]],
    [108507, [["Map value", "0.26 fixations per participant"], ["Within R = 45", "28 fixations"], ["Share of fixations", "2.9 %"], ["Participants", "16 of 24"], ["Largest contributor", "Participant 4 of the afternoon session, second visit, 14 %"], ["Position (x, y)", "437, 581"]]],
    [132622, [["Map value", "0.000078 fixations per participant"], ["Within R = 45", "1 fixation"], ["Share of fixations", "0.1 %"], ["Participants", "1 of 24 (Participant 14 of the afternoon session, second visit)"], ["Position (x, y)", "1008, 719"]]],
    [7826, []],
    [70700, []],
    ]
    check(dense({ accumulate: 'count', normalization: 'mean' }), PARKED, Infinity, denseCells, 6185, 10455)
  })

  it('answers a playback moment from the frame of its window', () => {
    // The placement's trail Infinity is the player's trail 0: the whole past.
    const smallMomentCells: Recorded = [
    [11886, [["Map value", "0.033 %"], ["Within R = 30", "1 fixation, 200 ms"], ["Share of fixation time", "11.1 %"], ["Participants", "1 of 2 (P1)"], ["Position (x, y)", "117, 61"]]],
    [15330, [["Map value", "11.7 %"], ["Within R = 30", "3 fixations, 600 ms"], ["Share of fixation time", "24.4 %"], ["Participants", "2 of 2"], ["Largest contributor", "P0, 55 %"], ["Position (x, y)", "117, 87"]]],
    [17773, [["Map value", "2.9 %"], ["Within R = 30", "2 fixations, 400 ms"], ["Share of fixation time", "13.3 %"], ["Participants", "1 of 2 (P0)"], ["Position (x, y)", "85, 106"]]],
    [20986, [["Map value", "0.092 %"], ["Within R = 30", "1 fixation, 100 ms"], ["Share of fixation time", "3.3 %"], ["Participants", "1 of 2 (P0)"], ["Position (x, y)", "113, 130"]]],
    [31409, [["Map value", "9.3 %"], ["Within R = 30", "1 fixation, 200 ms"], ["Share of fixation time", "11.1 %"], ["Participants", "1 of 2 (P1)"], ["Position (x, y)", "284, 209"]]],
    [35350, [["Map value", "0.03 %"], ["Within R = 30", "1 fixation, 200 ms"], ["Share of fixation time", "11.1 %"], ["Participants", "1 of 2 (P1)"], ["Position (x, y)", "293, 239"]]],
    [3955, []],
    [23891, []],
    ]
    check(small(), 400, Infinity, smallMomentCells, 293, 4576)
    const denseMomentCells: Recorded = [
    [22078, [["Map value", "0.001 %"], ["Within R = 45", "1 fixation, 378 ms"], ["Share of fixation time", "0.13 %"], ["Participants", "1 of 24 (Participant 9 of the afternoon session, second visit)"], ["Position (x, y)", "288, 83"]]],
    [46018, [["Map value", "0.064 %"], ["Within R = 45", "6 fixations, 1221 ms"], ["Share of fixation time", "0.4 %"], ["Participants", "6 of 24"], ["Largest contributor", "Participant 12 of the afternoon session, second visit, 27 %"], ["Position (x, y)", "367, 221"]]],
    [59675, [["Map value", "0.0022 %"], ["Within R = 45", "2 fixations, 522 ms"], ["Share of fixation time", "0.17 %"], ["Participants", "2 of 24"], ["Largest contributor", "Participant 12 of the afternoon session, second visit, 64 %"], ["Position (x, y)", "347, 300"]]],
    [84665, [["Map value", "0.068 %"], ["Within R = 45", "3 fixations, 561 ms"], ["Share of fixation time", "0.17 %"], ["Participants", "3 of 24"], ["Largest contributor", "Participant 11 of the afternoon session, second visit, 59 %"], ["Position (x, y)", "634, 443"]]],
    [107051, [["Map value", "0.024 %"], ["Within R = 45", "3 fixations, 809 ms"], ["Share of fixation time", "0.27 %"], ["Participants", "2 of 24"], ["Largest contributor", "Participant 2 of the afternoon session, second visit, 65 %"], ["Position (x, y)", "460, 572"]]],
    [132594, [["Map value", "0.00014 %"], ["Within R = 45", "1 fixation, 383 ms"], ["Share of fixation time", "0.13 %"], ["Participants", "1 of 24 (Participant 14 of the afternoon session, second visit)"], ["Position (x, y)", "930, 719"]]],
    [7826, []],
    [71330, []],
    ]
    check(dense(), 3000, 1500, denseMomentCells, 4901, 11739)
  })

  it('names the participants within R and anchors at the ring\'s corner', () => {
    const input = small()
    const s = plotStill(kit, input, text, 500, 450, 1)
    const d = decideAt(input, 496, 448)
    const p = deviceAt(input, s.placement, 105, 102)
    const answer = must(cellHit(input, d, { scene: s.scene, placement: s.placement, text, x: p.x, y: p.y }))
    expect(answer.participants).toEqual([0, 1])
    expect(answer.rows.find(r => r.key === 'Participants')?.value).toBe('2 of 2')
    // Hovering publishes those participants; an empty cell publishes nothing.
    expect(hit(input, d, { scene: s.scene, placement: s.placement, text, x: p.x, y: p.y })?.cursor).toEqual({ participants: [0, 1] })
    const empty = deviceAt(input, s.placement, 395, 5)
    expect(hit(input, d, { scene: s.scene, placement: s.placement, text, x: empty.x, y: empty.y })?.cursor).toBeUndefined()
    const c = cellCentreOf(must(input.data).grid, answer.cell)
    const corner = deviceAt(input, s.placement, c.x + 30, c.y + 30)
    expect(answer.x).toBeCloseTo(corner.x, 3)
    expect(answer.y).toBeCloseTo(corner.y, 3)
    // Off the media: nothing.
    const off = deviceAt(input, s.placement, -5, 150)
    expect(hit(input, d, { scene: s.scene, placement: s.placement, text, x: off.x, y: off.y })).toBeNull()
  })
})

describe('fixation heatmap kit: playback, tint and placeholders', () => {
  it('draws the moment in the overlay and clears the parked map by tint', () => {
    const input = small({ showFixations: true })
    const s = plotStill(kit, input, text, 720, 480, 1, at(input, 400))
    const overlay = must(s.overlay)
    expect(marksOf(overlay, MARK.FIELD)).toBe(1)
    // The frame at 400 ms holds 4 fixations: a halo and a dot each.
    expect(entryMarks(overlay, ROLE.ANNOTATION, 2)).toBe(8)
    expect(new TextDecoder().decode(overlay.strings)).toContain('400')
    // The parked map's ramp and dots are clear; the chrome is not.
    const alpha = (palette: Float32Array, i: number) => palette[i * PALETTE_STRIDE + 3]
    expect(alpha(s.placement.palette, P_MAP + 1023)).toBe(0)
    expect(alpha(s.placement.palette, P_DOT)).toBe(0)
    expect(alpha(s.placement.palette, 1)).toBe(1)
    // Parked, nothing is cleared and the overlay draws no map.
    const rest = plotStill(kit, input, text, 720, 480, 1, parked(input))
    expect(alpha(rest.placement.palette, P_MAP + 1023)).toBeGreaterThan(0)
    expect(marksOf(must(rest.overlay), MARK.FIELD)).toBe(0)
  })

  it('colours a moment\'s map against the live domain of the parked map and its bar', () => {
    const input = dense()
    const s = plotStill(kit, input, text, 720, 480, 1, at(input, 4000, 2000))
    const overlay = must(s.overlay)
    // The map's ramp is the first of both scenes, and the overlay's takes the main scene's domain.
    expect(overlay.ramps[RAMP_FLAGS] & RAMP_SHARED).toBe(RAMP_SHARED)
    expect(s.scene.ramps[RAMP_STRIDE + RAMP_FLAGS] & RAMP_SHARED).toBe(0)
    s.placement.ramps[0] = 0
    s.placement.ramps[1] = 0.37
    const live = overlayPlacement(s.placement, overlay)
    expect(Array.from(live.ramps.subarray(0, 2))).toEqual([0, Math.fround(0.37)])
  })

  it('writes the moment\'s title with glyphs the font holds', () => {
    const input = dense()
    const b = createSceneBuilder(text)
    must(kit.overlay)(input, decideAt(input, 720, 480), at(input, 4000, 2000), b)
    expect(b.missing).toEqual([])
    expect(new TextDecoder().decode(b.finish().strings)).toContain('∈')
  })

  it('rings the hovered cell', () => {
    const input = small()
    const s = plotStill(kit, input, text, 720, 480, 1, parked(input, 40))
    // The dashed ring: every other piece of 64.
    expect(marksOf(must(s.overlay), MARK.LINE)).toBe(32)
  })

  it('shows the data placeholder when there is nothing to draw', () => {
    const input = small({ timelineStart: 5000 })
    const s = plotStill(kit, input, text, 480, 320, 1, parked(input))
    expect(new TextDecoder().decode(s.scene.strings)).toContain('No fixations in the selected time range.')
    expect(hit(input, kit.decide(input, { width: 480, height: 320, text }), { scene: s.scene, placement: s.placement, text, x: 240, y: 100 })).toBeNull()
  })

  it('fades the fit placeholder in when the data is too small to read', () => {
    const input = small()
    // The colour bar gives way first, so the map fits lower sheets than its band would let it.
    expect(decideAt(input, 160, 88).fades[FADE.PLACEHOLDER]).toBe(0)
    const d = decideAt(input, 120, 48)
    expect(d.fades[FADE.PLACEHOLDER]).toBe(1)
    expect(d.fades[FADE.KIT]).toBe(0)
    // The message does not fit 120 by 48: the sign stands for it, and the pointer finds what it says.
    expect(d.fades[FADE.PLACEHOLDER_SIGN]).toBe(1)
    const s = plotStill(kit, input, text, 120, 48, 1)
    expect(hit(input, d, { scene: s.scene, placement: s.placement, text, x: 60, y: 24 })?.target).toEqual({ kind: 'placeholder' })
    expect(decideAt(input, 480, 320).fades[FADE.PLACEHOLDER]).toBe(0)
  })
})

describe('fixation heatmap kit: stills', () => {
  const sizes: [number, number][] = [[360, 260], [720, 480], [1200, 760]]

  it('renders the small and the dense study at three sizes', async () => {
    for (const [name, input] of [['small', small({ showFixations: true })], ['dense', dense()]] as const) {
      for (const [w, h] of sizes) {
        const { img, placement } = await still(`${name}-${w}x${h}`, input, w, h, parked(input))
        const world = boxOf(placement, BOX.DATA)
        expect(world.w).toBeGreaterThan(100)
        // A corner of the media nobody looked at shows the picture.
        const corner = pixel(img, world.x + 4, world.y + world.h - 4)
        expect(Math.abs(corner[2] - 200)).toBeLessThanOrEqual(3)
        // The bar's top end: the scale's top colour over white.
        const bar = boxOf(placement, BOX.COLORBAR)
        const end = pixel(img, bar.x + bar.w - 2, bar.y + bar.h / 2)
        expect(end[0]).toBeGreaterThan(150)
        expect(end[2]).toBeLessThan(120)
      }
    }
  }, 300000)

  it('renders a moment, an opacity map, a stepped scale, no media and the placeholder', async () => {
    const input = dense()
    await still('dense-moment-720x480', input, 720, 480, at(input, 4000, 2000, 1200))
    const mask = dense({ view: 'opacity' })
    await still('dense-opacity-720x480', mask, 720, 480, parked(mask))
    const stepped = dense({ colorScale: { ...migrateColorList(['#ffeda0', '#feb24c', '#f03b20', '#bd0026']), steps: 5 }, scaleMax: 3 })
    await still('dense-stepped-720x480', stepped, 720, 480, parked(stepped))
    // Fixations off the media are drawn beside it on the desk.
    const shot = await still('dense-dots-900x480', input, 900, 480, parked(input))
    const data = must(input.data)
    let off = 0
    for (let k = 0; k < data.xs.length; k++) {
      if (data.xs[k] <= 1290) continue
      const p = deviceAt(input, shot.placement, data.xs[k], data.ys[k])
      const dot = pixel(shot.img, p.x, p.y)
      expect(dot[0] + dot[1] + dot[2]).toBeLessThan(3 * 160)
      off++
    }
    expect(off).toBeGreaterThan(0)
    // Grayscale: an unlooked corner of the picture is grey.
    const grey = dense({ background: 'grayscale' })
    const g = await still('dense-grayscale-720x480', grey, 720, 480, parked(grey))
    const world = boxOf(g.placement, BOX.DATA)
    const corner = pixel(g.img, world.x + 4, world.y + world.h - 4)
    expect(Math.abs(corner[0] - corner[2])).toBeLessThanOrEqual(2)
    let hottest = 0
    for (let c = 1; c < data.values.length; c++) if (data.values[c] > data.values[hottest]) hottest = c
    const hover = await still('dense-hover-720x480', input, 720, 480, parked(input, hottest))
    expect(marksOf(must(hover.overlay), MARK.LINE)).toBe(32)
    // The fit placeholder tints the whole sheet: nothing live shows through.
    const fit = small()
    const tinted = await still('fit-placeholder-120x48', fit, 120, 48, parked(fit))
    const bare = plotStill(kit, fit, text, 120, 48, 2)
    const without = decodePng(await render(encodeScene(bare.scene, bare.placement), { format: 'png', width: 120, height: 48, scale: 2, font, background: WHITE }))
    expect(Buffer.from(tinted.img.rgba).equals(Buffer.from(without.rgba))).toBe(true)
    const nomedia = dense({}, null)
    await still('dense-nomedia-720x480', nomedia, 720, 480, parked(nomedia))
    const none = small({ timelineStart: 5000 })
    await still('placeholder-360x260', none, 360, 260, parked(none))
  }, 300000)
})

