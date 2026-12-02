/**
 * Three additions for comparison tasks, pinned by hand-computed values:
 * `returnCount` (A → B → A, as a pair matrix), `fixatedAoiCount` (how many
 * different AOIs were fixated, one number), and the `skip_no_aoi` parameter of
 * every transition metric (fixations outside every AOI are not there).
 *
 * Segments are `[start, end, category, ...rawAoiIds]`; raw AOI id 1 is slot 0.
 * A transition matrix has side `aoiCount + 1`, the last row and column being
 * the outside; cell (from, to) is `from * side + to`.
 */
import { describe, it, expect } from 'vitest'
import { makeSingleParticipantEngine, makeScope, testInstance } from './helpers/testEngine'
import { query } from '../src/lib/metrics'

const matrix = (baseId: string, params: Record<string, unknown>, segments: number[][]) => {
  const result = query(testInstance(baseId, { kind: 'identity-aoi-pair-matrix' }, { params }), makeScope(makeSingleParticipantEngine(segments)))
  if (result.shape !== 'aoi-pair-matrix') throw new Error(result.shape)
  return result.matrix
}
const fix = (i: number, ...aois: number[]) => [i * 100, i * 100 + 100, 0, ...aois]
// The test engine has two AOIs, so the side is 3 and the outside is index 2.
const side = 3
const cell = (from: number, to: number) => from * side + to
const [A, B, OUT] = [0, 1, 2]
const total = (m: readonly number[]) => [...m].reduce((a, b) => a + b, 0)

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
    expect(through[cell(OUT, B)]).toBe(1)
    // With the outside skipped the sequence is A B A.
    const skipped = matrix('returnCount', { mode: 'visit', skip_no_aoi: true }, segments)
    expect(skipped[cell(A, B)]).toBe(1)
    expect(total(skipped)).toBe(1)
  })
})

describe('skip_no_aoi on transition metrics', () => {
  it('makes A → (outside) → B a transition from A to B', () => {
    const segments = [fix(0, 1), fix(1), fix(2, 2), fix(3), fix(4), fix(5, 1)]
    const counted = matrix('transitionCount', { mode: 'visit' }, segments)
    expect(counted[cell(A, OUT)]).toBe(1)
    expect(counted[cell(A, B)]).toBe(0)
    const skipped = matrix('transitionCount', { mode: 'visit', skip_no_aoi: true }, segments)
    expect(skipped[cell(A, B)]).toBe(1)
    expect(skipped[cell(B, A)]).toBe(1)
    expect(total(skipped)).toBe(2)
    // In visit mode a look away to the outside and back is one visit.
    const back = matrix('transitionCount', { mode: 'visit', skip_no_aoi: true }, [fix(0, 1), fix(1), fix(2, 1), fix(3, 2)])
    expect(back[cell(A, A)]).toBe(0)
    expect(back[cell(A, B)]).toBe(1)
    expect(total(back)).toBe(1)
    // Left out, the parameter is off.
    expect([...matrix('transitionCount', { mode: 'visit' }, segments)]).toEqual([...matrix('transitionCount', { mode: 'visit', skip_no_aoi: false }, segments)])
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
    expect(count(segments, { timeStart: 0, timeEnd: 100 })).toBe(1)
    expect(count(segments)).toBe(2)
  })
})
