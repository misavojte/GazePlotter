import { describe, it, expect } from 'vitest'
import { packSpans, packValueSpans } from '$lib/render/kit/spans'
import type { SpanRows, ValueSpanRows } from '$lib/render/kit'
import {
  SPAN_CUM_STEP, SPAN_ROW_STRIDE, SPAN_VALUE_ENTRY, SPAN_WEIGHT_STEPS, spanStyleBits, spanWeight,
} from '$lib/render/scene'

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

/** A looks table from lists of (slot, y0, y1); the parts of a look share its time equally. */
function looksTable(looks: [number, number, number][][], slotCount: number): { styles: Float32Array; styleCount: number; slotCount: number } {
  const parts = looks.reduce((n, l) => n + l.length, 0)
  const styles = new Float32Array(looks.length * 2 + parts * 4)
  let p = 0
  looks.forEach((look, s) => {
    styles[s * 2] = p
    styles[s * 2 + 1] = look.length
    look.forEach(([slot, y0, y1], j) => {
      const at = looks.length * 2 + p * 4
      styles[at] = slot
      styles[at + 1] = y0
      styles[at + 2] = y1
      styles[at + 3] = spanWeight(j, look.length)
      p++
    })
  })
  return { styles, styleCount: looks.length, slotCount }
}

/** Looks: one full part (slot 0..2), two stacked parts, three stacked parts, a thin part (whole time). */
function stylesTable(): { styles: Float32Array; styleCount: number; slotCount: number } {
  return looksTable([
    [[0, 0, 1]],
    [[1, 0, 1]],
    [[2, 0, 1]],
    [[0, 0, 0.5], [3, 0.5, 1]],
    [[1, 0, 1 / 3], [2, 1 / 3, 2 / 3], [4, 2 / 3, 1]],
    [[5, 0.4, 0.6]],
  ], 6)
}

function randomRows(seed: number, rowCount: number, perRow: number, ticksPerUnit = 16): SpanRows {
  const r = rng(seed)
  const { styles, styleCount, slotCount } = stylesTable()
  const rowStart = new Uint32Array(rowCount + 1)
  const start: number[] = []
  const end: number[] = []
  const style: number[] = []
  for (let row = 0; row < rowCount; row++) {
    rowStart[row] = start.length
    let t = 100 + r() * 50
    const n = Math.floor(perRow * (0.5 + r()))
    for (let i = 0; i < n; i++) {
      t += r() < 0.3 ? r() * 20 : 0
      const d = r() < 0.05 ? 0 : r() * 300
      start.push(t)
      end.push(t + d)
      style.push(Math.floor(r() * styleCount))
      t += d
    }
  }
  rowStart[rowCount] = start.length
  return {
    rowStart, start: Float64Array.from(start), end: Float64Array.from(end), style: Uint8Array.from(style),
    styles, styleCount, slotCount, base: 0, ticksPerUnit,
  }
}

interface Seg { start: number; duration: number; style: number }

/** The stored segments of each row, computed the plain way. */
function bruteSegments(rows: SpanRows, durationLimit: number): Seg[][] {
  const out: Seg[][] = []
  for (let r = 0; r + 1 < rows.rowStart.length; r++) {
    const list: Seg[] = []
    for (let i = rows.rowStart[r]; i < rows.rowStart[r + 1]; i++) {
      let t0 = Math.max(Math.round((rows.start[i] - rows.base) * rows.ticksPerUnit), 0)
      const t1 = Math.max(Math.round((rows.end[i] - rows.base) * rows.ticksPerUnit), 0)
      while (t1 > t0) {
        const d = Math.min(t1 - t0, durationLimit)
        list.push({ start: t0, duration: d, style: rows.style[i] })
        t0 += d
      }
    }
    out.push(list)
  }
  return out
}

/** Dwell per global slot of segments [a, b) of a row, as exact integers (BigInt). */
function bruteDwell(rows: SpanRows, segs: Seg[], a: number, b: number): bigint[] {
  const sums = new Array<bigint>(rows.slotCount).fill(0n)
  for (let j = a; j < b; j++) {
    const s = segs[j].style
    const first = rows.styles[s * 2]
    const count = rows.styles[s * 2 + 1]
    for (let p = first; p < first + count; p++) {
      const at = rows.styleCount * 2 + p * 4
      sums[rows.styles[at]] += BigInt(segs[j].duration) * BigInt(rows.styles[at + 3])
    }
  }
  return sums
}

/** A 64-bit cumulative word pair as a BigInt. */
const pair = (cum: Uint32Array, at: number): bigint => BigInt(cum[at]) + (BigInt(cum[at + 1]) << 32n)

describe('packSpans', () => {
  const rows = randomRows(7, 40, 60)
  const field = packSpans(rows)
  const durationLimit = 2 ** (32 - field.styleBits) - 1
  const brute = bruteSegments(rows, durationLimit)

  it('keeps the rows table, the slots of every row and the segment order', () => {
    expect(field.styleBits).toBe(spanStyleBits(rows.styleCount))
    let seg = 0
    let word = 0
    let list = 0
    brute.forEach((segs, r) => {
      const used = [...new Set(segs.flatMap((s) => {
        const out: number[] = []
        for (let p = 0; p < rows.styles[s.style * 2 + 1]; p++) out.push(rows.styles[rows.styleCount * 2 + (rows.styles[s.style * 2] + p) * 4])
        return out
      }))].sort((a, b) => a - b)
      expect(field.rows[r * SPAN_ROW_STRIDE]).toBe(seg)
      expect(field.rows[r * SPAN_ROW_STRIDE + 1]).toBe(segs.length)
      expect(field.rows[r * SPAN_ROW_STRIDE + 2]).toBe(word)
      expect(field.rows[r * SPAN_ROW_STRIDE + 3]).toBe(list)
      expect(field.rows[r * SPAN_ROW_STRIDE + 4]).toBe(used.length)
      expect(Array.from(field.slotLists.subarray(list, list + used.length))).toEqual(used)
      segs.forEach((s, j) => {
        expect(field.starts[seg + j]).toBe(s.start)
        expect(Math.floor(field.meta[seg + j] / 2 ** field.styleBits)).toBe(s.duration)
        expect(field.meta[seg + j] & (2 ** field.styleBits - 1)).toBe(s.style)
        if (j > 0) expect(s.start).toBeGreaterThanOrEqual(segs[j - 1].start + segs[j - 1].duration)
      })
      seg += segs.length
      word += (Math.ceil(segs.length / SPAN_CUM_STEP) + 1) * used.length * 2
      list += used.length
    })
    expect(field.starts.length).toBe(seg)
    expect(field.cum.length).toBe(word)
    expect(field.styles).toBe(rows.styles)
    expect(field.cumStep).toBe(SPAN_CUM_STEP)
  })

  it('drops segments of zero ticks', () => {
    const zero = rows.start.reduce((n, s, i) => n + (Math.round(rows.end[i] * 16) === Math.round(s * 16) ? 1 : 0), 0)
    expect(zero).toBeGreaterThan(0)
    expect(field.starts.length).toBe(rows.start.length - zero)
  })

  it('holds the brute-force dwell exactly as 64-bit entries, so every difference is exact', () => {
    brute.forEach((segs, r) => {
      const word = field.rows[r * SPAN_ROW_STRIDE + 2]
      const list = field.rows[r * SPAN_ROW_STRIDE + 3]
      const n = field.rows[r * SPAN_ROW_STRIDE + 4]
      const entries = Math.ceil(segs.length / SPAN_CUM_STEP) + 1
      for (let e = 0; e < entries; e++) {
        const sums = bruteDwell(rows, segs, 0, Math.min(e * SPAN_CUM_STEP, segs.length))
        for (let k = 0; k < n; k++) expect(pair(field.cum, word + (e * n + k) * 2)).toBe(sums[field.slotLists[list + k]])
      }
    })
  })

  it('accounts for the whole time of every segment, a thin one too', () => {
    // Every look's weights sum to SPAN_WEIGHT_STEPS: the dwell of a row is its covered time.
    brute.forEach((segs, r) => {
      const time = segs.reduce((t, s) => t + BigInt(s.duration), 0n)
      const total = bruteDwell(rows, segs, 0, segs.length).reduce((a, b) => a + b, 0n)
      expect(total, `row ${r}`).toBe(time * BigInt(SPAN_WEIGHT_STEPS))
    })
  })

  it('shares a segment exactly among any number of parts up to 16', () => {
    for (let n = 1; n <= 16; n++) {
      const weights = Array.from({ length: n }, (_, j) => spanWeight(j, n))
      expect(weights.reduce((a, b) => a + b, 0)).toBe(SPAN_WEIGHT_STEPS)
      expect(new Set(weights).size, `${n} parts`).toBe(1)
    }
    // Past 16 the weights still sum exactly and differ by at most one step.
    const w17 = Array.from({ length: 17 }, (_, j) => spanWeight(j, 17))
    expect(w17.reduce((a, b) => a + b, 0)).toBe(SPAN_WEIGHT_STEPS)
    expect(Math.max(...w17) - Math.min(...w17)).toBeLessThanOrEqual(1)
  })

  it('takes any number of looks and slots: 300 looks over 100 slots', () => {
    const looks: [number, number, number][][] = []
    for (let s = 0; s < 300; s++) {
      const parts = 1 + (s % 7)
      looks.push(Array.from({ length: parts }, (_, j) => [(s * 13 + j * 17) % 100, j / parts, (j + 1) / parts] as [number, number, number]))
    }
    const table = looksTable(looks, 100)
    const n = 3000
    const style = new Uint16Array(n)
    const start = new Float64Array(n)
    const end = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      style[i] = (i * 7) % 300
      start[i] = i * 10
      end[i] = i * 10 + 9
    }
    const many: SpanRows = { rowStart: Uint32Array.of(0, n / 2, n), start, end, style, ...table, base: 0, ticksPerUnit: 1 }
    const f = packSpans(many)
    expect(f.styleBits).toBe(9)
    expect(f.rows[4]).toBe(100)
    const segs = bruteSegments(many, 2 ** 23 - 1)
    const last = Math.ceil(segs[0].length / SPAN_CUM_STEP)
    const sums = bruteDwell(many, segs[0], 0, segs[0].length)
    for (let k = 0; k < 100; k++) expect(pair(f.cum, (last * 100 + k) * 2)).toBe(sums[f.slotLists[k]])
  })

  it('splits a duration above the limit into segments of the same look and the same total', () => {
    const { styles, styleCount, slotCount } = stylesTable()
    const limit = 2 ** (32 - spanStyleBits(styleCount)) - 1
    const long = limit * 2.5
    const split: SpanRows = {
      rowStart: Uint32Array.of(0, 2), start: Float64Array.of(10, 10 + long), end: Float64Array.of(10 + long, 20 + long),
      style: Uint8Array.of(4, 1), styles, styleCount, slotCount, base: 0, ticksPerUnit: 1,
    }
    const f = packSpans(split)
    const bits = 2 ** f.styleBits
    expect(f.starts.length).toBe(4)
    let sum = 0
    for (let j = 0; j < 3; j++) {
      expect(f.meta[j] % bits).toBe(4)
      expect(Math.floor(f.meta[j] / bits)).toBeLessThanOrEqual(limit)
      expect(f.starts[j]).toBe(10 + sum)
      sum += Math.floor(f.meta[j] / bits)
    }
    expect(sum).toBe(Math.round(long))
    expect(f.meta[3] % bits).toBe(1)
    expect(Math.floor(f.meta[3] / bits)).toBe(10)
  })

  it('throws RangeError on a look or a slot out of range, weights not summing to the whole, rows out of order and ticks past 2^32', () => {
    const base = randomRows(3, 2, 5)
    const style = Uint8Array.from(base.style)
    style[0] = 9
    expect(() => packSpans({ ...base, style })).toThrow(RangeError)
    expect(() => packSpans({ ...base, slotCount: 3 })).toThrow(RangeError)
    const short = Float32Array.from(base.styles)
    short[base.styleCount * 2 + 3] -= 1
    expect(() => packSpans({ ...base, styles: short })).toThrow(/whole time/)
    const overlap: SpanRows = { ...base, rowStart: Uint32Array.of(0, 2, 2), start: Float64Array.of(0, 5), end: Float64Array.of(10, 20), style: Uint8Array.of(0, 0) }
    expect(() => packSpans(overlap)).toThrow(RangeError)
    expect(() => packSpans({ ...overlap, start: Float64Array.of(0, 10) })).not.toThrow()
    const extent: SpanRows = { ...base, rowStart: Uint32Array.of(0, 2, 2), start: Float64Array.of(0, 1e7), end: Float64Array.of(10, 1e7 + 10), style: Uint8Array.of(0, 0), ticksPerUnit: 1024 }
    expect(() => packSpans(extent)).toThrow(RangeError)
    expect(() => packSpans({ ...extent, ticksPerUnit: 16 })).not.toThrow()
  })

  it('packs a million segments quickly', () => {
    const many = randomRows(11, 1, 1_000_000, 16)
    const t0 = performance.now()
    const f = packSpans(many)
    const ms = performance.now() - t0
    console.log(`packSpans: ${many.start.length} segments in ${ms.toFixed(1)} ms`)
    expect(f.starts.length).toBeGreaterThan(900_000)
  })
})

describe('packValueSpans', () => {
  it('stores values per segment and double-float sums of value * time, finite time and all time', () => {
    const r = rng(5)
    const n = 200
    const start = new Float64Array(n)
    const end = new Float64Array(n)
    const value = new Float64Array(n)
    let t = 0
    for (let i = 0; i < n; i++) {
      start[i] = t
      end[i] = t + 1 + Math.floor(r() * 50)
      value[i] = r() < 0.1 ? Number.NaN : r() * 1000 - 300
      t = end[i] + (r() < 0.2 ? 5 : 0)
    }
    const rows: ValueSpanRows = { rowStart: Uint32Array.of(0, n), start, end, value, base: 0, ticksPerUnit: 1 }
    const f = packValueSpans(rows)
    expect(f.rows[1]).toBe(n)
    const entries = Math.ceil(n / SPAN_CUM_STEP) + 1
    expect(f.cum.length).toBe(entries * SPAN_VALUE_ENTRY)
    for (let e = 0; e < entries; e++) {
      let vd = 0, fin = 0, all = 0
      for (let i = 0; i < Math.min(e * SPAN_CUM_STEP, n); i++) {
        const d = end[i] - start[i]
        const v = Math.fround(value[i])
        if (v === v) { vd += v * d; fin += d }
        all += d
      }
      const at = e * SPAN_VALUE_ENTRY
      expect(f.cum[at] + f.cum[at + 1]).toBeCloseTo(vd, 6)
      expect(f.cum[at + 2] + f.cum[at + 3]).toBe(fin)
      expect(f.cum[at + 4] + f.cum[at + 5]).toBe(all)
    }
    expect(Number.isNaN(f.values[value.findIndex((v) => Number.isNaN(v))])).toBe(true)
  })
})
