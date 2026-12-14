import { describe, it, expect } from 'vitest'
import { makeTwoAoiEngine } from './helpers/testEngine'
import { outsideScanpathEngine } from './helpers/outsideScanpath'
import { testInstance } from './helpers/testEngine'
import { getTransitionMatrixData } from '../src/lib/plots/transition-matrix/core/transformer'
import { deriveTransitionMatrixView } from '../src/lib/plots/transition-matrix/core/view'
import { transitionMatrixDefinition } from '../src/lib/plots/transition-matrix/definition'
import { OUTSIDE_TREATMENT } from '../src/lib/data/types'
import { highlightRef } from '$lib/data/highlightRef'

const aoi = (id: number) => highlightRef('aoi', id)

const TRANSITION_COUNT_INSTANCE_ID = 'transitionCount-fix'

describe('Transition Matrix Plot Transformer (Integration)', () => {
  const stimulusId = 0
  const twoAoi = () =>
    makeTwoAoiEngine([
      [
        [
          [0, 100, 0, 0], // AOI A (0)
          [100, 200, 0, 1], // AOI B (1)
          [200, 300, 0], // No AOI (displayed "Outside" in this fixture)
        ],
      ],
    ])

  it('shows No AOI after the AOIs, and no Outside the stimulus without a picture or video', () => {
    const result = getTransitionMatrixData(twoAoi(), stimulusId, {}, TRANSITION_COUNT_INSTANCE_ID)
    expect(result.labels).toEqual(['AOI A', 'AOI B', 'Outside'])
    expect(result.labelIds).toEqual([aoi(0), aoi(1), aoi(-1)])
    expect(result.compactMarks).toEqual([null, null, 'Ø'])
    expect(Array.from(result.matrix)).toEqual([0, 1, 0, 0, 0, 1, 0, 0, 0])
    expect(result.hidEntries).toBe(false)
  })

  it('AOIs only hides No AOI and says it hid an entry', () => {
    const result = getTransitionMatrixData(twoAoi(), stimulusId, {}, TRANSITION_COUNT_INSTANCE_ID, {}, true)
    expect(result.labels).toEqual(['AOI A', 'AOI B'])
    expect(Array.from(result.matrix)).toEqual([0, 1, 0, 0])
    expect(result.hidEntries).toBe(true)
  })

  it('on a picture, Outside the stimulus is a row and a column of its own', () => {
    const engine = outsideScanpathEngine()
    const inst = testInstance('transitionCount', { kind: 'identity-aoi-pair-matrix' }, { id: 'tc', params: { mode: 'fixation' } })
    engine.metadata?.metricInstances.push(inst)
    const noAoiName = engine.metadata?.noAoiTreatment.displayedName
    const result = getTransitionMatrixData(engine, 0, {}, inst.id)
    expect(result.labels).toEqual(['Box', noAoiName, OUTSIDE_TREATMENT.displayedName])
    expect(result.labelIds.slice(1)).toEqual([aoi(-1), aoi(-2)])
    expect(result.compactMarks).toEqual([null, 'Ø', '+'])
    // Box, No AOI, Outside, (Missing), Box, Box.
    expect(Array.from(result.matrix)).toEqual([1, 1, 0, 0, 0, 1, 1, 0, 0])

    const hidden = getTransitionMatrixData(engine, 0, {}, inst.id, {}, true)
    expect(hidden.labels).toEqual(['Box'])
    expect(Array.from(hidden.matrix)).toEqual([1])

    // The tooltip names the entries; the legend says AOIs only only when an entry was hidden.
    const settings = { ...transitionMatrixDefinition.getDefaultSettings({ stimulusId: 0 }), metricInstanceIds: [inst.id] }
    const shown = deriveTransitionMatrixView(engine, settings).input
    expect(shown.getCellTooltip(1, 2).slice(0, 2)).toEqual([
      { key: 'From', value: noAoiName },
      { key: 'To', value: OUTSIDE_TREATMENT.displayedName },
    ])
    expect(shown.legendTitle).not.toContain('AOIs only')
    expect(deriveTransitionMatrixView(engine, { ...settings, hideNoAoi: true }).input.legendTitle).toContain('AOIs only')
  })
})
