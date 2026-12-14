import { describe, expect, it } from 'vitest'
import type { SampleDisplay, SampleRecord } from '$lib/data/evidence/types'
import { chebyshev1, filtfilt, FilterWork, lowPass } from '$lib/data/eyeMovements/i2mc/filter'
import { label, LabelWork } from '$lib/data/eyeMovements/i2mc/fixations'
import { I2MC_DEFAULTS, i2mcAuthorsAt, I2mcBuffers, i2mcParamsProblem, runI2mc, windowPlan } from '$lib/data/eyeMovements/i2mc/i2mc'
import { interpolate, InterpolationWork, steffenAt, steffenSlopes } from '$lib/data/eyeMovements/i2mc/interpolate'
import { TwoMeans } from '$lib/data/eyeMovements/i2mc/kmeans'
import { i2mcMethods } from '$lib/data/eyeMovements/i2mc/methods'
import { CLASSIFIERS, recordingRefusal, refusalText } from '$lib/data/eyeMovements/methods'
import { averageSignal, eyeStream, MEASURED, Plane, signalArrays, streamArrays, USABLE } from '$lib/data/eyeMovements/i2mc/streams'
import type { I2mcParams } from '$lib/data/eyeMovements/i2mc/types'
import { clusterWeights, WindowWork } from '$lib/data/eyeMovements/i2mc/weights'
import { EYES_NOT_FOUND, FIXATION, type GazeEye, type GazeInput } from '$lib/data/eyeMovements/gaze'

// Synthetic gaze with known answers. The display: 1000 x 1000 px on a
// 1000 x 1000 mm plane at z = 0, so 1 px = 1 mm; both eyes 600 mm in front of
// its top-left corner. At 300 Hz, 1 degree near the corner is about 10.5 px.

const HZ = 300
const T0 = 1_000_000
const DISPLAY: SampleDisplay = { corners: [0, 0, 0, 1000, 0, 0, 0, 1000, 0], widthPx: 1000, heightPx: 1000 }
const PARAMS: I2mcParams = I2MC_DEFAULTS

const times = (n: number) => Float64Array.from({ length: n }, (_, k) => T0 + Math.round((k * 1e6) / HZ))

/** A seeded generator: the same noise every run. */
function noise(seed: number) {
  let s = seed >>> 0
  const u = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return (s + 0.5) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u())
}

/** One eye at the gaze points `at(k)` px with Gaussian noise of `sd` px, lost where `lost(k)`. */
function eye(n: number, at: (k: number) => [number, number], sd: number, seed: number, lost: (k: number) => boolean = () => false, oz = 600): GazeEye {
  const g = noise(seed)
  const e: GazeEye = { x: new Float32Array(n), y: new Float32Array(n), ox: new Float32Array(n), oy: new Float32Array(n), oz: new Float32Array(n) }
  for (let k = 0; k < n; k++) {
    if (lost(k)) {
      e.x[k] = e.y[k] = e.ox[k] = e.oy[k] = e.oz[k] = NaN
      continue
    }
    const [x, y] = at(k)
    e.x[k] = x + sd * g()
    e.y[k] = y + sd * g()
    e.ox[k] = 500
    e.oy[k] = 500
    e.oz[k] = oz
  }
  return e
}

/** Fixations at `points`, each `fixMs` long, joined by 30 ms linear saccades: the truth as sample ranges. */
function scene(points: [number, number][], fixMs: number) {
  const fix = Math.round((fixMs * HZ) / 1000)
  const sac = 9
  const truth: { s: number; e: number; x: number; y: number }[] = []
  const path: [number, number][] = []
  points.forEach(([x, y], i) => {
    truth.push({ s: path.length, e: path.length + fix - 1, x, y })
    for (let k = 0; k < fix; k++) path.push([x, y])
    const next = points[i + 1]
    if (next) for (let k = 1; k <= sac; k++) path.push([x + ((next[0] - x) * k) / (sac + 1), y + ((next[1] - y) * k) / (sac + 1)])
  })
  return { n: path.length, at: (k: number) => path[k], truth }
}

const input = (n: number, left: GazeEye | null, right: GazeEye | null): GazeInput => ({ timeUs: times(n), nominalHz: HZ, left, right, display: DISPLAY })

/** The first sample at or after each fixation's start and the last before its end. */
function sampleRanges(t: Float64Array, startUs: Float64Array, endUs: Float64Array, count: number) {
  const out: [number, number][] = []
  for (let f = 0; f < count; f++) {
    let a = 0
    while (t[a] < startUs[f]) a++
    let b = a
    while (b + 1 < t.length && t[b + 1] < endUs[f]) b++
    out.push([a, b])
  }
  return out
}

describe('Steffen interpolation (Hessels "Interpolation")', () => {
  it('passes through its anchors, stays monotonic between them and never overshoots', () => {
    const x = Float64Array.from([0, 1, 2, 5, 6, 7])
    const y = Float64Array.from([0, 0.1, 0.2, 10, 10.1, 10.2])
    const slope = new Float64Array(6)
    steffenSlopes(x, y, 6, slope)
    expect(steffenAt(x, y, slope, 2, 2)).toBeCloseTo(0.2, 12)
    expect(steffenAt(x, y, slope, 2, 5)).toBeCloseTo(10, 12)
    let last = -Infinity
    for (let at = 2; at <= 5; at += 0.25) {
      const v = steffenAt(x, y, slope, 2, at)
      expect(v).toBeGreaterThanOrEqual(last)
      expect(v).toBeGreaterThanOrEqual(0.2)
      expect(v).toBeLessThanOrEqual(10)
      last = v
    }
  })

  const filled = (n: number, lost: (k: number) => boolean, at: (k: number) => [number, number] = () => [300, 300]) => {
    const s = streamArrays(n)
    eyeStream(eye(n, at, 0, 1, lost), n, s)
    interpolate(times(n), n, s, 100_000, 2, 0.2 * Math.SQRT2 * 1000, 1e6 / HZ, new InterpolationWork())
    return s
  }

  it('fills a gap of up to 100 ms, the filled samples usable but not measured', () => {
    const s = filled(60, k => k >= 20 && k < 50, k => [300 + k, 300])
    for (let k = 20; k < 50; k++) {
      expect(s.state[k]).toBe(USABLE)
      expect(s.x[k]).toBeCloseTo(300 + k, 3)
      expect(s.y[k]).toBeCloseTo(300, 4)
    }
    expect(s.state[19]).toBe(MEASURED | USABLE)
  })

  it('leaves a gap of over 100 ms, one without two measured samples at an edge, and one at either end', () => {
    expect(filled(80, k => k >= 20 && k < 51).state[30]).toBe(0)
    expect(filled(60, k => k === 1 || (k >= 3 && k < 10)).state[5]).toBe(0)
    expect(filled(60, k => k < 5).state[2]).toBe(0)
    expect(filled(60, k => k >= 55).state[57]).toBe(0)
  })

  it('joins gaps separated by fewer than two measured samples, the sample between anchoring the curve', () => {
    const s = filled(60, k => (k >= 20 && k < 25) || (k >= 26 && k < 30))
    for (let k = 20; k < 30; k++) expect(s.state[k] & USABLE).toBe(USABLE)
  })

  it('leaves a gap the gaze crossed by more than 0.2 sqrt(2) display widths', () => {
    const s = filled(60, k => k >= 20 && k < 30, k => (k < 25 ? [50, 50] : [950, 50]))
    expect(s.state[22]).toBe(0)
  })
})

describe('the down-sampling filter', () => {
  it('matches scipy.signal.cheby1(8, 0.05, 0.4)', () => {
    const { b, a } = chebyshev1(8, 0.05, 0.4)
    // From SciPy 1.13: b[:3] and a[:3].
    expect(b[0]).toBeCloseTo(0.00069874, 7)
    expect(b[1]).toBeCloseTo(0.0055899, 6)
    expect(b[2]).toBeCloseTo(0.01956464, 7)
    expect(a[0]).toBe(1)
    expect(a[1]).toBeCloseTo(-3.1591005, 6)
    expect(a[2]).toBeCloseTo(5.96710811, 6)
  })

  it('matches scipy.signal.filtfilt with padlen 24, the even order ripple included', () => {
    const n = 60
    const x = Float64Array.from({ length: n }, (_, k) => 2 + 0.01 * k + Math.sin(k / 3))
    const out = new Float64Array(n)
    filtfilt(lowPass(8, 5), x, 0, n, out, 0, new FilterWork())
    // filtfilt(cheby1(8, .05, .8 / 5), x, padlen=24) at samples 0, 10, 30 and 59, SciPy 1.13.
    expect(out[0]).toBeCloseTo(1.9983168862, 8)
    expect(out[10]).toBeCloseTo(1.8879091971, 8)
    expect(out[30]).toBeCloseTo(1.7139140728, 8)
    expect(out[59]).toBeCloseTo(3.392498195, 8)
  })
})

describe('two-means clustering', () => {
  it('splits two groups and labels identical points alike, the same every run', () => {
    const km = new TwoMeans(8)
    const p = Float64Array.from([0, 0, 0.1, 0, 0, 0.1, 10, 0, 10.1, 0, 10, 0.1])
    const labels = new Uint8Array(6)
    km.cluster(p, 6, labels)
    expect(labels[0]).toBe(labels[1])
    expect(labels[1]).toBe(labels[2])
    expect(labels[3]).toBe(labels[4])
    expect(labels[0]).not.toBe(labels[3])
    const again = new Uint8Array(6)
    km.cluster(p, 6, again)
    expect([...again]).toEqual([...labels])
    km.cluster(new Float64Array(12).fill(0.5), 6, labels)
    expect([...labels]).toEqual([0, 0, 0, 0, 0, 0])
  })
})

describe('clustering weights (Hessels steps 1 to 5)', () => {
  it('peak at a step and stay low through a fixation', () => {
    const n = 300
    const s = streamArrays(n)
    eyeStream(eye(n, k => (k < 150 ? [300, 300] : [400, 300]), 0.3, 3), n, s)
    const plan = windowPlan(PARAMS, HZ)
    const w = new Float32Array(n)
    clusterWeights(times(n), n, s, plan, 1, 1, 75_000, new WindowWork(plan.size, new TwoMeans(plan.size), new FilterWork()), new Float64Array(n), new Uint16Array(n), w)
    let peak = 0
    for (let k = 1; k < n; k++) if (w[k] > w[peak]) peak = k
    expect(Math.abs(peak - 149)).toBeLessThanOrEqual(1)
    for (let k = 0; k < 120; k++) expect(w[k]).toBeLessThan(w[peak] / 4)
  })
})

describe('fixation labeling', () => {
  // Weights by hand: low in two fixations, high between.
  const labelOf = (w: number[], params: I2mcParams) => {
    const n = w.length
    const s = signalArrays(n)
    averageSignal(eye(n, () => [300, 300], 0, 1), null, n, s)
    const work = new LabelWork()
    work.take(n)
    return label(times(n), n, Float32Array.from(w), s, new Plane(DISPLAY), params, 1e6 / HZ, 75_000, work)
  }
  const two = [...Array(30).fill(0), ...Array(3).fill(5), ...Array(30).fill(0)]

  it('takes the mean weight plus 2 standard deviations as the cutoff', () => {
    const r = labelOf(two, { ...PARAMS, merge: null })
    const mean = 15 / 63
    const sd = Math.sqrt((3 * (5 - mean) ** 2 + 60 * mean ** 2) / 62)
    expect(r.cutoff).toBeCloseTo(mean + 2 * sd, 6)
    expect(r.fixations.count).toBe(2)
  })

  it('merges fixations less than 40 ms and 0.7 degrees apart, and drops ones under 40 ms', () => {
    expect(labelOf(two, PARAMS).fixations.count).toBe(1)
    const short = [...Array(10).fill(0), ...Array(3).fill(5), ...Array(50).fill(0)]
    expect(labelOf(short, { ...PARAMS, merge: null }).fixations.count).toBe(1)
  })
})

describe('I2MC on a known scene', () => {
  const points: [number, number][] = [
    [200, 200],
    [600, 250],
    [350, 700],
    [800, 800],
    [150, 500],
    [700, 450],
  ]

  it('finds every fixation, its edges within two samples and its position within 1 px', () => {
    const { n, at, truth } = scene(points, 300)
    const inp = input(n, eye(n, at, 2, 11), eye(n, at, 2, 12))
    const r = runI2mc(inp, PARAMS, new I2mcBuffers())
    expect(r.fixations.count).toBe(truth.length)
    const ranges = sampleRanges(inp.timeUs, r.fixations.startUs, r.fixations.endUs, r.fixations.count)
    truth.forEach((f, i) => {
      expect(Math.abs(ranges[i][0] - f.s)).toBeLessThanOrEqual(2)
      expect(Math.abs(ranges[i][1] - f.e)).toBeLessThanOrEqual(2)
      expect(Math.abs(r.fixations.x[i] - f.x)).toBeLessThan(1)
      expect(Math.abs(r.fixations.y[i] - f.y)).toBeLessThan(1)
    })
    // Intervals tile the stream from half a sample before the first to half after the last.
    const iv = r.intervals
    expect(iv.startUs[0]).toBe(inp.timeUs[0] - 1666)
    expect(iv.endUs[iv.count - 1]).toBe(inp.timeUs[n - 1] + 1666)
    for (let i = 1; i < iv.count; i++) expect(iv.startUs[i]).toBe(iv.endUs[i - 1])
  })

  it('keeps a fixation with a 50 ms gap in both eyes whole, and splits one at a 300 ms gap', () => {
    const { n, at, truth } = scene(points, 600)
    const mid = Math.round((truth[1].s + truth[1].e) / 2)
    const short = (k: number) => k >= mid && k < mid + 15
    const r = runI2mc(input(n, eye(n, at, 1, 21, short), eye(n, at, 1, 22, short)), PARAMS, new I2mcBuffers())
    expect(r.fixations.count).toBe(truth.length)
    const long = (k: number) => k >= mid - 45 && k < mid + 45
    const split = runI2mc(input(n, eye(n, at, 1, 21, long), eye(n, at, 1, 22, long)), PARAMS, new I2mcBuffers())
    expect(split.fixations.count).toBe(truth.length + 1)
    expect(Array.from(split.intervals.kind)).toContain(EYES_NOT_FOUND)
  })

  it("merges by the angle at the recording's own eye position: 10 px apart merge at 1000 mm, not at 600 mm", () => {
    const { n, at } = scene(
      [
        [500, 500],
        [510, 500],
      ],
      300
    )
    const at600 = runI2mc(input(n, eye(n, at, 0.2, 51), eye(n, at, 0.2, 52)), PARAMS, new I2mcBuffers())
    const at1000 = runI2mc(input(n, eye(n, at, 0.2, 51, undefined, 1000), eye(n, at, 0.2, 52, undefined, 1000)), PARAMS, new I2mcBuffers())
    expect(at600.fixations.count).toBe(2)
    expect(at1000.fixations.count).toBe(1)
  })

  it('classifies one eye alone', () => {
    const { n, at, truth } = scene(points, 300)
    const r = runI2mc(input(n, null, eye(n, at, 1, 31)), PARAMS, new I2mcBuffers())
    expect(r.fixations.count).toBe(truth.length)
    expect(Array.from(r.intervals.kind).filter(k => k === FIXATION).length).toBe(truth.length)
  })
})

describe('refusals', () => {
  const record = (over: Partial<SampleRecord>): SampleRecord => ({
    recording: 0,
    importRecord: null,
    nominalHz: HZ,
    eyes: 'both',
    display: DISPLAY,
    rows: 0,
    bytes: new Blob([]),
    columns: ['lx', 'ly', 'lox', 'loy', 'loz', 'rx', 'ry', 'rox', 'roy', 'roz'].map(name => ({ name, type: 'f32', unit: '', offset: 0, size: 0 })),
    ...over,
  })

  const refusal = (r: SampleRecord, params: I2mcParams) =>
    recordingRefusal({ method: 'i2mc', params, version: CLASSIFIERS.i2mc.version }, r)

  it('leaves samples without a display plane or eye positions to the visual angle capability, never assuming a viewing distance', () => {
    expect(refusal(record({ display: null }), PARAMS)).toEqual({ lacking: 'visualAngle', refusal: null })
    expect(refusal(record({ columns: [] }), PARAMS)).toEqual({ lacking: 'visualAngle', refusal: null })
    expect(refusal(record({}), PARAMS)).toEqual({ lacking: null, refusal: null })
  })

  it('refuses values whose window is too short for the filter, or a rate a factor does not divide, as the reference raises', () => {
    const slow = refusal(record({ nominalHz: 60 }), { ...PARAMS, windowUs: 210_000 }).refusal
    expect(slow && refusalText(slow)).toBe('At 60 Hz a 210 ms clustering window holds 12 samples; I2MC needs 25 with this filter and down-sampling.')
    expect(slow && CLASSIFIERS.i2mc.fix(slow, { ...PARAMS, windowUs: 210_000 })).toEqual({ words: "Use the authors' values for 60 Hz", params: PARAMS })
    const factor = refusal(record({}), { ...PARAMS, downsample: [7] }).refusal
    expect(factor && refusalText(factor)).toBe('Down-sampling by 7 needs a rate it divides, and 300 Hz is not one.')
    expect(refusal(record({ nominalHz: 60 }), { ...PARAMS, chebyshevOrder: null }).refusal).toBeNull()
    expect(i2mcParamsProblem({ ...PARAMS, interpolation: { maxGapUs: 100_000, edgeSamples: 1, maxDisplacement: 1 } })).toBe(
      'interpolation needs 2 or more edge samples'
    )
  })
})

describe("the authors' values for slower rates", () => {
  /** The 300 Hz scene sampled at `rate`: each sample takes the scene's nearest one. */
  function slowInput(rate: number): GazeInput {
    const { n, at } = scene(
      [
        [200, 200],
        [600, 250],
        [350, 700],
        [800, 800],
      ],
      400
    )
    const m = Math.floor(((n - 1) * rate) / HZ) + 1
    const near = (k: number) => at(Math.min(n - 1, Math.round((k * HZ) / rate)))
    return {
      timeUs: Float64Array.from({ length: m }, (_, k) => T0 + Math.round((k * 1e6) / rate)),
      nominalHz: rate,
      left: eye(m, near, 2, 61),
      right: eye(m, near, 2, 62),
      display: DISPLAY,
    }
  }

  // The authors' values resolve per rate to their README's suggestion (no rate floor): the reference refuses none of these.
  it.each([300, 150, 120, 60, 30])("classifies %i Hz with the authors' values, refusing nothing", rate => {
    const inp = slowInput(rate)
    expect(CLASSIFIERS.i2mc.refusal(PARAMS, rate, 'both')).toBeNull()
    expect(runI2mc(inp, PARAMS, new I2mcBuffers()).fixations.count).toBe(4)
  })

  it("resolves the authors' values to the README's set: above 120 Hz, at 120 Hz, below", () => {
    expect(i2mcAuthorsAt(150)).toEqual(I2MC_DEFAULTS)
    expect(i2mcAuthorsAt(120)).toEqual({ ...I2MC_DEFAULTS, downsample: [2, 3, 5], chebyshevOrder: 7 })
    expect(i2mcAuthorsAt(60)).toEqual({ ...I2MC_DEFAULTS, downsample: [2, 3], chebyshevOrder: null, stepUs: 0 })
    // The 120 Hz set as custom values at 120 Hz classifies alike.
    const inp = slowInput(120)
    const own = runI2mc(inp, i2mcAuthorsAt(120), new I2mcBuffers())
    expect(Array.from(runI2mc(inp, PARAMS, new I2mcBuffers()).fixations.startUs)).toEqual(Array.from(own.fixations.startUs))
  })
})

describe('buffers', () => {
  it('are allocated once per length: a run of the same or fewer samples reuses every per-sample array', () => {
    const { n, at } = scene(
      [
        [200, 200],
        [600, 600],
      ],
      300
    )
    const buffers = new I2mcBuffers()
    const arraysOf = (b: I2mcBuffers) => [b.left.x, b.right.x, b.average.x, b.average.ox, b.sum, b.count, b.weights, b.other, b.label.values]
    const inp = input(n, eye(n, at, 1, 41), eye(n, at, 1, 42))
    const first = runI2mc(inp, PARAMS, buffers)
    const arrays = arraysOf(buffers)
    const again = runI2mc(inp, PARAMS, buffers)
    const m = n - 50
    const cut = (e: GazeEye | null): GazeEye | null =>
      e && { x: e.x.subarray(0, m), y: e.y.subarray(0, m), ox: e.ox.subarray(0, m), oy: e.oy.subarray(0, m), oz: e.oz.subarray(0, m) }
    const shorter: GazeInput = { ...inp, timeUs: inp.timeUs.subarray(0, m), left: cut(inp.left), right: cut(inp.right) }
    const fewer = runI2mc(shorter, PARAMS, buffers)
    arraysOf(buffers).forEach((a, i) => expect(a).toBe(arrays[i]))
    expect(Array.from(again.fixations.startUs)).toEqual(Array.from(first.fixations.startUs))
    expect(Array.from(fewer.fixations.startUs)).toEqual(Array.from(runI2mc(shorter, PARAMS, new I2mcBuffers()).fixations.startUs))
  })
})

describe('methods', () => {
  it('states every parameter, the window in samples and the geometry', () => {
    const text = i2mcMethods(PARAMS, '2.0.0', [300, 300])
    expect(text).toContain('GazePlotter 2.0.0')
    expect(text).toContain('(Hessels, Niehorster, Kemner and Hooge, 2017)')
    expect(text).toContain('200 ms windows (60 samples) moved in 20 ms steps')
    expect(text).toContain('down-sampled by 2, 5 and 10 after an order 8 Chebyshev type I low-pass filter')
    expect(text).toContain('mean clustering weight plus 2 standard deviations')
    expect(text).toContain('less than 40 ms and less than 0.7 degrees apart')
    expect(text).toContain('no assumed viewing distance')
    expect(text).not.toContain('Deviating')
  })

  it("names the authors' suggestion each rate used", () => {
    expect(i2mcMethods(PARAMS, '2.0.0', [120])).toMatchInlineSnapshot(`"Eye movements were classified with GazePlotter 2.0.0's implementation of I2MC (Hessels, Niehorster, Kemner and Hooge, 2017) from the raw gaze samples (120 Hz) with the authors' suggested values for 120 Hz data (Hessels et al., 2017, I2MC README): gaps of up to 100 ms with 2 valid samples at each end and gaze moved by at most 0.283 display widths across them filled by Steffen interpolation, for each eye and their average; two-means clustering in 200 ms windows (24 samples) moved in 20 ms steps, at the full rate and down-sampled by 2, 3 and 5 after an order 7 Chebyshev type I low-pass filter, for each eye separately, the eyes' weights averaged (one eye's alone where only one was recorded); recordings split at gaps over 75 ms; fixation candidates below the mean clustering weight plus 2 standard deviations; fixation edges moved inward past samples more than 3 median absolute deviations from the fixation's median; fixations merged when less than 40 ms and less than 0.7 degrees apart; fixations shorter than 40 ms removed. Clustering and fixation edges used gaze points in millimetres on the display; angles were measured at each fixation's median eye position between gaze points on the display, with no assumed viewing distance. Fixation positions are the median of their measured samples' gaze points averaged over both eyes, or of the one eye measured."`)
    expect(i2mcMethods(PARAMS, '2.0.0', [300, 60])).toMatchInlineSnapshot(`"Eye movements were classified with GazePlotter 2.0.0's implementation of I2MC (Hessels, Niehorster, Kemner and Hooge, 2017) from the raw gaze samples (300 and 60 Hz) with the authors' suggested values for each rate (Hessels et al., 2017, I2MC README). For data above 120 Hz (300 Hz): gaps of up to 100 ms with 2 valid samples at each end and gaze moved by at most 0.283 display widths across them filled by Steffen interpolation, for each eye and their average; two-means clustering in 200 ms windows (60 samples) moved in 20 ms steps, at the full rate and down-sampled by 2, 5 and 10 after an order 8 Chebyshev type I low-pass filter, for each eye separately, the eyes' weights averaged (one eye's alone where only one was recorded); recordings split at gaps over 75 ms; fixation candidates below the mean clustering weight plus 2 standard deviations; fixation edges moved inward past samples more than 3 median absolute deviations from the fixation's median; fixations merged when less than 40 ms and less than 0.7 degrees apart; fixations shorter than 40 ms removed. For data below 120 Hz (60 Hz): gaps of up to 100 ms with 2 valid samples at each end and gaze moved by at most 0.283 display widths across them filled by Steffen interpolation, for each eye and their average; two-means clustering in 200 ms windows (12 samples) moved sample by sample, at the full rate and down-sampled by 2 and 3 without a filter, for each eye separately, the eyes' weights averaged (one eye's alone where only one was recorded); recordings split at gaps over 75 ms; fixation candidates below the mean clustering weight plus 2 standard deviations; fixation edges moved inward past samples more than 3 median absolute deviations from the fixation's median; fixations merged when less than 40 ms and less than 0.7 degrees apart; fixations shorter than 40 ms removed. Clustering and fixation edges used gaze points in millimetres on the display; angles were measured at each fixation's median eye position between gaze points on the display, with no assumed viewing distance. Fixation positions are the median of their measured samples' gaze points averaged over both eyes, or of the one eye measured."`)
  })

  it("names each value other than the authors' for the rate beside theirs", () => {
    expect(i2mcMethods({ ...PARAMS, downsample: [2, 3], chebyshevOrder: null, stepUs: 0 }, '2.0.0', [300])).toMatchInlineSnapshot(`"Eye movements were classified with GazePlotter 2.0.0's implementation of I2MC (Hessels, Niehorster, Kemner and Hooge, 2017) from the raw gaze samples (300 Hz): gaps of up to 100 ms with 2 valid samples at each end and gaze moved by at most 0.283 display widths across them filled by Steffen interpolation, for each eye and their average; two-means clustering in 200 ms windows (60 samples) moved sample by sample, at the full rate and down-sampled by 2 and 3 without a filter, for each eye separately, the eyes' weights averaged (one eye's alone where only one was recorded); recordings split at gaps over 75 ms; fixation candidates below the mean clustering weight plus 2 standard deviations; fixation edges moved inward past samples more than 3 median absolute deviations from the fixation's median; fixations merged when less than 40 ms and less than 0.7 degrees apart; fixations shorter than 40 ms removed. Deviating from the authors' suggested values for data above 120 Hz: the window moved sample by sample (authors: 20 ms steps), down-sampling by 2 and 3 (authors: 2, 5 and 10) and no low-pass filter before down-sampling (authors: order 8). Clustering and fixation edges used gaze points in millimetres on the display; angles were measured at each fixation's median eye position between gaze points on the display, with no assumed viewing distance. Fixation positions are the median of their measured samples' gaze points averaged over both eyes, or of the one eye measured."`)
    expect(i2mcMethods({ ...PARAMS, windowUs: 250_000, merge: null, minFixationUs: 60_000 }, '2.0.0', [300])).toMatchInlineSnapshot(`"Eye movements were classified with GazePlotter 2.0.0's implementation of I2MC (Hessels, Niehorster, Kemner and Hooge, 2017) from the raw gaze samples (300 Hz): gaps of up to 100 ms with 2 valid samples at each end and gaze moved by at most 0.283 display widths across them filled by Steffen interpolation, for each eye and their average; two-means clustering in 250 ms windows (75 samples) moved in 20 ms steps, at the full rate and down-sampled by 2, 5 and 10 after an order 8 Chebyshev type I low-pass filter, for each eye separately, the eyes' weights averaged (one eye's alone where only one was recorded); recordings split at gaps over 75 ms; fixation candidates below the mean clustering weight plus 2 standard deviations; fixation edges moved inward past samples more than 3 median absolute deviations from the fixation's median; no merging of fixations; fixations shorter than 60 ms removed. Deviating from the authors' suggested values for data above 120 Hz: windows of 250 ms (authors: 200 ms), no merging of fixations (authors: within 40 ms and 0.7 degrees) and a minimum fixation duration of 60 ms (authors: 40 ms). Clustering and fixation edges used gaze points in millimetres on the display; angles were measured at each fixation's median eye position between gaze points on the display, with no assumed viewing distance. Fixation positions are the median of their measured samples' gaze points averaged over both eyes, or of the one eye measured."`)
    expect(i2mcMethods({ ...PARAMS, windowUs: 250_000 }, '2.0.0', [60])).toContain("Deviating from the authors' suggested values for data below 120 Hz: windows of 250 ms (authors: 200 ms), steps of 20 ms (authors: sample by sample),")
  })
})
