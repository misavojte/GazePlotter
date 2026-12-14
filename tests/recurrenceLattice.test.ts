/**
 * The recurrence plot's fixation lattice: fixation k is a POSITION (fixation 1
 * on the axis line, fixation N on the opposite border), its axes carry nice
 * whole-number ticks starting at 1, and hover snaps to the nearest pair.
 */
import { describe, expect, it } from 'vitest'
import { indexTicksFor } from '$lib/plots/shared/ticks'
import { buildRecurrenceTooltipContent } from '$lib/plots/recurrence/core/tooltip'
import { latticeOffset, latticeStep, nearestFixation } from '$lib/plots/recurrence/core/lattice'
import type { RecurrenceData } from '$lib/plots/recurrence/types'

describe('indexTicksFor', () => {
  it('ticks item 1 at the origin, then whole numbers', () => {
    for (const n of [2, 5, 11, 47, 400]) {
      const { positions, labels } = indexTicksFor(n)(400)
      expect(positions[0]).toBe(0)
      expect(labels![0]).toBe('1')
      for (const label of labels!) expect(Number.isInteger(Number(label))).toBe(true)
      for (const p of positions) expect(p).toBeLessThanOrEqual(1)
    }
  })

  it('can tick item 1 without labelling it, for a shared origin', () => {
    const { positions, labels } = indexTicksFor(47, { labelFirst: false })(400)
    expect(positions[0]).toBe(0)
    expect(labels![0]).toBe('')
  })

  it('inverts for a bottom-origin axis', () => {
    expect(indexTicksFor(11, { invert: true })(400).positions[0]).toBe(1)
  })
})

describe('fixation lattice', () => {
  it('spans N - 1 steps edge to edge', () => {
    expect(latticeStep(5, 400)).toBe(100)
    expect(latticeOffset(5, 400, 0)).toBe(0)
    expect(latticeOffset(5, 400, 4)).toBe(400)
  })

  it('snaps to the nearest fixation', () => {
    expect(nearestFixation(5, 400, 0, 0)).toBe(0)
    expect(nearestFixation(5, 400, 49, 0)).toBe(0)
    expect(nearestFixation(5, 400, 51, 0)).toBe(1)
    expect(nearestFixation(5, 400, 400, 0)).toBe(4)
  })

  it('refuses beyond the slop past either end', () => {
    expect(nearestFixation(5, 400, -3, 0)).toBe(-1)
    expect(nearestFixation(5, 400, -3, 4)).toBe(0)
    expect(nearestFixation(5, 400, 403, 4)).toBe(4)
    expect(nearestFixation(5, 400, 405, 4)).toBe(-1)
  })

  it('has no lattice below two fixations', () => {
    expect(latticeStep(1, 400)).toBe(0)
    expect(nearestFixation(1, 400, 0, 0)).toBe(-1)
  })
})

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
