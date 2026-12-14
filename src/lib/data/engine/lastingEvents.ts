/**
 * The events of a stimulus, as one fact of the data: in what order they
 * come, whether and how long one typically lasts, how often it occurs, and in
 * which recordings a range during it is defined. The plot pane's Start menu,
 * the comparison columns, the metrics export, `inspect` and the command line
 * read it.
 */
import type { DataEngine } from './dataEngine.svelte'
import type { EventView } from './eventView'
import { getEventChannels } from './selectors/eventDataSelectors'
import { getParticipantsIds } from './selectors'
import { median } from '$lib/metrics/core/numeric'
import { duringRange, eventOccurrences, resolveRange } from './timeRange'

/** One event of a stimulus, by name. */
export interface StimulusEvent {
  name: string
  /** Some occurrence ends after its onset, in some recording. */
  lasts: boolean
  /** The median duration of its lasting occurrences over every recording, ms (0 for an instant). */
  typicalMs: number
  /** The most occurrences it has in one recording. */
  most: number
  /** By participant id: 1 where a range during every occurrence of it is defined in the recording (never for an instant). */
  defined: Uint8Array
}

interface Found {
  all: readonly StimulusEvent[]
  lasting: readonly StimulusEvent[]
}

const NONE: Found = { all: [], lasting: [] }
/** Per event view (a new one after every event change), the events of each stimulus. */
const cache = new WeakMap<EventView, Map<number, Found>>()

function found(engine: DataEngine, stimulusId: number): Found {
  void engine.eventVersion
  const view = engine.events
  if (!view || !engine.metadata) return NONE
  let byStimulus = cache.get(view)
  if (!byStimulus) cache.set(view, (byStimulus = new Map()))
  let events = byStimulus.get(stimulusId)
  if (!events) {
    const all = build(engine, stimulusId)
    byStimulus.set(stimulusId, (events = { all, lasting: all.filter(e => e.lasts) }))
  }
  return events
}

/**
 * The events of a stimulus, instants and lasting ones, by name. Computed once
 * per stimulus over all of its participants, never per plot or participant
 * selection, so the list keeps its shape; in order of the median first onset,
 * at the same onset the longer first (Block 1 above its Task 1), then the
 * event library's order. AOI shown spans are not among them.
 */
export const stimulusEvents = (engine: DataEngine, stimulusId: number): readonly StimulusEvent[] => found(engine, stimulusId).all

/** The events of a stimulus that last: an occurrence ends after its onset in some recording. Same order. */
export const lastingEvents = (engine: DataEngine, stimulusId: number): readonly StimulusEvent[] => found(engine, stimulusId).lasting

function build(engine: DataEngine, stimulusId: number): readonly StimulusEvent[] {
  const participants = getParticipantsIds(engine, {}, stimulusId)
  const size = Math.max(0, ...participants) + 1
  const found: { event: StimulusEvent; first: number; index: number }[] = []
  for (const name of new Set(getEventChannels(engine, stimulusId).map(c => c.name.trim()))) {
    const recordings = participants.map(p => eventOccurrences(engine, stimulusId, p, name).occurrences)
    const lasts = recordings.some(list => list.some(o => o.end > o.onset))
    const durations: number[] = []
    // Over the occurrences that last: a 0 ms occurrence of a mixed event gives no time, so it does not shorten the typical one.
    for (const list of recordings) for (const o of list) if (o.end > o.onset) durations.push(o.end - o.onset)
    const defined = new Uint8Array(size)
    if (lasts) {
      const during = duringRange(name, 0)
      participants.forEach((p, i) => {
        if (recordings[i].length > 0 && resolveRange(engine, stimulusId, p, during).ok) defined[p] = 1
      })
    }
    const firsts = recordings.filter(list => list.length > 0).map(list => list[0].onset)
    const event = { name, lasts, typicalMs: median(durations), most: Math.max(0, ...recordings.map(list => list.length)), defined }
    found.push({ event, first: firsts.length > 0 ? median(firsts) : Infinity, index: found.length })
  }
  return found
    .sort((a, b) => a.first - b.first || b.event.typicalMs - a.event.typicalMs || a.index - b.index)
    .map(f => f.event)
}
