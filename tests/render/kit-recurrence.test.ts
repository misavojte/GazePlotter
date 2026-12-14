// The recurrence kit on the plot engine (recurrence/core/sceneKit.ts): the kit rules, every cell
// against the input, every cell's hit, the overlay's guides and stills through the engine's
// still path.
import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { createSceneBuilder } from '$lib/render/build/builder'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { drawn } from './refusal'
import { BOX_STRIDE, FIELD_STRIDE, GRID_COLS, GRID_ROWS, HEAD, MARK, MARK_I_STRIDE, ROLE, SEM_ROLE, SEMANTIC_STRIDE, headKind } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX } from '$lib/render/chrome/frame'
import { parseCssColor } from '$lib/render/chrome/tokens'
import { cellTimes, MASKED_PAIR, recurrenceCellCounts, recurrenceSceneKit, type RecurrencePair, type RecurrenceState } from '$lib/plots/recurrence/core/sceneKit'
import { NO_CURSOR, type CursorRead } from '$lib/render/chrome/hover'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { buildHighlightMask } from '$lib/plots/recurrence/core/highlightMask'
import type { RecurrenceInput } from '$lib/plots/recurrence/core/view'
import { RECURRENCE_LAYOUT } from '$lib/plots/recurrence/const'
import type { RecurrenceData, RecurrencePlotSettings } from '$lib/plots/recurrence/types'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set KIT_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.KIT_STILLS
const PID = 7
/** A plot state with no highlights and parked playback: the recurrence plot reads hover and cursor only. */
const stateOf = (hover: RecurrencePair | null, cursor: CursorRead = NO_CURSOR): RecurrenceState => ({ hover, highlights: [], cursor, playback: PARKED_PLAYBACK })
const NO_STATE: RecurrenceState = stateOf(null)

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

const AOI_COLORS = ['#e6194b', '#3cb44b', '#f58231', '#911eb4']

/**
 * n fixations of a seeded random walk over a few AOI regions: pairs recur when their positions
 * lie within a radius, so the matrix is symmetric with diagonal lines and blocks, as real data.
 */
function synthetic(n: number, seed: number, options: { aoi?: boolean; durations?: boolean; joins?: number[] } = {}): RecurrenceData {
  const r = rng(seed)
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  const durs = new Float64Array(n)
  const label = new Int32Array(n)
  let x = 0.5
  let y = 0.5
  for (let k = 0; k < n; k++) {
    if (r() < 0.15) {
      x = r()
      y = r()
    } else {
      x = Math.min(Math.max(x + (r() - 0.5) * 0.08, 0), 1)
      y = Math.min(Math.max(y + (r() - 0.5) * 0.08, 0), 1)
    }
    xs[k] = x
    ys[k] = y
    durs[k] = 80 + r() * 400
    label[k] = r() < 0.2 ? -1 : (x < 0.5 ? 0 : 1) + (y < 0.5 ? 0 : 2)
  }
  const matrix = new Uint8Array(n * n)
  const durationMatrix = options.durations ? new Float32Array(n * n) : null
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (Math.hypot(xs[i] - xs[j], ys[i] - ys[j]) <= 0.07) {
        matrix[i * n + j] = 1
        if (durationMatrix) durationMatrix[i * n + j] = durs[i] + durs[j]
      }
    }
  }
  const starts = new Float64Array(n)
  const ends = new Float64Array(n)
  let t = 0
  for (let k = 0; k < n; k++) {
    starts[k] = t
    ends[k] = t + durs[k]
    t += durs[k] + 30
  }
  return {
    matrix,
    durationMatrix,
    fixationCount: n,
    fixationAoiColors: Array.from(label, l => (options.aoi && l >= 0 ? AOI_COLORS[l] : null)),
    fixationAois: options.aoi ? Array.from(label, l => (l >= 0 ? `Area of interest with a long name ${l + 1}` : 'No AOI')) : null,
    fixationStarts: starts,
    fixationEnds: ends,
    joins: Uint32Array.from(options.joins ?? []),
  }
}

function input(
  d: RecurrenceData | null,
  settings: Partial<RecurrencePlotSettings> = {},
  over: Partial<RecurrenceInput> = {}
): RecurrenceInput {
  const merged = { highlight: 'none', masking: 'none', participantId: PID, minLineLength: 2, ...settings } as RecurrencePlotSettings
  const highlightMask = d ? buildHighlightMask(d.matrix, d.fixationCount, merged.highlight, merged.masking, merged.minLineLength) : null
  return { data: d, settings: merged, participant: PID, noRange: null, highlightMask, refusal: null, ...over }
}

// ---------------------------------------------------------------------------------------------
// Stills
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

async function still(name: string, i: RecurrenceInput, width: number, height: number, scale: number, state: RecurrenceState = NO_STATE) {
  const s = plotStill(recurrenceSceneKit, i, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene }
}

/** Device px of the centre of cell (row i, col j), 0-based, in a placement. */
function cellCentre(boxes: Float32Array, n: number, row: number, col: number): [number, number] {
  const o = BOX.DATA * BOX_STRIDE
  const cell = boxes[o + 2] / n
  return [boxes[o] + (col + 0.5) * cell, boxes[o + 1] + (n - row - 0.5) * cell]
}

const SMALL = synthetic(14, 3, { aoi: true, durations: true, joins: [9] })
const DENSE = synthetic(320, 11, { aoi: true })

// ---------------------------------------------------------------------------------------------

describe('recurrence kit: the rules', () => {
  it('keeps every kit rule in every masking, with highlight and durations', () => {
    expect(checkKit(recurrenceSceneKit, input(SMALL), text)).toEqual([])
    expect(checkKit(recurrenceSceneKit, input(SMALL, { masking: 'diagonal', highlight: 'diagonal' }), text)).toEqual([])
    expect(checkKit(recurrenceSceneKit, input(SMALL, { masking: 'diagonalLower', highlight: 'horizontal' }), text)).toEqual([])
  })

  it('keeps every kit rule while a placeholder replaces the plot', () => {
    expect(checkKit(recurrenceSceneKit, input(null), text)).toEqual([])
    expect(checkKit(recurrenceSceneKit, input(synthetic(1, 1)), text)).toEqual([])
    const refusal = { message: 'Legend and Visualization share 6 fixations. This plot needs one AOI per fixation.', steps: ['Make an AOI selection'] }
    expect(checkKit(recurrenceSceneKit, input(null, {}, { refusal }), text)).toEqual([])
  })
})

describe('recurrence kit: every cell', () => {
  it('draws one field cell per recurrent pair the masking keeps and greys the masked ones', () => {
    for (const masking of ['none', 'diagonal', 'diagonalLower'] as const) {
      for (const d of [SMALL, DENSE]) {
        const n = d.fixationCount
        let recurrent = 0
        let masked = 0
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            if ((masking === 'diagonalLower' && j >= i) || (masking !== 'none' && i === j)) masked++
            else if (d.matrix[i * n + j]) recurrent++
          }
        }
        const counts = recurrenceCellCounts(input(d, { masking }))
        expect(counts?.recurrent).toBe(recurrent)
        expect(counts?.masked).toBe(masked)
        let drawn = 0
        for (const v of counts?.values ?? []) if (!Number.isNaN(v)) drawn++
        expect(drawn).toBe(recurrent + masked)
        // Row 0 of the field is fixation n: the matrix turned so fixation i counts upward.
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            const keep = !((masking === 'diagonalLower' && j >= i) || (masking !== 'none' && i === j))
            if (keep) expect(Number.isNaN(counts?.values[(n - 1 - i) * n + j] ?? NaN)).toBe(!d.matrix[i * n + j])
          }
        }
      }
    }
  })

  it('emits one n x n field, one line per join and axis, and the data entry', () => {
    const i = input(SMALL)
    const d = recurrenceSceneKit.decide(i, { width: 480, height: 400, text })
    const b = createSceneBuilder(text)
    recurrenceSceneKit.emit(i, d, b)
    const scene = b.finish()
    expect(scene.fields.length / FIELD_STRIDE).toBe(1)
    expect(scene.fields[GRID_COLS]).toBe(14)
    expect(scene.fields[GRID_ROWS]).toBe(14)
    let fieldMarks = 0
    for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === MARK.FIELD) fieldMarks++
    expect(fieldMarks).toBe(1)
    const roles: number[] = []
    for (let s = 0; s < scene.semantic.length; s += SEMANTIC_STRIDE) roles.push(scene.semantic[s + SEM_ROLE])
    expect(roles).toContain(ROLE.DATA)
    expect(roles).toContain(ROLE.AXIS_X)
    expect(roles).toContain(ROLE.AXIS_Y)
    expect(roles).toContain(ROLE.TICK)
    expect(roles.filter(r => r === ROLE.AXIS_TITLE)).toHaveLength(2)
    // The join: one line on each axis.
    let annotation = -1
    for (let s = 0; s < scene.semantic.length; s += SEMANTIC_STRIDE) if (scene.semantic[s + SEM_ROLE] === ROLE.ANNOTATION) annotation = s
    expect(scene.semantic[annotation + 3]).toBe(2)
  })

  it('labels fixation 1 and gives both sides of the square the same tick levels', () => {
    for (const [w, h] of [[360, 260], [720, 480], [1200, 760]]) {
      for (const data of [SMALL, DENSE]) {
        const i = input(data)
        const d = drawn(recurrenceSceneKit.decide(i, { width: w, height: h, text }))
        expect(Array.from(d.i.rungs)).toEqual(Array.from(d.j.rungs))
        expect(d.i.shown).toBe(d.j.shown)
        const b = createSceneBuilder(text)
        recurrenceSceneKit.emit(i, d, b)
        const scene = b.finish()
        const decoder = new TextDecoder()
        const runs: string[] = []
        for (let r = 0; r < scene.runs.length; r += 6) runs.push(decoder.decode(scene.strings.subarray(scene.runs[r + 2], scene.runs[r + 2] + scene.runs[r + 3])))
        expect(runs.filter(t => t === '1').length).toBe(2)
        expect(b.missing).toEqual([])
      }
    }
  })

  it('emits the placeholder alone without data', () => {
    const i = input(null)
    const d = recurrenceSceneKit.decide(i, { width: 480, height: 400, text })
    const b = createSceneBuilder(text)
    recurrenceSceneKit.emit(i, d, b)
    const scene = b.finish()
    expect(scene.fields.length).toBe(0)
    const runs: string[] = []
    const decoder = new TextDecoder()
    for (let r = 0; r < scene.runs.length; r += 6) runs.push(decoder.decode(scene.strings.subarray(scene.runs[r + 2], scene.runs[r + 2] + scene.runs[r + 3])))
    expect(runs).toContain('Fewer than 2 fixations to compare.')
  })
})

describe('recurrence kit: hit', () => {
  it('answers every cell with its pair and rows, and a masked cell with the participant alone, in every masking', () => {
    const n = 6
    const d = synthetic(n, 5, { aoi: true, durations: true })
    // The fixations' AOIs and each pair's duration sum in ms (null: not recurrent), as recorded from this input.
    const LONG = 'Area of interest with a long name 2'
    const aois = ['No AOI', LONG, LONG, LONG, LONG, 'No AOI']
    const sums: (number | null)[][] = [
      [659, 772, 415, 711, 493, null],
      [772, 884, 528, 824, 606, null],
      [415, 528, 171, 468, 249, null],
      [711, 824, 468, 764, 545, null],
      [493, 606, 249, 545, 327, null],
      [null, null, null, null, null, 356],
    ]
    const masked = { none: () => false, diagonal: (r: number, c: number) => r === c, diagonalLower: (r: number, c: number) => c >= r }
    const rowsOf = (r: number, c: number) => {
      const sum = sums[r][c]
      return [
        { key: 'Fixations', value: `i ${r + 1}, j ${c + 1}` },
        { key: 'AOI', value: aois[r] === aois[c] ? aois[r] : `i ${aois[r]}; j ${aois[c]}` },
        { key: 'Recurrent', value: sum === null ? 'No' : 'Yes' },
        ...(sum === null ? [] : [{ key: 'Duration sum', value: `${sum} ms` }]),
      ]
    }
    for (const masking of ['none', 'diagonal', 'diagonalLower'] as const) {
      const i = input(d, { masking })
      const s = plotStill(recurrenceSceneKit, i, text, 480, 420, 1)
      for (let row = 0; row < n; row++) {
        for (let col = 0; col < n; col++) {
          const [x, y] = cellCentre(s.placement.boxes, n, row, col)
          const hit = recurrenceSceneKit.hit?.(i, recurrenceSceneKit.decide(i, { width: 480, height: 420, text }), { scene: s.scene, placement: s.placement, text, x, y })
          if (masked[masking](row, col)) {
            // A masked cell names this participant with no time.
            expect(hit?.target).toBe(MASKED_PAIR)
            expect(hit?.cursor).toEqual({ participants: [PID] })
          } else {
            expect(hit?.target).toEqual({ row, col })
            expect(hit?.rows).toEqual(rowsOf(row, col))
            expect(hit?.cursor).toEqual({ participants: [PID], times: cellTimes(d, row, col) })
          }
        }
      }
    }
    // A pair publishes its two fixations' midpoints, ascending; a diagonal cell one.
    const mid = (k: number) => (d.fixationStarts[k] + d.fixationEnds[k]) / 2
    expect(cellTimes(d, 3, 1)).toEqual([mid(1), mid(3)])
    expect(cellTimes(d, 2, 2)).toEqual([mid(2)])
  })

  it('answers nothing outside the matrix or under a placeholder', () => {
    const i = input(SMALL)
    const s = plotStill(recurrenceSceneKit, i, text, 480, 420, 1)
    const d = recurrenceSceneKit.decide(i, { width: 480, height: 420, text })
    const o = BOX.DATA * BOX_STRIDE
    const probe = (x: number, y: number) => recurrenceSceneKit.hit?.(i, d, { scene: s.scene, placement: s.placement, text, x, y })
    expect(probe(s.placement.boxes[o] - 2, s.placement.boxes[o + 1] + 10)).toBeNull()
    expect(probe(s.placement.boxes[o] + 10, s.placement.boxes[o + 1] + s.placement.boxes[o + 3] + 2)).toBeNull()
    const none = input(null)
    const p = plotStill(recurrenceSceneKit, none, text, 480, 420, 1)
    const dn = recurrenceSceneKit.decide(none, { width: 480, height: 420, text })
    expect(recurrenceSceneKit.hit?.(none, dn, { scene: p.scene, placement: p.placement, text, x: 200, y: 200 })).toBeNull()
  })
})

describe('recurrence kit: overlay', () => {
  function guides(state: RecurrenceState, participant = PID): number {
    const i = { ...input(SMALL), participant }
    const d = recurrenceSceneKit.decide(i, { width: 480, height: 400, text })
    const b = createSceneBuilder(text)
    recurrenceSceneKit.overlay?.(i, d, state, b)
    const scene = b.finish()
    let lines = 0
    for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === MARK.LINE) lines++
    return lines
  }

  it('guides the hovered pair and the cursor fixation of this participant only', () => {
    const inFixation = (SMALL.fixationStarts[2] + SMALL.fixationEnds[2]) / 2
    const inSaccade = SMALL.fixationEnds[2] + 10
    expect(guides(NO_STATE)).toBe(0)
    expect(guides(stateOf({ row: 3, col: 1 }))).toBe(2)
    expect(guides(stateOf(MASKED_PAIR))).toBe(0)
    expect(guides(stateOf({ row: 3, col: 1 }, { times: [inFixation], participants: [PID] }))).toBe(4)
    expect(guides(stateOf(null, { times: [inSaccade], participants: [PID] }))).toBe(0)
    expect(guides(stateOf(null, { times: [inFixation], participants: [99] }))).toBe(0)
  })
})

describe('recurrence kit: stills', () => {
  const sizes: [number, number][] = [[360, 260], [720, 480], [1200, 760]]

  it('renders the small and the dense matrix at three sizes, cells in their colours', async () => {
    const variants: [string, RecurrenceInput][] = [
      ['small', input(SMALL, { masking: 'diagonal' })],
      ['small-lower-highlight', input(SMALL, { masking: 'diagonalLower', highlight: 'diagonal' })],
      ['dense', input(DENSE, { masking: 'diagonal' })],
      ['dense-highlight', input(DENSE, { masking: 'none', highlight: 'horizontal', minLineLength: 3 })],
    ]
    for (const [name, i] of variants) {
      for (const [w, h] of sizes) {
        const hover = name === 'small' ? { row: 10, col: 4 } : null
        const { img, placement } = await still(`${name}-${w}x${h}`, i, w, h, 2, stateOf(hover))
        const data = i.data
        if (!data) continue
        const n = data.fixationCount
        const o = BOX.DATA * BOX_STRIDE
        expect(placement.boxes[o + 2]).toBeCloseTo(placement.boxes[o + 3], 3)
        if (name !== 'small') continue
        // A plain recurrent cell (no AOI, no duration weighting at the maximum) takes its colour;
        // a masked diagonal cell the inactive grey.
        const cell = placement.boxes[o + 2] / n
        if (cell < 6) continue
        const [dx, dy] = cellCentre(placement.boxes, n, 5, 5)
        near(pixel(img, dx, dy), cssBytes(RECURRENCE_LAYOUT.diagonalColor), 3)
        for (let row = 0; row < n; row++) {
          for (let col = 0; col < n; col++) {
            const color = data.fixationAoiColors[col]
            const at = row * n + col
            if (row === col || !data.matrix[at] || color === null || (hover && (row === hover.row || col === hover.col))) continue
            if (data.durationMatrix === null) continue
            let max = 0
            for (const v of data.durationMatrix) max = Math.max(max, v)
            if (data.durationMatrix[at] !== max) continue
            const [x, y] = cellCentre(placement.boxes, n, row, col)
            near(pixel(img, x, y), cssBytes(color), 3)
          }
        }
      }
    }
  }, 60_000)

  it('shows the placeholder on a sheet tinted to its bottom edge', async () => {
    const { img, placement } = await still('placeholder-720x480', input(null), 720, 480, 2)
    near(pixel(img, 20, 20), [255, 245, 214], 2)
    near(pixel(img, 20, placement.height - 10), [255, 245, 214], 2)
  })

  it('keeps every isolated recurrent pair visible in a matrix far denser than its pixels', async () => {
    // 2000 fixations over about 150 device px: some 13 cells per pixel. Each pair stands alone.
    const n = 2000
    const r = rng(17)
    const matrix = new Uint8Array(n * n)
    const pairs: [number, number][] = []
    while (pairs.length < 60) {
      const i = Math.floor(r() * n)
      const j = Math.floor(r() * n)
      if (i === j) continue
      matrix[i * n + j] = 1
      pairs.push([i, j])
    }
    const d: RecurrenceData = {
      matrix,
      durationMatrix: null,
      fixationCount: n,
      fixationAoiColors: new Array<string | null>(n).fill(null),
      fixationAois: null,
      fixationStarts: Float64Array.from({ length: n }, (_, k) => k * 100),
      fixationEnds: Float64Array.from({ length: n }, (_, k) => k * 100 + 80),
      joins: new Uint32Array(0),
    }
    const { img, placement } = await still('isolated-2000-260x240', input(d, { masking: 'none' }), 260, 240, 1)
    const o = BOX.DATA * BOX_STRIDE
    expect(n / placement.boxes[o + 2]).toBeGreaterThan(8)
    for (const [row, col] of pairs) {
      const [x, y] = cellCentre(placement.boxes, n, row, col)
      const p = pixel(img, x, y)
      expect(255 * 3 - p[0] - p[1] - p[2], `pair ${row}, ${col} at ${x}, ${y}`).toBeGreaterThan(60)
    }
  }, 60_000)
})
