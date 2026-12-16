import { describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { getColorForValue, resolveScale, smoothRamp, type ColorRamp } from '$lib/color/scale'
import { UI_COLORS } from '$lib/color/palettes'
import { highlightRef } from '$lib/data/highlightRef'
import type { MetricCorrelationResult } from '$lib/plots/metric-correlation/types'
import {
  CELLS, FADE_COLS, FADE_ROWS, matrixSceneKit, type MatrixInput, type MatrixState, type MatrixTarget,
} from '$lib/plots/shared/matrix/sceneKit'
import { splomCells } from '$lib/plots/shared/matrix/sceneSplom'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { drawn, inPlaceholder } from './refusal'
import type { PlotPlacement } from '$lib/render/placement'
import {
  BOX_STRIDE, FIELD_GRID, FIELD_STRIDE, GRID_COLS, GRID_ROWS, HEAD, MARK, MARK_I_STRIDE, ROLE, RUN_STRIDE,
  SEMANTIC_STRIDE, SEM_ROLE, headKind, type Scene,
} from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, boxValue, CHANNEL, COLUMN_FORM, FADE, fitFrame, frameBoxes } from '$lib/render/chrome/frame'
import { NO_CURSOR } from '$lib/render/chrome/hover'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { capHeight, FACE, NAME_MAX, PAD_SIDE, parseCssColor, TEXT_SIZE, TICK_LABEL_GAP } from '$lib/render/chrome/tokens'
import { isRefusal } from '$lib/render/chrome/placeholder'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set MATRIX_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.MATRIX_STILLS
const LONG_DASH = String.fromCharCode(0x2014)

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

const GREYS = smoothRamp(['#ffffff', '#000000'])
const YLORRD = resolveScale(undefined, 'ylorrd')
const STEPPED: ColorRamp = { colors: ['#fee5d9', '#fcae91', '#fb6a4a', '#de2d26', '#a50f15'], stepped: true }
const aoi = (id: number) => highlightRef('aoi', id)

// ---------------------------------------------------------------------------------------------
// Inputs: the shapes the four plot definitions build, from seeded data.
// ---------------------------------------------------------------------------------------------

/** The old kit's own test input: 2 by 2 transitions. */
function tiny(over: Partial<MatrixInput> = {}): MatrixInput {
  return {
    matrix: new Float64Array([0, 1, 2.341, 3]),
    labels: ['A', 'B'],
    xAxisTitle: 'To',
    yAxisTitle: 'From',
    colorRamp: GREYS,
    legendTitle: 'Transitions / count',
    getCellTooltip: (row, col) => [{ key: 'Cell', value: `${row},${col}` }],
    ...over,
  }
}

const AOI_NAMES = ['Logo', 'Headline of the article', 'Price', 'Product photograph, left', 'Buy button', 'Reviews', 'Navigation bar', 'Footer links and legal text']

/** A transition matrix over n AOIs with long names, counts with zeros, No AOI and Outside. */
function transitions(n: number, seed = 3, over: Partial<MatrixInput> = {}): MatrixInput {
  const r = rng(seed)
  const labels = Array.from({ length: n }, (_, i) => (i === n - 2 ? 'No AOI' : i === n - 1 ? 'Outside' : `${AOI_NAMES[i % AOI_NAMES.length]}${i >= AOI_NAMES.length ? ` ${Math.floor(i / AOI_NAMES.length) + 1}` : ''}`))
  const matrix = new Float64Array(n * n)
  for (let i = 0; i < n * n; i++) matrix[i] = r() < 0.3 ? 0 : Math.floor(r() * r() * 60)
  matrix[1] = NaN
  return {
    matrix,
    labels,
    labelIds: labels.map((_, i) => aoi(i === n - 2 ? -1 : i === n - 1 ? -2 : i + 1)),
    xAxisTitle: 'To AOI',
    yAxisTitle: 'From AOI',
    colorRamp: YLORRD,
    colorValueRange: [0, 0],
      belowMinColor: '#d9d9d9',
    aboveMaxColor: '#4a1486',
      hideZeroValues: true,
    formatCellValue: v => String(v),
    legendTitle: 'Transitions / count (sum of 24 participants)',
    fitSteps: ['Join some AOIs in Prepare'],
    getCellTooltip: (row, col) => [{ key: 'Cell', value: `${row},${col}` }],
    ...over,
  }
}

/** A metric matrix: participants by stimuli, fit columns, NaN for missing recordings. */
function metricMatrix(rows: number, cols: number, seed = 5): MatrixInput {
  const r = rng(seed)
  const matrix = new Float64Array(rows * cols)
  for (let i = 0; i < matrix.length; i++) matrix[i] = r() < 0.08 ? NaN : Math.round(r() * 4000) / 10
  return {
    matrix,
    rowLabels: Array.from({ length: rows }, (_, i) => `Participant ${String(i + 1).padStart(2, '0')}${i % 9 === 4 ? ' (second session)' : ''}`),
    colLabels: Array.from({ length: cols }, (_, i) => (i % 3 === 1 ? `Stimulus ${i + 1} with a long name` : `Stimulus ${i + 1}`)),
    rowParticipantIds: Array.from({ length: rows }, (_, i) => 100 + i),
    xAxisTitle: 'Stimulus',
    yAxisTitle: 'Participant',
    colorRamp: YLORRD,
    colorValueRange: [0, 0],
      cells: 'fit',
    legendTitle: 'Dwell time / ms (fixations on AOIs)',
    getCellTooltip: () => [],
  }
}

/** A correlation result over m metrics and p participants, with gaps. */
function correlation(m: number, p: number, seed = 9): MetricCorrelationResult {
  const r = rng(seed)
  const names = ['Fixation count', 'Dwell time', 'Time to first fixation', 'Revisits', 'Mean fixation duration', 'Saccade amplitude', 'Pupil size', 'Blink rate']
  const units = ['', 'ms', 'ms', '', 'ms', 'deg', 'mm', 'per min']
  const base = Array.from({ length: p }, () => r())
  const vectors = Array.from({ length: m }, (_, k) => ({
    metricId: `m${k}`,
    values: base.map(b => (r() < 0.06 ? NaN : (k % 2 === 0 ? b : 1 - b) * 100 + r() * 30 * (k + 1))),
  }))
  const cells = []
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < m; b++) {
      const xs = vectors[b].values
      const ys = vectors[a].values
      let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0
      for (let i = 0; i < p; i++) {
        if (Number.isNaN(xs[i]) || Number.isNaN(ys[i])) continue
        n++; sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; syy += ys[i] * ys[i]; sxy += xs[i] * ys[i]
      }
      const cov = sxy - (sx * sy) / n
      const rv = cov / Math.sqrt((sxx - (sx * sx) / n) * (syy - (sy * sy) / n))
      cells.push({ rowMetricId: `m${a}`, colMetricId: `m${b}`, r: a === 1 && b === 3 ? null : rv, n })
    }
  }
  return {
    metrics: Array.from({ length: m }, (_, k) => ({ id: `m${k}`, label: names[k % names.length], unit: units[k % units.length] })),
    vectors,
    cells,
    correlationMethod: 'pearson',
    sampleSize: p,
    participantIds: Array.from({ length: p }, (_, i) => 500 + i),
  }
}

function correlationInput(result: MetricCorrelationResult, splom: boolean): MatrixInput {
  const n = result.metrics.length
  const matrix = new Float64Array(n * n)
  result.cells.forEach((c, i) => (matrix[i] = c.r === null ? NaN : c.r))
  const shared = {
    labels: result.metrics.map(m => m.label),
    xAxisTitle: 'Metric',
    yAxisTitle: 'Metric',
    matrix,
    colorValueRange: [-1, 1] as [number, number],
      maskDiagonal: true,
    legendTitle: 'Pearson correlation coefficient (N = 30)',
    fitSteps: ['Select fewer metrics in Plot Settings > Metrics'],
    getCellTooltip: () => [],
  }
  return splom
    ? { ...shared, colorRamp: smoothRamp(['#eef1f7', '#f5f6f8', '#f8eeee']), legendTitleOnly: true, minLegibleCellSize: 12, splom: splomCells(result) }
    : { ...shared, colorRamp: smoothRamp(['#2166ac', '#ffffff', '#ca0020']) }
}

const NONE: MatrixState = { hover: null, highlights: [], cursor: NO_CURSOR, playback: PARKED_PLAYBACK }

/** A state with the given hover, highlights and cursor participants. */
function state(hover: MatrixTarget | null, highlights: readonly number[] = [], participants: readonly number[] = []): MatrixState {
  return { hover, highlights, cursor: { times: [], participants }, playback: PARKED_PLAYBACK }
}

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

function boxOf(p: PlotPlacement, b: number) {
  const o = b * BOX_STRIDE
  return { x: p.boxes[o], y: p.boxes[o + 1], w: p.boxes[o + 2], h: p.boxes[o + 3] }
}

/** Device px of a cell's centre. */
function cellCentre(p: PlotPlacement, input: MatrixInput, row: number, col: number): [number, number] {
  const rows = (input.rowLabels ?? input.labels ?? []).length
  const cols = (input.colLabels ?? input.labels ?? []).length
  const g = boxOf(p, CELLS)
  return [g.x + ((col + 0.5) / cols) * g.w, g.y + ((row + 0.5) / rows) * g.h]
}

async function still(name: string, input: MatrixInput, width: number, height: number, scale = 2, state: MatrixState = NONE) {
  const s = plotStill(matrixSceneKit, input, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene }
}

/** Marks of a kind, the placeholder's apart. */
function marksOfKind(scene: Scene, kind: number): number {
  let n = 0
  for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === kind && !inPlaceholder(scene, m)) n++
  return n
}

function runTexts(scene: Scene): string[] {
  const out: string[] = []
  const decoder = new TextDecoder()
  for (let r = 0; r * RUN_STRIDE < scene.runs.length; r++) {
    const at = scene.runs[r * RUN_STRIDE + 2]
    const len = scene.runs[r * RUN_STRIDE + 3]
    out.push(decoder.decode(scene.strings.subarray(at, at + len)))
  }
  return out
}

function semanticCount(scene: Scene, role: number): number {
  let n = 0
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role) n++
  return n
}

/** Semantic entries of a role that carry a value: the cell values (the placeholder is an annotation without one). */
function valuedCount(scene: Scene, role: number): number {
  let n = 0
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role && !Number.isNaN(scene.semanticValues[e])) n++
  return n
}

// ---------------------------------------------------------------------------------------------

describe('matrix kit: the rules', () => {
  it('keeps every kit rule for a small transition matrix with a colour bar and caps', () => {
    expect(checkKit(matrixSceneKit, tiny(), text)).toEqual([])
    expect(checkKit(matrixSceneKit, transitions(6, 3, { colorValueRange: [2, 30] }), text)).toEqual([])
  })

  it('keeps every kit rule for a dense matrix with long names and a stepped scale', () => {
    expect(checkKit(matrixSceneKit, transitions(40), text)).toEqual([])
    expect(checkKit(matrixSceneKit, transitions(24, 4, { colorRamp: STEPPED }), text)).toEqual([])
  })

  it('keeps every kit rule for fit columns (participants by stimuli)', () => {
    expect(checkKit(matrixSceneKit, metricMatrix(26, 7), text)).toEqual([])
    expect(checkKit(matrixSceneKit, metricMatrix(4, 3), text)).toEqual([])
  })

  it('keeps every kit rule for the correlation heatmap and the SPLOM', () => {
    const result = correlation(6, 30)
    expect(checkKit(matrixSceneKit, correlationInput(result, false), text)).toEqual([])
    expect(checkKit(matrixSceneKit, correlationInput(result, true), text)).toEqual([])
  })

  it('keeps every kit rule for a data placeholder', () => {
    expect(checkKit(matrixSceneKit, tiny({ placeholder: { message: 'No AOIs for this stimulus and AOI selection.', steps: ['Pick another Stimulus'] } }), text)).toEqual([])
  })
})

describe('matrix kit: nothing dropped', () => {
  it('holds one grid field of rows by columns and a label per shown value and name', () => {
    const input = transitions(12)
    const s = plotStill(matrixSceneKit, input, text, 900, 700, 1)
    const fields = Array.from({ length: s.scene.fields.length / FIELD_STRIDE }, (_, f) => s.scene.fields.subarray(f * FIELD_STRIDE, (f + 1) * FIELD_STRIDE))
    const grid = fields.filter(f => f[0] === FIELD_GRID && f[GRID_COLS] === 12)
    expect(grid).toHaveLength(1)
    expect(grid[0][GRID_ROWS]).toBe(12)
    // Shown values: finite and not zero (hideZeroValues); the range is automatic, so none is past it.
    let shown = 0
    for (let i = 0; i < 144; i++) if (Number.isFinite(input.matrix[i]) && input.matrix[i] !== 0) shown++
    expect(valuedCount(s.scene, ROLE.ANNOTATION)).toBe(shown)
    const texts = runTexts(s.scene)
    // Each name twice (row and column); every name and both colour bar ends are tick labels.
    for (const name of input.labels ?? []) expect(texts.filter(t => t === name).length).toBe(2)
    expect(semanticCount(s.scene, ROLE.TICK_LABEL)).toBe(24 + 2)
  })

  it('draws one disc per complete pair in the SPLOM and the coefficients and units', () => {
    const result = correlation(5, 40)
    const input = correlationInput(result, true)
    const s = plotStill(matrixSceneKit, input, text, 900, 760, 1)
    let pairs = 0
    for (let a = 1; a < 5; a++) {
      for (let b = 0; b < a; b++) {
        for (let p = 0; p < 40; p++) if (!Number.isNaN(result.vectors[a].values[p]) && !Number.isNaN(result.vectors[b].values[p])) pairs++
      }
    }
    expect(marksOfKind(s.scene, MARK.DISC)).toBe(pairs)
    const texts = runTexts(s.scene)
    expect(texts).toContain(LONG_DASH)
    expect(texts).toContain('ms')
    expect(texts).toContain('Fixation count')
    // The caption alone, no bar.
    expect(texts).toContain('Pearson correlation coefficient (N = 30)')
  })

  it('holes the masked diagonal and keeps it out of the values', async () => {
    const input = correlationInput(correlation(6, 30), false)
    const s = plotStill(matrixSceneKit, input, text, 700, 600, 1)
    // A masked cell has no ink: the sheet shows through.
    const { img, placement } = await still('masked', input, 700, 600, 1)
    for (let i = 0; i < 6; i++) {
      const [x, y] = cellCentre(placement, input, i, i)
      const got = pixel(img, x, y)
      const want = cssBytes(UI_COLORS.BG_PRIMARY)
      for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k])).toBeLessThanOrEqual(2)
    }
    // 30 off-diagonal cells, one undefined (1, 3).
    expect(valuedCount(s.scene, ROLE.ANNOTATION)).toBe(30 - 1)
  })
})

describe('matrix kit: colours, hits and highlights', () => {
  it('paints each cell in the old kit colour, special classes included', async () => {
    const input = transitions(6, 3, { colorValueRange: [2, 30], hideZeroValues: false })
    const { img, placement } = await still('colours', input, 720, 560, 1)
    const [min, max] = [2, 30]
    const g = boxOf(placement, CELLS)
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 6; col++) {
        const v = input.matrix[row * 6 + col]
        // An undefined cell has no ink: the sheet shows through, never the scale's floor.
        const css = !Number.isFinite(v) ? UI_COLORS.BG_PRIMARY : v < min ? '#d9d9d9' : v > max ? '#4a1486' : getColorForValue(v, min, max, YLORRD)
        // A pixel off the centre, away from the value text.
        const [x, y] = cellCentre(placement, input, row, col)
        const got = pixel(img, x - (g.w / 6) * 0.4, y - (g.h / 6) * 0.4)
        const want = cssBytes(css)
        for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k]), `cell ${row},${col} (${v})`).toBeLessThanOrEqual(2)
      }
    }
  })

  it('answers each cell with its tooltip, a name with its highlight toggle, and the caps', () => {
    const input = transitions(6, 3, { colorValueRange: [2, 30] })
    const scale = 2
    const s = plotStill(matrixSceneKit, input, text, 640, 520, scale)
    const d = matrixSceneKit.decide(input, { width: 640, height: 520, text })
    const hit = (x: number, y: number) => matrixSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x, y }) ?? null
    const g = boxOf(s.placement, CELLS)
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 6; col++) {
        const [x, y] = cellCentre(s.placement, input, row, col)
        const got = hit(x, y)
        expect(got?.target).toEqual({ kind: 'cell', row, col })
        expect(got?.rows).toEqual([{ key: 'Cell', value: `${row},${col}` }])
        // The tooltip points at the cell's lower right corner; AOIs are not participants.
        expect(got?.x).toBeCloseTo(g.x + ((col + 1) / 6) * g.w, 3)
        expect(got?.y).toBeCloseTo(g.y + ((row + 1) / 6) * g.h, 3)
        expect(got?.cursor).toBeUndefined()
        expect(got?.toggle).toBeUndefined()
      }
    }
    const ids = input.labelIds ?? []
    const labels = input.labels ?? []
    // A row name and a column name toggle the label's highlight.
    const left = boxOf(s.placement, BOX.LEFT)
    const [, y2] = cellCentre(s.placement, input, 2, 0)
    expect(hit(left.x + left.w - 20, y2)).toMatchObject({ target: { kind: 'name', axis: 0, item: 2 }, toggle: { ref: ids[2], name: labels[2] } })
    // A point on the column name's run, half a cap above its baseline.
    const [x3] = cellCentre(s.placement, input, 0, 3)
    const theta = s.placement.channels[CHANNEL.COLUMN_TURN]
    const align = s.placement.channels[CHANNEL.COLUMN_TURN + 1]
    const w = Math.min(text.measure(labels[3] ?? '', FACE.REGULAR) * TEXT_SIZE, NAME_MAX) * scale
    const along = w / 2 - w * 0.5 * align
    const cap = capHeight(text, FACE.REGULAR) * TEXT_SIZE * scale
    const ax = x3 + along * Math.cos(theta) + (cap / 2) * Math.sin(theta)
    const ay = g.y - TICK_LABEL_GAP * scale + along * Math.sin(theta) - (cap / 2) * Math.cos(theta)
    expect(hit(ax, ay)).toMatchObject({ target: { kind: 'name', axis: 1, item: 3 }, toggle: { ref: ids[3], name: labels[3] } })
    // The caps of the colour bar, with their end values.
    const bar = boxOf(s.placement, BOX.COLORBAR)
    expect(hit(bar.x - 4, bar.y + bar.h / 2)).toMatchObject({ target: { kind: 'cap', side: 'below' }, rows: [{ key: 'Below min', value: 'Values below 2' }] })
    expect(hit(bar.x + bar.w + 4, bar.y + bar.h / 2)).toMatchObject({ target: { kind: 'cap', side: 'above' }, rows: [{ key: 'Above max', value: 'Values above 30' }] })
    // Without label ids a name only names itself and toggles nothing; outside the plot's parts nothing.
    const plain = { ...input, labelIds: undefined }
    const named = matrixSceneKit.hit?.(plain, d, { scene: s.scene, placement: s.placement, text, x: left.x + left.w - 20, y: y2 })
    expect(named?.rows).toEqual([{ key: '', value: labels[2] }])
    expect(named?.toggle).toBeUndefined()
    expect(hit(2, 2)).toBeNull()
  })

  it('puts the participants a cell designates on the PLOT CURSOR', () => {
    // Participants by stimuli: the row's participant.
    const rows = metricMatrix(6, 3)
    const s = plotStill(matrixSceneKit, rows, text, 700, 500, 1)
    const d = matrixSceneKit.decide(rows, { width: 700, height: 500, text })
    const [x, y] = cellCentre(s.placement, rows, 4, 2)
    expect(matrixSceneKit.hit?.(rows, d, { scene: s.scene, placement: s.placement, text, x, y })?.cursor).toEqual({ participants: [104] })
    // Participants by participants: the pair, deduped and sorted; the diagonal is one person.
    const ids = [30, 10, 20]
    const pairs = tiny({ matrix: new Float64Array(9), labels: ['P30', 'P10', 'P20'], rowParticipantIds: ids, colParticipantIds: ids })
    const sp = plotStill(matrixSceneKit, pairs, text, 600, 500, 1)
    const dp = matrixSceneKit.decide(pairs, { width: 600, height: 500, text })
    const at = (row: number, col: number) => {
      const [px, py] = cellCentre(sp.placement, pairs, row, col)
      return matrixSceneKit.hit?.(pairs, dp, { scene: sp.scene, placement: sp.placement, text, x: px, y: py })?.cursor
    }
    expect(at(0, 1)).toEqual({ participants: [10, 30] })
    expect(at(2, 2)).toEqual({ participants: [20] })
  })

  it('keeps the last turned column name inside the sheet', () => {
    for (const [input, w, h] of [[metricMatrix(26, 7), 720, 480], [transitions(6), 640, 520], [transitions(12), 360, 260]] as const) {
      const scale = 2
      const s = plotStill(matrixSceneKit, input, text, w, h, scale)
      const g = boxOf(s.placement, CELLS)
      const cols = (input.colLabels ?? input.labels ?? []).length
      const theta = s.placement.channels[CHANNEL.COLUMN_TURN]
      const align = s.placement.channels[CHANNEL.COLUMN_TURN + 1]
      const label = (input.colLabels ?? input.labels ?? [])[cols - 1]
      const d = matrixSceneKit.decide(input, { width: w, height: h, text })
      if (isRefusal(d) || d.colNames.stride === 0) continue
      const run = Math.min(text.measure(label, FACE.REGULAR) * TEXT_SIZE, d.colNames.cut) * scale
      const end = g.x + ((cols - 0.5) / cols) * g.w + (run - run * 0.5 * align) * Math.cos(theta)
      expect(end, `${label} at ${w}x${h}`).toBeLessThanOrEqual(w * scale)
    }
  })

  it('draws a colour field at any size, and answers nothing under the fit placeholder of a matrix with a legible cell', () => {
    expect(matrixSceneKit.decide(transitions(60), { width: 296, height: 256, text }).fades[FADE.PLACEHOLDER]).toBe(0)
    const input = transitions(60, 3, { minLegibleCellSize: 8 })
    const s = plotStill(matrixSceneKit, input, text, 300, 260, 1)
    const d = matrixSceneKit.decide(input, { width: 296, height: 256, text })
    expect(d.fades[FADE.PLACEHOLDER]).toBe(1)
    const [x, y] = cellCentre(s.placement, input, 1, 1)
    expect(matrixSceneKit.hit?.(input, d, { scene: s.scene, placement: s.placement, text, x, y })).toBeNull()
  })

  it('greys cells off the highlight in the overlay, the old dimCell rule', async () => {
    const input = transitions(6, 3, { hideZeroValues: false })
    const lit = state(null, [aoi(1), aoi(99)])
    const { img, placement } = await still('highlight', input, 640, 520, 1, lit)
    const g = boxOf(placement, CELLS)
    for (const [row, col, dim] of [[0, 3, false], [3, 0, false], [3, 4, true], [5, 5, true]] as const) {
      const [x, y] = cellCentre(placement, input, row, col)
      const got = pixel(img, x - (g.w / 6) * 0.4, y - (g.h / 6) * 0.4)
      const isGrey = got[0] > 240 && got[1] > 240 && got[2] > 240
      expect(isGrey, `cell ${row},${col}: ${got}`).toBe(dim)
    }
  })

  it('marks the hovered row and column and the cursor participants without doubling the tint', () => {
    const input = metricMatrix(10, 5)
    const s = plotStill(matrixSceneKit, input, text, 700, 500, 1, state({ kind: 'cell', row: 2, col: 1 }, [], [105]))
    // Two rows whole, the column in three pieces around them.
    expect(s.overlay === null ? 0 : marksOfKind(s.overlay, MARK.RECT)).toBe(2 + 3)
  })

  it('thins names to every k-th once their cells are narrower than a line, never numbering them', () => {
    const input = transitions(80)
    const d = drawn(matrixSceneKit.decide(input, { width: 900, height: 800, text }))
    expect(d.colNames.stride).toBeGreaterThan(1)
    expect(d.rowNames.stride).toBeGreaterThan(1)
    const texts = runTexts(plotStill(matrixSceneKit, input, text, 900, 800, 1).scene)
    expect(texts.some(t => t.includes('order indices'))).toBe(false)
    expect(texts).not.toContain('1')
  })

  it('keeps both axis titles and the key on a plot too small for names', () => {
    const input = transitions(31)
    for (let width = 220; width <= 300; width += 10) {
      const f = fitFrame(drawn(matrixSceneKit.decide(input, { width, height: width, text })).frame, width, width)
      expect(f, `at ${width}`).toMatchObject({ rows: { cut: 0, titled: true }, columns: { cut: 0, titled: true }, colorbar: { bar: true } })
    }
    const texts = runTexts(plotStill(matrixSceneKit, input, text, 240, 240, 1).scene)
    expect(texts).toContain(input.xAxisTitle)
    expect(texts).toContain(input.yAxisTitle)
  })

  it('names both directions wherever the names of one axis stand', () => {
    const input = transitions(10)
    let alone = 0
    for (let width = 200; width <= 900; width += 20) {
      for (let height = 200; height <= 900; height += 20) {
        const d = matrixSceneKit.decide(input, { width, height, text })
        if (isRefusal(d)) continue
        const f = fitFrame(d.frame, width, height)
        const rows = (f.rows?.cut ?? 0) > 0
        const cols = (f.columns?.cut ?? 0) > 0
        if (rows === cols) continue
        alone++
        expect([width, height, f.rows?.titled, f.columns?.titled]).toEqual([width, height, true, true])
      }
    }
    expect(alone).toBeGreaterThan(0)
  })

  /** The decision and its fitted frame at a size, with DATA's size in content px. */
  const fitted = (input: MatrixInput, width: number, height: number) => {
    const d = drawn(matrixSceneKit.decide(input, { width, height, text }))
    const frame = fitFrame(d.frame, width, height)
    const boxes = frameBoxes(frame, width, height)
    return { d, frame, w: boxValue(boxes, BOX.DATA, 2), h: boxValue(boxes, BOX.DATA, 3) }
  }

  it('takes back no name, no key and no word of its title as a matrix grows in its shape', () => {
    for (const n of [4, 8, 14, 31]) {
      const input = transitions(n)
      let before = [0, 0, 0, 0]
      for (let width = 160; width <= 1200; width *= 1.01) {
        const { frame } = fitted(input, width, width * 0.96)
        const now = [frame.rows?.cut ?? 0, frame.columns?.cut ?? 0, frame.colorbar === null ? 0 : 1, frame.colorbar?.title ?? 0]
        for (let k = 0; k < now.length; k++) expect(now[k], `${n} AOIs at ${Math.round(width)}, part ${k}`).toBeGreaterThanOrEqual(before[k])
        before = now
      }
      expect(Math.min(...before), `${n} AOIs`).toBeGreaterThan(0)
    }
  })

  it('writes values only where both axes are named', () => {
    const input = transitions(8)
    let valued = 0
    for (let width = 200; width <= 1000; width += 20) {
      for (let height = 200; height <= 1000; height += 40) {
        const d = matrixSceneKit.decide(input, { width, height, text })
        if (isRefusal(d) || d.valueSize === 0) continue
        valued++
        expect(Math.min(d.rowNames.stride, d.colNames.stride), `${width}x${height}`).toBeGreaterThan(0)
      }
    }
    expect(valued).toBeGreaterThan(0)
  })

  it('draws the cells in before row names come, so they shrink by less at once', () => {
    const input = transitions(31)
    let last = fitted(input, 200, 600)
    for (let width = 201; width <= 900; width++) {
      const now = fitted(input, width, 600)
      if ((now.frame.rows?.cut ?? 0) > 0) {
        expect(last.frame.maxDataWidth).toBeGreaterThan(0)
        expect(last.w).toBeLessThan(width - 1 - 2 * PAD_SIDE - 1)
        return
      }
      last = now
    }
    expect.unreachable('row names never came')
  })

  it('seats the column title over the names under it, not over a longer one far from it', () => {
    const short = Array.from({ length: 16 }, (_, i) => `Area ${i + 1}`)
    const seat = (labels: string[]) => {
      const { frame } = fitted({ ...transitions(16), labels }, 900, 900)
      expect(frame.columns?.form).toBe(COLUMN_FORM.STEEP)
      return frame.columns?.seat ?? 0
    }
    const near = seat(short.map((name, i) => (i === 8 ? 'Navigation and search' : name)))
    const far = seat(short.map((name, i) => (i === 15 ? 'Navigation and search' : name)))
    expect(far).toBeLessThan(near)
    expect(far).toBeGreaterThanOrEqual(text.measure('Area 10', FACE.REGULAR) * TEXT_SIZE)
  })

  it('stands the key alike for a short and a long metric name, at every size', () => {
    const named = (title: string) => ({ ...transitions(12), legendTitle: title })
    for (let width = 200; width <= 1200; width += 20) {
      const [short, long] = ['Transitions / count', 'Transition relative frequency / %'].map(title => fitted(named(title), width, width * 0.9))
      expect(long.frame.colorbar === null, `at ${width}`).toBe(short.frame.colorbar === null)
      expect([long.w, long.h], `at ${width}`).toEqual([short.w, short.h])
    }
  })

  it('keeps a key of a title alone inside the sheet, under the matrix', () => {
    const input = correlationInput(correlation(6, 30), true)
    let keyed = 0
    for (let width = 200; width <= 900; width += 10) {
      const { frame } = fitted(input, width, width * 0.7)
      if (frame.colorbar === null) continue
      keyed++
      expect(frame.colorbar).toMatchObject({ bar: false })
    }
    expect(keyed).toBeGreaterThan(0)
  })
})

describe('matrix kit: stills', () => {
  const sizes: [number, number][] = [[360, 260], [720, 480], [1200, 760]]
  const variants: [string, () => MatrixInput][] = [
    ['transition-small', () => tiny()],
    ['transition-dense', () => transitions(28)],
    ['metric-fit', () => metricMatrix(26, 7)],
    ['correlation', () => correlationInput(correlation(8, 30), false)],
    ['splom', () => correlationInput(correlation(5, 40), true)],
  ]
  for (const [name, make] of variants) {
    it(`renders ${name} at three sizes`, async () => {
      for (const [w, h] of sizes) {
        const { img, placement } = await still(`${name}-${w}x${h}`, make(), w, h, 2)
        expect(img.width).toBe(w * 2)
        expect(boxOf(placement, CELLS).w).toBeGreaterThan(0)
      }
    })
  }

  it('renders the placeholders over the sheet', async () => {
    await still('placeholder-data', tiny({ placeholder: 'No AOIs for this stimulus.' }), 360, 260, 2)
    await still('placeholder-fit', transitions(80), 360, 260, 2)
  })
})
