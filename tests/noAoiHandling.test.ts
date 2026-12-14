/**
 * The one "Fixations in no AOI" setting: which fixations a sequence keeps
 * (`inSequence`), which options a control offers and what it says under them
 * (`offeredOptions`, `shownValue`, `paramHelp`), the registration rules for
 * options and `keptEntries`, and the absent entries a Skip instance's matrix
 * has (NaN rows and columns, so a mean or a cosine reads AOI cells only).
 */
import { describe, it, expect } from 'vitest'
import { inSequence, noAoiParam, type NoAoiHandling } from '../src/lib/metrics/core/noAoi'
import { enumParam, offeredOptions, paramHelp, shownValue } from '../src/lib/metrics/core/params'
import { defineMetric } from '../src/lib/metrics/core/defineMetric'
import { query, queryGroup } from '../src/lib/metrics'
import { makeScope, makeSingleParticipantEngine, makeTestEngine, testInstance } from './helpers/testEngine'
import { sharedRanges } from '../src/lib/data/engine/timeRange'
import { maskOf } from '../src/lib/data/capabilities'

/** Study bits without and with a stimulus of known size; the other capabilities on. */
const MEDIA = maskOf(['eyeMovements', 'gazePositions', 'stimulusSize'])
const NO_MEDIA = maskOf(['eyeMovements', 'gazePositions'])

describe('inSequence', () => {
  // Two AOIs: slots 0 and 1, No AOI 2, Outside 3.
  const NO_AOI = 2
  const table: [NoAoiHandling, boolean, boolean, boolean][] = [
    // handling, AOI, No AOI, Outside
    ['keep', true, true, true],
    ['skip_outside', true, true, false],
    ['skip', true, false, false],
  ]
  it.each(table)('%s keeps an AOI %s, No AOI %s, Outside %s', (h, aoi, noAoi, outside) => {
    expect(inSequence(h, 0, NO_AOI)).toBe(aoi)
    expect(inSequence(h, 1, NO_AOI)).toBe(aoi)
    expect(inSequence(h, NO_AOI, NO_AOI)).toBe(noAoi)
    expect(inSequence(h, NO_AOI + 1, NO_AOI)).toBe(outside)
  })
})

describe('offeredOptions, shownValue and paramHelp', () => {
  const param = noAoiParam('skip')
  const values = (facts: number, held: readonly unknown[] = []) => offeredOptions(param, facts, held).map(o => o.value)

  it('offers Skip Outside the stimulus only where Outside can occur, or where it is saved', () => {
    expect(values(NO_MEDIA)).toEqual(['keep', 'skip'])
    expect(values(MEDIA)).toEqual(['keep', 'skip_outside', 'skip'])
    expect(values(NO_MEDIA, ['skip_outside'])).toEqual(['keep', 'skip_outside', 'skip'])
  })

  it('a default that is not offered shows as the option it works as', () => {
    const similarity = noAoiParam('skip_outside')
    expect(shownValue(similarity, 'skip_outside', offeredOptions(similarity, NO_MEDIA, []))).toBe('keep')
    expect(shownValue(similarity, 'skip_outside', offeredOptions(similarity, MEDIA, []))).toBe('skip_outside')
    expect(shownValue(similarity, 'skip', offeredOptions(similarity, NO_MEDIA, []))).toBe('skip')
  })

  it('without media: the description and the chosen option, with no entry names', () => {
    expect(paramHelp(param, 'skip', NO_MEDIA)).toBe(
      'Fixations that hit no AOI. They are taken out of the sequence: A, a fixation in no AOI, B reads as A, B.'
    )
    expect(paramHelp(param, 'keep', NO_MEDIA)).toBe('Fixations that hit no AOI. Each stays in the sequence as a step of its own.')
  })

  it('with media: the sentences on fixations on and off the picture or video, never naming No AOI', () => {
    expect(paramHelp(param, 'keep', MEDIA)).toBe(
      'Fixations that hit no AOI. Those off the picture or video are Outside the stimulus. ' +
        'Each stays in the sequence as a step of its own. Fixations on and off the picture or video are separate steps.'
    )
    expect(paramHelp(param, 'skip_outside', MEDIA)).toBe(
      'Fixations that hit no AOI. Those off the picture or video are Outside the stimulus. ' +
        'Outside the stimulus is taken out of the sequence; the rest stay as steps of their own.'
    )
  })

  it('a saved Skip Outside the stimulus without media says it works as Keep', () => {
    expect(paramHelp(param, 'skip_outside', NO_MEDIA)).toBe(
      'Fixations that hit no AOI. Outside the stimulus is taken out of the sequence; the rest stay as steps of their own. ' +
        'Here no stimulus has a picture or video of known size, so this works as Keep.'
    )
  })

  it('labels a value only where it differs from the family default', () => {
    expect(noAoiParam('keep').toLabel?.('keep')).toBeNull()
    expect(noAoiParam('keep').toLabel?.('skip')).toBe('Fixations in no AOI skipped')
    expect(noAoiParam('skip').toLabel?.('keep')).toBe('Fixations in no AOI kept')
    expect(noAoiParam('skip').toLabel?.('skip_outside')).toBe('Outside the stimulus skipped')
  })
})

describe('registration', () => {
  const base = {
    label: 'Test',
    unit: '',
    description: '',
    category: 'test',
    rawShape: 'aoi-pair-matrix' as const,
    windowUnit: 'ms' as const,
    measurementClass: 'intensive' as const,
    accumulation: 'stateful' as const,
    init: () => ({}),
    onFixation: () => {},
    finalize: () => [],
  }

  it('an option offered only with a fact names an offered option it works as', () => {
    const missing = enumParam('x', 'X', 'a', [
      { value: 'a', label: 'A', help: '' },
      { value: 'b', label: 'B', help: '', onlyWith: 'stimulusSize' },
    ])
    expect(() => defineMetric({ ...base, id: 'noAoiTest.missingWorksAs', params: [missing] })).toThrow(/worksAs/)
    const toGated = enumParam('x', 'X', 'a', [
      { value: 'a', label: 'A', help: '', onlyWith: 'stimulusSize', worksAs: 'b' },
      { value: 'b', label: 'B', help: '', onlyWith: 'stimulusSize', worksAs: 'a' },
    ])
    expect(() => defineMetric({ ...base, id: 'noAoiTest.gatedWorksAs', params: [toGated] })).toThrow(/worksAs/)
  })

  it('options belong to enum params only', () => {
    const flag = { id: 'f', label: 'F', type: 'boolean' as const, default: false, options: [{ value: 'a', label: 'A', help: '' }] }
    expect(() => defineMetric({ ...base, id: 'noAoiTest.boolOptions', params: [flag] })).toThrow(/not an enum/)
  })

  it('keptEntries needs a by-slot shape finalized by its own scan', () => {
    expect(() =>
      defineMetric({ ...base, id: 'noAoiTest.scalarKept', rawShape: 'scalar', keptEntries: (_p, layout) => layout.entries })
    ).toThrow(/keptEntries/)
  })
})

describe('a Skip instance has no No AOI entry', () => {
  // Two AOIs, no media: slots A 0, B 1, No AOI 2, Outside 3 (absent).
  const fix = (i: number, ...aois: number[]) => [i * 100, i * 100 + 100, 0, ...aois]
  const engine = makeSingleParticipantEngine([fix(0, 1), fix(1), fix(2, 2)])
  const run = (no_aoi: NoAoiHandling, projection: Parameters<typeof testInstance>[1]) =>
    query(testInstance('transitionCount', projection, { params: { no_aoi } }), makeScope(engine))

  it('its matrix holds NaN in the No AOI row and column, and its result carries no entry', () => {
    const r = run('skip', { kind: 'identity-aoi-pair-matrix' })
    if (r.shape !== 'aoi-pair-matrix') throw new Error(r.shape)
    expect(r.slots.entries).toEqual([])
    for (let i = 0; i < r.size; i++) {
      expect(r.matrix[2 * r.size + i]).toBeNaN()
      expect(r.matrix[i * r.size + 2]).toBeNaN()
    }
    expect(r.matrix[0 * r.size + 1]).toBe(1)
    const kept = run('keep', { kind: 'identity-aoi-pair-matrix' })
    if (kept.shape !== 'aoi-pair-matrix') throw new Error(kept.shape)
    expect(kept.slots.entries).toEqual([2])
  })

  it('its matrix mean averages the AOI cells only', () => {
    const mean = (no_aoi: NoAoiHandling) => {
      const r = run(no_aoi, { kind: 'matrix-aggregate', reducer: 'mean' })
      if (r.shape !== 'scalar') throw new Error(r.shape)
      return r.value
    }
    // Keep: A to No AOI and No AOI to B over the 3 x 3 cells that hold values.
    expect(mean('keep')).toBeCloseTo(2 / 9, 12)
    // Skip: A to B over the 2 x 2 AOI cells, not 1 / 9 over zeros.
    expect(mean('skip')).toBe(0.25)
  })

  it('transition similarity under Skip is a finite cosine over the cells both hold', () => {
    const two = makeTestEngine([[], [[fix(0, 1), fix(1), fix(2, 2)], [fix(0, 1), fix(1, 2), fix(2), fix(3, 1)]]])
    const similarity = (no_aoi: NoAoiHandling) => {
      const r = queryGroup(testInstance('transitionSimilarity', { kind: 'identity-participant-pair-matrix' }, { params: { mode: 'visit', no_aoi } }), {
        engine: two,
        stimulusId: 1,
        ranges: sharedRanges([0, 1]), range: {},
      })
      if (r.shape !== 'participant-pair-matrix') throw new Error(r.shape)
      return r.matrix[1]
    }
    // Skip: A to B against A to B and B to A: cos = 1 / sqrt(2).
    expect(similarity('skip')).toBeCloseTo(1 / Math.SQRT2, 2)
    // Keep: A to No AOI, No AOI to B against A to B, B to No AOI, No AOI to A: nothing in common.
    expect(similarity('keep')).toBe(0)
  })
})
