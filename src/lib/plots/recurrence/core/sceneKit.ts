// The recurrence plot on the plot engine: one participant's N x N fixation-pair matrix. Fixation i
// counts upward, fixation j rightward, and every pair is one square cell of a pooled grid field: at
// any density a pixel shows the largest value under it, so an isolated recurrent pair never
// vanishes (the old texture's strongest cell per pixel), and cells are never interpolated.
//
// Both axes carry the fixation number as a data value: fixation k (1-based) is the cell from
// k - 0.5 to k + 0.5, so ticks sit on cell centres and the matrix fills DATA exactly. Fixation 1 is
// always labelled.
//
// The field's values name a colour and an opacity at once. Every colour c owns three ramp stops
// [faint, full, full]: a value 3c + f with f in [0, 1] mixes faint into full (the duration
// weighting), 3c + 1.5 is the colour at full opacity, NaN is an empty cell. The interpolated ramp
// mixes only within one colour's stops, so no cell ever takes a neighbour colour's ink. The colour
// order is the pooling's precedence: masked < dimmed < plain < accent < AOI colours, and a longer
// pair over a shorter one of the same colour.
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { ticksPerUnitFor, type DecideFrame, type Decision, type HitProbe } from '$lib/render/kit'
import { dataAt } from '$lib/render/placement'
import { FADE_CHANNELS, GRID_POOL, ROLE, type SceneBuilder } from '$lib/render/scene'
import { alignAxes, axisLeast, axisReserve, axisTitle, labelsReserve, decideAxis, emitAxis, emitGrid, type AxisDecision, type AxisSpec } from '$lib/render/chrome/axes'
import { BARE_FRAME, BOX, declareFrame, FADE, frameBoxes, boxValue, type FrameLayout } from '$lib/render/chrome/frame'
import type { ChromeTarget, PlotHit, PlotState } from '$lib/render/chrome/hover'
import { defineSceneKit, refuse, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { chromeColor, cssRgba, CURSOR_DASH, CURSOR_GAP, emitChromeColors, INK } from '$lib/render/chrome/tokens'
import { RECURRENCE_LAYOUT } from '../const'
import type { RecurrenceData, RecurrenceHighlight } from '../types'
import { fixationAt, fixationMidpoint } from './collector'
import { buildRecurrenceTooltipContent } from './tooltip'
import type { RecurrenceInput } from './view'
import { memoByRef } from '$lib/shared/memo'

const L = RECURRENCE_LAYOUT

/** Scales of the frame: fixation j along x, fixation i along y. */
const SCALE_J = 0
const SCALE_I = 1

/** Stops per colour of the field's ramp: faint, full, full. */
const STOPS = 3
/** The value of a cell at its colour's full opacity: inside the flat segment of its stops. */
const FULL = 1.5
/** The old dots' duration weighting: opacity 0.3 + 0.7 * ratio, the ratio at least 0.15. */
const FAINT_SHARE = 0.3
const RATIO_FLOOR = 0.15
/** Field colours in pooling precedence; AOI colours follow from AOI_FIRST. */
const MASK = 0
const DIMMED = 1
const DOT = 2
const ACCENT = 3
const AOI_FIRST = 4

const FEWER_THAN_TWO: PlotPlaceholderContent = {
  message: 'Fewer than 2 fixations to compare.',
  steps: ['Pick another Participant or Stimulus'],
}

export interface RecurrenceDecision extends SceneDecision {
  prep: Prepared
  j: AxisDecision
  i: AxisDecision
}

/** 0-based fixation i (row) and j (col) of a hovered pair; -1, -1 for a masked cell. */
export interface RecurrencePair {
  readonly row: number
  readonly col: number
}

/** What overlay reads: the hovered pair (row -1 for a masked cell, which draws no guides) and the shared cursor. */
export type RecurrenceState = PlotState<RecurrencePair | ChromeTarget>

/** A hovered pair: its tooltip rows, the tooltip anchor at the cell's bottom-right corner and the two instants it publishes. */
export type RecurrenceHit = PlotHit<RecurrencePair | ChromeTarget>

/** The one target of every masked cell, so a pointer moving over the mask repaints nothing. */
export const MASKED_PAIR: RecurrencePair = Object.freeze({ row: -1, col: -1 })

// ---------------------------------------------------------------------------------------------
// Input, once per input object: the field's values and its colours.
// ---------------------------------------------------------------------------------------------

interface Prepared {
  data: RecurrenceData
  n: number
  /** N x N cells, row-major from the top (fixation N first), NaN for an empty cell. */
  values: Float32Array
  /** STOPS colours per field colour, RGBA. */
  stops: Float32Array
  colorCount: number
  /** Cells that draw a recurrent pair, and cells the masking greys. */
  recurrent: number
  masked: number
  maskDiagonal: boolean
  maskLower: boolean
  j: AxisSpec
  i: AxisSpec
  ticksPerUnit: number
  /** The hit of every masked cell: no datum, but the panel is still this participant, so it publishes them with no time. */
  maskedHit: RecurrenceHit
}

const scratch = new Float32Array(4)

function highlightColor(highlight: RecurrenceHighlight): string {
  switch (highlight) {
    case 'diagonal':
      return L.highlightDiagonal
    case 'horizontal':
      return L.highlightHorizontal
    case 'vertical':
      return L.highlightVertical
    default:
      return L.dotColor
  }
}

/** Writes one field colour's stops: faint (FAINT_SHARE of the alpha), full, full. */
function writeStops(stops: Float32Array, c: number, rgba: Float32Array): void {
  const at = c * STOPS * 4
  for (let s = 0; s < STOPS; s++) stops.set(rgba, at + s * 4)
  stops[at + 3] = rgba[3] * FAINT_SHARE
}

const prepare = memoByRef((input: RecurrenceInput): Prepared | null => {
  const data = input.data
  if (data === null || data.fixationCount < 2) return null
  const n = data.fixationCount
  const highlight = input.settings.highlight ?? 'none'
  const masking = input.settings.masking ?? 'diagonal'
  const mask = highlight !== 'none' ? input.highlightMask : null
  const maskDiagonal = masking === 'diagonal' || masking === 'diagonalLower'
  const maskLower = masking === 'diagonalLower'

  // Columns name their AOI colour by index, -1 for none.
  const aoiIndex = new Map<string, number>()
  const columnColor = new Int32Array(n)
  for (let j = 0; j < n; j++) {
    const css = data.fixationAoiColors[j]
    if (css === null) {
      columnColor[j] = -1
      continue
    }
    let c = aoiIndex.get(css)
    if (c === undefined) {
      c = AOI_FIRST + aoiIndex.size
      aoiIndex.set(css, c)
    }
    columnColor[j] = c
  }
  const colorCount = AOI_FIRST + aoiIndex.size
  const stops = new Float32Array(colorCount * STOPS * 4)
  chromeColor(INK.INACTIVE, scratch, 0)
  writeStops(stops, MASK, scratch)
  chromeColor(INK.MUTED_MARK, scratch, 0)
  scratch[3] *= L.dimmedAlpha
  writeStops(stops, DIMMED, scratch)
  writeStops(stops, DOT, cssRgba(L.dotColor))
  writeStops(stops, ACCENT, cssRgba(highlightColor(highlight)))
  for (const [css, c] of aoiIndex) writeStops(stops, c, cssRgba(css))

  // Duration weighting computed on the fly from 1D fixation durations (4N bytes instead of 4N²).
  let durs: Float32Array | null = null
  let maxDuration = 0
  if (data.showDuration) {
    durs = new Float32Array(n)
    let maxSingle = 0
    let allDiag = true
    for (let k = 0; k < n; k++) {
      const d = Math.fround(data.fixationEnds[k] - data.fixationStarts[k])
      durs[k] = d
      if (d > maxSingle) maxSingle = d
      if (!data.matrix[k * n + k]) allDiag = false
    }
    if (allDiag) {
      maxDuration = Math.fround(maxSingle + maxSingle)
    } else {
      for (let i = 0; i < n; i++) {
        const di = durs[i]
        const rowOffset = i * n
        for (let j = 0; j < n; j++) {
          if (data.matrix[rowOffset + j]) {
            const sum = Math.fround(di + durs[j])
            if (sum > maxDuration) maxDuration = sum
          }
        }
      }
    }
  }
  const weighted = durs !== null && maxDuration > 0

  const values = new Float32Array(n * n).fill(Number.NaN)
  let recurrent = 0
  let masked = 0
  for (let i = 0; i < n; i++) {
    const top = (n - 1 - i) * n
    const di = durs ? durs[i] : 0
    for (let j = 0; j < n; j++) {
      const at = i * n + j
      // Masking the lower half keeps only the upper-left triangle (j < i); the diagonal and the
      // rest are greyed as no data.
      if ((maskLower && j >= i) || (maskDiagonal && i === j)) {
        values[top + j] = MASK * STOPS + FULL
        masked++
        continue
      }
      if (!data.matrix[at]) continue
      let c = columnColor[j] >= 0 ? columnColor[j] : DOT
      if (mask) {
        if (!mask[at]) c = DIMMED
        else if (columnColor[j] < 0) c = ACCENT
      }
      values[top + j] = weighted && durs ? c * STOPS + Math.max(RATIO_FLOOR, Math.fround(di + durs[j]) / maxDuration) : c * STOPS + FULL
      recurrent++
    }
  }

  // The axes run from fixation 1's centre, so `first` labels it; the scales span the whole cells.
  const ticksPerUnit = ticksPerUnitFor(n + 1, 1 << 16)
  const j: AxisSpec = { side: 'bottom', format: 'integer', lo: 1, hi: n + 0.5, scale: SCALE_J, title: 'Fixation j', first: true }
  const iAxis: AxisSpec = { ...j, side: 'left', scale: SCALE_I, title: 'Fixation i' }
  const maskedHit: RecurrenceHit = Object.freeze({ target: MASKED_PAIR, rows: [], x: 0, y: 0, cursor: Object.freeze({ participants: [input.participant] }) })
  const result: Prepared = { data, n, values, stops, colorCount, recurrent, masked, maskDiagonal, maskLower, j, i: iAxis, ticksPerUnit, maskedHit }
  return result
})

/** The placeholder that replaces the plot, or null when it draws. */
function placeholderOf(input: RecurrenceInput): PlotPlaceholderContent | null {
  const content = input.noRange ?? input.refusal ?? null
  if (content !== null) return content
  return (input.data?.fixationCount ?? 0) < 2 ? FEWER_THAN_TWO : null
}

// ---------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------

function decideRecurrence(input: RecurrenceInput, frame: DecideFrame): RecurrenceDecision | Refusal {
  const reason = placeholderOf(input)
  const prep = reason === null ? prepare(input) : null
  if (prep === null) return refuse(reason ?? FEWER_THAN_TWO)
  const fades = new Float32Array(FADE_CHANNELS)
  // A dense matrix stays a pooled field, so no size is too small to draw: it has no fit guard. Its
  // axes give way where they would crowd, and the matrix stands alone.
  const reserved: FrameLayout = {
    ...BARE_FRAME,
    left: axisReserve(prep.i, frame.text),
    titles: { bottom: axisTitle(frame.text, prep.j.title), left: axisTitle(frame.text, prep.i.title) },
    bottom: axisReserve(prep.j, frame.text),
    aspect: 1,
    minDataWidth: axisLeast(prep.j, frame.text),
    minDataHeight: axisLeast(prep.i, frame.text),
  }
  const boxes = frameBoxes(reserved, frame.width, frame.height)
  // One scale on both sides of the square: the same tick levels, decided with LEFT holding every
  // level's labels; LEFT then holds the labels shown, and the square grows into what it gives up.
  const [j, i] = alignAxes(
    decideAxis(prep.j, boxValue(boxes, BOX.DATA, 2), frame.text, fades, FADE.X),
    decideAxis(prep.i, boxValue(boxes, BOX.DATA, 3), frame.text, fades, FADE.Y),
    fades,
    FADE.X,
    FADE.Y
  )
  const layout = { ...reserved, left: labelsReserve(prep.i, i, frame.text) }
  return { emitKey: `${j.key}|${i.key}`, fades, frame: layout, fit: null, prep, j, i }
}

/** Both scales over the whole cells, fixation 0.5 to n + 0.5, i growing upward. */
function declareScales(b: SceneBuilder, prep: Prepared): void {
  declareFrame(b, SCALE_J, SCALE_I)
  const hi = prep.n + 0.5
  b.scale(SCALE_J, 0, prep.ticksPerUnit, 0.5, prep.n)
  b.scale(SCALE_I, 0, prep.ticksPerUnit, hi, -prep.n)
}

function emitRecurrence(input: RecurrenceInput, d: RecurrenceDecision, b: SceneBuilder): void {
  const prep = d.prep
  emitChromeColors(b)
  const first = b.colors(prep.stops)
  const count = prep.colorCount * STOPS
  const ramp = b.ramp(first, count, 0, count - 1)
  const field = b.grid(prep.values, prep.n, prep.n, ramp, GRID_POOL)
  declareScales(b, prep)
  const { n } = prep
  const lo = 0.5
  const hi = n + 0.5

  emitGrid(b, prep.j, d.j, FADE.X)
  emitGrid(b, prep.i, d.i, FADE.Y)
  // The line of identity, under the cells.
  b.clip(BOX.DATA)
  b.line(BOX.DATA, lo, lo, hi, hi, 0, 0, 0, 0, 1, INK.GRID)
  b.plain()

  b.begin(ROLE.DATA, 0, n)
  b.gridMark(BOX.DATA, lo, hi, hi, lo, 0, 0, 0, 0, field)
  b.end()

  // A line on both axes between the last fixation of one span and the first of the next: no pair
  // across it recurs.
  const joins = prep.data.joins
  if (joins.length > 0) {
    b.begin(ROLE.ANNOTATION)
    b.clip(BOX.DATA)
    for (let k = 0; k < joins.length; k++) {
      const at = joins[k] + 0.5
      b.line(BOX.DATA, at, lo, at, hi, 0, 0, 0, 0, 1, INK.JOIN)
      b.line(BOX.DATA, lo, at, hi, at, 0, 0, 0, 0, 1, INK.JOIN)
    }
    b.plain()
    b.end()
  }

  emitAxis(b, prep.j, d.j, FADE.X)
  emitAxis(b, prep.i, d.i, FADE.Y)
}

/** The row of fixation i and the column of fixation j through it, dashed in the cursor's ink. */
function guides(b: SceneBuilder, n: number, row: number, col: number): void {
  const lo = 0.5
  const hi = n + 0.5
  b.line(BOX.DATA, lo, row + 1, hi, row + 1, 0, 0, 0, 0, 1, INK.CURSOR, CURSOR_DASH, CURSOR_GAP)
  b.line(BOX.DATA, col + 1, lo, col + 1, hi, 0, 0, 0, 0, 1, INK.CURSOR, CURSOR_DASH, CURSOR_GAP)
}

function overlayRecurrence(input: RecurrenceInput, d: RecurrenceDecision, state: RecurrenceState, b: SceneBuilder): void {
  emitChromeColors(b)
  const prep = d.prep
  declareScales(b, prep)
  b.clip(BOX.DATA)
  // The cursor names a time of this participant only: another person's clock is never read
  // against these fixations.
  if (state.cursor.participants.includes(input.participant)) {
    for (const t of state.cursor.times) {
      const k = fixationAt(prep.data, t)
      if (k >= 0) guides(b, prep.n, k, k)
    }
  }
  const hover = state.hover
  if (hover && 'row' in hover && hover.row >= 0) guides(b, prep.n, hover.row, hover.col)
  b.plain()
}

function hitRecurrence(input: RecurrenceInput, d: RecurrenceDecision, probe: HitProbe): RecurrenceHit | null {
  const prep = d.prep
  const { n } = prep
  // Fixation number under the pointer, then the cell it is in.
  const col = Math.floor(dataAt(probe.scene, probe.placement, BOX.DATA, 0, probe.x) - 0.5)
  const row = Math.floor(dataAt(probe.scene, probe.placement, BOX.DATA, 1, probe.y) - 0.5)
  if (!(col >= 0 && col < n && row >= 0 && row < n)) return null
  if ((prep.maskLower && col >= row) || (prep.maskDiagonal && col === row)) return prep.maskedHit
  const o = BOX.DATA * 4
  const cell = probe.placement.boxes[o + 2] / n
  return {
    target: { row, col },
    rows: buildRecurrenceTooltipContent(prep.data, row, col),
    x: probe.placement.boxes[o] + (col + 1) * cell,
    y: probe.placement.boxes[o + 1] + (n - row) * cell,
    // This panel is one participant, and a pair is two moments of theirs: the time plots can show both.
    cursor: { participants: [input.participant], times: cellTimes(prep.data, row, col) },
  }
}

/** The instants a pair designates: the midpoints of fixation i and fixation j, one on the diagonal, ascending. */
export function cellTimes(data: RecurrenceData, row: number, col: number): number[] {
  const both = row === col ? [fixationMidpoint(data, row)] : [fixationMidpoint(data, row), fixationMidpoint(data, col)]
  return both.filter(Number.isFinite).sort((a, b) => a - b)
}

/** The field's counts for tests and readers: cells drawn as recurrent pairs and cells greyed by the masking. */
export function recurrenceCellCounts(input: RecurrenceInput): { recurrent: number; masked: number; values: Float32Array } | null {
  const prep = prepare(input)
  return prep === null ? null : { recurrent: prep.recurrent, masked: prep.masked, values: prep.values }
}

export const recurrenceSceneKit = defineSceneKit<RecurrenceInput, RecurrenceDecision, RecurrenceHit, RecurrenceState>({
  name: 'recurrence',
  decide: decideRecurrence,
  emit: emitRecurrence,
  overlay: overlayRecurrence,
  hit: hitRecurrence,
})
