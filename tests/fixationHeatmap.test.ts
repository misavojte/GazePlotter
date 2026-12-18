import { ENDED_BEFORE } from '../src/lib/data/engine/timeRange'
import { renamePatch } from '../src/lib/data/parts/library'
import { migrateColorList } from '$lib/color/scale'
import { describe, it, expect, vi } from 'vitest'
import { makeTestEngine, testInstance } from './helpers/testEngine'
import { query } from '../src/lib/metrics'
import {
  SIGMA_PER_RADIUS,
  bucketFixations,
  fixationsWithin,
  gridFor,
  isCoarseGrid,
  kernelProfile,
  stampFixations,
  stampReach,
  OUTSIDE_REACH,
  autoRadius,
  AUTO_RADIUS_DEG,
} from '../src/lib/metrics/core/fixationDensity'
import { getFixationHeatmapData } from '../src/lib/plots/fixation-heatmap/core/transformer'
import { createFrameScratch, heatmapFrame } from '../src/lib/plots/fixation-heatmap/core/frame'
import { fadeIn, foldedField } from '../src/lib/plots/fixation-heatmap/core/sceneField'
import {
  deriveFixationHeatmapView,
  heatmapLegendTitle,
  heatmapNotes,
  niceCeil,
} from '../src/lib/plots/fixation-heatmap/core/view'
import { fixationHeatmapDefinition } from '../src/lib/plots/fixation-heatmap/definition'
import type {
  FixationHeatmapData,
  FixationHeatmapPlotSettings,
  FixationHeatmapTransformResult,
} from '../src/lib/plots/fixation-heatmap/types'
import { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import { mediaPatch, mediaTable, type TestMedium } from './helpers/media'
import { notDrawnText } from '../src/lib/plots/shared/stimulusBackground'
import { placementOpen, positionsText } from '../src/lib/data/library/placementOpen'
import { MediaTable, SHARED } from '../src/lib/data/media/table'
import { EVERY } from '../src/lib/data/media/screens'
import { span } from './helpers/testEngine'

/** [start, end, x, y]; NaN x = a fixation without coordinates. */
type Fix = [number, number, number, number]

function cellsOf(engine: DataEngine) {
  const cells = engine.cells
  if (!cells) throw new Error('no data')
  return cells
}

function engineOf(stimuli: Fix[][][], extra: Parameters<typeof makeTestEngine>[1] = {}): DataEngine {
  return makeTestEngine(
    stimuli.map(ps => ps.map(fs => fs.map(([s, e]) => [s, e, 0]))),
    {
      spatial: stimuli.map(ps => ps.map(fs => fs.map(([, , x, y]) => (Number.isNaN(x) ? null : [x, y])))),
      ...extra,
    }
  )
}

const settings = (over: Partial<FixationHeatmapPlotSettings> = {}): FixationHeatmapPlotSettings => ({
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
})

function ok(result: FixationHeatmapTransformResult): FixationHeatmapData {
  if (result.kind !== 'ok') throw new Error(`unavailable: ${result.reason}`)
  return result.data
}

/** Reference kernel: the round tapered Gaussian, straight from its formula. */
function kernelAt(dx: number, dy: number, radius: number): number {
  const sigma = radius * SIGMA_PER_RADIUS
  const floor = Math.exp(-4.5)
  const d2 = dx * dx + dy * dy
  return d2 >= radius * radius ? 0 : (Math.exp(-d2 / (2 * sigma * sigma)) - floor) / (1 - floor)
}

/** Deterministic pseudo-random sequence (tests must not flake). */
function rng(seed: number) {
  let s = seed
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

// Two participants on stimulus 1 inside a 0..400 x 0..300 field.
const P0: Fix[] = [
  [0, 300, 100, 100],
  [300, 500, 110, 105],
  [500, 1500, 300, 200],
]
const P1: Fix[] = [
  [0, 200, 120, 90],
  [200, 900, 290, 210],
  [900, 1000, NaN, NaN],
]

describe('density kernel', () => {
  const extent = { x: 0, y: 0, width: 100, height: 100 }
  const R = 30

  function mapOf(points: [number, number, number][]) {
    const grid = gridFor(extent, R)
    const values = new Float32Array(grid.cols * grid.rows)
    const xs = Float32Array.from(points.map(p => p[0]))
    const ys = Float32Array.from(points.map(p => p[1]))
    const ws = Float32Array.from(points.map(p => p[2]))
    stampFixations(xs, ys, ws, points.length, grid, R, values)
    return { grid, values }
  }

  it('peaks at the weight on a cell centre and at least 0.97 w between cells', () => {
    const { grid } = mapOf([])
    const centre = grid.x0 + 32.5 * grid.cell
    expect(Math.max(...mapOf([[centre, centre, 100]]).values)).toBeCloseTo(100, 3)
    const corner = grid.x0 + 32 * grid.cell
    expect(Math.max(...mapOf([[corner, corner, 100]]).values)).toBeGreaterThanOrEqual(97)
  })

  it('is round: 1 at the centre, the same at any angle, exactly 0 from R on in every direction', () => {
    expect(kernelProfile(0)).toBe(1)
    expect(kernelProfile(1)).toBe(0)
    expect(kernelProfile(1.5)).toBe(0)
    for (const q of [0.1, 0.37, 0.5, 0.81, 0.999]) {
      const d = R * Math.sqrt(q)
      expect(kernelProfile(q)).toBeCloseTo(kernelAt(d, 0, R), 5)
      expect(kernelProfile(q)).toBeCloseTo(kernelAt(d / Math.SQRT2, d / Math.SQRT2, R), 5)
    }
  })

  it('reaches exactly the disc of radius R around a fixation: "someone looked here"', () => {
    const x = 47.3
    const y = 52.9
    const { grid, values } = mapOf([[x, y, 10]])
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const d = Math.hypot(grid.x0 + (i + 0.5) * grid.cell - x, grid.y0 + (j + 0.5) * grid.cell - y)
        // Clear of float rounding at the rim: inside is painted, outside is exactly 0.
        if (d < R * 0.999) expect(values[j * grid.cols + i]).toBeGreaterThan(0)
        if (d >= R) expect(values[j * grid.cols + i]).toBe(0)
      }
    }
  })

  it('matches the continuous kernel at the true fixation positions within 0.01 % of the peak', () => {
    const next = rng(7)
    const points: [number, number, number][] = Array.from({ length: 20 }, () => [next() * 100, next() * 100, 50 + next() * 200])
    const { grid, values } = mapOf(points)
    let peak = 0
    let worst = 0
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const cx = grid.x0 + (i + 0.5) * grid.cell
        const cy = grid.y0 + (j + 0.5) * grid.cell
        let exact = 0
        for (const [x, y, w] of points) exact += w * kernelAt(cx - x, cy - y, R)
        peak = Math.max(peak, exact)
        worst = Math.max(worst, Math.abs(values[j * grid.cols + i] - exact))
      }
    }
    expect(worst / peak).toBeLessThan(1e-4)
  })

  it('bounds the bucket table for a tiny radius and still answers exactly', () => {
    const next = rng(11)
    const n = 200
    const xs = Float32Array.from({ length: n }, () => next() * 2000)
    const ys = Float32Array.from({ length: n }, () => next() * 1000)
    const grid = gridFor({ x: 0, y: 0, width: 2000, height: 1000 }, 0.01)
    const buckets = bucketFixations(xs, ys, n, grid, 0.01)
    // Per-axis rounding may add an edge row or column; the table stays near 1M entries.
    expect(buckets.offsets.length).toBeLessThan(1.1 * (1 << 20))
    const out = new Uint32Array(n)
    expect(fixationsWithin(buckets, xs, ys, xs[7], ys[7], 0.01, out)).toBeGreaterThanOrEqual(1)
    expect(Array.from(out.subarray(0, fixationsWithin(buckets, xs, ys, xs[7], ys[7], 0.01, out)))).toContain(7)
  })

  it('the bucketed radius query equals brute force', () => {
    const next = rng(3)
    const n = 400
    const xs = Float32Array.from({ length: n }, () => next() * 160 - 30)
    const ys = Float32Array.from({ length: n }, () => next() * 160 - 30)
    const grid = gridFor(extent, R)
    const buckets = bucketFixations(xs, ys, n, grid, R)
    const out = new Uint32Array(n)
    for (let q = 0; q < 40; q++) {
      const px = next() * 100
      const py = next() * 100
      const got = Array.from(out.subarray(0, fixationsWithin(buckets, xs, ys, px, py, R, out))).sort((a, b) => a - b)
      const want: number[] = []
      for (let k = 0; k < n; k++) if ((xs[k] - px) ** 2 + (ys[k] - py) ** 2 <= R * R) want.push(k)
      expect(got).toEqual(want)
    }
  })
})

describe('getFixationHeatmapData', () => {
  const engine = () => engineOf([[], [P0, P1]])

  it('reconciles its mass with the metric library: clipped dwell and midpoint count', () => {
    const inst = (baseId: string) => testInstance(baseId, { kind: 'identity-aoi-vector' }, { id: baseId })
    const anyFixation = (baseId: string, timeStart: number, timeEnd: number) => {
      const r = query(inst(baseId), { engine: engine(), stimulusId: 1, participantId: 0, spans: span(timeStart, timeEnd > 0 ? timeEnd : Infinity) })
      return (r as { values: readonly number[] }).values.at(-1)!
    }
    for (const [timeStart, timeEnd] of [[0, 0], [400, 1200], [400, 0]]) {
      for (const accumulate of ['duration', 'count'] as const) {
        const data = ok(
          getFixationHeatmapData(engine(), settings({ accumulate, timelineStart: timeStart, timelineEnd: timeEnd }))
        )
        let mass = 0
        for (let k = 0; k < data.xs.length; k++) if (data.participants[data.participantIndex[k]].id === 0) mass += data.raw[k]
        const metric = anyFixation(accumulate === 'duration' ? 'absoluteTime' : 'fixationCount', timeStart, timeEnd)
        expect(mass, `${accumulate} ${timeStart}-${timeEnd}`).toBeCloseTo(metric, 6)
      }
    }
  })

  it('share mode gives each participant equal weight: scaling one person changes nothing', () => {
    const slow = engineOf([[], [P0, P1.map(([s, e, x, y]) => [s * 3, e * 3, x, y] as Fix)]])
    const a = ok(getFixationHeatmapData(engine(), settings()))
    const b = ok(getFixationHeatmapData(slow, settings()))
    for (let k = 0; k < a.values.length; k++) expect(b.values[k]).toBeCloseTo(a.values[k], 3)
    const meanA = ok(getFixationHeatmapData(engine(), settings({ normalization: 'mean' })))
    const meanB = ok(getFixationHeatmapData(slow, settings({ normalization: 'mean' })))
    expect(meanB.max).not.toBeCloseTo(meanA.max, 1)
  })

  it('counts only located fixations in W_j and N; reports the rest', () => {
    const data = ok(getFixationHeatmapData(engineOf([[], [P0, P1, [[0, 100, NaN, NaN]], []]]), settings()))
    expect(data.participants.map(p => p.id)).toEqual([0, 1])
    expect(data.participants[1].total).toBe(900)
    // P2 was recorded but has no located fixation; P3 never saw the stimulus and is no warning.
    expect(data.summary).toMatchObject({ fixations: 5, withoutCoordinates: 2, participantsWithout: 1, selected: 3 })
  })

  it('frames the same domain and grid for every selection and time range', () => {
    const e = engineOf([[], [P0, P1]], { participantsSelections: [{ id: 5, name: 'Experts', members: [1] }] })
    const all = ok(getFixationHeatmapData(e, settings()))
    const experts = ok(getFixationHeatmapData(e, settings({ participantSelectionId: 5 })))
    const late = ok(getFixationHeatmapData(e, settings({ timelineStart: 400 })))
    expect(experts.grid).toEqual(all.grid)
    expect(late.grid).toEqual(all.grid)
    expect(experts.extent).toEqual(all.extent)
  })

  it('takes one auto radius for the whole dataset, from its robust extent', () => {
    const e = engineOf([[[[0, 100, 0, 0], [100, 200, 1000, 500]]], [P0, P1]])
    const s0 = ok(getFixationHeatmapData(e, settings({ stimulusId: 0, radius: 0 })))
    const s1 = ok(getFixationHeatmapData(e, settings({ stimulusId: 1, radius: 0 })))
    expect(s0.radius).toBe(s1.radius)
    expect(s1.radius).toBe(autoRadius(cellsOf(e), 1, null))
  })

  it('takes the auto radius as 3 degrees where the study has visual angle, and reports R in degrees', () => {
    const typed = { screens: [{ id: 0, row: { stimulus: EVERY, recording: SHARED, widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 } }] }
    const e = engineOf([[], [P0, P1]], { media: MediaTable.empty().apply({ screens: typed.screens }) })
    const degree = 2 * 650 * Math.tan(Math.PI / 360) * (1920 / 531)
    const auto = ok(getFixationHeatmapData(e, settings({ radius: 0 })))
    expect(auto.radius).toBeCloseTo(AUTO_RADIUS_DEG * degree, 6)
    expect(auto.radiusDegrees?.[0]).toBeCloseTo(AUTO_RADIUS_DEG, 6)
    expect(auto.radiusDegrees?.[1]).toBeCloseTo(AUTO_RADIUS_DEG, 6)
    // A typed radius stays in pixels and is read back in degrees too.
    expect(ok(getFixationHeatmapData(e, settings({ radius: 82 }))).radiusDegrees?.[0]).toBeCloseTo(82 / degree, 6)
    // Without a distance, the share of the fixations' extent, and no degrees.
    expect(ok(getFixationHeatmapData(engineOf([[], [P0, P1]]), settings({ radius: 0 }))).radiusDegrees).toBeNull()
  })

  it('asks how a picture was shown only while AOI hits depend on it, and reports it in the methods', () => {
    const study = (screen: boolean, fit: 'fit' | 'corner' | null, width = 800) => {
      const media = mediaTable([{ stimulus: 1, width, height: width === 1920 ? 1080 : 600 }]).apply({
        screens: screen ? [{ id: 0, row: { stimulus: EVERY, recording: SHARED, widthPx: 1920, heightPx: 1080, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: Number.NaN } }] : [],
        mappings: fit ? [{ id: 0, row: { stimulus: 1, recording: SHARED, x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN, fit } }] : [],
      })
      return engineOf([[], [P0, P1]], { media })
    }
    expect(placementOpen(study(true, null), 1)).toBe('rule')
    expect(placementOpen(study(true, 'fit'), 1)).toBeNull()
    // A rule that needs the screen's size stays open until it is known; one that does not is settled.
    expect(placementOpen(study(false, 'fit'), 1)).toBe('screen')
    expect(placementOpen(study(false, 'corner'), 1)).toBeNull()
    expect(placementOpen(study(false, null), 1)).toBe('screen')
    expect(placementOpen(study(true, null, 1920), 1)).toBeNull()
    expect(positionsText(study(true, null), [1])).toContain('For 1 stimulus (S1), how the picture or video')
    expect(positionsText(study(true, 'fit'), [1])).not.toContain('For 1 stimulus')
    // Without the size the map says why the picture is gone, and never draws it by another rule.
    const drawn = (engine: DataEngine) => notDrawnText(engine, settings({ stimulusId: 1 }))
    expect(drawn(study(false, 'fit'))).toBe("The picture is not drawn: the screen's size is not known")
    expect(drawn(study(true, 'fit'))).toBeNull()
    expect(drawn(study(false, 'corner'))).toBeNull()
  })

  /** The study with some recordings' gaze mapped onto their pictures, as a glasses export maps it. */
  const mappedStudy = (stimuli: Fix[][][], mapped: readonly number[], media = MediaTable.empty()) => {
    const plain = engineOf(stimuli, { media })
    const study = plain.toDataType()
    if (!study) throw new Error('no study')
    const cells = cellsOf(plain)
    const held = new Set(mapped.flatMap(s => [0, 1].map(p => cells.recording(s, p))))
    const engine = new DataEngine()
    engine.loadDataset({ ...study, evidence: { ...study.evidence, recordings: study.evidence.recordings.map((rec, r) => (held.has(r) ? { ...rec, frame: 'picture' as const } : rec)) } })
    return engine
  }

  it('leaves gaze mapped onto pictures out of the radius on screens', () => {
    const snapshot: Fix[] = [[0, 100, 0, 0], [100, 300, 6000, 6000]]
    const of = (mapped: boolean) => {
      const cells = cellsOf(mappedStudy([[], [P0, P1], [snapshot, snapshot]], mapped ? [2] : []))
      return [autoRadius(cells, 1, null), autoRadius(cells, 2, null)]
    }
    const alone = autoRadius(cellsOf(engineOf([[], [P0, P1]])), 1, null)
    expect(of(false)[0]).toBeCloseTo(300, 0)
    expect(of(true)[0]).toBe(alone)
    expect(of(true)[1]).toBeCloseTo(300, 0)
  })

  it('takes 3 degrees on each stimulus: at the median of mixed screens, and on another screen by its own degrees', () => {
    const row = { widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 }
    const screens = [
      { id: 0, row: { stimulus: EVERY, recording: SHARED, ...row } },
      { id: 1, row: { stimulus: EVERY, recording: 0, ...row, widthPx: 3840, heightPx: 2160, widthMm: 597, heightMm: 336 } },
    ]
    const e = engineOf([[], [P0, P1]], { media: MediaTable.empty().apply({ screens }) })
    const mixed = ok(getFixationHeatmapData(e, settings({ radius: 0 })))
    expect(mixed.radius).toBeCloseTo(171, 0)
    expect(mixed.radiusDegrees?.map(d => d.toFixed(1))).toEqual(['2.3', '4.2'])
    expect(heatmapLegendTitle(settings(), mixed)).toContain('(2.3 to 4.2°)')

    const tablet = { ...row, stimulus: 1, recording: SHARED, widthPx: 2048, heightPx: 1536, widthMm: 197, heightMm: 148, distanceMm: 400 }
    const two = engineOf([[P0, P1], [P0, P1]], { media: MediaTable.empty().apply({ screens: [screens[0], { id: 1, row: tablet }] }) })
    const [desk, hand] = [0, 1].map(stimulusId => ok(getFixationHeatmapData(two, settings({ stimulusId, radius: 0 }))))
    expect([desk, hand].map(d => d.radiusDegrees?.map(v => v.toFixed(1)))).toEqual([['3.0', '3.0'], ['3.0', '3.0']])
    expect(hand.radius / desk.radius).toBeCloseTo((400 * 2048 / 197) / (650 * 1920 / 531), 3)
  })

  it('gives mapped gaze no degrees from a screen, and its own from the real picture', () => {
    const base = { stimulus: EVERY, recording: SHARED, widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 }
    const picture = mediaTable([{ stimulus: 1, width: 2000, height: 1000 }])
    const none = ok(getFixationHeatmapData(mappedStudy([[], [P0, P1]], [1], picture.apply({ screens: [{ id: 0, row: base }] })), settings({ radius: 0 })))
    expect(none.radiusDegrees).toBeNull()
    expect(heatmapLegendTitle(settings(), none)).not.toContain('°')
    const real = { ...base, stimulus: 1, widthPx: Number.NaN, heightPx: Number.NaN, widthMm: 1000, heightMm: Number.NaN, distanceMm: 800 }
    const own = ok(getFixationHeatmapData(mappedStudy([[], [P0, P1]], [1], picture.apply({ screens: [{ id: 0, row: base }, { id: 1, row: real }] })), settings({ radius: 0 })))
    expect(own.radius).toBeCloseTo(AUTO_RADIUS_DEG * 2 * 800 * Math.tan(Math.PI / 360) * 2, 6)
    expect(own.radiusDegrees?.[0]).toBeCloseTo(AUTO_RADIUS_DEG, 6)
  })

  it('knows when a picture is as large as every screen, so no rule moves it', () => {
    const typed = { screens: [{ id: 0, row: { stimulus: EVERY, recording: SHARED, widthPx: 1920, heightPx: 1080, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: Number.NaN } }] }
    const cells = cellsOf(engineOf([[], [P0, P1]], { media: MediaTable.empty().apply({ screens: typed.screens }) }))
    expect(cells.fillsScreens(1, 1920, 1080)).toBe(true)
    expect(cells.fillsScreens(1, 1600, 900)).toBe(false)
    expect(cellsOf(engineOf([[], [P0, P1]])).fillsScreens(1, 1920, 1080)).toBe(false)
  })

  it('clamps a far outlier out of the view without media, and says so', () => {
    const next = rng(5)
    const field: Fix[] = Array.from({ length: 300 }, (_, k) => [k * 10, k * 10 + 8, next() * 400, next() * 300])
    const data = ok(getFixationHeatmapData(engineOf([[], [[...field, [4000, 4100, 90000, 90000]]]]), settings()))
    expect(data.extent.x + data.extent.width).toBeLessThan(1000)
    expect(data.summary.outside).toBe(1)
    // Below the robust extent's sample size an outlier IS the extent: nothing is hidden.
    const few = ok(getFixationHeatmapData(engineOf([[], [[...P0, [1500, 1600, 90000, 90000]]]]), settings()))
    expect(few.summary.outside).toBe(0)
  })

  it('counts as outside view only what lies beyond the drawn kernel margin', () => {
    const next = rng(9)
    const field: Fix[] = Array.from({ length: 300 }, (_, k) => [k * 10, k * 10 + 8, next() * 400, next() * 300])
    const probe = (x: number) => {
      const data = ok(getFixationHeatmapData(engineOf([[], [[...field, [4000, 4100, x, 150]]]]), settings()))
      return { outside: data.summary.outside, edge: data.extent.x + data.extent.width }
    }
    const { edge } = probe(10_000)
    expect(probe(10_000).outside).toBe(1)
    expect(probe(edge + 10).outside).toBe(0)
    expect(probe(edge + 40).outside).toBe(1)
  })

  it('flags a grid the cell budget made too coarse for the radius', () => {
    const big = { x: 0, y: 0, width: 40_000, height: 30_000 }
    expect(isCoarseGrid(gridFor(big, 20), 20)).toBe(true)
    expect(isCoarseGrid(gridFor(big, 2000), 2000)).toBe(false)
    expect(isCoarseGrid(gridFor({ x: 0, y: 0, width: 1920, height: 1080 }, 20), 20)).toBe(false)
  })

  it('with media: clips to the media rect, takes the peak inside it, counts the rest as outside', () => {
    const e = engineOf([[], [P0, [...P1.slice(0, 2), [1000, 1900, 2000, 2000]]]])
    e.applyMedia(mediaPatch([{ stimulus: 1, width: 400, height: 300 }]))
    const data = ok(getFixationHeatmapData(e, settings()))
    expect(data.clip).toEqual({ x: 0, y: 0, width: 400, height: 300 })
    expect(data.summary.outside).toBe(1)
    e.applyMedia({ mappings: [{ id: 0, row: { stimulus: 1, recording: SHARED, x: 5000, y: 5000, width: 400, height: 300, fit: 'custom' } }] })
    expect(getFixationHeatmapData(e, settings())).toEqual({ kind: 'unavailable', reason: 'none-on-media' })
  })

  it('reuses the map across view-only edits and recomputes when its inputs change', () => {
    const e = engine()
    const first = ok(getFixationHeatmapData(e, settings()))
    expect(ok(getFixationHeatmapData(e, settings({ view: 'opacity', opacity: 40, scaleMax: 3, colorScale: migrateColorList(['#000000', '#ffffff']) })))).toBe(first)
    expect(ok(getFixationHeatmapData(e, settings({ normalization: 'mean' })))).not.toBe(first)
    const participants = e.metadata?.participants
    if (!participants) throw new Error('no participants')
    e.applyLibrary('participants', renamePatch(participants, 0, 'Renamed'))
    const renamed = ok(getFixationHeatmapData(e, settings()))
    expect(renamed).not.toBe(first)
    expect(renamed.participants[0].name).toBe('Renamed')
  })

  it('names why it cannot draw', () => {
    const e = engine()
    // Every recording ended before the range: nobody has one, and the reason is said.
    expect(getFixationHeatmapData(e, settings({ timelineStart: 5000 }))).toEqual({ kind: 'unavailable', reason: 'no-window', leftOut: { count: 2, reason: ENDED_BEFORE } })
    expect(getFixationHeatmapData(engineOf([[[[0, 100, 5, 5]]], [[], []]]), settings())).toEqual({ kind: 'unavailable', reason: 'no-fixations' })
    expect(getFixationHeatmapData(engineOf([[], [[[0, 100, NaN, NaN]]]]), settings())).toEqual({ kind: 'unavailable', reason: 'no-coordinates' })
    expect(getFixationHeatmapData(makeTestEngine([[], [[[0, 100, 0]]]]), settings())).toEqual({ kind: 'unavailable', reason: 'no-spatial-data' })
  })
})

describe('background', () => {
  const image: TestMedium = { stimulus: 1, width: 400, height: 300 }
  const props = (media: TestMedium | null, background: FixationHeatmapPlotSettings['background']) => {
    const e = engineOf([[], [P0, P1]])
    if (media) e.applyMedia(mediaPatch([media]))
    return deriveFixationHeatmapView(e, settings({ background })).input
  }

  it('passes the medium, and none for None', () => {
    expect(props(image, 'dimmed').medium).toMatchObject({ kind: 'image', width: 400, height: 300 })
    expect(props(image, 'none').medium).toBeNull()
    // A video reaches the kit for its playback frames; the note says the parked map sits on white.
    const video: TestMedium = { ...image, kind: 'video' }
    const played = props(video, 'grayscale')
    expect(played.medium?.kind).toBe('video')
    expect(played.notes).toContain('Video frame drawn only under a map of its moment')
    expect(props(video, 'none').notes).not.toContain('Video frame drawn only under a map of its moment')
  })

  it('falls back to plain drawing without an image', () => {
    expect(props(null, 'grayscale').medium).toBeNull()
  })

  it('keeps heat clipped to the media rect even when the image is not drawn', () => {
    const data = props(image, 'none').data as FixationHeatmapData
    expect(data.clip).toEqual({ x: 0, y: 0, width: 400, height: 300 })
  })
})

describe('labels', () => {
  it('titles the colour: quantity, R, N, time range', () => {
    // P1's recording ended before 1000 ms: left out of the N, not counted as no fixation.
    const data = ok(getFixationHeatmapData(engineOf([[], [P0, P1]]), settings({ timelineStart: 1000 })))
    expect(heatmapLegendTitle(settings({ timelineStart: 1000 }), data)).toBe(
      'Fixation duration share / % (R = 30; N\u00a0=\u00a01\u00a0of\u00a02; t ≥ 1000 ms)'
    )
    const all = ok(getFixationHeatmapData(engineOf([[], [P0, P1]]), settings({ normalization: 'mean' })))
    expect(heatmapLegendTitle(settings({ normalization: 'mean', scaleMax: 5 }), all)).toBe(
      'Fixation duration / ms (R = 30; N\u00a0=\u00a02)'
    )
    const auto = ok(getFixationHeatmapData(engineOf([[], [P0, P1]]), settings({ radius: 0 })))
    expect(heatmapLegendTitle(settings({ radius: 0 }), auto)).toMatch(/ \(R = [\d.]+; N\u00a0=\u00a02\)$/)
  })

  it('notes only what the map leaves out', () => {
    const data = ok(getFixationHeatmapData(engineOf([[], [P0, P1]]), settings()))
    expect(heatmapNotes(data, false)).toEqual(['1 fixation without coordinates'])
    expect(heatmapNotes(data, true)).toEqual(['Video frame drawn only under a map of its moment', '1 fixation without coordinates'])
  })

  it('rounds the auto top up at the third significant digit', () => {
    expect(niceCeil(1380.457)).toBe(1390)
    expect(niceCeil(4.1234)).toBe(4.13)
    expect(niceCeil(0)).toBe(0)
  })
})

describe('onCommand', () => {
  const item = (scaleMax: number) =>
    ({ id: 7, settings: settings({ scaleMax }) }) as unknown as Parameters<NonNullable<typeof fixationHeatmapDefinition.onCommand>>[1]
  const run = (patch: Record<string, unknown>, scaleMax: number) => {
    const dispatch = vi.fn()
    fixationHeatmapDefinition.onCommand!(
      { type: 'updateSettings', updates: [{ itemId: 7, settings: patch }], source: 'test' } as never,
      item(scaleMax),
      {} as DataEngine,
      dispatch,
      null
    )
    return dispatch
  }

  it('resets Scale max to Auto when its unit changes', () => {
    expect(run({ accumulate: 'count' }, 500)).toHaveBeenCalledWith(
      expect.objectContaining({ updates: [{ itemId: 7, settings: { scaleMax: 0 } }] })
    )
    expect(run({ normalization: 'mean' }, 500)).toHaveBeenCalledTimes(1)
  })

  it('leaves an explicit or already-auto Scale max alone', () => {
    expect(run({ accumulate: 'count', scaleMax: 3 }, 500)).not.toHaveBeenCalled()
    expect(run({ accumulate: 'count' }, 0)).not.toHaveBeenCalled()
    expect(run({ opacity: 50 }, 500)).not.toHaveBeenCalled()
  })
})

describe('color sync', () => {
  const meta = (over: Partial<FixationHeatmapPlotSettings>) =>
    deriveFixationHeatmapView(engineOf([[], [P0, P1]]), settings({ stimulusId: 1, ...over })).meta as
      | { ownScaleTop: number; syncGroupKey: string }
      | undefined

  it('offers an auto scale for sync, keyed on what the colors measure', () => {
    const auto = meta({})!
    expect(auto.ownScaleTop).toBeGreaterThan(0)
    expect(meta({ accumulate: 'count' })!.syncGroupKey).not.toBe(auto.syncGroupKey)
    expect(meta({ radius: 99 })!.syncGroupKey).not.toBe(auto.syncGroupKey)
    expect(meta({ opacity: 20 })!.syncGroupKey).toBe(auto.syncGroupKey)
  })

  it('tops the opacity map at half the peak and keeps it out of heatmap sync', () => {
    const heat = meta({})!
    const mask = meta({ view: 'opacity' })!
    expect(mask.ownScaleTop).toBeCloseTo(niceCeil(heat.ownScaleTop / 2), 1)
    expect(mask.syncGroupKey).not.toBe(heat.syncGroupKey)
    expect(meta({ view: 'opacity', maskOpacity: 50 })!.syncGroupKey).toBe(mask.syncGroupKey)
  })

  it('leaves a set Scale max out of sync', () => {
    expect(meta({ scaleMax: 5 })).toBeUndefined()
  })
})

describe('playback frames', () => {
  const engine = () => engineOf([[], [P0, P1]])
  const parked = (over: Partial<FixationHeatmapPlotSettings> = {}) => ok(getFixationHeatmapData(engine(), settings(over)))
  // Frames sum fixations in settle order, the parked map in its own: equal to
  // float32 rounding, a few parts in 10^7 of the value.
  const close = (got: Float32Array, want: Float32Array) => {
    expect(got.length).toBe(want.length)
    for (let k = 0; k < want.length; k++) expect(Math.abs(got[k] - want[k])).toBeLessThanOrEqual(1e-5 * Math.max(1, Math.abs(want[k])))
  }

  it('carries each mapped fixation\'s times and the last end', () => {
    const data = parked()
    expect(Array.from(data.starts)).toEqual([0, 300, 500, 0, 200])
    expect(Array.from(data.ends)).toEqual([300, 500, 1500, 200, 900])
    expect(data.lastEnd).toBe(1500)
    // The raw end of an overlapping fixation, not the clipped one.
    expect(parked({ timelineEnd: 400 }).lastEnd).toBe(900)
  })

  it('the whole-range frame is the parked map, in every mode', () => {
    for (const accumulate of ['duration', 'count'] as const) {
      for (const normalization of ['share', 'mean'] as const) {
        const data = parked({ accumulate, normalization })
        const frame = heatmapFrame(data, 0, data.lastEnd, accumulate, normalization)
        close(frame.values, data.values)
        expect(frame.max).toBeCloseTo(data.max, 4)
        expect(frame.xs.length).toBe(data.xs.length)
      }
    }
  })

  it('a window keeps only its fixations, clipped, and never exceeds the parked map', () => {
    const data = parked()
    const frame = heatmapFrame(data, 0, 400, 'duration', 'share')
    expect(Array.from(frame.raw)).toEqual([300, 100, 200, 200])
    expect(Array.from(frame.starts)).toEqual([0, 300, 0, 200])
    expect(Array.from(frame.participantIndex)).toEqual([0, 0, 1, 1])
    expect(frame.summary.fixations).toBe(4)
    for (let k = 0; k < data.values.length; k++) expect(frame.values[k]).toBeLessThanOrEqual(data.values[k] + 1e-5)
    expect(frame.max).toBeLessThan(data.max)
    // Shared with the parent: the grid, the basis and the participants.
    expect(frame.grid).toBe(data.grid)
    expect(frame.participants).toBe(data.participants)
  })

  it('count frames take a fixation once its midpoint is inside the window', () => {
    const data = parked({ accumulate: 'count' })
    expect(heatmapFrame(data, 0, 400, 'count', 'share').xs.length).toBe(2)
    expect(heatmapFrame(data, 0, 401, 'count', 'share').xs.length).toBe(3)
  })

  it('a mean frame equals the map of the same time range', () => {
    const data = parked({ normalization: 'mean' })
    const cut = parked({ normalization: 'mean', timelineEnd: 400 })
    close(heatmapFrame(data, 0, 400, 'duration', 'mean').values, cut.values)
  })

  it('a share frame divides by the whole-range total, not the window\'s', () => {
    const one = engineOf([[], [P0]])
    const data = ok(getFixationHeatmapData(one, settings()))
    const cut = ok(getFixationHeatmapData(one, settings({ timelineEnd: 400 })))
    const frame = heatmapFrame(data, 0, 400, 'duration', 'share')
    // P0 spent 400 of its 1500 ms inside the window.
    close(frame.values, cut.values.map(v => (v * 400) / 1500) as Float32Array)
  })

  it('an empty or reversed window maps nothing', () => {
    const data = parked()
    expect(heatmapFrame(data, 0, 0, 'duration', 'share').max).toBe(0)
    expect(heatmapFrame(data, 500, 400, 'duration', 'share').xs.length).toBe(0)
  })

  it('reuses its scratch without carrying a frame into the next', () => {
    const data = parked()
    const scratch = createFrameScratch()
    const full = heatmapFrame(data, 0, data.lastEnd, 'duration', 'share', scratch)
    const early = heatmapFrame(data, 0, 400, 'duration', 'share', scratch)
    const again = heatmapFrame(data, 0, data.lastEnd, 'duration', 'share', scratch)
    close(again.values, data.values)
    close(heatmapFrame(data, 0, 400, 'duration', 'share', scratch).values, early.values)
    // Consecutive frames live in different buffers, so the one on screen is never overwritten.
    expect(early.values).not.toBe(full.values)
    expect(again.values).not.toBe(early.values)
  })

  /** Many participants with many short fixations, clustered: enough to snapshot and prune. */
  function crowd(seed: number, accumulate: 'duration' | 'count' = 'duration') {
    const next = rng(seed)
    const people: Fix[][] = Array.from({ length: 12 }, () => {
      const out: Fix[] = []
      for (let t = 0; t < 6000; ) {
        const d = 80 + next() * 400
        const c = next() < 0.6 ? [100, 100] : [300, 200]
        out.push([t, t + d, c[0] + (next() - 0.5) * 160, c[1] + (next() - 0.5) * 120])
        t += d + next() * 60
      }
      return out
    })
    return ok(getFixationHeatmapData(engineOf([[], people]), settings({ accumulate, radius: 25 })))
  }

  /** How many entries differ (bit for bit). */
  function differing(a: ArrayLike<number>, b: ArrayLike<number>): number {
    expect(a.length).toBe(b.length)
    let n = 0
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) n++
    return n
  }

  /** The field the engine colours for a frame: its values, with reach folded in past the edge. */
  const painted = (d: FixationHeatmapData): Float32Array => foldedField(d.values, d.reach, d.grid.cols, d.grid.rows)

  /** A frame from scratch: no earlier frames, no snapshots, nothing carried. */
  const fresh = (data: FixationHeatmapData, start: number, end: number, accumulate: 'duration' | 'count') =>
    heatmapFrame(data, start, end, accumulate, 'share', createFrameScratch())

  it('a frame depends only on its window, never on how the playhead got there', () => {
    for (const accumulate of ['duration', 'count'] as const) {
      const data = crowd(5, accumulate)
      const scratch = createFrameScratch()
      // Play, seek back, scrub, jump ahead, then a trailing window.
      const windows: [number, number][] = [
        ...[300, 900, 1700, 2600, 4100].map(t => [0, t] as [number, number]),
        [0, 1200], [0, 5900], [0, 650], [0, 650], [0, 3333],
        [2000, 2500], [2100, 2600], [2200, 2700],
      ]
      for (const [start, end] of windows) {
        const frame = heatmapFrame(data, start, end, accumulate, 'share', scratch)
        const want = fresh(data, start, end, accumulate)
        expect(differing(frame.values, want.values)).toBe(0)
        // Reach is only stamped where painting reads it, which depends on the
        // batches it came in: compare what it paints.
        expect(differing(painted(frame), painted(want))).toBe(0)
        expect(frame.summary.fixations).toBe(want.summary.fixations)
        expect(frame.xs.length).toBe(frame.summary.fixations)
        // The seeks back within the accumulate run restored snapshots.
        if (start === 0 && end === 3333) expect(scratch.snapshots.length).toBeGreaterThan(0)
      }
    }
  })

  it('a frame equals stamping every fixation of its window directly', () => {
    const data = crowd(9)
    const { grid, radius } = data
    for (const [start, end] of [[0, 2750], [1000, 1800]] as [number, number][]) {
      const frame = fresh(data, start, end, 'duration')
      const n = frame.xs.length
      const ws = new Float32Array(n)
      for (let k = 0; k < n; k++) {
        const p = data.participants[frame.participantIndex[k]]
        ws[k] = (100 * frame.raw[k]) / p.total / data.participants.length
      }
      const values = new Float32Array(grid.cols * grid.rows)
      stampFixations(frame.xs, frame.ys, ws, n, grid, radius, values)
      close(frame.values, values)
    }
  })

  it('reach stamped only where it is read folds exactly like the full reach', () => {
    const data = crowd(13)
    const { grid, radius } = data
    // The full reach, cell by cell: 1 − (d / R)² to the nearest fixation.
    const full = new Float32Array(grid.cols * grid.rows).fill(OUTSIDE_REACH)
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const cx = grid.x0 + (i + 0.5) * grid.cell
        const cy = grid.y0 + (j + 0.5) * grid.cell
        let best = OUTSIDE_REACH
        for (let k = 0; k < data.xs.length; k++) best = Math.max(best, 1 - ((cx - data.xs[k]) ** 2 + (cy - data.ys[k]) ** 2) / radius ** 2)
        full[j * grid.cols + i] = best
      }
    }
    expect(differing(foldedField(data.values, data.reach, grid.cols, grid.rows), foldedField(data.values, full, grid.cols, grid.rows))).toBe(0)
  })
})
