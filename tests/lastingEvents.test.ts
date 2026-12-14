/**
 * The lasting events of a stimulus (computed once per stimulus over all of its
 * participants): order, typical duration, most occurrences, where a range
 * during one is defined.
 */
import { describe, expect, it } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import { duringRange, resolveRange } from '../src/lib/data/engine/timeRange'
import { lastingEvents } from '../src/lib/data/engine/lastingEvents'

const STIM = 1
const TRIALS = 2
const PEOPLE = 30
const P07 = 7
const P19 = 19
const P02 = 2

/** Task k (1 to 10) of participant p: [onset, duration] pairs. */
function task(k: number, p: number): number[] {
  if (k === 5 && p === P19) return []
  const onset = (k <= 5 ? 1000 : 12000) + 2000 * ((k - 1) % 5)
  // P02 meets Task 3 twice, both inside Block 1.
  return k === 3 && p === P02 ? [onset, 1500, onset + 1600, 300] : [onset, 1500]
}
/** Block 1 holds Task 1 to 5, Block 2 Task 6 to 10; P07's Block 1 ends early, before its Task 5 ends. */
const block = (b: number, p: number): number[] => (b === 1 ? [1000, p === P07 ? 8000 : 10000] : [12000, 10000])

/**
 * Stimulus 1: 12 lasting events (tasks within blocks) over 30 participants, the channels listed
 * tasks first so the order must come from the data. Stimulus 2: 60 trials
 * as lasting events, one after another.
 */
const engine = () => {
  const names = [...Array.from({ length: 10 }, (_, i) => `Task ${i + 1}`), 'Block 1', 'Block 2']
  const trialNames = Array.from({ length: 60 }, (_, i) => `Trial ${String(i + 1).padStart(2, '0')}`)
  const people = Array.from({ length: PEOPLE }, (_, p) => p)
  const fixations = people.map(() => [[0, 30000, 0, 1]])
  return makeTestEngine([[], fixations, fixations], {
    participants: people.map(p => [`P${String(p).padStart(2, '0')}`]),
    participantsSelections: [{ id: 1, name: 'First ten', members: people.slice(0, 10) }],
    eventData: [
      [],
      names.map((n, i) => [n, n, `#${String(i).padStart(6, '0')}`]),
      trialNames.map(n => [n, n, '#333333']),
    ],
    events: [
      [],
      [...Array.from({ length: 10 }, (_, k) => people.map(p => task(k + 1, p))), people.map(p => block(1, p)), people.map(p => block(2, p))],
      trialNames.map((_, i) => people.map(() => [i * 400, 300])),
    ],
  })
}

describe('lastingEvents', () => {
  it('orders by median first onset, the longer first at the same onset', () => {
    expect(lastingEvents(engine(), STIM).map(e => e.name)).toEqual([
      'Block 1',
      ...Array.from({ length: 5 }, (_, i) => `Task ${i + 1}`),
      'Block 2',
      ...Array.from({ length: 5 }, (_, i) => `Task ${i + 6}`),
    ])
    const trials = lastingEvents(engine(), TRIALS)
    expect(trials).toHaveLength(60)
    expect(trials[3].name).toBe('Trial 04')
  })

  it('takes the median duration of every occurrence over all recordings', () => {
    const events = lastingEvents(engine(), STIM)
    // 31 Task 3 occurrences: 30 of 1500 ms and P02's second of 300 ms.
    expect(events.find(e => e.name === 'Task 3')?.typicalMs).toBe(1500)
    // 29 Block 1 of 10000 ms, P07's of 8000 ms.
    expect(events.find(e => e.name === 'Block 1')?.typicalMs).toBe(10000)
    expect(lastingEvents(engine(), TRIALS)[0].typicalMs).toBe(300)
  })

  it('takes a mixed event typical duration over its lasting occurrences only', () => {
    const people = [0, 1, 2]
    const fixations = people.map(() => [[0, 30000, 0, 1]])
    const e = makeTestEngine([[], fixations], {
      participants: people.map(p => [`P${p}`]),
      eventData: [[], [['Mark', 'Mark', '#000000']]],
      // Two 0 ms occurrences per recording and one of 2000 ms: the median of all would be 0.
      events: [[], [people.map(() => [100, 0, 200, 0, 300, 2000])]],
    })
    const mark = lastingEvents(e, 1).find(ev => ev.name === 'Mark')
    expect(mark?.lasts).toBe(true)
    expect(mark?.typicalMs).toBe(2000)
  })

  it('knows the most occurrences in one recording', () => {
    const events = lastingEvents(engine(), STIM)
    expect(events.find(e => e.name === 'Task 3')?.most).toBe(2)
    expect(events.find(e => e.name === 'Task 4')?.most).toBe(1)
    expect(lastingEvents(engine(), TRIALS).some(e => e.most > 1)).toBe(false)
  })

  it('marks by participant where a range during it is defined', () => {
    const task5 = lastingEvents(engine(), STIM).find(e => e.name === 'Task 5')
    expect(task5?.defined[P19]).toBe(0)
    expect(task5?.defined[P07]).toBe(1)
    expect(task5 && Array.from(task5.defined).filter(d => d === 1)).toHaveLength(PEOPLE - 1)
  })

  it('is one fact per stimulus, cached until the events change', () => {
    const e = engine()
    expect(lastingEvents(e, STIM)).toBe(lastingEvents(e, STIM))
    expect(lastingEvents(e, 0)).toHaveLength(0)
  })
})

describe('A range during a lasting event', () => {
  it('covers every occurrence of it', () => {
    const window = resolveRange(engine(), STIM, P02, duringRange('Task 3', 0))
    expect(window.ok && Array.from(window.spans)).toEqual([5000, 6500, 6600, 6900])
  })
})
