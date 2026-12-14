// packSpans and packValueSpans: rows of segments in data units to a span field (scene.ts, SPANS).
import { splitFloat } from '../coverage'
import type { PackSpans, PackValueSpans, SpanRows, ValueSpanRows } from '../kit'
import {
  SPAN_CUM_STEP, SPAN_PART_STRIDE, SPAN_ROW_STRIDE, SPAN_STYLE_BITS_LIMIT, SPAN_VALUE_ENTRY, SPAN_WEIGHT_STEPS,
  spanStyleBits, type SpanField, type ValueSpanField,
} from '../scene'

const U32_RANGE = 4294967296

/** Per look, the slots its parts draw and the summed weight per slot, as a compact list. */
function lookWeights(rows: SpanRows): { start: Uint32Array; slot: Uint32Array; weight: Float64Array } {
  const { styles, styleCount, slotCount } = rows
  const partBase = styleCount * 2
  const start = new Uint32Array(styleCount + 1)
  const perSlot = new Map<number, number>()
  const slots: number[] = []
  const weights: number[] = []
  for (let s = 0; s < styleCount; s++) {
    start[s] = slots.length
    perSlot.clear()
    let total = 0
    const first = styles[s * 2]
    const count = styles[s * 2 + 1]
    for (let p = first; p < first + count; p++) {
      const at = partBase + p * SPAN_PART_STRIDE
      if (at + SPAN_PART_STRIDE > styles.length) throw new RangeError(`look ${s}: part ${p} lies past the looks table`)
      const slot = styles[at]
      if (!(slot >= 0 && slot < slotCount && slot === Math.trunc(slot))) throw new RangeError(`look ${s}: slot ${slot} outside 0 to ${slotCount - 1}`)
      const weight = styles[at + 3]
      if (!(weight >= 1 && weight === Math.trunc(weight))) throw new RangeError(`look ${s}: part ${p} has weight ${weight}, not a whole number of 1 / SPAN_WEIGHT_STEPS`)
      perSlot.set(slot, (perSlot.get(slot) ?? 0) + weight)
      total += weight
    }
    if (total !== SPAN_WEIGHT_STEPS) throw new RangeError(`look ${s}: weights sum to ${total}, a look accounts for the whole time: ${SPAN_WEIGHT_STEPS}`)
    for (const [slot, weight] of [...perSlot].sort((a, b) => a[0] - b[0])) {
      slots.push(slot)
      weights.push(weight)
    }
  }
  start[styleCount] = slots.length
  return { start, slot: Uint32Array.from(slots), weight: Float64Array.from(weights) }
}

/** A segment's start and end ticks, clamped to tick 0; throws past 2^32 ticks. */
function ticksOf(start: number, end: number, base: number, ticksPerUnit: number, out: Float64Array): void {
  out[0] = Math.max(Math.round((start - base) * ticksPerUnit), 0)
  out[1] = Math.max(Math.round((end - base) * ticksPerUnit), 0)
}

/** Pass 1 of both packers: checks, and the stored segment count of every row (long segments split). */
function countRows(rowStart: Uint32Array, start: Float64Array, end: Float64Array, base: number, ticksPerUnit: number, durationLimit: number): Uint32Array {
  const rowCount = rowStart.length - 1
  const stored = new Uint32Array(rowCount)
  const t = new Float64Array(2)
  for (let r = 0; r < rowCount; r++) {
    let count = 0
    let prevEnd = -1
    for (let i = rowStart[r]; i < rowStart[r + 1]; i++) {
      ticksOf(start[i], end[i], base, ticksPerUnit, t)
      if (t[1] < t[0] || t[0] < prevEnd) throw new RangeError(`row ${r}: segment ${i - rowStart[r]} is not ascending`)
      if (t[1] >= U32_RANGE) throw new RangeError(`row ${r}: segment ${i - rowStart[r]} ends past 2^32 ticks; use fewer ticks per unit`)
      prevEnd = t[1]
      if (t[1] > t[0]) count += Math.ceil((t[1] - t[0]) / durationLimit)
    }
    stored[r] = count
  }
  return stored
}

export const packSpans: PackSpans = (rows: SpanRows): SpanField => {
  const { rowStart, start, end, style, styleCount, slotCount, base, ticksPerUnit } = rows
  const styleBits = spanStyleBits(styleCount)
  if (styleBits > SPAN_STYLE_BITS_LIMIT) throw new RangeError(`${styleCount} looks need more than ${SPAN_STYLE_BITS_LIMIT} style bits`)
  const durationLimit = 2 ** (32 - styleBits) - 1
  const rowCount = rowStart.length - 1
  const lw = lookWeights(rows)
  for (let i = 0; i < style.length; i++) if (style[i] >= styleCount) throw new RangeError(`segment ${i}: look ${style[i]} outside 0 to ${styleCount - 1}`)
  const stored = countRows(rowStart, start, end, base, ticksPerUnit, durationLimit)

  // The slots of every row, ascending.
  const stamp = new Int32Array(slotCount).fill(-1)
  const rowSlots: number[][] = []
  let slotListLength = 0
  let cumWords = 0
  for (let r = 0; r < rowCount; r++) {
    const list: number[] = []
    for (let i = rowStart[r]; i < rowStart[r + 1]; i++) {
      for (let k = lw.start[style[i]]; k < lw.start[style[i] + 1]; k++) {
        const slot = lw.slot[k]
        if (stamp[slot] === r) continue
        stamp[slot] = r
        list.push(slot)
      }
    }
    list.sort((a, b) => a - b)
    rowSlots.push(list)
    slotListLength += list.length
    cumWords += (Math.ceil(stored[r] / SPAN_CUM_STEP) + 1) * 2 * list.length
  }

  let total = 0
  for (let r = 0; r < rowCount; r++) total += stored[r]
  const starts = new Uint32Array(total)
  const meta = new Uint32Array(total)
  const out = new Uint32Array(rowCount * SPAN_ROW_STRIDE)
  const slotLists = new Uint32Array(slotListLength)
  const cum = new Uint32Array(cumWords)
  const local = new Int32Array(slotCount)
  // Running sums per local slot: below 2^53, so exact in a float64 (scene.ts, SPANS).
  const run = new Float64Array(slotCount)
  const t = new Float64Array(2)

  let seg = 0
  let word = 0
  let listAt = 0
  for (let r = 0; r < rowCount; r++) {
    const list = rowSlots[r]
    const n = list.length
    out[r * SPAN_ROW_STRIDE] = seg
    out[r * SPAN_ROW_STRIDE + 1] = stored[r]
    out[r * SPAN_ROW_STRIDE + 2] = word
    out[r * SPAN_ROW_STRIDE + 3] = listAt
    out[r * SPAN_ROW_STRIDE + 4] = n
    for (let i = 0; i < n; i++) {
      slotLists[listAt + i] = list[i]
      local[list[i]] = i
    }
    listAt += n
    run.fill(0, 0, n)
    const entry = (): void => {
      for (let i = 0; i < n; i++) {
        cum[word++] = run[i] % U32_RANGE
        cum[word++] = Math.floor(run[i] / U32_RANGE)
      }
    }
    let localSeg = 0
    for (let i = rowStart[r]; i < rowStart[r + 1]; i++) {
      ticksOf(start[i], end[i], base, ticksPerUnit, t)
      let t0 = t[0]
      const t1 = t[1]
      const s = style[i]
      while (t1 > t0) {
        const d = Math.min(t1 - t0, durationLimit)
        if (localSeg % SPAN_CUM_STEP === 0) entry()
        starts[seg] = t0
        meta[seg] = (d * 2 ** styleBits + s) >>> 0
        for (let k = lw.start[s]; k < lw.start[s + 1]; k++) run[local[lw.slot[k]]] += d * lw.weight[k]
        seg++
        localSeg++
        t0 += d
      }
    }
    entry()
  }

  return { starts, meta, cum, rows: out, slotLists, styles: rows.styles, styleCount, slotCount, styleBits, cumStep: SPAN_CUM_STEP }
}

export const packValueSpans: PackValueSpans = (rows: ValueSpanRows): ValueSpanField => {
  const { rowStart, start, end, value, base, ticksPerUnit } = rows
  const rowCount = rowStart.length - 1
  const durationLimit = U32_RANGE - 1
  const stored = countRows(rowStart, start, end, base, ticksPerUnit, durationLimit)
  let total = 0
  let entries = 0
  for (let r = 0; r < rowCount; r++) {
    total += stored[r]
    entries += Math.ceil(stored[r] / SPAN_CUM_STEP) + 1
  }
  const starts = new Uint32Array(total)
  const meta = new Uint32Array(total)
  const values = new Float32Array(total)
  const out = new Uint32Array(rowCount * SPAN_ROW_STRIDE)
  const cum = new Float32Array(entries * SPAN_VALUE_ENTRY)
  const t = new Float64Array(2)
  let seg = 0
  let at = 0
  for (let r = 0; r < rowCount; r++) {
    out[r * SPAN_ROW_STRIDE] = seg
    out[r * SPAN_ROW_STRIDE + 1] = stored[r]
    out[r * SPAN_ROW_STRIDE + 2] = at
    let sumVD = 0
    let sumF = 0
    let sumAll = 0
    const entry = (): void => {
      splitFloat(sumVD, cum, at)
      splitFloat(sumF, cum, at + 2)
      splitFloat(sumAll, cum, at + 4)
      at += SPAN_VALUE_ENTRY
    }
    let localSeg = 0
    for (let i = rowStart[r]; i < rowStart[r + 1]; i++) {
      ticksOf(start[i], end[i], base, ticksPerUnit, t)
      if (t[1] <= t[0]) continue
      if (localSeg % SPAN_CUM_STEP === 0) entry()
      const v = Math.fround(value[i])
      const d = t[1] - t[0]
      starts[seg] = t[0]
      meta[seg] = d
      values[seg] = v
      if (v === v) {
        sumVD += v * d
        sumF += d
      }
      sumAll += d
      seg++
      localSeg++
    }
    entry()
  }
  return { starts, meta, cum, rows: out, values, cumStep: SPAN_CUM_STEP }
}
