import { describe, expect, it } from 'vitest'
import type { SampleDisplay } from '$lib/data/evidence/types'
import { classify, Runs } from '$lib/data/eyeMovements/ivt/events'
import { type IvtGaze, selectEyes } from '$lib/data/eyeMovements/ivt/eyes'
import { fillGaps } from '$lib/data/eyeMovements/ivt/gapFill'
import { IVT_PRESETS, IvtBuffers, ivtRefusal, runIvt } from '$lib/data/eyeMovements/ivt/ivt'
import { ivtMethods } from '$lib/data/eyeMovements/ivt/methods'
import { ivtRefusalText as refusalText, ivtRefusedWords as refusedWords, shortestWindowMs } from '$lib/data/eyeMovements/ivt/refusals'
import { smooth } from '$lib/data/eyeMovements/ivt/noise'
import { EYES_NOT_FOUND, FIXATION, SACCADE, UNCLASSIFIED, type GazeEye, type GazeInput, type MovementIntervals } from '$lib/data/eyeMovements/gaze'
import type { IvtParams } from '$lib/data/eyeMovements/ivt/types'
import { velocities, windowSamples } from '$lib/data/eyeMovements/ivt/velocity'

// Synthetic gaze with known answers. The display: 1000 x 1000 px on a
// 1000 x 1000 mm plane at z = 0, so 1 px = 1 mm; both eyes 600 mm in front of
// its top-left corner, so a point at x = 600 tan(theta) px lies theta degrees
// off that corner and angles between samples are exact.

const HZ = 300
const DT = 3333
const T0 = 1_000_000
const DISPLAY: SampleDisplay = { corners: [0, 0, 0, 1000, 0, 0, 0, 1000, 0], widthPx: 1000, heightPx: 1000 }
const BREAK = 75_000
const PARAMS: IvtParams = IVT_PRESETS.fixation

const xOf = (deg: number) => 600 * Math.tan((deg * Math.PI) / 180)

function times(n: number, dt = DT): Float64Array {
  return Float64Array.from({ length: n }, (_, k) => T0 + k * dt)
}

/** One eye looking along `deg(k)` degrees, found where `valid(k)`, NaN elsewhere. */
function eye(n: number, deg: (k: number) => number, valid: (k: number) => boolean = () => true): GazeEye {
  const at = (v: (k: number) => number) => Float32Array.from({ length: n }, (_, k) => (valid(k) ? v(k) : NaN))
  return { x: at(k => xOf(deg(k))), y: at(() => 0), ox: at(() => 0), oy: at(() => 0), oz: at(() => 600) }
}

function input(t: Float64Array, left: GazeEye | null, right: GazeEye | null): GazeInput {
  return { timeUs: t, nominalHz: HZ, left, right, display: DISPLAY }
}

function gazeOf(n: number, left: GazeEye | null, right: GazeEye | null, mode: IvtParams['eye'] = 'average'): IvtGaze {
  const g: IvtGaze = { n, x: new Float32Array(n), y: new Float32Array(n), valid: new Uint8Array(n), dir: new Float64Array(3 * n) }
  selectEyes(left, right, mode, DISPLAY, g)
  return g
}

/** The angle of a direction from the display normal in the x z plane, degrees. */
const angleOf = (g: IvtGaze, k: number) => (Math.atan2(g.dir[3 * k], -g.dir[3 * k + 2]) * 180) / Math.PI

/** Intervals as [kind, first sample, last sample], from their times. */
function spans(iv: MovementIntervals, t: Float64Array): [number, number, number][] {
  const out: [number, number, number][] = []
  for (let r = 0; r < iv.count; r++) {
    let a = 0
    while (a < t.length && t[a] < iv.startUs[r]) a++
    let b = a
    while (b + 1 < t.length && t[b + 1] < iv.endUs[r]) b++
    out.push([iv.kind[r], a, b])
  }
  return out
}

const midpoint = (t: Float64Array, k: number) => Math.floor((t[k - 1] + t[k]) / 2)

describe('gap fill-in (Olsen 3.1.1)', () => {
  const t = times(12)
  const filled = (e: GazeEye, maxUs: number) => {
    const out: GazeEye = { x: new Float32Array(12), y: new Float32Array(12), ox: new Float32Array(12), oy: new Float32Array(12), oz: new Float32Array(12) }
    fillGaps(t, 12, e, maxUs, out)
    return out
  }

  it('fills a gap shorter than the maximum along a straight line in time, origin included', () => {
    const e = eye(12, k => k, k => k < 3 || k > 6)
    e.ox[7] = 10
    const f = filled(e, 6 * DT)
    for (let k = 3; k <= 6; k++) {
      const w = (t[k] - t[2]) / (t[7] - t[2])
      expect(f.x[k]).toBeCloseTo(e.x[2] + w * (e.x[7] - e.x[2]), 3)
      expect(f.ox[k]).toBeCloseTo(10 * w, 4)
    }
    expect(e.x[4]).toBeNaN()
  })

  it('keeps a gap whose valid neighbours are the maximum or more apart', () => {
    const e = eye(12, k => k, k => k < 3 || k > 6)
    expect(filled(e, 5 * DT).x[4]).toBeNaN()
    expect(filled(e, 5 * DT + 1).x[4]).not.toBeNaN()
  })

  it('leaves gaps at either end of the stream', () => {
    const f = filled(eye(12, k => k, k => k > 1 && k < 10), 1e9)
    for (const k of [0, 1, 10, 11]) expect(f.x[k]).toBeNaN()
  })
})

describe('eye selection (Olsen 3.1.2)', () => {
  const n = 6
  const left = eye(n, () => 0, k => k !== 2 && k !== 4)
  const right = eye(n, () => 2, k => k !== 3 && k !== 4)

  it('averages two eyes and uses the one valid eye', () => {
    const g = gazeOf(n, left, right)
    expect(Array.from(g.valid)).toEqual([1, 1, 1, 1, 0, 1])
    expect(g.x[0]).toBeCloseTo(xOf(2) / 2, 3)
    expect(g.x[2]).toBeCloseTo(xOf(2), 3)
    expect(g.x[3]).toBeCloseTo(0, 6)
    expect(g.x[4]).toBeNaN()
  })

  it('strict average drops samples with one eye; left and right take theirs', () => {
    expect(Array.from(gazeOf(n, left, right, 'strictAverage').valid)).toEqual([1, 1, 0, 0, 0, 1])
    expect(Array.from(gazeOf(n, left, right, 'left').valid)).toEqual([1, 1, 0, 1, 0, 1])
    const r = gazeOf(n, left, right, 'right')
    expect(Array.from(r.valid)).toEqual([1, 1, 1, 0, 0, 1])
    expect(r.x[0]).toBeCloseTo(xOf(2), 3)
  })

  it('treats an eye with any missing column as not found', () => {
    const l = eye(n, () => 0)
    l.oz[1] = NaN
    expect(Array.from(gazeOf(n, l, null).valid)).toEqual([1, 0, 1, 1, 1, 1])
  })

  it('estimates the missing eye from the last offset, so the direction does not jump', () => {
    const g = gazeOf(n, left, right)
    // Sample 2 has the right eye only, sample 3 the left only: the direction stays at 1 degree.
    for (const k of [0, 2, 3]) expect(angleOf(g, k)).toBeCloseTo(1, 4)
  })

  it('uses the one eye alone before any sample with both', () => {
    const g = gazeOf(3, eye(3, () => 0), eye(3, () => 2, k => k > 0))
    expect(angleOf(g, 0)).toBeCloseTo(0, 6)
  })

  it('places the 2D point on the display plane, wherever the plane is', () => {
    // The same geometry, the plane moved and tilted 90 degrees about y: x px now runs along -z.
    const turned: SampleDisplay = { corners: [50, 0, 0, 50, 0, -1000, 50, 1000, 0], widthPx: 1000, heightPx: 1000 }
    const e: GazeEye = { x: Float32Array.of(0, xOf(3)), y: new Float32Array(2), ox: Float32Array.of(650, 650), oy: new Float32Array(2), oz: new Float32Array(2) }
    const g: IvtGaze = { n: 2, x: new Float32Array(2), y: new Float32Array(2), valid: new Uint8Array(2), dir: new Float64Array(6) }
    selectEyes(e, null, 'average', turned, g)
    const angle = (Math.acos(g.dir[0] * g.dir[3] + g.dir[1] * g.dir[4] + g.dir[2] * g.dir[5]) * 180) / Math.PI
    expect(angle).toBeCloseTo(3, 4)
  })
})

describe('noise reduction (Olsen 3.1.3)', () => {
  const t = times(9)
  const run = (kind: 'median' | 'mean', v: number[], valid: Uint8Array, tt = t, samples = 5) => {
    const out = new Float64Array(v.length)
    smooth(kind, Float64Array.from(v), out, 1, valid.length, valid, tt, BREAK, samples)
    return Array.from(out)
  }

  it('takes each coordinate on its own, as in the paper', () => {
    const out = new Float64Array(6)
    smooth('median', Float64Array.from([12, 5, 10, 30, 15, 20]), out, 2, 3, Uint8Array.from([1, 1, 1]), times(3), BREAK, 3)
    expect(Array.from(out.subarray(2, 4))).toEqual([12, 20])
  })

  it('shrinks symmetrically at run ends and does not cross invalid samples', () => {
    const valid = Uint8Array.from([1, 1, 1, 1, 1, 0, 1, 1, 1])
    // Ends of runs keep their value; 1 and 3 have one neighbour each side; 2 has two.
    expect(run('median', [5, 1, 9, 2, 8, 0, 7, 3, 6], valid)).toEqual([5, 5, 5, 8, 8, 0, 7, 6, 6])
    expect(run('mean', [5, 1, 9, 2, 8, 0, 7, 3, 6], valid)).toEqual([5, 5, 5, 19 / 3, 8, 0, 7, 16 / 3, 6])
  })

  it('does not cross a break', () => {
    const tb = Float64Array.from([0, DT, 2 * DT, 200_000, 200_000 + DT])
    expect(run('median', [1, 5, 1, 9, 9], new Uint8Array(5).fill(1), tb, 3)).toEqual([1, 1, 1, 9, 9])
  })
})

describe('velocity calculator (Olsen 3.1.4)', () => {
  const speeds = (t: Float64Array, g: IvtGaze, samples = 7) => {
    const v = new Float64Array(g.n)
    velocities(t, g, samples, BREAK, v)
    return v
  }

  it('converts the window to samples with the nominal rate', () => {
    expect(windowSamples(20_000, 300)).toBe(7)
    expect(windowSamples(20_000, 120)).toBe(3)
    expect(windowSamples(20_000, 60)).toBe(2)
    expect(windowSamples(20_000, 1200)).toBe(25)
  })

  it('measures a steady movement, also at the ends of the stream', () => {
    const n = 20
    const t = times(n)
    const v = speeds(t, gazeOf(n, eye(n, k => 0.2 * k), eye(n, k => 0.2 * k)))
    for (let k = 0; k < n; k++) expect(v[k]).toBeCloseTo(0.2 / (DT / 1e6), 3)
  })

  it('gives samples near a run end the nearest full window', () => {
    const n = 12
    const t = times(n)
    const deg = (k: number) => k * k * 0.01
    const v = speeds(t, gazeOf(n, eye(n, deg), eye(n, deg)))
    const at = (c: number) => (deg(c + 3) - deg(c - 3)) / ((6 * DT) / 1e6)
    expect(v[0]).toBeCloseTo(at(3), 3)
    expect(v[2]).toBeCloseTo(at(3), 3)
    expect(v[5]).toBeCloseTo(at(5), 3)
    expect(v[11]).toBeCloseTo(at(8), 3)
    expect(v[11]).not.toBeCloseTo(at(5), 1)
  })

  it('has none in a run shorter than the window or across a break', () => {
    const n = 16
    const t = times(n)
    const v = speeds(t, gazeOf(n, eye(n, () => 0, k => k !== 6), eye(n, () => 0, k => k !== 6)))
    for (let k = 0; k < 6; k++) expect(v[k]).toBeNaN()
    for (let k = 7; k < n; k++) expect(v[k]).toBe(0)
    const tb = times(n)
    for (let k = 6; k < n; k++) tb[k] += 100_000
    const vb = speeds(tb, gazeOf(n, eye(n, () => 0), eye(n, () => 0)))
    for (let k = 0; k < 6; k++) expect(vb[k]).toBeNaN()
    for (let k = 6; k < n; k++) expect(vb[k]).toBe(0)
  })
})

describe('classifier, merge and discard (Olsen 3.1.5 to 3.1.7)', () => {
  /** Classify hand-made velocities over a gaze of `deg(k)`, valid where `valid(k)`. */
  function run(v: number[], deg: (k: number) => number, params: Partial<IvtParams> = {}, valid: (k: number) => boolean = () => true) {
    const n = v.length
    const t = times(n)
    const g = gazeOf(n, eye(n, deg, valid), eye(n, deg, valid))
    const r = classify(t, g, Float64Array.from(v), { ...PARAMS, ...params }, 1e6 / HZ, BREAK, new Runs())
    return { t, r, s: spans(r.intervals, t) }
  }
  const fill = (n: number, v: number) => Array(n).fill(v)

  it('classifies below the threshold as fixation and the threshold itself as saccade', () => {
    const { s } = run([...fill(20, 29.999), 30, ...fill(20, 0)], () => 0, { merge: null })
    expect(s).toEqual([
      [FIXATION, 0, 19],
      [SACCADE, 20, 20],
      [FIXATION, 21, 40],
    ])
  })

  it('puts boundaries halfway between samples, rounded down, and half a nominal interval outside the ends', () => {
    const { t, r } = run([...fill(20, 0), ...fill(5, 100), ...fill(20, 0)], k => (k < 22 ? 0 : 5))
    const iv = r.intervals
    expect(iv.startUs[0]).toBe(t[0] - 1666)
    expect(iv.endUs[0]).toBe(midpoint(t, 20))
    expect(iv.startUs[1]).toBe(iv.endUs[0])
    expect(iv.endUs[2]).toBe(t[44] + 1666)
    expect(r.fixations.count).toBe(2)
    expect(r.fixations.x[1]).toBeCloseTo(xOf(5), 3)
    expect(r.fixations.samples[1]).toBe(20)
  })

  it('marks valid samples without a velocity unclassified and invalid ones eyes not found', () => {
    const { s } = run([NaN, NaN, ...fill(30, 0), NaN, NaN], () => 0, {}, k => k !== 0)
    expect(s.map(x => x[0])).toEqual([EYES_NOT_FOUND, UNCLASSIFIED, FIXATION, UNCLASSIFIED])
  })

  it('merges fixations closer than the time and angle limits, with the samples between', () => {
    const v = [...fill(30, 0), 100, 100, ...fill(30, 0)]
    const near = run(v, k => (k < 31 ? 0 : 0.3))
    expect(near.s).toEqual([[FIXATION, 0, 61]])
    expect(near.r.fixations.samples[0]).toBe(62)
    expect(run(v, k => (k < 31 ? 0 : 0.6)).r.fixations.count).toBe(2)
  })

  it('merges only when the time between is shorter than the limit', () => {
    const between = (k: number) => [...fill(30, 0), ...fill(k, 100), ...fill(30, 0)]
    // 22 samples between: 22 * 3333 = 73,326 µs; 23: 76,659 µs.
    expect(run(between(22), () => 0).r.fixations.count).toBe(1)
    expect(run(between(23), () => 0).r.fixations.count).toBe(2)
  })

  it('tests each fixation against the one before it, not the merged whole', () => {
    const v = [...fill(30, 0), 100, 100, ...fill(30, 0), 100, 100, ...fill(30, 0)]
    expect(run(v, k => (k < 31 ? 0 : k < 63 ? 0.4 : 0.8)).r.fixations.count).toBe(1)
  })

  it('merges across a short gap of invalid samples and leaves them out of the position', () => {
    const v = [...fill(30, 0), NaN, NaN, NaN, ...fill(30, 0)]
    const { r, s } = run(v, k => (k < 30 ? 0 : 0.2), {}, k => k < 30 || k > 32)
    expect(s).toEqual([[FIXATION, 0, 62]])
    expect(r.fixations.samples[0]).toBe(60)
    expect(r.fixations.x[0]).toBeCloseTo(xOf(0.2) / 2, 3)
  })

  it('discards fixations shorter than the minimum as unclassified', () => {
    const v = [...fill(30, 100), ...fill(18, 0), ...fill(30, 100)]
    const { t, s } = run(v, () => 0)
    const duration = midpoint(t, 48) - midpoint(t, 30)
    expect(run(v, () => 0, { minFixationUs: duration }).s[1]).toEqual([FIXATION, 30, 47])
    expect(run(v, () => 0, { minFixationUs: duration + 1 }).s[1]).toEqual([UNCLASSIFIED, 30, 47])
    expect(s[1][0]).toBe(UNCLASSIFIED)
  })

  it('grows its runs past their first size and keeps them in order', () => {
    const v = Array.from({ length: 3000 }, (_, k) => (k % 2 ? 100 : 0))
    const { s } = run(v, () => 0, { merge: null, minFixationUs: null })
    expect(s.length).toBe(3000)
    expect(s[2999]).toEqual([SACCADE, 2999, 2999])
  })

  it('joins a discarded fixation with unclassified samples next to it', () => {
    expect(run([NaN, NaN, ...fill(5, 0), NaN, ...fill(30, 100)], () => 0).s).toEqual([
      [UNCLASSIFIED, 0, 7],
      [SACCADE, 8, 37],
    ])
  })
})

describe('runIvt', () => {
  /** A fixation at 0 deg, a 300 deg/s saccade to 10 deg, a fixation there. */
  const n = 130
  const deg = (k: number) => Math.min(10, Math.max(0, k - 59))
  const t = times(n)
  const ivt = (i: GazeInput, params: IvtParams = PARAMS) => runIvt(i, params, new IvtBuffers())

  it('finds the fixations and saccade of a known signal', () => {
    const r = ivt(input(t, eye(n, deg), eye(n, deg)))
    // The 7-sample window sees the movement from sample 57 to 71.
    expect(spans(r.intervals, t)).toEqual([
      [FIXATION, 0, 56],
      [SACCADE, 57, 71],
      [FIXATION, 72, 129],
    ])
    expect(r.fixations.startUs[0]).toBe(t[0] - 1666)
    expect(r.fixations.endUs[0]).toBe(midpoint(t, 57))
    expect(r.fixations.x[0]).toBeCloseTo(0, 6)
    expect(r.fixations.x[1]).toBeCloseTo(xOf(10), 3)
    expect(Array.from(r.fixations.samples)).toEqual([57, 58])
  })

  it('filters both the direction and the 2D point before velocity and position', () => {
    const spike = (k: number) => (k === 60 ? 5 : 0)
    const r = ivt(input(t, eye(n, spike), eye(n, spike)))
    expect(spans(r.intervals, t)).toEqual([[FIXATION, 0, n - 1]])
    expect(r.fixations.x[0]).toBe(0)
    expect(ivt(input(t, eye(n, spike), eye(n, spike)), { ...PARAMS, noise: null }).fixations.count).toBe(2)
    // A mean of 3 spreads a small spike over its neighbours, keeping its sum; the median removes it.
    const small = (k: number) => (k === 60 ? 0.3 : 0)
    const mean = ivt(input(t, eye(n, small), eye(n, small)), { ...PARAMS, noise: { kind: 'mean', samples: 3 } })
    expect(spans(mean.intervals, t)).toEqual([[FIXATION, 0, n - 1]])
    expect(mean.fixations.x[0]).toBeCloseTo(xOf(0.3) / n, 4)
    expect(ivt(input(t, eye(n, small), eye(n, small))).fixations.x[0]).toBe(0)
  })

  it('keeps one fixation when one eye drops out, with the eyes 3 degrees apart', () => {
    const left = eye(n, () => 0)
    const right = eye(n, () => 3, k => k < 50 || k > 59)
    const average = ivt(input(t, left, right))
    expect(spans(average.intervals, t)).toEqual([[FIXATION, 0, n - 1]])
    // Samples with one eye count at that eye's position.
    expect(average.fixations.x[0]).toBeCloseTo(((n - 10) * xOf(3)) / 2 / n, 3)
    const strict = ivt(input(t, left, right), { ...PARAMS, eye: 'strictAverage' })
    expect(spans(strict.intervals, t)).toEqual([[FIXATION, 0, n - 1]])
    expect(strict.fixations.samples[0]).toBe(n - 10)
    expect(ivt(input(t, left, right), { ...PARAMS, eye: 'right' }).fixations.x[0]).toBeCloseTo(xOf(3), 3)
  })

  it('classifies a one-eye source with that eye', () => {
    const r = ivt(input(t, null, eye(n, deg)))
    expect(spans(r.intervals, t)).toEqual([
      [FIXATION, 0, 56],
      [SACCADE, 57, 71],
      [FIXATION, 72, 129],
    ])
  })

  it('fills short gaps before eye selection when asked', () => {
    const valid = (k: number) => k < 40 || k > 45
    const filled = ivt(input(t, eye(n, () => 1, valid), eye(n, () => 1, valid)), { ...PARAMS, gapFillMaxUs: 75_000 })
    expect(spans(filled.intervals, t)).toEqual([[FIXATION, 0, n - 1]])
    expect(filled.fixations.samples[0]).toBe(n)
  })

  it('makes a break in the samples eyes not found, half a nominal interval from each side', () => {
    const tb = times(n)
    for (let k = 65; k < n; k++) tb[k] += 200_000
    const r = ivt(input(tb, eye(n, () => 0), eye(n, () => 0)))
    expect(Array.from(r.intervals.kind)).toEqual([FIXATION, EYES_NOT_FOUND, FIXATION])
    expect(r.intervals.endUs[0]).toBe(tb[64] + 1666)
    expect(r.intervals.startUs[1]).toBe(tb[64] + 1666)
    expect(r.intervals.endUs[1]).toBe(tb[65] - 1666)
  })

  it('joins a break with invalid samples on either side into one interval, and intervals still tile', () => {
    const tb = times(n)
    for (let k = 65; k < n; k++) tb[k] += 200_000
    for (const lost of [(k: number) => k >= 60 && k < 65, (k: number) => k >= 65 && k < 70]) {
      const valid = (k: number) => !lost(k)
      const iv = ivt(input(tb, eye(n, () => 0, valid), eye(n, () => 0, valid))).intervals
      expect(Array.from(iv.kind)).toEqual([FIXATION, EYES_NOT_FOUND, FIXATION])
      for (let q = 1; q < iv.count; q++) expect(iv.startUs[q]).toBe(iv.endUs[q - 1])
      expect(iv.endUs[1] - iv.startUs[1]).toBeGreaterThan(200_000)
    }
  })

  it('gives the same answer with buffers reused across longer and shorter recordings', () => {
    const buffers = new IvtBuffers()
    const long = 400
    const tl = times(long)
    const wave = (k: number) => (Math.floor(k / 40) % 2) * 4
    const valid = (k: number) => k % 97 > 3
    const fresh = runIvt(input(t, eye(n, deg), eye(n, deg)), PARAMS, new IvtBuffers())
    runIvt(input(tl, eye(long, wave, valid), eye(long, wave)), { ...PARAMS, gapFillMaxUs: 75_000 }, buffers)
    const reused = runIvt(input(t, eye(n, deg), eye(n, deg)), PARAMS, buffers)
    expect(reused).toEqual(fresh)
  })

  it('refuses a window under 3 samples, naming the rate, and a missing eye', () => {
    expect(ivtRefusal(PARAMS, 120, 'both')).toBeNull()
    const slow = ivtRefusal(PARAMS, 60, 'both')
    expect(slow).toEqual({ kind: 'rate', hz: 60, windowUs: 20_000 })
    expect(slow && refusalText(slow)).toBe('60 Hz is too slow for a 20 ms velocity window: it holds 2 samples, I-VT needs 3.')
    expect(slow && refusedWords(slow, 4)).toEqual({ why: '4 recordings at 60 Hz are too slow for a 20 ms window', fix: 'A window of 34 ms or more classifies them.' })
    expect(shortestWindowMs(30)).toBe(67)
    expect(ivtRefusal({ ...PARAMS, windowUs: 34_000 }, 60, 'both')).toBeNull()
    expect(ivtRefusal({ ...PARAMS, windowUs: 33_000 }, 60, 'both')).not.toBeNull()
    expect(() => runIvt({ ...input(t, eye(n, deg), eye(n, deg)), nominalHz: 30 }, PARAMS, new IvtBuffers())).toThrow('30 Hz')
    const noLeft = ivtRefusal({ ...PARAMS, eye: 'left' }, HZ, 'right')
    expect(noLeft && refusalText(noLeft)).toBe('The recording has no left eye samples.')
    const strict = ivtRefusal({ ...PARAMS, eye: 'strictAverage' }, HZ, 'left')
    expect(strict && refusalText(strict)).toMatch(/both eyes/)
    expect(ivtRefusal(PARAMS, HZ, 'left')).toBeNull()
  })
})

describe('ivtMethods', () => {
  it("describes Pro Lab's Fixation preset at 300 Hz", () => {
    expect(ivtMethods(IVT_PRESETS.fixation, '2.0.0', [300, 300])).toBe(
      "Eye movements were classified with GazePlotter 2.0.0's implementation of the Tobii I-VT filter (Olsen, 2012) with the values of Tobii Pro Lab's I-VT Fixation filter, from the raw gaze samples (300 Hz): " +
        'gaze averaged over both eyes, or the one valid eye; no gap fill-in; moving median over 3 samples; ' +
        'velocity over 20 ms windows (7 samples), with recordings split at gaps over 75 ms; threshold 30 degrees per second; ' +
        'adjacent fixations merged when less than 75 ms and at most 0.5 degrees apart; fixations shorter than 60 ms left unclassified. ' +
        "Fixation positions are the mean of their samples' gaze points after eye selection and noise reduction."
    )
  })

  it('names every rate and its window and the stages turned off; nothing without rates', () => {
    const params: IvtParams = { eye: 'left', gapFillMaxUs: 75_000, noise: null, windowUs: 20_000, thresholdDegPerS: 100, merge: null, minFixationUs: null }
    const text = ivtMethods(params, '2.0.0', [300, 120])
    expect(text).toContain('(120 and 300 Hz)')
    expect(text).toContain('(3 samples at 120 Hz and 7 samples at 300 Hz)')
    expect(text).toContain("the left eye's gaze only; gaps shorter than 75 ms filled in linearly; no noise reduction")
    expect(text).toContain('no merging of adjacent fixations; no minimum fixation duration.')
    expect(text).toMatch(/gaze points after eye selection\.$/)
    expect(text).not.toContain('with the values of')
    expect(text).toContain("Deviating from Tobii Pro Lab's I-VT Attention filter: the left eye's gaze only (Tobii Pro Lab: gaze averaged over both eyes, or the one valid eye)")
    expect(ivtMethods(params, '2.0.0', [])).toBe('')
  })

  it("names a value other than the filter's beside the filter's", () => {
    expect(ivtMethods({ ...IVT_PRESETS.fixation, windowUs: 34_000 }, '2.0.0', [60])).toContain(
      "Deviating from Tobii Pro Lab's I-VT Fixation filter: velocity window of 34 ms (Tobii Pro Lab: 20 ms)."
    )
  })
})
