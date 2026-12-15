import { EVENT_STRIDE } from '$lib/data/binary'
import type { CellView } from '$lib/data/engine/cellView'
import type { EventView } from '$lib/data/engine/eventView'
import type { EventBufferReader } from '$lib/data/binary/reader.event'
import { RowPairing, RowSource } from '$lib/data/events/intervals'
import type { PairingErrorKind } from '$lib/data/events/intervals'
import { NONE, type PartTable } from '$lib/data/parts/table'

/** One participant of a stimulus, as the event pane draws them. */
export interface EventRow {
  participant: number
  /** Their recording on the stimulus in ms, start then end; null without one. */
  recording: { start: number; end: number } | null
  /** The channel's occurrences in ms, `[start, end, start, end, ...]` in time
   *  order. An instant event has its end equal to its start. */
  spans: Float64Array
}

/** When one event channel happens on one stimulus, per participant. */
export interface EventChannelSummary {
  /** Everyone with a recording or an occurrence on the stimulus, in the given order. */
  rows: EventRow[]
  /** Occurrences across those rows. */
  occurrences: number
  /** Rows with at least one occurrence. */
  participantsWithOccurrences: number
  /** End of the time axis: the longest recording or the latest occurrence end, in ms. */
  extent: number
}

/**
 * Reads one channel item of one stimulus out of the binary stores (every
 * part of the item, gathered by the event view): one typed array per
 * participant, no object per occurrence. `participants` is the display
 * order; a participant appears when they have a recording on the stimulus or
 * an occurrence of the channel there (event-only data has no recordings).
 */
export function summarizeEventChannel(
  events: EventView,
  segments: CellView | null,
  stimulus: number,
  channel: number,
  participants: readonly number[]
): EventChannelSummary {
  const rows: EventRow[] = []
  let occurrences = 0
  let withOccurrences = 0
  let extent = 0

  for (const participant of participants) {
    const recorded = segments !== null && segments.count(stimulus, participant) > 0
    const stored = events.occurrences(stimulus, channel, participant)
    if (!recorded && stored.length === 0) continue

    let recording: EventRow['recording'] = null
    if (segments !== null && recorded) {
      const start = segments.startTime(stimulus, participant)
      const end = segments.endTime(stimulus, participant)
      recording = { start, end }
      if (end > extent) extent = end
    }

    const count = stored.length / EVENT_STRIDE
    const spans = new Float64Array(count * 2)
    for (let i = 0, k = 0; i < stored.length; i += EVENT_STRIDE, k += 2) {
      const start = stored[i]
      const end = start + Math.max(0, stored[i + 1])
      spans[k] = start
      spans[k + 1] = end
      if (end > extent) extent = end
    }

    occurrences += count
    if (count > 0) withOccurrences++
    rows.push({ participant, recording, spans })
  }

  return { rows, occurrences, participantsWithOccurrences: withOccurrences, extent }
}

/**
 * How many of a stimulus's participants (those recorded there, or with an
 * occurrence) have any of `channels` there, out of how many are there; read
 * straight from the stores, without building rows. The rings of the
 * all-stimuli overview.
 */
export function presenceCount(events: EventView, segments: CellView | null, stimulus: number, channels: readonly number[], participants: readonly number[]): { with: number; of: number } {
  let have = 0
  let of = 0
  for (const participant of participants) {
    let n = 0
    for (const channel of channels) n += events.occurrences(stimulus, channel, participant).length
    if (n === 0 && !(segments !== null && segments.count(stimulus, participant) > 0)) continue
    of++
    if (n > 0) have++
  }
  return { with: have, of }
}

/** Where an interval draft goes wrong on one stimulus: the occurrence's time and what is wrong with it. */
export interface DraftError {
  participant: number
  time: number
  kind: PairingErrorKind
  /** For a start that never ends: where its participant's recording ends, the time it would have run to. */
  until: number
}

/** What an interval draft pairs from: what counts per row and part, and the tables that name and gather them. */
export interface DraftSource {
  reader: EventBufferReader
  channels: PartTable
  stimuli: PartTable
  participants: PartTable
}

/**
 * The intervals a start item and an end item would make on one stimulus
 * item, paired per recording row exactly as the interval channel will be
 * derived (`RowPairing`), drawn per participant item: the intervals as rows
 * like a channel's, every skipped occurrence with its time, the merged
 * onsets, and the count.
 */
export function summarizeIntervalDraft(
  source: DraftSource,
  segments: CellView | null,
  stimulus: number,
  startItem: number,
  endItem: number,
  participants: readonly number[]
): { summary: EventChannelSummary; errors: DraftError[]; intervals: number; streams: Map<number, { starts: Float64Array; ends: Float64Array }> } {
  const { channels, stimuli } = source
  const startParts = startItem === NONE ? [] : channels.partsOf(startItem)
  const endParts = endItem === NONE ? [] : channels.partsOf(endItem)
  const stimulusRows = stimuli.isItem(stimulus) ? stimuli.partsOf(stimulus) : [stimulus]
  const rowSource = new RowSource(source.reader)
  const pairing = new RowPairing()
  const startRuns: ArrayLike<number>[] = []
  const endRuns: ArrayLike<number>[] = []
  const rows: EventRow[] = []
  const errors: DraftError[] = []
  const streams = new Map<number, { starts: Float64Array; ends: Float64Array }>()
  let intervals = 0
  let withIntervals = 0
  let extent = 0
  for (const participant of participants) {
    const recorded = segments !== null && segments.count(stimulus, participant) > 0
    const recording = recorded && segments !== null ? { start: segments.startTime(stimulus, participant), end: segments.endTime(stimulus, participant) } : null
    const spans: number[] = []
    const starts: number[] = []
    const ends: number[] = []
    const skipped: { time: number; kind: PairingErrorKind }[] = []
    let gathered = 0
    for (const s of stimulusRows) {
      for (const p of source.participants.isItem(participant) ? source.participants.partsOf(participant) : [participant]) {
        startRuns.length = 0
        endRuns.length = 0
        for (const part of startParts) startRuns.push(rowSource.run(s, part, p))
        for (const part of endParts) endRuns.push(rowSource.run(s, part, p))
        if (startRuns.every(run => run.length === 0) && endRuns.every(run => run.length === 0)) continue
        pairing.pair(startRuns, endRuns)
        gathered++
        for (let i = 0; i < pairing.pairCount * 2; i++) spans.push(pairing.pairs[i])
        for (let i = 0; i < pairing.startCount; i++) starts.push(pairing.starts[i])
        for (let i = 0; i < pairing.endCount; i++) ends.push(pairing.ends[i])
        for (let i = 0; i < pairing.skipCount; i++) skipped.push({ time: pairing.skipTime[i], kind: pairing.skipKindOf(i) })
      }
    }
    if (!recorded && gathered === 0) continue
    // Rows gathered from several recording rows are drawn in time order.
    const order = Array.from({ length: spans.length / 2 }, (_, k) => k)
    if (gathered > 1) order.sort((x, y) => spans[x * 2] - spans[y * 2])
    const sorted = new Float64Array(spans.length)
    order.forEach((k, i) => {
      sorted[i * 2] = spans[k * 2]
      sorted[i * 2 + 1] = spans[k * 2 + 1]
      if (spans[k * 2 + 1] > extent) extent = spans[k * 2 + 1]
    })
    for (const t of [...starts, ...ends]) if (t > extent) extent = t
    if (recording && recording.end > extent) extent = recording.end
    streams.set(participant, { starts: Float64Array.from(starts), ends: Float64Array.from(ends) })
    const until = recording?.end ?? extent
    for (const { time, kind } of skipped) errors.push({ participant, time, kind, until })
    intervals += order.length
    if (order.length > 0) withIntervals++
    rows.push({ participant, recording, spans: sorted })
  }
  return { summary: { rows, occurrences: intervals, participantsWithOccurrences: withIntervals, extent }, errors, intervals, streams }
}

/** One event's lane on a stimulus: how many of its occurrences begin in each time bin, over everyone. */
export interface EventLane {
  id: number
  name: string
  /** Occurrences beginning in each bin of `StimulusEvents.bin` ms from the stimulus's onset. */
  bins: Uint32Array
  /** People with at least one occurrence. */
  people: number
  /** People counted: everyone who recorded the stimulus, and anyone with an occurrence there without a recording. */
  of: number
  /** Occurrences over everyone. */
  times: number
  /** The median of each person's first onset in ms: the lanes run in this order. */
  first: number
}

/** When the events of one stimulus happen, for its lanes. */
export interface StimulusEvents {
  /** The events occurring there, in the order they usually first happen. */
  lanes: EventLane[]
  /** People with a recording on the stimulus. */
  recorded: number
  /** How many still record from each time on, in ms, from 0: a step at every change. */
  stillRecording: { at: number; people: number }[]
  /** The longest recording's end in ms; 0 without a recording. */
  longest: number
  /** End of the time axis: the longest recording or the latest occurrence end, in ms. */
  extent: number
  /** One bin of the lanes, in ms: half a second, or more on a long stimulus so a lane holds at most `MAX_BINS`. */
  bin: number
  /** The most occurrences in one bin of any lane: the one scale of every lane. */
  tallest: number
}

const MAX_BINS = 80
const BIN_STEPS = [500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000]

/** The bin of a lane over `extentMs`: the shortest round step that gives at most `MAX_BINS` bins. */
export const laneBin = (extentMs: number): number => BIN_STEPS.find(step => extentMs / step <= MAX_BINS) ?? BIN_STEPS[BIN_STEPS.length - 1]

/**
 * Every given event that occurs on one stimulus, as lanes of occurrences
 * per time bin (a lane may gather several channels, `ids`, as a join would), read straight from the stores: per lane the people who
 * have it and how often, ordered by when people usually first meet it
 * (the median of their first onsets); and how many people still record at
 * each moment, from every recording's start and end.
 */
export function stimulusEvents(events: EventView, segments: CellView | null, stimulus: number, channels: readonly { id: number; name: string; ids: readonly number[] }[], participants: readonly number[]): StimulusEvents {
  const starts: number[] = []
  const ends: number[] = []
  const recordedSet = new Set<number>()
  if (segments) {
    for (const p of participants) {
      if (segments.count(stimulus, p) === 0) continue
      recordedSet.add(p)
      starts.push(segments.startTime(stimulus, p))
      ends.push(segments.endTime(stimulus, p))
    }
  }
  const longest = Math.max(0, ...ends)
  let extent = longest
  const on = new Set(events.channelsOn(stimulus))
  const found = channels.filter(c => c.ids.some(id => on.has(id)))
  // First pass: the axis's end, so the bin is known before counting.
  for (const c of found) {
    for (const p of participants) {
      for (const id of c.ids) {
        const stored = events.occurrences(stimulus, id, p)
        for (let i = 0; i < stored.length; i += EVENT_STRIDE) extent = Math.max(extent, stored[i] + Math.max(0, stored[i + 1]))
      }
    }
  }
  const bin = laneBin(extent)
  const binCount = Math.max(1, Math.ceil(extent / bin))
  let tallest = 0
  const lanes: EventLane[] = []
  for (const c of found) {
    const bins = new Uint32Array(binCount)
    const firsts: number[] = []
    let times = 0
    let outside = 0
    for (const p of participants) {
      let earliest = Infinity
      for (const id of c.ids) {
        const stored = events.occurrences(stimulus, id, p)
        for (let i = 0; i < stored.length; i += EVENT_STRIDE) {
          earliest = Math.min(earliest, stored[i])
          const k = Math.min(binCount - 1, Math.max(0, Math.floor(stored[i] / bin)))
          bins[k]++
          if (bins[k] > tallest) tallest = bins[k]
          times++
        }
      }
      if (earliest === Infinity) continue
      if (!recordedSet.has(p)) outside++
      firsts.push(earliest)
    }
    if (times === 0) continue
    firsts.sort((a, b) => a - b)
    const mid = firsts.length >> 1
    const first = firsts.length % 2 === 1 ? firsts[mid] : (firsts[mid - 1] + firsts[mid]) / 2
    lanes.push({ id: c.id, name: c.name, bins, people: firsts.length, of: recordedSet.size + outside, times, first })
  }
  // Stable: lanes first met at the same moment keep the given order.
  lanes.sort((a, b) => a.first - b.first)
  // Up to the axis's end, not at it: there the line ends, rather than drop to the nobody left once the longest recording ends.
  const cuts = [...new Set([0, ...starts, ...ends])].filter(t => t === 0 || t < extent).sort((a, b) => a - b)
  const stillRecording: { at: number; people: number }[] = []
  for (const at of cuts) {
    let people = 0
    for (let i = 0; i < starts.length; i++) if (starts[i] <= at && ends[i] > at) people++
    if (stillRecording.length === 0 || stillRecording[stillRecording.length - 1].people !== people) stillRecording.push({ at, people })
  }
  return { lanes, recorded: recordedSet.size, stillRecording, longest, extent, bin, tallest }
}
