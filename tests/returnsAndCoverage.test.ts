/**
 * Three additions for comparison tasks, pinned by hand-computed values:
 * `returnCount` (A → B → A, as a pair matrix), `fixatedAoiCount` (how many
 * different AOIs were fixated, one number), and the `no_aoi` parameter of
 * every transition metric (Keep by default; Skip Outside the stimulus and
 * Skip take fixations in no AOI out, and their rows and columns with them).
 *
 * Segments are `[start, end, category, ...rawAoiIds]`; raw AOI id 1 is slot 0.
 * A transition matrix's index is the slot: side `aoiCount + 2`, No AOI and
 * Outside the stimulus last; cell (from, to) is `from * side + to`. Without a
 * picture or video Outside has no value: its row and column are NaN.
 */
import { describe, it, expect } from 'vitest'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { makeSingleParticipantEngine, makeScope, span, testInstance } from './helpers/testEngine'
import { outsideScanpathEngine } from './helpers/outsideScanpath'
import { query } from '../src/lib/metrics'

const matrixOn = (engine: DataEngine, baseId: string, params: Record<string, unknown>, stimulusId = 1) => {
  const result = query(testInstance(baseId, { kind: 'identity-aoi-pair-matrix' }, { params }), makeScope(engine, { stimulusId }))
  if (result.shape !== 'aoi-pair-matrix') throw new Error(result.shape)
  return result.matrix
}
const matrix = (baseId: string, params: Record<string, unknown>, segments: number[][]) =>
  matrixOn(makeSingleParticipantEngine(segments), baseId, params)
const fix = (i: number, ...aois: number[]) => [i * 100, i * 100 + 100, 0, ...aois]
// The test engine has two AOIs, so the side is 4: No AOI is index 2, Outside 3.
const side = 4
const cell = (from: number, to: number) => from * side + to
const [A, B, NO] = [0, 1, 2]
/** The sum of the cells that hold a value. */
const total = (m: readonly number[]) => [...m].filter(Number.isFinite).reduce((a, b) => a + b, 0)

describe('returnCount', () => {
  it('counts A → B → A in the cell (A, B), and nothing else', () => {
    const m = matrix('returnCount', { mode: 'visit' }, [fix(0, 1), fix(1, 2), fix(2, 1)])
    expect(m[cell(A, B)]).toBe(1)
    expect(total(m)).toBe(1)
    // No way back, no return.
    expect(total(matrix('returnCount', { mode: 'visit' }, [fix(0, 1), fix(1, 2)]))).toBe(0)
  })

  it('counts a run of looks back and forth once per return', () => {
    // A B A B A: A→B→A twice, B→A→B once.
    const m = matrix('returnCount', { mode: 'visit' }, [fix(0, 1), fix(1, 2), fix(2, 1), fix(3, 2), fix(4, 1)])
    expect(m[cell(A, B)]).toBe(2)
    expect(m[cell(B, A)]).toBe(1)
    expect(total(m)).toBe(3)
  })

  it('takes a stay of several fixations as one step in visit mode, and not in fixation mode', () => {
    // A B B A: in visits A, B, A; in fixations the pair B → B stands between.
    const segments = [fix(0, 1), fix(1, 2), fix(2, 2), fix(3, 1)]
    expect(matrix('returnCount', { mode: 'visit' }, segments)[cell(A, B)]).toBe(1)
    expect(total(matrix('returnCount', { mode: 'fixation' }, segments))).toBe(0)
    // A A A is not a return to A.
    expect(total(matrix('returnCount', { mode: 'fixation' }, [fix(0, 1), fix(1, 1), fix(2, 1), fix(3, 2)]))).toBe(0)
  })

  it('goes through the outside like through any AOI, unless it is skipped', () => {
    // A _ B _ A: by default the one return is outside → B → outside.
    const segments = [fix(0, 1), fix(1), fix(2, 2), fix(3), fix(4, 1)]
    const through = matrix('returnCount', { mode: 'visit' }, segments)
    expect(through[cell(A, B)]).toBe(0)
    expect(through[cell(NO, B)]).toBe(1)
    // With the outside skipped the sequence is A B A.
    const skipped = matrix('returnCount', { mode: 'visit', no_aoi: 'skip' }, segments)
    expect(skipped[cell(A, B)]).toBe(1)
    expect(total(skipped)).toBe(1)
    // Without a picture or video skip_outside acts as keep.
    expect([...matrix('returnCount', { mode: 'visit', no_aoi: 'skip_outside' }, segments)]).toEqual([...through])
  })

  it('gives Outside no value without a picture or video', () => {
    const m = matrix('returnCount', { mode: 'visit' }, [fix(0, 1), fix(1), fix(2, 1)])
    for (let i = 0; i < side; i++) {
      expect(m[cell(3, i)]).toBeNaN()
      expect(m[cell(i, 3)]).toBeNaN()
    }
    expect(m[cell(A, NO)]).toBe(1)
  })

  it('takes No AOI then Outside as two steps: no return through them', () => {
    // Box, No AOI, Outside, (Missing), Box, Box on a picture: slots Box 0, No AOI 1, Outside 2.
    // In visits Box, No AOI, Outside, Box: no step comes back. 1.11 read No AOI
    // and Outside as one state, so Box, No AOI, Box returned once.
    const engine = outsideScanpathEngine()
    const m = matrixOn(engine, 'returnCount', { mode: 'visit' }, 0)
    expect(m).toHaveLength(9)
    expect(total(m)).toBe(0)
    // Skipped, both leave: Box, Box is one visit.
    expect(total(matrixOn(engine, 'returnCount', { mode: 'visit', no_aoi: 'skip' }, 0))).toBe(0)
    // Outside skipped: Box, No AOI, Box returns once, as 1.11 counted it.
    const back = matrixOn(engine, 'returnCount', { mode: 'visit', no_aoi: 'skip_outside' }, 0)
    expect(back[0 * 3 + 1]).toBe(1)
    expect(total(back)).toBe(1)
    // Transitions: Box to No AOI, No AOI to Outside, Outside to Box, each once.
    const t = matrixOn(engine, 'transitionCount', { mode: 'visit' }, 0)
    expect(t).toEqual([0, 1, 0, 0, 0, 1, 1, 0, 0])
  })
})

describe('no_aoi on transition metrics', () => {
  it('makes A → (outside) → B a transition from A to B', () => {
    const segments = [fix(0, 1), fix(1), fix(2, 2), fix(3), fix(4), fix(5, 1)]
    const counted = matrix('transitionCount', { mode: 'visit' }, segments)
    expect(counted[cell(A, NO)]).toBe(1)
    expect(counted[cell(A, B)]).toBe(0)
    const skipped = matrix('transitionCount', { mode: 'visit', no_aoi: 'skip' }, segments)
    expect(skipped[cell(A, B)]).toBe(1)
    expect(skipped[cell(B, A)]).toBe(1)
    expect(total(skipped)).toBe(2)
    // In visit mode a look away to the outside and back is one visit.
    const back = matrix('transitionCount', { mode: 'visit', no_aoi: 'skip' }, [fix(0, 1), fix(1), fix(2, 1), fix(3, 2)])
    expect(back[cell(A, A)]).toBe(0)
    expect(back[cell(A, B)]).toBe(1)
    expect(total(back)).toBe(1)
    // Left out, the parameter is keep.
    expect([...matrix('transitionCount', { mode: 'visit' }, segments)]).toEqual([...matrix('transitionCount', { mode: 'visit', no_aoi: 'keep' }, segments)])
  })

  it('skip leaves the No AOI row and column absent, not zero', () => {
    const skipped = matrix('transitionCount', { mode: 'visit', no_aoi: 'skip' }, [fix(0, 1), fix(1), fix(2, 2)])
    for (let i = 0; i < side; i++) {
      expect(skipped[cell(NO, i)]).toBeNaN()
      expect(skipped[cell(i, NO)]).toBeNaN()
    }
    expect(skipped[cell(A, B)]).toBe(1)
  })

  it('skip_outside on a picture: Outside leaves, No AOI stays a step with its row', () => {
    // Box, No AOI, Outside, (Missing), Box, Box: slots Box 0, No AOI 1, Outside 2; side 3.
    const engine = outsideScanpathEngine()
    const m = matrixOn(engine, 'transitionCount', { mode: 'fixation', no_aoi: 'skip_outside' }, 0)
    // Box, No AOI, Box, Box: No AOI, Outside, Box reads No AOI to Box.
    expect(m.slice(0, 6)).toEqual([1, 1, Number.NaN, 1, 0, Number.NaN])
    expect(m.slice(6)).toEqual([Number.NaN, Number.NaN, Number.NaN])
    const r = query(testInstance('transitionCount', { kind: 'identity-aoi-pair-matrix' }, { params: { no_aoi: 'skip_outside' } }), makeScope(engine, { stimulusId: 0 }))
    if (r.shape !== 'aoi-pair-matrix') throw new Error(r.shape)
    expect(r.slots.entries).toEqual([1])
  })
})

describe('fixatedAoiCount', () => {
  const count = (segments: number[][], over = {}) => {
    const engine = makeSingleParticipantEngine(segments)
    const result = query(testInstance('fixatedAoiCount', { kind: 'identity-scalar' }), makeScope(engine, over))
    if (result.shape !== 'scalar') throw new Error(result.shape)
    return result.value
  }
  it('is the number of different AOIs fixated, however often and with the outside left out', () => {
    expect(count([fix(0, 1), fix(1, 1), fix(2), fix(3, 1)])).toBe(1)
    expect(count([fix(0, 1), fix(1, 1), fix(2), fix(3, 2), fix(4, 1)])).toBe(2)
    // A fixation on two AOIs at once fixates both.
    expect(count([fix(0, 1, 2)])).toBe(2)
    expect(count([fix(0), fix(1)])).toBe(0)
  })
  it('counts within the time range asked for', () => {
    const segments = [fix(0, 1), fix(1, 2)]
    expect(count(segments, { spans: span(0, 100) })).toBe(1)
    expect(count(segments)).toBe(2)
  })
})
