/**
 * Plots over every occurrence of an interval: a window of several spans. The
 * timeline plots lay each row's spans end to end (covered time) with a join
 * where the time between them is left out; nothing that runs in time (a
 * saccade line, a recurrence) continues across a join; every plot with a time
 * range names it in its subtitle; and the time range sits directly under the
 * stimulus in every pane.
 */
import { describe, expect, it } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import type { MetricInstance } from '../src/lib/metrics'
import { definePlot, paneSectionKey, type PaneSectionEntry } from '../src/lib/plots/definePlot'
import { plotRegistry } from '../src/lib/plots/registry'
import { getScarfData } from '../src/lib/plots/scarf/core/view'
import { getScarfXAxisLabel } from '../src/lib/plots/scarf/const'
import { aoiStreamInput } from '../src/lib/plots/aoi-stream/core/view'
import { evolvingMetricsInput } from '../src/lib/plots/evolving-metrics/core/view'
import { getScanpathData } from '../src/lib/plots/scanpath/core/transformer'
import { recurrenceInput } from '../src/lib/plots/recurrence/core/view'
import { sharedSpans } from '../src/lib/plots/fixation-heatmap/core/view'
import { stimulusParticipantsGazeSubtitle, stimulusParticipantsSubtitle, stimulusParticipantSubtitle } from '../src/lib/plots/shared/subtitles'
import {
  axisRangeQualifierOf,
  coveredJoins,
  occurrenceOptions,
  offersEvery,
  rangeSummary,
  timeAxisQuantity,
  timeRangeOf,
} from '../src/lib/plots/shared/timeRange'
import { resolveRanges } from '../src/lib/data/engine/timeRange'
import type { ScarfPlotSettings } from '../src/lib/plots/scarf/types'
import type { AoiStreamPlotSettings } from '../src/lib/plots/aoi-stream/types'
import type { EvolvingMetricsSettings } from '../src/lib/plots/evolving-metrics/types'
import type { ScanpathPlotSettings } from '../src/lib/plots/scanpath/types'
import type { RecurrencePlotSettings } from '../src/lib/plots/recurrence/types'

const STIM = 1
/** "During Task", every occurrence. */
const EVERY = {
  timelineStartEvent: 'Task',
  timelineStartOccurrence: 0,
  timelineStart: 0,
  timelineEndEvent: 'Task',
  timelineEndPoint: 'end' as const,
  timelineEnd: 0,
}

const vectorInstance: MetricInstance = {
  id: 'dwell-100',
  baseId: 'absoluteTime',
  params: {},
  label: 'dwell',
  projection: { kind: 'windowed', window: { windowSize: 100, stepSize: 100 }, inner: { kind: 'identity-aoi-vector' } },
}
const scalarInstance: MetricInstance = {
  id: 'max-dwell-100',
  baseId: 'absoluteTime',
  params: {},
  label: 'max dwell',
  projection: { kind: 'windowed', window: { windowSize: 100, stepSize: 100 }, inner: { kind: 'aggregate-aoi', reducer: 'max' } },
}
const similarityInstance: MetricInstance = {
  id: 'lev',
  baseId: 'scanpathLevenshteinSimilarity',
  params: {},
  label: 'lev',
  projection: { kind: 'identity-participant-pair-matrix' },
}

/**
 * [start, end, category, AOI]. Task (an interval) runs [100, 200) and [400,
 * 500) for P0, and [0, 100) then [100, 200) for P1: two occurrences that
 * touch, so two spans. Go is a point event at 50 ms for both.
 */
const engine = () =>
  makeTestEngine(
    [
      [],
      [
        [
          [0, 100, 0, 1],
          [100, 150, 0, 2],
          [150, 250, 0, 1],
          [250, 400, 0, 2],
          [400, 500, 0, 1],
          [500, 600, 0, 2],
        ],
        [
          [0, 100, 0, 1],
          [100, 200, 0, 2],
          [200, 300, 0, 1],
        ],
      ],
    ],
    {
      spatial: [
        [],
        [
          [
            [10, 10],
            [20, 20],
            [30, 30],
            [40, 40],
            [50, 50],
            [60, 60],
          ],
          [
            [70, 70],
            [80, 80],
            [90, 90],
          ],
        ],
      ],
      eventData: [[], [['Task', 'Task', '#111111'], ['Go', 'Go', '#222222']]],
      events: [[], [[[100, 100, 400, 100], [0, 100, 100, 100]], [[50, 0], [50, 0]]]],
      metricInstances: [vectorInstance, scalarInstance, similarityInstance],
    }
  )

const scarfOf = (settings: ScarfPlotSettings) => {
  const data = getScarfData(engine(), settings)
  if (!data) throw new Error('metadata not ready')
  return data
}

/** Row p's pieces as [clipMin, clipMax, x0] triples. */
const piecesOf = (data: ReturnType<typeof scarfOf>, p: number) => {
  const { projOffsets, projPieces } = data.gazeSource
  return Array.from(projPieces.subarray(projOffsets[p] * 3, projOffsets[p + 1] * 3))
}

describe('Scarf over every occurrence', () => {
  const settings = (over: Partial<ScarfPlotSettings> = {}) => ({ stimulusId: STIM, timeline: 'absolute', ...EVERY, ...over }) as ScarfPlotSettings

  it('lays each row out on covered time, a piece per span', () => {
    const data = scarfOf(settings())
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([0, 200])
    // P0: [100, 200) at 0, [400, 500) at 100 of 200 covered ms.
    expect(piecesOf(data, 0)).toEqual([100, 200, 0, 400, 500, 0.5])
    // P1's touching occurrences stay two pieces, so a join shows between them.
    expect(piecesOf(data, 1)).toEqual([0, 100, 0, 100, 200, 0.5])
    expect(getScarfXAxisLabel(settings(), { used: data.participants.length, leftOut: data.leftOut?.count ?? 0 })).toBe(
      'Time within Task / ms (time between occurrences left out)'
    )
  })

  it('stretches the covered time of each row on the relative timeline', () => {
    const data = scarfOf(settings({ timeline: 'relative' }))
    expect(piecesOf(data, 0)).toEqual([100, 200, 0, 400, 500, 0.5])
    expect(Array.from(data.gazeSource.projScale)).toEqual([1 / 200, 1 / 200].map(Math.fround))
  })

  it('keeps one piece per row over one occurrence', () => {
    const data = scarfOf(settings({ timelineStartOccurrence: 2 }))
    expect(piecesOf(data, 0)).toEqual([400, 500, 0])
    expect(data.timeline.minValue).toBe(0)
  })
})

describe('AOI Timeline and Metric Timeline over every occurrence', () => {
  it('bins the covered time and marks where the windows join', () => {
    const data = aoiStreamInput(engine(), { stimulusId: STIM, metricInstanceIds: [vectorInstance.id], ...EVERY } as AoiStreamPlotSettings).data
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([0, 200])
    // Covered [0, 100): P0's 1st Task (AOI 2 50 ms, AOI 1 50 ms), P1's (AOI 1); then each 2nd.
    expect(Array.from(data.series[0].values)).toEqual([75, 50])
    expect(Array.from(data.series[1].values)).toEqual([25, 50])
    expect(Array.from(data.joins ?? [])).toEqual([100])
    expect(data.timeAxisTitle).toBe('Time within Task / ms (100 ms bins; time between occurrences left out)')
  })

  it('places each participant’s windows on covered time', () => {
    const data = evolvingMetricsInput(engine(), { stimulusId: STIM, metricInstanceIds: [scalarInstance.id], ...EVERY } as EvolvingMetricsSettings).data
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([0, 200])
    for (const p of data.participants) expect(p.windows.map(w => w.windowStartMs)).toEqual([0, 100])
    expect(Array.from(data.joins ?? [])).toEqual([100])
  })
})

describe('Scanpath and Recurrence over every occurrence', () => {
  it('marks each fixation with its span, so no saccade joins two occurrences', () => {
    const result = getScanpathData(engine(), { stimulusId: STIM, participantId: 0, ...EVERY } as ScanpathPlotSettings)
    if (result.kind !== 'ok') throw new Error(result.reason)
    expect(result.data.fixations.map(f => [f.rank, f.span])).toEqual([
      [2, 0],
      [3, 0],
      [5, 1],
    ])
  })

  it('keeps only within-span blocks of the recurrence matrix', () => {
    const settings = {
      stimulusId: STIM,
      participantId: 0,
      recurrenceMethod: 'aoi',
      noAoi: 'keep',
      radius: 50,
      gridSize: 3,
      showDuration: false,
      minLineLength: 2,
      highlight: 'none',
      masking: 'none',
      ...EVERY,
    } as RecurrencePlotSettings
    const data = recurrenceInput(engine(), settings).data
    if (!data) throw new Error('no recurrence data')
    // Onsets 100 (AOI 2), 150 (AOI 1) in the 1st Task, 400 (AOI 1) in the 2nd.
    expect(data.fixationCount).toBe(3)
    expect(Array.from(data.joins)).toEqual([2])
    // Fixations 1 and 2 share AOI 1 but lie in two spans: no recurrence.
    expect(data.matrix[1 * 3 + 2]).toBe(0)
    expect(data.matrix[2 * 3 + 1]).toBe(0)
    expect(data.matrix[2 * 3 + 2]).toBe(1)
  })
})

describe('Fixation Heatmap playback over spans', () => {
  it('plays when every participant’s spans agree, else not', () => {
    const e = engine()
    const differ = resolveRanges(e, STIM, [0, 1], timeRangeOf(EVERY))
    expect(sharedSpans(differ, 600)).toBeNull()
    const same = resolveRanges(e, STIM, [0, 0], timeRangeOf(EVERY))
    expect(sharedSpans(same, 600)).toMatchObject({ start: 100, end: 500 })
    // The last end may differ (an end event per participant): the latest counts.
    const open = resolveRanges(e, STIM, [0, 1], { start: 0, end: 0, startEvent: 'Go' })
    expect(sharedSpans(open, 600)).toMatchObject({ start: 50, end: 600 })
  })
})

describe('Time range wording', () => {
  it('never puts anything about the range in a plot header', () => {
    const e = engine()
    const labels = (parts: { label: string }[] | undefined) => parts?.map(p => p.label) ?? []
    const item = (over: object) => ({ item: { settings: { stimulusId: STIM, participantId: 0, ...over } }, engine: e })
    for (const parts of [
      stimulusParticipantsGazeSubtitle(item(EVERY)),
      stimulusParticipantsSubtitle(item({ ...EVERY, timelineStartOccurrence: 2 })),
      stimulusParticipantSubtitle(item({ ...EVERY, timelineStartOccurrence: undefined })),
      stimulusParticipantsGazeSubtitle(item({})),
      stimulusParticipantsSubtitle(item({ timelineStartEvent: 'Go' })),
    ])
      expect(labels(parts).filter(l => !['Active stimulus', 'Active participant selection', 'Active participant'].includes(l))).toEqual([])
    // The pane's summary still names it.
    expect(rangeSummary(timeRangeOf({ ...EVERY, timelineStartOccurrence: 2 }), { start: true, end: true })).toBe('During 2nd Task')
    expect(rangeSummary(timeRangeOf({ ...EVERY, timelineStartOccurrence: -1 }), { start: true, end: true })).toBe('During last Task')
  })

  it('says covered time on the axis over every occurrence of a range that is not During', () => {
    const range = { timelineStartEvent: 'Go', timelineStartOccurrence: 0, timelineEnd: 0 }
    expect(timeAxisQuantity(range)).toBe('Time within the range / ms')
    expect(axisRangeQualifierOf(range)).toBe('t ≥ every Go; time between occurrences left out')
  })

  it('drops "every" from a range without a start event', () => {
    expect(timeRangeOf({ timelineStartOccurrence: 0, timelineStart: 100 }).startOccurrence).toBeUndefined()
  })

  it('offers Every first for a start, never for an end or a plot that compares one stretch of gaze', () => {
    const e = engine()
    const start = occurrenceOptions(e, [STIM], 'Task', false, 'start', { every: true })
    expect(start[0]).toEqual({ value: '0', label: 'Every', detail: 'Time between occurrences left out' })
    expect(occurrenceOptions(e, [STIM], 'Task', false, 'end', { every: true }).some(o => o.value === '0')).toBe(false)
    expect(offersEvery(e, [vectorInstance.id])).toBe(true)
    expect(offersEvery(e, [similarityInstance.id])).toBe(false)
  })

  it('finds the joins of every participant on the covered axis', () => {
    const windows = resolveRanges(engine(), STIM, [0, 1], timeRangeOf(EVERY))
    expect(Array.from(coveredJoins(windows))).toEqual([100])
  })
})

describe('Time range directly under the stimulus', () => {
  it('holds in every plot that has both', () => {
    const defs: { paneSections: PaneSectionEntry[] }[] = Object.values(plotRegistry)
    for (const def of defs) {
      const keys = def.paneSections.map(paneSectionKey)
      const range = keys.indexOf('timelineRange')
      if (range >= 0 && keys.includes('stimulus')) expect(keys[range - 1]).toBe('stimulus')
    }
  })

  it('is enforced when a plot is defined', () => {
    const base = plotRegistry.scanpath
    expect(() => definePlot({ ...base, paneSections: ['stimulus', 'participant', 'timelineRange'] })).toThrow(/directly after the stimulus/)
    expect(() => definePlot({ ...base, paneSections: ['stimulus', 'timelineRange', 'participant'] })).not.toThrow()
  })
})
