/**
 * Comparison columns: the plots that compare stimuli (Metric Matrix, Stimulus
 * Comparison) compute one scope per column, a (stimulus, time range) pair.
 * Stimulus columns take the plot's own time range; event columns are the
 * lasting events of one stimulus, each worth what a single plot shows
 * "during" it.
 */
import { describe, expect, it } from 'vitest'
import { dotNames, dotValues } from './helpers/results'
import { makeTestEngine } from './helpers/testEngine'
import type { MetricInstance } from '../src/lib/metrics'
import { query } from '../src/lib/metrics'
import { plotRegistry } from '../src/lib/plots/registry'
import { getMetricMatrixData } from '../src/lib/plots/metric-matrix/core/transformer'
import { deriveMetricMatrixView } from '../src/lib/plots/metric-matrix/core/view'
import { getMetricMatrixLegendTitle, metricMatrixSubtitle } from '../src/lib/plots/metric-matrix/const'
import type { MetricMatrixPlotSettings } from '../src/lib/plots/metric-matrix/types'
import { columnOccurrenceOf, comparisonColumns } from '../src/lib/plots/shared/columns'
import { duringRange, resolveRanges, spansAt, wholeRecording } from '../src/lib/data/engine/timeRange'
import { fixationsInSpans } from '../src/lib/metrics/core/fixations'
import { highlightRef } from '../src/lib/data/highlightRef'

const STIM = 1
const count: MetricInstance = { id: 'count', baseId: 'fixationCount', params: {}, label: 'count', projection: { kind: 'pick-any-fixation' } }
const similarity: MetricInstance = {
  id: 'lev',
  baseId: 'scanpathLevenshteinSimilarity',
  params: {},
  label: 'lev',
  projection: { kind: 'identity-participant-pair-matrix' },
}

/** Six 100 ms fixations from 0 for P0, three for P1, alternating AOI 1 and 2. */
const fixationsOf = (n: number) => Array.from({ length: n }, (_, i) => [i * 100, i * 100 + 100, 0, 1 + (i % 2)])

/**
 * Block holds the others: [0, 600) for P0, [0, 300) for P1. Task occurs
 * twice for P0, [100, 200) and [400, 500), once for P1, [0, 100). Probe
 * only for P0, [200, 300). Click is an instant, at 250 for both. Selection 1
 * holds Task, Probe and Click.
 */
const engine = () =>
  makeTestEngine([[], [fixationsOf(6), fixationsOf(3)]], {
    eventData: [[], [['Block', 'Block', '#111111'], ['Task', 'Task', '#222222'], ['Probe', 'Probe', '#333333'], ['Click', 'Click', '#444444']]],
    events: [[], [[[0, 600], [0, 300]], [[100, 100, 400, 100], [0, 100]], [[200, 100], []], [[250, 0], [250, 0]]]],
    eventsSelections: [{ id: 1, name: 'Tasks', members: ['Task', 'Probe', 'Click'] }],
    metricInstances: [count, similarity],
  })

const matrixSettings = (over: Partial<MetricMatrixPlotSettings> = {}): MetricMatrixPlotSettings => ({
  ...plotRegistry.metricMatrix.getDefaultSettings(),
  metricInstanceIds: ['count'],
  ...over,
})
const EVENTS = { columns: 'events' as const, columnStimulusId: STIM }

/** What a single plot computes during `name`: its range, its windows, the query per participant. */
function duringValues(name: string, occurrence = 0): number[] {
  const e = engine()
  const range = duringRange(name, occurrence)
  const windows = resolveRanges(e, STIM, [0, 1], range)
  return [0, 1].map(pid => {
    const at = windows.participantIds.indexOf(pid)
    if (at < 0) return Number.NaN
    const res = query(count, { engine: e, stimulusId: STIM, participantId: pid, spans: spansAt(windows, at) })
    return res.shape === 'scalar' ? res.value : Number.NaN
  })
}

/** Column `c` of a matrix, row by row. */
const column = (data: ReturnType<typeof getMetricMatrixData>, c: number) =>
  data.rows.map((_, r) => data.values[r * data.cols.length + c])

describe('stimulus columns', () => {
  it('are the stimuli of the selection over the whole recording, unset or asked for', () => {
    const e = engine()
    const unset = getMetricMatrixData(e, matrixSettings())
    const asked = getMetricMatrixData(e, matrixSettings({ columns: 'stimuli' }))
    expect(asked).toEqual(unset)
    expect(unset.cols.map(c => c.label)).toEqual(['S0', 'S1'])
    // A stimulus cell is the whole-trial query, as before columns existed.
    const whole = [0, 1].map(pid => {
      const res = query(count, { engine: e, stimulusId: STIM, participantId: pid, spans: wholeRecording() })
      return res.shape === 'scalar' ? res.value : Number.NaN
    })
    expect(column(unset, 1)).toEqual(whole)
    expect(Array.from(unset.fixations)).toEqual([-1, 6, -1, 3])
    expect(comparisonColumns(e, matrixSettings()).map(c => c.highlight)).toEqual([highlightRef('stimulus', 0), highlightRef('stimulus', 1)])
  })

  it("take the plot's time range, each stimulus over it", () => {
    const e = engine()
    const settings = matrixSettings({ timelineStartEvent: 'Task', timelineStartOccurrence: 0, timelineEndEvent: 'Task', timelineEndPoint: 'end' })
    expect(comparisonColumns(e, settings).map(c => c.range.startEvent)).toEqual(['Task', 'Task'])
    const data = getMetricMatrixData(e, settings)
    expect(column(data, 1)).toEqual(duringValues('Task'))
    // Nothing about the range in the header; S0 has no recording, so no N either.
    expect(metricMatrixSubtitle({ item: { settings }, engine: e })).toEqual([
      { label: 'Active participant selection', value: 'All participants' },
    ])
    expect(data.samples).toEqual([{ used: 0, leftOut: 0 }, { used: 2, leftOut: 0 }])
  })

  it('add no subtitle fact for a start before the recording, nor over the whole recording', () => {
    const before = matrixSettings({ timelineStartEvent: 'Task', timelineStartOccurrence: 1, timelineStart: -50 })
    for (const settings of [before, matrixSettings()])
      expect(metricMatrixSubtitle({ item: { settings }, engine: engine() })).toEqual([
        { label: 'Active participant selection', value: 'All participants' },
      ])
  })
})

describe('event columns', () => {
  it('are the lasting events in the event selection, each worth a single plot during it', () => {
    const data = getMetricMatrixData(engine(), matrixSettings({ ...EVENTS, eventSelectionId: 1 }))
    // Click is an instant: never a column.
    expect(data.cols.map(c => c.label)).toEqual(['Task', 'Probe'])
    expect(column(data, 0)).toEqual(duringValues('Task'))
    // Every Task: P0's two occurrences, two fixations; P1's one, one.
    expect(column(data, 0)).toEqual([2, 1])
    // The sample size is the range's own.
    expect(Array.from(data.fixations)).toEqual([2, 1, 1, 3])
  })

  it('with All, are every lasting event of the stimulus, in onset order', () => {
    const data = getMetricMatrixData(engine(), matrixSettings(EVENTS))
    expect(data.cols.map(c => c.label)).toEqual(['Block', 'Task', 'Probe'])
    expect(column(data, 0)).toEqual(duringValues('Block'))
  })

  it('take the occurrence asked for', () => {
    const data = getMetricMatrixData(engine(), matrixSettings({ ...EVENTS, columnOccurrence: 2 }))
    // P1 has no 2nd Task: no range, with its reason.
    expect(column(data, 1)).toEqual(duringValues('Task', 2))
    expect(column(data, 1)[0]).toBe(1)
    expect(data.state[4]).toBe('no-window')
    expect(data.why.get(4)).toBe('no 2nd Task')
  })

  it('leave a recording without the event without a range, and say why', () => {
    const e = engine()
    const data = getMetricMatrixData(e, matrixSettings({ ...EVENTS, eventSelectionId: 1 }))
    expect(data.state).toEqual([null, null, null, 'no-window'])
    expect(data.why.get(3)).toBe('no Probe')
    const tooltip = deriveMetricMatrixView(e, matrixSettings({ ...EVENTS, eventSelectionId: 1 })).input.getCellTooltip?.(1, 1)
    expect(tooltip).toEqual([
      { key: 'Participant', value: 'P1' },
      { key: 'Event', value: 'Probe' },
      { key: 'Status', value: 'No time range in this recording' },
      { key: 'Why', value: 'no Probe' },
      { key: 'Fixations', value: '3' },
    ])
    // An event column highlights nothing: these plots have no stimulus of their own to link an event on.
    expect(comparisonColumns(e, matrixSettings(EVENTS))[0].highlight).toBeUndefined()
  })

  it('say nothing in the subtitle; whom each leaves out is the legend N, per column at its bounds', () => {
    const e = engine()
    const settings = matrixSettings({ ...EVENTS, eventSelectionId: 1 })
    expect(metricMatrixSubtitle({ item: { settings }, engine: e })).toEqual([
      { label: 'Active participant selection', value: 'All participants' },
    ])
    // Task: both; Probe: P0 only, P1 left out.
    const data = getMetricMatrixData(e, settings)
    expect(data.samples).toEqual([{ used: 2, leftOut: 0 }, { used: 1, leftOut: 1 }])
    expect(getMetricMatrixLegendTitle(null, data.samples)).toBe('Metric value (N\u00a0=\u00a01\u00a0to\u00a02\u00a0of\u00a02)')
    expect(deriveMetricMatrixView(e, settings).input.legendTitle).toMatch(/; N\u00a0=\u00a01\u00a0to\u00a02\u00a0of\u00a02\)$/)
    // Nobody left out: no N.
    expect(getMetricMatrixLegendTitle(null, getMetricMatrixData(e, matrixSettings({ ...EVENTS })).samples.slice(0, 1))).toBe('Metric value')
  })

  it('cover the 1st occurrence where a metric compares one stretch of gaze', () => {
    const e = engine()
    expect(columnOccurrenceOf(e, matrixSettings({ ...EVENTS }))).toBe(0)
    expect(columnOccurrenceOf(e, matrixSettings({ ...EVENTS, metricInstanceIds: ['lev'] }))).toBe(1)
    expect(columnOccurrenceOf(e, matrixSettings({ ...EVENTS, metricInstanceIds: ['lev'], columnOccurrence: 2 }))).toBe(2)
  })

  it('fall back to the first stimulus when theirs is unknown', () => {
    const columns = comparisonColumns(engine(), matrixSettings({ columns: 'events', columnStimulusId: 99 }))
    expect(columns.every(c => c.stimulusId === 0)).toBe(true)
  })

  it('show what to do when the stimulus has no lasting event', () => {
    const view = deriveMetricMatrixView(engine(), matrixSettings({ columns: 'events', columnStimulusId: 0 }))
    expect(view.input.placeholder).toEqual({
      message: 'No lasting events on this stimulus.',
      steps: ['Pick another stimulus or event selection in Stimuli'],
    })
  })
})

describe('Stimulus Comparison over event columns', () => {
  const def = plotRegistry.stimulusComparison
  const settings = (over: Record<string, unknown> = {}) => ({ ...def.getDefaultSettings(), metricInstanceIds: ['count'], ...EVENTS, ...over })

  it('draws one distribution per event, a dot per participant with a range there', () => {
    const result = def.collect(engine(), settings({ eventSelectionId: 1 }))
    expect(result.data.map(d => d.label)).toEqual(['Task', 'Probe'])
    expect(result.data.map(dotValues)).toEqual([duringValues('Task'), [1]])
    expect(result.data.map(dotNames)).toEqual([['P0', 'P1'], ['P0']])
    expect(result.leftOut).toEqual({ count: 1, reason: 'no Probe' })
    expect(result.samples).toEqual([{ used: 2, leftOut: 0 }, { used: 1, leftOut: 1 }])
    // Drawn on the value axis, per row at its bounds.
    expect(def.view.deriveView(engine(), settings({ eventSelectionId: 1 }))?.input.axisLabel).toMatch(/N\u00a0=\u00a01\u00a0to\u00a02\u00a0of\u00a02\)$/)
  })

  it('names its slots as events', () => {
    const view = def.view.deriveView(engine(), settings({ orientation: 'vertical' }))
    expect(view?.input.itemTooltipKey).toBe('Event')
    const item = { id: 1, x: 0, y: 0, w: 12, h: 12, min: { w: 11, h: 10 }, redrawTimestamp: 0, type: 'stimulusComparison' as const, settings: settings() }
    const subtitle = def.getSubtitle?.({ item, engine: engine() })
    expect(subtitle?.map(p => p.label) ?? []).not.toContain('Columns')
  })

  it('keeps stimulus columns as they were', () => {
    const result = def.collect(engine(), { ...def.getDefaultSettings(), metricInstanceIds: ['count'] })
    expect(result.data.map(d => d.label)).toEqual(['S1'])
    expect(result.data.map(d => d.id)).toEqual([highlightRef('stimulus', 1)])
    expect(result.data.map(dotValues)).toEqual([[6, 3]])
  })
})

describe('fixationsInSpans', () => {
  it('counts each fixation in a window once, by the scan membership rule', () => {
    const e = engine()
    expect(fixationsInSpans(e, STIM, 0, wholeRecording())).toBe(6)
    expect(fixationsInSpans(e, STIM, 0, Float64Array.of(100, 200, 400, 500))).toBe(2)
    // A fixation over two spans counts once; touching a span's end does not count.
    expect(fixationsInSpans(e, STIM, 0, Float64Array.of(150, 160, 170, 180))).toBe(1)
    expect(fixationsInSpans(e, STIM, 0, Float64Array.of(200, 200.5))).toBe(1)
  })
})
