// The reference kit: scarf rows from the app's own scarf input, end to end through the engine.
// One span-field row per participant and piece of its window, participant names with stride
// fades, and a time axis with the nested tick ladder.
//
// Out of scope here: event strips, the legend, highlights (tint), the hover overlay and the
// placeholders for sizes too small to read.
import type { ScarfInput } from '$lib/plots/scarf/core/view'
import type { Typesetter } from '../font'
import { ticksPerUnitFor, type DecideFrame, type Decision, type HitProbe, type PlotKit } from '../kit'
import { unitAt } from '../placement'
import {
  BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, PLACE_CHANNELS, ROLE, spanWeight, TIME_TICKS_PER_MS,
  type SceneBuilder, type SpanField,
} from '../scene'
import { packSpans } from '../kit/spans'

export type ScarfRowsInput = {
  data: Pick<ScarfInput['data'], 'participants' | 'timeline' | 'gazeSource' | 'stylingAndLegend'>
}
/** Compile-time proof that the app's input is this kit's input. */
type Accepts<T extends ScarfRowsInput> = T
export type ScarfInputIsScarfRowsInput = Accepts<ScarfInput>

export interface ScarfRowsDecision extends Decision {
  /** Widest name plus its gap, in content pixels. */
  nameWidth: number
  /** Steps of the tick levels emitted, coarsest first. */
  steps: number[]
}

export interface ScarfRowsHit {
  row: number
  participantId: number
  /** Index of the segment in the reader. */
  segment: number
}

export const BOX_PLOT = 0
export const BOX_NAMES = 1
export const BOX_ROWS = 2
export const BOX_AXIS = 3

const PAD = 12
const GAP = 8
const AXIS_H = 24
const NAME_SIZE = 11
const NAME_GAP = 12
const NAME_SHARE = 0.3
const TICK_SIZE = 10
const TICK_GAP = 14
const ROW_FILL = 0.8
/** Name stride levels: level l shows every 2^l-th name, so up to every 64th. */
const NAME_LEVELS = 7
const TICK_FADE0 = NAME_LEVELS
const TICK_LEVELS = 5
const TICK_COUNT_LIMIT = 60
/** The app's thin band for a non-fixation segment: 4 of 15 bar pixels, centred. */
const THIN_Y0 = (15 - 4) / 2 / 15
const THIN_Y1 = THIN_Y0 + 4 / 15
/** The app's fixation category (src/lib/data/binary/schema.ts); a value, so not imported here. */
const FIXATION = 0

const INK = [0.11, 0.11, 0.16, 1] as const
const MUTED = [0.36, 0.38, 0.45, 1] as const
const RULE = [0.62, 0.64, 0.7, 1] as const

// ---------------------------------------------------------------------------------------------
// Input, once per gaze source
// ---------------------------------------------------------------------------------------------

interface Prepared {
  field: SpanField
  /** RGBA per slot (the app's style index). */
  colors: Float32Array
  base: number
  ticksPerUnit: number
  labels: string[]
}

const prepared = new WeakMap<object, Prepared>()

function hex(value: string, from: number, length: number): number {
  const v = parseInt(value.slice(from, from + length), 16)
  return length === 1 ? (v * 17) / 255 : v / 255
}

/** The CSS colours the app's styling uses: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() and rgba(). */
export function parseColor(css: string, out: Float32Array, at: number): void {
  const value = css.trim().toLowerCase()
  let r = 0.5, g = 0.5, b = 0.5, a = 1
  if (/^#[0-9a-f]+$/.test(value) && (value.length === 4 || value.length === 5)) {
    r = hex(value, 1, 1); g = hex(value, 2, 1); b = hex(value, 3, 1)
    if (value.length === 5) a = hex(value, 4, 1)
  } else if (/^#[0-9a-f]+$/.test(value) && (value.length === 7 || value.length === 9)) {
    r = hex(value, 1, 2); g = hex(value, 3, 2); b = hex(value, 5, 2)
    if (value.length === 9) a = hex(value, 7, 2)
  } else {
    const m = /^rgba?\(([^)]*)\)$/.exec(value)
    if (m) {
      const parts = m[1].split(/[\s,/]+/).filter(p => p.length > 0)
      const channel = (p: string) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255)
      if (parts.length >= 3) {
        r = channel(parts[0]); g = channel(parts[1]); b = channel(parts[2])
        if (parts.length >= 4) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
      }
    }
  }
  out[at] = r; out[at + 1] = g; out[at + 2] = b; out[at + 3] = a
}

function prepare(input: ScarfRowsInput): Prepared {
  const gs = input.data.gazeSource
  const known = prepared.get(gs)
  if (known) return known
  const { reader, participantIds, stimulusId, isOrdinal, projOffsets, projPieces, categoryStyleIdxMap } = gs
  const { resolvedSlotBase, resolvedSliceStart, resolvedSliceStyles } = gs
  const styling = input.data.stylingAndLegend
  const styleItems = [...styling.aoi, ...styling.category, ...styling.event, ...styling.shown]
  const { timeline } = input.data

  // Distinct looks: a thin part of one style, or a fixation's slices stacked top to bottom.
  const lookIndex = new Map<string, number>()
  const looks: number[][] = []
  const thin: boolean[] = []
  const lookOf = (key: string, slots: number[], isThin: boolean): number => {
    const found = lookIndex.get(key)
    if (found !== undefined) return found
    lookIndex.set(key, looks.length)
    looks.push(slots)
    thin.push(isThin)
    return looks.length - 1
  }

  const rowCount = participantIds.length
  let total = 0
  for (let p = 0; p < rowCount; p++) {
    const { startIndex, endIndex } = reader.range(stimulusId, participantIds[p])
    total += Math.max(endIndex - startIndex, 0)
  }
  // Looks of one style, thin or full height, found without building a key.
  const styleLimit = styleItems.length + 1
  const thinLook = new Int32Array(styleLimit).fill(-1)
  const fullLook = new Int32Array(styleLimit).fill(-1)
  const rowStart = new Uint32Array(rowCount + 1)
  const starts = new Float64Array(total)
  const ends = new Float64Array(total)
  const styles = new Uint16Array(total)
  let kept = 0
  let lo = timeline.minValue
  let hi = timeline.maxValue
  for (let p = 0; p < rowCount; p++) {
    rowStart[p] = kept
    const { startIndex, endIndex } = reader.range(stimulusId, participantIds[p])
    for (let i = startIndex; i < endIndex; i++) {
      const local = i - startIndex
      const category = reader.category[i]
      let look = -1
      if (category !== FIXATION) {
        const style = category < categoryStyleIdxMap.length ? categoryStyleIdxMap[category] : -1
        if (style >= 0) {
          look = style < styleLimit && thinLook[style] >= 0 ? thinLook[style] : lookOf(`t${style}`, [style], true)
          if (style < styleLimit) thinLook[style] = look
        }
      } else {
        const slot = resolvedSlotBase[p] + local
        const s0 = resolvedSliceStart[slot]
        const s1 = resolvedSliceStart[slot + 1]
        if (s1 === s0 + 1 && resolvedSliceStyles[s0] < styleLimit && fullLook[resolvedSliceStyles[s0]] >= 0) {
          look = fullLook[resolvedSliceStyles[s0]]
        } else if (s1 > s0) {
          const slices = Array.from(resolvedSliceStyles.subarray(s0, s1))
          look = lookOf(`f${slices.join(',')}`, slices, false)
          if (slices.length === 1 && slices[0] >= 0 && slices[0] < styleLimit) fullLook[slices[0]] = look
        }
      }
      if (look < 0) continue
      const start = isOrdinal ? local : reader.startMs[i]
      const end = isOrdinal ? local + 1 : reader.endMs[i]
      starts[kept] = start
      ends[kept] = end
      styles[kept] = look
      kept++
      if (start < lo) lo = start
      if (end > hi) hi = end
    }
    for (let k = projOffsets[p] * 3; k < projOffsets[p + 1] * 3; k += 3) {
      lo = Math.min(lo, projPieces[k])
      hi = Math.max(hi, projPieces[k + 1])
    }
  }
  rowStart[rowCount] = kept

  // Slots are the styles the rows use, numbered from 0 in the app's style order, so the field's
  // slot count follows what is drawn and not how many styles the study has.
  const used = Array.from(new Set(looks.flat())).sort((x, y) => x - y)
  const slotOf = new Map<number, number>()
  used.forEach((style, k) => slotOf.set(style, k))
  const partCount = looks.reduce((n, l) => n + l.length, 0)
  const table = new Float32Array(looks.length * 2 + partCount * 4)
  let part = 0
  looks.forEach((slots, s) => {
    table[s * 2] = part
    table[s * 2 + 1] = slots.length
    slots.forEach((style, j) => {
      const y0 = thin[s] ? THIN_Y0 : j / slots.length
      const y1 = thin[s] ? THIN_Y1 : (j + 1) / slots.length
      const at = looks.length * 2 + part * 4
      table[at] = slotOf.get(style) ?? 0
      table[at + 1] = y0
      table[at + 2] = y1
      // A look accounts for its segment's whole time: a thin part too, so a saccade reads as time.
      table[at + 3] = spanWeight(j, slots.length)
      part++
    })
  })

  const slotCount = used.length
  const colors = new Float32Array(slotCount * 4)
  used.forEach((style, k) => parseColor(style >= 0 && style < styleItems.length ? styleItems[style].color : '#808080', colors, k * 4))

  const base = lo
  const ticksPerUnit = ticksPerUnitFor(hi - lo, TIME_TICKS_PER_MS)
  const field = packSpans({
    rowStart, start: starts.subarray(0, kept), end: ends.subarray(0, kept), style: styles.subarray(0, kept),
    styles: table, styleCount: looks.length, slotCount, base, ticksPerUnit,
  })
  const byId = new Map<number, string>()
  for (const participant of input.data.participants) byId.set(participant.id, participant.label)
  const labels = participantIds.map(id => byId.get(id) ?? String(id))
  const result = { field, colors, base, ticksPerUnit, labels }
  prepared.set(gs, result)
  return result
}

// ---------------------------------------------------------------------------------------------
// Tick ladder: ..., 100, 50, 10, 5, 1, 0.5, ...: every step divides the one before.
// ---------------------------------------------------------------------------------------------

function ladder(k: number): number {
  const half = Math.floor(k / 2)
  return k - half * 2 === 0 ? Math.pow(10, half) : 5 * Math.pow(10, half)
}

/** Candidate steps, coarsest first. */
function tickSteps(span: number, ordinal: boolean): number[] {
  if (!(span > 0)) return []
  let k = Math.floor(2 * Math.log10(span / 2)) + 1
  while (ladder(k) > span / 2 && k > -40) k--
  const steps: number[] = []
  for (let l = 0; l < TICK_LEVELS; l++) {
    const step = ladder(k - l)
    if (span / step > TICK_COUNT_LIMIT || (ordinal && step < 1)) break
    steps.push(step)
  }
  return steps
}

/** The ticks first shown at a level: multiples of its step that are not multiples of the coarser one. */
function levelTicks(min: number, max: number, steps: number[], level: number): number[] {
  const step = steps[level]
  const ratio = level > 0 ? Math.round(steps[level - 1] / step) : 0
  const out: number[] = []
  for (let j = Math.ceil(min / step - 1e-9); j * step <= max + step * 1e-9; j++) {
    if (ratio > 0 && j % ratio === 0) continue
    out.push(j * step)
  }
  return out
}

function tickLabel(value: number, step: number, ordinal: boolean): string {
  if (ordinal) return String(Math.round(value))
  const decimals = Math.max(0, Math.ceil(-Math.log10(step / 1000) - 1e-9))
  return `${(value / 1000).toFixed(decimals)} s`
}

/** Names thin out by powers of two: a row's level is the number of trailing zero bits of its index. */
function strideLevel(i: number): number {
  if (i === 0) return NAME_LEVELS - 1
  let level = 0
  while (level < NAME_LEVELS - 1 && (i & (1 << level)) === 0) level++
  return level
}

// ---------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------

function placeRows(d: ScarfRowsDecision, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  const pad = PAD * cs
  const nameW = Math.min(d.nameWidth * cs, NAME_SHARE * width)
  const rowsX = pad + nameW + GAP * cs
  const rowsW = Math.max(width - rowsX - pad, 0)
  const axisH = AXIS_H * cs
  const rowsH = Math.max(height - pad - axisH - pad * 0.5, 0)
  boxes[0] = 0
  boxes[1] = 0
  boxes[2] = width
  boxes[3] = height
  let o = BOX_NAMES * BOX_STRIDE
  boxes[o] = pad
  boxes[o + 1] = pad
  boxes[o + 2] = nameW
  boxes[o + 3] = rowsH
  o = BOX_ROWS * BOX_STRIDE
  boxes[o] = rowsX
  boxes[o + 1] = pad
  boxes[o + 2] = rowsW
  boxes[o + 3] = rowsH
  o = BOX_AXIS * BOX_STRIDE
  boxes[o] = rowsX
  boxes[o + 1] = pad + rowsH
  boxes[o + 2] = rowsW
  boxes[o + 3] = axisH
  channels[0] = 1
}

function decideRows(input: ScarfRowsInput, frame: DecideFrame): ScarfRowsDecision {
  const prep = prepare(input)
  const text: Typesetter = frame.text
  let widest = 0
  for (const label of prep.labels) widest = Math.max(widest, text.measure(label, 0) * NAME_SIZE)
  const { minValue, maxValue } = input.data.timeline
  const ordinal = input.data.gazeSource.isOrdinal
  const candidates = tickSteps(maxValue - minValue, ordinal)
  const fades = new Float32Array(FADE_CHANNELS)
  const partial: ScarfRowsDecision = { emitKey: '', fades, nameWidth: widest + NAME_GAP, steps: candidates }
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeRows(partial, frame.width, frame.height, 1, boxes, new Float32Array(PLACE_CHANNELS))
  const rowsH = boxes[BOX_ROWS * BOX_STRIDE + 3]
  const axisW = boxes[BOX_AXIS * BOX_STRIDE + 2]

  const n = prep.labels.length
  let stride = 0
  while (stride < NAME_LEVELS - 1 && n > 0 && (rowsH / n) * (1 << stride) < NAME_SIZE + 2) stride++
  for (let l = 0; l < NAME_LEVELS; l++) fades[l] = l >= stride ? 1 : 0

  let on = 0
  const span = maxValue - minValue
  for (let l = 0; l < candidates.length; l++) {
    let labelW = 0
    for (const v of levelTicks(minValue, maxValue, candidates, l)) labelW = Math.max(labelW, text.measure(tickLabel(v, candidates[l], ordinal), 0) * TICK_SIZE)
    if (l > 0 && (candidates[l] / span) * axisW < labelW + TICK_GAP) break
    on = l + 1
  }
  for (let l = 0; l < TICK_LEVELS; l++) fades[TICK_FADE0 + l] = l < on ? 1 : 0
  // The next finer level is emitted too, hidden, so it can fade in when it fits.
  const emitted = Math.min(on + 1, candidates.length)
  return { emitKey: `levels ${emitted}`, fades, nameWidth: partial.nameWidth, steps: candidates.slice(0, emitted) }
}

function emitRows(input: ScarfRowsInput, d: ScarfRowsDecision, b: SceneBuilder): void {
  const prep = prepare(input)
  const gs = input.data.gazeSource
  const { minValue, maxValue } = input.data.timeline
  const n = gs.participantIds.length

  b.box(BOX_PLOT, ROLE.PLOT)
  b.box(BOX_NAMES, ROLE.AXIS_Y)
  b.box(BOX_ROWS, ROLE.DATA)
  b.box(BOX_AXIS, ROLE.AXIS_X, 0)
  b.scale(0, prep.base, prep.ticksPerUnit, minValue, maxValue - minValue)
  const slotColors = prep.colors.length > 0 ? b.colors(prep.colors) : 0
  const ink = b.color(INK[0], INK[1], INK[2], INK[3])
  const muted = b.color(MUTED[0], MUTED[1], MUTED[2], MUTED[3])
  const rule = b.color(RULE[0], RULE[1], RULE[2], RULE[3])

  if (n > 0) {
    const field = b.spans(prep.field, slotColors)
    b.begin(ROLE.DATA)
    for (let p = 0; p < n; p++) {
      const scale = gs.projScale[p]
      for (let k = gs.projOffsets[p] * 3; k < gs.projOffsets[p + 1] * 3; k += 3) {
        const clipMin = gs.projPieces[k]
        const clipMax = gs.projPieces[k + 1]
        const x0 = gs.projPieces[k + 2]
        if (!(clipMax > clipMin)) continue
        b.id(p + 1)
        b.spanRow(BOX_ROWS, x0, p / n, x0 + (clipMax - clipMin) * scale, (p + ROW_FILL) / n, 0, 0, 0, 0, field, p, clipMin, clipMax, 0)
      }
    }
    b.plain()
    b.end()

    b.clip(BOX_NAMES, true)
    for (let p = 0; p < n; p++) {
      b.fade(PLACE_CHANNELS + strideLevel(p))
      b.label(prep.labels[p], 0, NAME_SIZE, BOX_NAMES, 0, (p + ROW_FILL / 2) / n, 0, NAME_SIZE * 0.36, ink)
    }
    b.plain()
  }

  b.begin(ROLE.AXIS_X)
  b.line(BOX_AXIS, minValue, 0, maxValue, 0, 0, 0.5, 0, 0.5, 1, rule)
  const ordinal = gs.isOrdinal
  for (let l = 0; l < d.steps.length; l++) {
    b.fade(PLACE_CHANNELS + TICK_FADE0 + l)
    for (const v of levelTicks(minValue, maxValue, d.steps, l)) {
      b.begin(ROLE.TICK, 0, v)
      b.line(BOX_AXIS, v, 0, v, 0, 0, 1, 0, 5, 1, rule)
      b.label(tickLabel(v, d.steps[l], ordinal), 0, TICK_SIZE, BOX_AXIS, v, 0, 0, 17, muted, 0.5)
      b.end()
    }
  }
  b.plain()
  b.end()
}

function hitRows(input: ScarfRowsInput, _d: ScarfRowsDecision, probe: HitProbe): ScarfRowsHit | null {
  const gs = input.data.gazeSource
  const n = gs.participantIds.length
  const uy = unitAt(probe.placement, BOX_ROWS, 1, probe.y)
  if (!(n > 0 && uy >= 0 && uy < 1)) return null
  const row = Math.floor(uy * n)
  if (uy * n - row > ROW_FILL) return null
  const ux = unitAt(probe.placement, BOX_ROWS, 0, probe.x)
  const scale = gs.projScale[row]
  let t = NaN
  for (let k = gs.projOffsets[row] * 3; k < gs.projOffsets[row + 1] * 3; k += 3) {
    const x0 = gs.projPieces[k + 2]
    const x1 = x0 + (gs.projPieces[k + 1] - gs.projPieces[k]) * scale
    if (ux >= x0 && ux < x1) t = gs.projPieces[k] + (ux - x0) / scale
  }
  if (Number.isNaN(t)) return null
  const participantId = gs.participantIds[row]
  const { startIndex, endIndex } = gs.reader.range(gs.stimulusId, participantId)
  let segment = -1
  if (gs.isOrdinal) {
    const local = Math.floor(t)
    if (local >= 0 && startIndex + local < endIndex) segment = startIndex + local
  } else {
    // The last segment starting at or before t.
    let a = startIndex
    let b = endIndex
    while (a < b) {
      const mid = (a + b) >>> 1
      if (gs.reader.startMs[mid] <= t) a = mid + 1
      else b = mid
    }
    if (a > startIndex && t < gs.reader.endMs[a - 1]) segment = a - 1
  }
  return segment < 0 ? null : { row, participantId, segment }
}

export const scarfRowsKit: PlotKit<ScarfRowsInput, ScarfRowsDecision, ScarfRowsHit> = {
  name: 'scarf-rows',
  decide: decideRows,
  place: placeRows,
  emit: emitRows,
  hit: hitRows,
}
