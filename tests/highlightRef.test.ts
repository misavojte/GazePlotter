import { describe, expect, it } from 'vitest'
import {
  highlightRef,
  idOf,
  isKind,
  isStimulusScoped,
  type HighlightKind,
  type HighlightRef,
} from '$lib/data/highlightRef'
import { linkedHighlightUpdates, type HighlightTarget } from '$lib/plots/shared/highlightLink'
import { calculateHighlightMask } from '$lib/plots/scarf/core/transformer'
import { runMigrations } from '$lib/data/ingest/workspace/migrations'
import { scarfPlotDefinition } from '$lib/plots/scarf/definition'
import { aoiStreamPlotDefinition } from '$lib/plots/aoi-stream/definition'
import { transitionMatrixDefinition } from '$lib/plots/transition-matrix/definition'
import { aoiComparisonDefinition } from '$lib/plots/aoi-comparison/definition'
import { eventComparisonDefinition } from '$lib/plots/event-comparison/definition'
import { eyeMovementComparisonDefinition } from '$lib/plots/eye-movement-comparison/definition'
import { stimulusComparisonDefinition } from '$lib/plots/stimulus-comparison/definition'
import { scanpathSimilarityDefinition } from '$lib/plots/scanpath-similarity/definition'

const aoi = (id: number) => highlightRef('aoi', id)
const category = (id: number) => highlightRef('category', id)
const event = (id: number) => highlightRef('event', id)

describe('highlight refs', () => {
  it('pack kind and id into one small integer, sign kept', () => {
    const kinds: HighlightKind[] = ['aoi', 'category', 'event', 'stimulus', 'participant']
    for (const kind of kinds)
      for (const id of [0, 1, 12, -1, -2, 2 ** 27 - 1]) {
        const ref = highlightRef(kind, id)
        expect(Number.isInteger(ref)).toBe(true)
        expect(idOf(ref)).toBe(id)
        expect(kinds.filter(k => isKind(ref, k))).toEqual([kind])
      }
    expect(aoi(12)).toBe(96)
    expect(aoi(-1)).toBe(-8)
    expect(aoi(-2)).toBe(-16)
    expect(category(2)).toBe(17)
  })

  it('are per stimulus for the AOI layer and events only', () => {
    expect([aoi(3), aoi(-1), aoi(-2), event(1)].every(isStimulusScoped)).toBe(true)
    expect([category(1), highlightRef('stimulus', 1), highlightRef('participant', 1)].some(isStimulusScoped)).toBe(false)
  })

  it('are declared by every plot that highlights, by the kinds it shows', () => {
    expect(scarfPlotDefinition.highlights).toEqual(['aoi', 'category', 'event'])
    expect(aoiStreamPlotDefinition.highlights).toEqual(['aoi'])
    expect(transitionMatrixDefinition.highlights).toEqual(['aoi'])
    expect(aoiComparisonDefinition.highlights).toEqual(['aoi'])
    expect(eventComparisonDefinition.highlights).toEqual(['event'])
    expect(eyeMovementComparisonDefinition.highlights).toEqual(['category'])
    expect(stimulusComparisonDefinition.highlights).toEqual(['stimulus'])
    expect(scanpathSimilarityDefinition.highlights).toEqual(['participant'])
  })
})

const target = (
  id: number,
  kinds: readonly HighlightKind[],
  stimulusId: number | undefined,
  highlights: HighlightRef[] = []
): HighlightTarget => ({ id, kinds, settings: { stimulusId, highlights } })

const SCARF = ['aoi', 'category', 'event'] as const
const AOI_PLOT = ['aoi'] as const

describe('linked highlights', () => {
  it('set the clicked state in the other plots that show the kind, one update each', () => {
    const updates = linkedHighlightUpdates(target(1, SCARF, 2), aoi(12), [
      target(2, AOI_PLOT, 2),
      target(3, AOI_PLOT, 2, [aoi(12)]),
      target(4, AOI_PLOT, 5),
      target(5, ['event'], 2),
    ])
    // Plot 3 already has it, plot 4 is on another stimulus, plot 5 shows no AOIs.
    expect(updates).toEqual([
      { itemId: 1, settings: { highlights: [aoi(12)] } },
      { itemId: 2, settings: { highlights: [aoi(12)] } },
    ])
  })

  it('clear it everywhere when the clicked plot turns it off', () => {
    const updates = linkedHighlightUpdates(target(1, AOI_PLOT, 2, [aoi(12), aoi(3)]), aoi(12), [
      target(2, SCARF, 2, [aoi(12), category(1)]),
    ])
    expect(updates).toEqual([
      { itemId: 1, settings: { highlights: [aoi(3)] } },
      { itemId: 2, settings: { highlights: [category(1)] } },
    ])
  })

  it('carry No AOI and Outside the stimulus as AOI-layer entries, never as an AOI', () => {
    const updates = linkedHighlightUpdates(target(1, SCARF, 2), aoi(-2), [target(2, AOI_PLOT, 2, [aoi(-1)])])
    expect(updates[1]).toEqual({ itemId: 2, settings: { highlights: [aoi(-1), aoi(-2)] } })
  })

  it('carry study-wide kinds to plots on another stimulus or with none', () => {
    expect(linkedHighlightUpdates(target(1, SCARF, 2), category(3), [target(2, SCARF, 7)])[1]).toEqual({
      itemId: 2,
      settings: { highlights: [category(3)] },
    })
    const stimulus = highlightRef('stimulus', 4)
    expect(linkedHighlightUpdates(target(1, ['stimulus'], undefined), stimulus, [target(2, ['stimulus'], undefined)])[1]).toEqual({
      itemId: 2,
      settings: { highlights: [stimulus] },
    })
  })
})

describe('the Scarf highlight mask', () => {
  const item = (identifier: HighlightRef) => ({ identifier, name: '', color: '' })

  it('marks the highlighted styles by style index', () => {
    expect(calculateHighlightMask([category(0), aoi(1)], [item(aoi(1)), item(aoi(-1)), item(category(0))])).toEqual(
      new Uint8Array([1, 0, 1])
    )
  })

  it('dims nothing in a Scarf that does not draw the highlighted AOI', () => {
    expect(calculateHighlightMask([aoi(12)], [item(aoi(1))])).toBeNull()
    expect(calculateHighlightMask([], [item(aoi(1))])).toBeNull()
  })
})

describe('saved highlights', () => {
  const plot = (id: number, type: string, settings: Record<string, unknown>) => ({ id, type, x: 0, y: 0, w: 4, h: 4, settings })
  const migrated = (...gridItems: ReturnType<typeof plot>[]) => {
    const out = runMigrations({ version: 7, data: undefined, gridItems })
    return (id: number) => (out.gridItems as { id: number; settings: Record<string, unknown> }[]).find(i => i.id === id)?.settings
  }

  it('convert every string form by its plot type', () => {
    const settings = migrated(
      plot(1, 'scarf', { highlights: ['a12', 'aN', 'aO', 'ac3', 'e4'] }),
      plot(2, 'aoiStreamPlot', { highlights: ['12', '-1', '-2'] }),
      plot(3, 'transitionMatrix', { highlights: ['12', '-1', '-2'] }),
      plot(4, 'aoiComparison', { highlights: ['12', '-1', '-2'] }),
      plot(5, 'eventComparison', { highlights: ['4'] }),
      plot(6, 'eyeMovementComparison', { highlights: ['3'] }),
      plot(7, 'stimulusComparison', { highlights: ['5'] })
    )
    expect(settings(1)?.highlights).toEqual([aoi(12), aoi(-1), aoi(-2), category(3), event(4)])
    for (const id of [2, 3, 4]) expect(settings(id)?.highlights).toEqual([aoi(12), aoi(-1), aoi(-2)])
    expect(settings(5)?.highlights).toEqual([event(4)])
    expect(settings(6)?.highlights).toEqual([category(3)])
    expect(settings(7)?.highlights).toEqual([highlightRef('stimulus', 5)])
  })

  it('move Scanpath Similarity participants into highlights', () => {
    const settings = migrated(plot(1, 'scanpathSimilarity', { stimulusId: 0, highlightedParticipants: [10, 3] }))
    expect(settings(1)).toEqual({ stimulusId: 0, highlights: [highlightRef('participant', 10), highlightRef('participant', 3)] })
  })

  it('drop a string that fits no form, and keep refs as they are', () => {
    const settings = migrated(
      plot(1, 'scarf', { highlights: ['aX', 'z1', aoi(2)] }),
      plot(2, 'aoiStreamPlot', { highlights: [aoi(4)] }),
      plot(3, 'scanpathSimilarity', { highlights: [highlightRef('participant', 1)] })
    )
    expect(settings(1)?.highlights).toEqual([aoi(2)])
    expect(settings(2)?.highlights).toEqual([aoi(4)])
    expect(settings(3)?.highlights).toEqual([highlightRef('participant', 1)])
  })
})
