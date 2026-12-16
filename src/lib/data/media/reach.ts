import type { CellView } from '../engine/cellView'
import type { Trial } from './screenChange'

/**
 * Where a line on screens or coordinates holds: `of` stimuli, `for` people,
 * null for all of them. `screen of A B for P1 P2` covers every trial those
 * people have on those stimuli, so a set of trials is said as the fewest
 * lines that cover exactly them, and no trial beside them.
 */
export interface Reach {
  stimuli: readonly number[] | null
  people: readonly number[] | null
}

/** Trials as `of` lines: the stimuli the same people are named on together, people left out where a stimulus has nobody else. */
export function trialReaches(cells: CellView, trials: readonly Trial[]): Reach[] {
  const peopleOn = new Map<number, number[]>()
  for (const [s, p] of trials) peopleOn.set(s, [...(peopleOn.get(s) ?? []), p])
  const groups = new Map<string, { stimuli: number[]; people: number[] | null }>()
  for (const [s, people] of peopleOn) {
    const recorded = cells.participantItems.reduce((n, p) => n + (cells.recording(s, p) >= 0 ? 1 : 0), 0)
    const some = people.length < recorded ? people : null
    const key = some ? some.join(' ') : ''
    const group = groups.get(key)
    if (group) group.stimuli.push(s)
    else groups.set(key, { stimuli: [s], people: some })
  }
  return [...groups.values()]
}

/**
 * Trials of whole recordings as lines without `of`, which hold for every
 * recording a person has in `pool`: no names where they are all of the
 * pool, else the people all of whose recordings they are. What is left is
 * some of a person's recordings, which only their stimuli tell apart
 * (`rest`).
 */
export function recordingReaches(cells: CellView, trials: readonly Trial[], pool: readonly Trial[]): { whole: Reach | null; rest: Trial[] } {
  const of = new Set(trials.map(([s, p]) => cells.recording(s, p)))
  const beyond = new Set(pool.filter(([s, p]) => !of.has(cells.recording(s, p))).map(t => t[1]))
  if (trials.length > 0 && beyond.size === 0) return { whole: { stimuli: null, people: null }, rest: [] }
  const people = [...new Set(trials.map(t => t[1]))].filter(p => !beyond.has(p))
  return { whole: people.length > 0 ? { stimuli: null, people } : null, rest: trials.filter(([, p]) => beyond.has(p)) }
}
