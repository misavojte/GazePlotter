/** The recurrence plot's pair tooltip: the pair 1-based, its AOIs, whether it recurs and the duration sum. */
import { describe, expect, it } from 'vitest'
import { buildRecurrenceTooltipContent } from '$lib/plots/recurrence/core/tooltip'
import type { RecurrenceData } from '$lib/plots/recurrence/types'

describe('buildRecurrenceTooltipContent', () => {
  const data = (durations: boolean, fixationAois: string[] | null = null): RecurrenceData => ({
    matrix: Uint8Array.from([1, 1, 1, 0]),
    durationMatrix: durations ? Float32Array.from([200, 350, 350, 0]) : null,
    fixationCount: 2,
    fixationAoiColors: [null, null],
    fixationAois,
    fixationStarts: Float64Array.from([0, 300]),
    fixationEnds: Float64Array.from([100, 450]),
    joins: new Uint32Array(0),
  })

  it('names the pair 1-based and whether it recurs', () => {
    expect(buildRecurrenceTooltipContent(data(false), 1, 0)).toEqual([
      { key: 'Fixations', value: 'i 2, j 1' },
      { key: 'Recurrent', value: 'Yes' },
    ])
    expect(buildRecurrenceTooltipContent(data(true), 1, 1).at(-1)).toEqual({
      key: 'Recurrent',
      value: 'No',
    })
  })

  it('names a shared AOI once, else both sides, and the entry of a fixation in no AOI', () => {
    const aoi = (names: string[], row: number, col: number) =>
      buildRecurrenceTooltipContent(data(false, names), row, col).find(r => r.key === 'AOI')
    expect(aoi(['Logo, Text', 'Logo, Text'], 0, 1)?.value).toBe('Logo, Text')
    expect(aoi(['Logo', 'Text'], 1, 0)?.value).toBe('i Text; j Logo')
    expect(aoi(['Outside the stimulus', 'Text'], 0, 1)?.value).toBe('i Outside the stimulus; j Text')
    // A stimulus without AOIs gets no AOI row.
    expect(buildRecurrenceTooltipContent(data(false), 0, 1).some(r => r.key === 'AOI')).toBe(false)
  })

  it('adds the duration sum in whole milliseconds', () => {
    expect(buildRecurrenceTooltipContent(data(true), 0, 1).at(-1)).toEqual({
      key: 'Duration sum',
      value: '350 ms',
    })
  })
})
