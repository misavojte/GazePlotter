import { migrateColorList } from '$lib/color/scale'
import { stimulusParticipantsSubtitle } from '../src/lib/plots/shared/subtitles'
/**
 * Plots over a time range anchored on an event: every participant is cut to
 * their own window (the event's first onset in their trial, plus the offset),
 * the timeline plots (Scarf, AOI Timeline, Metric Timeline) line their rows up
 * on the event, and a participant without the event is left out and said.
 */
import { describe, expect, it } from 'vitest'
import { addOccurrences, makeTestEngine } from './helpers/testEngine'
import type { MetricInstance } from '../src/lib/metrics'
import { getParticipantsIds } from '../src/lib/data/engine'
import { lockedRows } from '../src/lib/plots/shared/timeRange'
import { getScarfData, absoluteTimeScope, isAutoRange } from '../src/lib/plots/scarf/core/view'
import { getScarfXAxisLabel } from '../src/lib/plots/scarf/const'
import { getAoiStreamPlotData } from '../src/lib/plots/aoi-stream/core/transformer'
import { aoiStreamInput } from '../src/lib/plots/aoi-stream/core/view'
import { getEvolvingMetricsData } from '../src/lib/plots/evolving-metrics/core/transformer'
import { evolvingMetricsInput } from '../src/lib/plots/evolving-metrics/core/view'
import { getFixationHeatmapData } from '../src/lib/plots/fixation-heatmap/core/transformer'
import { fixationHeatmapInput } from '../src/lib/plots/fixation-heatmap/core/view'
import { scanpathInput } from '../src/lib/plots/scanpath/core/view'
import { recurrenceInput } from '../src/lib/plots/recurrence/core/view'
import { recurrenceSceneKit } from '../src/lib/plots/recurrence/core/sceneKit'
import { isRefusal } from '../src/lib/render/chrome/placeholder'
import { createTypesetter, openFont } from '../src/lib/render/text/font'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ScarfGazeSource, ScarfPlotSettings } from '../src/lib/plots/scarf/types'
import type { AoiStreamPlotSettings } from '../src/lib/plots/aoi-stream/types'
import type { EvolvingMetricsSettings } from '../src/lib/plots/evolving-metrics/types'
import type { FixationHeatmapPlotSettings } from '../src/lib/plots/fixation-heatmap/types'
import type { ScanpathPlotSettings } from '../src/lib/plots/scanpath/types'
import type { RecurrencePlotSettings } from '../src/lib/plots/recurrence/types'

const STIM = 1
const GO = { timelineStartEvent: 'Go', timelineStart: 0, timelineEnd: 0 }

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

/**
 * [start, end, category, AOI]. "Go" fires at 100 ms for P0 and at 300 ms for
 * P1; P2 never sees it. After Go both look at AOI 2 first, then back at AOI 1.
 */
const engine = () =>
  makeTestEngine(
    [
      [],
      [
        [
          [0, 100, 0, 1],
          [100, 300, 0, 2],
          [300, 500, 0, 1],
        ],
        [
          [0, 300, 0, 1],
          [300, 400, 0, 2],
          [400, 600, 0, 1],
        ],
        [[0, 500, 0, 1]],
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
          ],
          [
            [40, 40],
            [50, 50],
            [60, 60],
          ],
          [[70, 70]],
        ],
      ],
      eventData: [[], [['Go', 'Go', '#111111']]],
      events: [[], [[[100, 0], [300, 0], []]]],
      metricInstances: [vectorInstance, scalarInstance],
    }
  )

/** Each row's first piece: its clip start (0) or end (1) in raw ms. */
const clipOf = (gs: ScarfGazeSource, at: 0 | 1): number[] =>
  Array.from({ length: gs.projOffsets.length - 1 }, (_, p) => gs.projPieces[gs.projOffsets[p] * 3 + at])

const scarfSettings = (over: Partial<ScarfPlotSettings> = {}): ScarfPlotSettings => ({
  stimulusId: STIM,
  timeline: 'absolute',
  ...GO,
  ...over,
})

describe('Scarf over an event range', () => {
  it('draws each row from its own onset, so the rows line up on the event', () => {
    const data = getScarfData(engine(), scarfSettings())!
    expect(data.participants.map(p => p.id)).toEqual([0, 1])
    expect(data.leftOut).toEqual({ count: 1, reason: 'no Go' })
    // x is the time from each row's own Go: 0 at 100 ms for P0, at 300 ms for P1.
    expect(clipOf(data.gazeSource!, 0)).toEqual([100, 300])
    // To the furthest row end from its onset: P0 500 − 100, P1 600 − 300.
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([0, 400])
    // Who it left out is drawn on the figure, as its N; the header says nothing of it.
    expect(getScarfXAxisLabel(scarfSettings(), { used: data.participants.length, leftOut: data.leftOut?.count ?? 0 })).toBe('Time from Go / ms (N\u00a0=\u00a02\u00a0of\u00a03)')
    expect(getScarfXAxisLabel(scarfSettings(), { used: 3, leftOut: 0 })).toBe('Time from Go / ms')
    expect(stimulusParticipantsSubtitle({ item: { settings: scarfSettings() }, engine: engine() })?.map(p => p.label)).not.toContain('Left out by the time range')
    // Time from each own onset is shared by no recording ms: no cursor, no sync.
    expect(absoluteTimeScope(scarfSettings())).toBeNull()
    expect(isAutoRange(scarfSettings())).toBe(false)
  })

  it('reaches before the event by a negative offset, and cuts each row at its own end', () => {
    const data = getScarfData(engine(), scarfSettings({ timelineStart: -50, timelineEndEvent: 'Go', timelineEnd: 150 }))!
    expect(clipOf(data.gazeSource!, 0)).toEqual([50, 250])
    expect(clipOf(data.gazeSource!, 1)).toEqual([250, 450])
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([-50, 150])
  })

  it('draws the event strips on the axis scale, as the gaze bars, though the rows end at different times', () => {
    // Go lasts 100 ms for both. P0's row spans 400 ms past Go, P1's only 300:
    // the strip is 100 / 400 of the axis on both rows, never 100 / 300 on P1's.
    const e = engine()
    addOccurrences(e, STIM, 0, [[100, 100], [300, 100], []])
    const data = getScarfData(e, scarfSettings())!
    const strips = data.visualEventBuckets.find(b => b.length > 0)!
    // [xNorm, row, wNorm, lane, isPoint] per strip.
    expect(Array.from(strips)).toEqual([0, 0, 0.25, 0, 0, 0, 1, 0.25, 0, 0])
    expect(Array.from(data.gazeSource!.projScale)).toEqual([1 / 400, 1 / 400].map(Math.fround))
  })

  it('stretches each own window on the relative timeline, and ignores events when ordinal', () => {
    const relative = getScarfData(engine(), scarfSettings({ timeline: 'relative' }))!
    expect(clipOf(relative.gazeSource!, 0)).toEqual([100, 300])
    expect(clipOf(relative.gazeSource!, 1)).toEqual([500, 600])
    const ordinal = getScarfData(engine(), scarfSettings({ timeline: 'ordinal' }))!
    expect(ordinal.participants).toHaveLength(3)
    expect(ordinal.leftOut).toBeUndefined()
  })

  it('says why when nobody has the event', () => {
    const data = getScarfData(engine(), scarfSettings({ timelineStartEvent: 'Nope' }))!
    expect(data.participants).toHaveLength(0)
    expect(data.leftOut).toEqual({ count: 3, reason: 'no Nope' })
  })
})

const streamSettings = (over: Partial<AoiStreamPlotSettings> = {}) =>
  ({
    stimulusId: STIM,
    metricInstanceIds: [vectorInstance.id],
    ...GO,
    ...over,
  }) as AoiStreamPlotSettings

describe('AOI Timeline over an event range', () => {
  it('aligns window k of every participant on their own onset', () => {
    const data = aoiStreamInput(engine(), streamSettings()).data
    expect(data.participants).toBe(2)
    expect(data.leftOut).toEqual({ count: 1, reason: 'no Go' })
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([0, 400])
    // Mean dwell per 100 ms window from Go: both on AOI 2 first, then AOI 1.
    // P1's recording is 300 ms past Go, so the last window is P0's alone.
    expect(Array.from(data.series[0].values)).toEqual([0, 50, 100, 100])
    expect(Array.from(data.series[1].values)).toEqual([100, 50, 0, 0])
    expect(data.timeAxisTitle).toBe('Time from Go / ms (100 ms bins; N\u00a0=\u00a02\u00a0of\u00a03)')
  })

  it('keeps the grid when an offset reaches before time 0, skipping the windows it would need there', () => {
    // From Go −200: P0's grid starts at −100 (its first window is k = 1), P1's at 100.
    const e = engine()
    const settings = streamSettings({ timelineStart: -200 })
    const data = getAoiStreamPlotData(e, {
      ...settings,
      locked: lockedRows(e, STIM, getParticipantsIds(e, settings, STIM), settings),
    })
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([-200, 400])
    // k = 0 is P1's alone; k = 2 is [Go, Go + 100) for both: AOI 2 alone.
    expect(data.series[0].values[0]).toBe(100)
    expect(data.series[1].values[2]).toBe(100)
    expect(data.series[0].values[2]).toBe(0)
  })

  it('without an event, computes the recording-time windows as before', () => {
    const data = aoiStreamInput(engine(), streamSettings({ timelineStartEvent: undefined })).data
    expect(data.participants).toBe(3)
    expect(data.leftOut).toBeUndefined()
    expect(data.timeAxisTitle).toBe('Elapsed time / ms (100 ms bins)')
    // [0, 100): everyone on AOI 1.
    expect(data.series[0].values[0]).toBe(100)
  })
})

describe('Metric Timeline over an event range', () => {
  it('places each participant at the time from their own onset', () => {
    const settings = {
      stimulusId: STIM,
      metricInstanceIds: [scalarInstance.id],
      ...GO,
    } as EvolvingMetricsSettings
    const data = evolvingMetricsInput(engine(), settings).data
    expect(data.participants.map(p => p.id)).toEqual([0, 1])
    expect(data.leftOut).toEqual({ count: 1, reason: 'no Go' })
    expect([data.timeline.minValue, data.timeline.maxValue]).toEqual([0, 400])
    for (const p of data.participants) {
      expect(p.windows[0].windowStartMs).toBe(0)
      expect(p.windows[0].value).toBe(100)
    }
    expect(data.participants[0].windows.map(w => w.windowStartMs)).toEqual([0, 100, 200, 300])
    expect(data.participants[1].windows.map(w => w.windowStartMs)).toEqual([0, 100, 200])
    expect(data.xAxisLabel).toBe('Time from Go / ms (100 ms bins; N\u00a0=\u00a02\u00a0of\u00a03)')
  })

  it('keeps the grid when an offset reaches before time 0', () => {
    // From Go −150: P0's grid starts at −50 ms (its first window is k = 1, at
    // −50 from Go), P1's at 150 ms. Both grids sit on −150 + k × 100 from Go;
    // the window floored at 0 put P0's on −100 + k × 100.
    const settings = { stimulusId: STIM, metricInstanceIds: [scalarInstance.id], ...GO, timelineStart: -150 } as EvolvingMetricsSettings
    const data = evolvingMetricsInput(engine(), settings).data
    expect(data.participants[0].windows.map(w => w.windowStartMs)).toEqual([-50, 50, 150, 250])
    expect(data.participants[1].windows.map(w => w.windowStartMs)).toEqual([-150, -50, 50, 150])
  })

  it('says why when nobody has the event', () => {
    const e = engine()
    const settings = { stimulusId: STIM, metricInstanceIds: [scalarInstance.id], timelineStartEvent: 'Nope' } as EvolvingMetricsSettings
    const data = getEvolvingMetricsData(e, {
      ...settings,
      locked: lockedRows(e, STIM, [0, 1, 2], settings),
    })
    expect(data.participants).toHaveLength(0)
    expect(data.leftOut).toEqual({ count: 3, reason: 'no Nope' })
  })
})

const heatmapSettings = (over: Partial<FixationHeatmapPlotSettings> = {}): FixationHeatmapPlotSettings => ({
  stimulusId: STIM,
  accumulate: 'duration',
  normalization: 'mean',
  radius: 30,
  view: 'heatmap',
  colorScale: migrateColorList(['#ffeda0', '#fd8d3c', '#bd0026']),
  scaleMax: 0,
  opacity: 70,
  maskColor: '#000000',
  maskOpacity: 90,
  showFixations: false,
  background: 'none',
  playbackSpeed: 1,
  ...GO,
  timelineEndEvent: 'Go',
  timelineEnd: 150,
  ...over,
})

describe('Fixation Heatmap over an event range', () => {
  it('pools each participant only within their own window', () => {
    const result = getFixationHeatmapData(engine(), heatmapSettings())
    if (result.kind !== 'ok') throw new Error(result.reason)
    const d = result.data
    // P0 [100, 250]: its second fixation (clipped to 150 ms); P1 [300, 450]: 100 + 50 ms.
    expect(Array.from(d.xs)).toEqual([20, 50, 60])
    expect(Array.from(d.raw)).toEqual([150, 100, 50])
    expect(d.participants.map(p => p.id)).toEqual([0, 1])
    expect(d.leftOut).toEqual({ count: 1, reason: 'no Go' })
    const input = fixationHeatmapInput(engine(), heatmapSettings())
    expect(input.legendTitle).toContain('Fixation duration / ms (R = 30; N\u00a0=\u00a02\u00a0of\u00a03; t ∈ [Go, Go + 150 ms])')
    // Their time ranges start at different moments: no playback (no bar), and the notes say why.
    expect(input.playbackOff).toBe('No playback: the time ranges start at different moments')
    expect(input.notes[0]).toBe(input.playbackOff)
  })

  it('plays over the window when every window starts at the same moment', () => {
    const e = engine()
    // Only P0: one window, so they all start together (as when the events come from a video).
    e.metadata!.participantsSelections = [{ id: 7, name: 'P0 only', members: [0] }] as never
    const input = fixationHeatmapInput(e, heatmapSettings({ participantSelectionId: 7 }))
    expect(input.playbackOff).toBeNull()
    expect(input.span).toEqual({ start: 100, end: 250 })
    expect(input.notes).not.toContain('No playback: the time ranges start at different moments')
  })

  it('says why when nobody has the event, and plays as before without one', () => {
    const none = fixationHeatmapInput(engine(), heatmapSettings({ timelineStartEvent: 'Nope', timelineEndEvent: undefined }))
    expect(none.unavailableMessage).toEqual({
      message: 'No participant has a time range here: no Nope',
      steps: ['Pick another event or clear it in Time range'],
    })
    const plain = fixationHeatmapInput(
      engine(),
      heatmapSettings({ timelineStartEvent: undefined, timelineEndEvent: undefined, timelineStart: 50, timelineEnd: 200 })
    )
    expect(plain.playbackOff).toBeNull()
    expect(plain.span).toEqual({ start: 50, end: 200 })
    expect(plain.data!.participants).toHaveLength(3)
  })
})

describe('Scanpath and Recurrence over an event range', () => {
  const scanpath = (participantId: number) =>
    scanpathInput(engine(), {
      stimulusId: STIM,
      participantId,
      playbackSpeed: 1,
      ...GO,
      timelineEndEvent: 'Go',
      timelineEnd: 150,
    } as ScanpathPlotSettings)

  it('cuts the scanpath to the participant’s own window, which playback spans', () => {
    const input = scanpath(1)
    expect(input.data!.fixations.map(f => f.rank)).toEqual([2, 3])
    expect(input.span).toEqual({ start: 300, end: 450 })
    expect(input.playbackOff).toBeNull()
    expect(scanpath(2).unavailableMessage).toEqual({
      message: 'No participant has a time range here: no Go',
      steps: ['Pick another event or clear it in Time range'],
    })
  })

  it('keeps the recurrence fixations from the participant’s own onset', () => {
    const settings = (participantId: number) =>
      ({
        stimulusId: STIM,
        participantId,
        recurrenceMethod: 'aoi',
        noAoi: 'keep',
        radius: 50,
        gridSize: 3,
        showDuration: false,
        minLineLength: 2,
        highlight: 'none',
        masking: 'none',
        ...GO,
      }) as RecurrencePlotSettings
    expect(recurrenceInput(engine(), settings(0)).data!.fixationCount).toBe(2)
    expect(recurrenceInput(engine(), settings(1)).data!.fixationCount).toBe(2)
    const left = recurrenceInput(engine(), settings(2))
    expect(left.data).toBeNull()
    const bytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
    const text = createTypesetter(openFont(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)))
    const decision = recurrenceSceneKit.decide(left, { width: 300, height: 300, text })
    expect(isRefusal(decision) && decision.refusal).toEqual(left.noRange)
  })
})
