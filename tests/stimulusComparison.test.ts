/**
 * Stimulus Comparison: one distribution per stimulus of a metric that is one
 * number per participant and stimulus. Loaded through the registry, as in
 * production, so the definition initializes inside the registry's import cycle.
 */
import { describe, it, expect } from 'vitest'
import { dotNames, dotValues } from './helpers/results'
import { plotRegistry } from '../src/lib/plots/registry'
import { makeTestEngine } from './helpers/testEngine'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/placeholderContent'

const def = plotRegistry.stimulusComparison
const any = { kind: 'pick-any-fixation' as const }
const INSTANCES = [
  { id: 'count', baseId: 'fixationCount', params: {}, label: '', projection: any },
  { id: 'perAoi', baseId: 'fixationCount', params: {}, label: '', projection: { kind: 'identity-aoi-vector' as const } },
]

// S0: P0 two fixations, P1 one. S1: P0 three, P1 was not shown it. S2: nobody.
const SEGMENTS: number[][][][] = [
  [[[0, 100, 0], [100, 200, 0]], [[0, 100, 0]]],
  [[[0, 50, 0], [50, 100, 0], [100, 150, 0]], []],
  [[], []],
]
const engine = () =>
  makeTestEngine(SEGMENTS, { participants: [['P0', 'P0'], ['P1', 'P1']], metricInstances: INSTANCES })
const settings = (over: Record<string, unknown> = {}) => ({ ...def.getDefaultSettings(), metricInstanceIds: ['count'], ...over })

describe('stimulus comparison', () => {
  it('is registered beside its siblings, with stimuli and their time range where they have one stimulus', () => {
    expect(def.name).toBe('Stimulus Comparison')
    expect(def.group).toBe('metric')
    expect(def.consumesMetrics).toMatchObject({ outputShape: 'scalar', crossParticipant: 'distribution' })
    expect(def.paneSections.map(s => (typeof s === 'string' ? s : s.key))).toEqual([
      'stimuli',
      'timelineRange',
      'participants',
      'metric',
      'stimulusComparison:visualization',
    ])
    const defaults = def.getDefaultSettings()
    expect(defaults).toMatchObject({ orderBy: 'stimulus', statisticalOverlay: 'meanCi95', columns: 'stimuli', timelineStart: 0 })
    expect(defaults).not.toHaveProperty('stimulusId')
  })

  it('draws one distribution per stimulus, a dot per participant recorded on it', () => {
    const result = def.collect(engine(), settings())
    // S2, where nobody has a value, has no row: a bar at 0 would read as a measured zero.
    expect(result.data.map(d => d.label)).toEqual(['S0', 'S1'])
    expect(result.data.map(dotValues)).toEqual([[2, 1], [3]])
    expect(result.data.map(dotNames)).toEqual([['P0', 'P1'], ['P0']])
    // The bar is the mean across participants; one not shown a stimulus is not a zero there.
    expect(result.data.map(d => d.value)).toEqual([1.5, 3])
    expect(result.data.map(d => d.stats?.count)).toEqual([2, 1])
    expect(result.dataMax).toBe(3)
  })

  it('orders by value, and takes only a metric that is one number per participant', () => {
    const byValue = def.collect(engine(), settings({ orderBy: 'value', orderDirection: 'desc' }))
    expect(byValue.data.map(d => d.label)).toEqual(['S1', 'S0'])
    // Nobody of the selection on any stimulus: the placeholder, not an empty frame.
    const nobody = makeTestEngine([[[], []]], { participants: [['P0', 'P0'], ['P1', 'P1']], metricInstances: INSTANCES })
    expect(def.collect(nobody, settings()).noParticipants).toBe(true)
    expect(def.collect(engine(), settings({ metricInstanceIds: ['perAoi'] })).refusal).toBe(METRIC_MISSING_MESSAGE)
    expect(def.collect(engine(), settings({ metricInstanceIds: [] })).refusal).toBe(METRIC_MISSING_MESSAGE)
  })
})
