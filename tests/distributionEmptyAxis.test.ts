/**
 * An empty category axis (no event channels / AOIs on the stimulus) must reach
 * the figure as empty data so it paints the plot's empty card, never an empty
 * frame on an invented 0..100 axis.
 */
import { describe, it, expect } from 'vitest'
import { plotRegistry } from '../src/lib/plots/registry'
import { makeTestEngine } from './helpers/testEngine'
import { createDefaultMetricInstances } from '../src/lib/metrics/instances'
import '../src/lib/metrics/init'
import { ingest } from '../src/lib/data/ingest/ingest'


const engine = () =>
  // Events exist in the dataset (stimulus 1), just not on stimulus 0.
  makeTestEngine([[[[0, 100, 0]]], [[[0, 100, 0]]]], {
    aoiData: [[], []],
    aoiOrderVector: [[], []],
    participantsOrderVector: [0],
    stimuli: [['S', 'S'], ['T', 'T']],
    stimuliOrderVector: [0, 1],
    eventData: [[], [['blink', 'Blink']]],
    events: [[], [[[10, 20]]]],
    metricInstances: createDefaultMetricInstances(),
  })

const base = {
  stimulusId: 0, orientation: 'horizontal' as const, orderDirection: 'asc' as const,
  scaleRange: [0, 0] as [number, number], statisticalOverlay: 'none' as const,
}

describe('distribution plots: empty category axis', () => {
  it('event comparison on a stimulus without events yields empty data and the event card', () => {
    const def = plotRegistry.eventComparison
    const settings = { ...def.getDefaultSettings(), ...base, orderBy: 'channel' as const }
    const result = def.collect(engine(), settings)
    expect(result.refusal).toBeFalsy()
    expect(result.noParticipants).toBeFalsy()
    expect(result.data).toEqual([])
    const view = def.view.deriveView(engine(), settings)!
    expect(view.input.data).toEqual([])
    expect(view.input.emptyPlaceholder).toMatchObject({ message: 'No events to show on this stimulus.' })
  })

  it('AOI comparison with no AOIs and the No-AOI slot hidden yields empty data', () => {
    const def = plotRegistry.aoiComparison
    const settings = { ...def.getDefaultSettings(), ...base, orderBy: 'aoi' as const, hideNoAoi: true, metricInstanceIds: ['absoluteTime'] }
    const result = def.collect(engine(), settings)
    expect(result.refusal).toBeFalsy()
    expect(result.data).toEqual([])
  })

  it('a participant not recorded on the stimulus has no value, one who missed the AOI a true 0', () => {
    // Stimulus 1 is the one with AOIs.
    const e = makeTestEngine([[], [[[0, 100, 0, 1]], [[0, 100, 0]], []]], { metricInstances: createDefaultMetricInstances() })
    const def = plotRegistry.aoiComparison
    const result = def.collect(e, { ...def.getDefaultSettings(), ...base, stimulusId: 1, orderBy: 'aoi', metricInstanceIds: ['absoluteTime'] })
    expect(result.data[0].label).toBe('AOI 1')
    expect([...(result.data[0].individualValues ?? [])].sort((a, b) => a - b)).toEqual([0, 100])
  })

  it('event comparison keeps participants with events and no gaze', async () => {
    // An event file alone, as a person loads it: each participant's recording lasts to its last event.
    const file = new File(['stimulus,participant,eventName,start,duration\nS,P0,Blink,10,20\nS,P2,Blink,5,5\nS,P2,Blink,40,5\n'], 'events.csv')
    const { engine: e } = await ingest([file])
    const stimulusId = e.metadata?.stimuli.itemNamed('S') ?? -1
    const def = plotRegistry.eventComparison
    const result = def.collect(e, { ...def.getDefaultSettings(), ...base, stimulusId, orderBy: 'channel', metricInstanceIds: ['eventCount'] })
    expect([...(result.data[0].individualValues ?? [])].sort((a, b) => a - b)).toEqual([1, 2])
  })
})
