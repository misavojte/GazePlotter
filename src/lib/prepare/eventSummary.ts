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

/** One channel's row on a stimulus's timeline: every participant's occurrences, `[start, end, ...]` in ms; null where it never occurs. */
export interface StimulusTimelineRow {
  id: number
  name: string
  colour: string
  spans: Float64Array | null
}

/**
 * Every given channel on one stimulus, for the timeline: each channel's
 * occurrences of everyone in `participants` gathered in one array, every
 * recording's start and end, and the axis's end (the longest recording or
 * the latest occurrence).
 */
export function stimulusTimeline(
  events: EventView,
  segments: CellView | null,
  stimulus: number,
  channels: readonly { id: number; name: string; colour: string }[],
  participants: readonly number[]
): { rows: StimulusTimelineRow[]; recordings: { start: number; end: number }[]; extent: number } {
  const recordings: { start: number; end: number }[] = []
  if (segments) for (const p of participants) if (segments.count(stimulus, p) > 0) recordings.push({ start: segments.startTime(stimulus, p), end: segments.endTime(stimulus, p) })
  let extent = Math.max(0, ...recordings.map(r => r.end))
  const rows = channels.map(channel => {
    const summary = summarizeEventChannel(events, segments, stimulus, channel.id, participants)
    extent = Math.max(extent, summary.extent)
    const parts = summary.rows.filter(r => r.spans.length > 0).map(r => r.spans)
    const spans = parts.length === 0 ? null : Float64Array.from(parts.flatMap(p => Array.from(p)))
    return { id: channel.id, name: channel.name, colour: channel.colour, spans }
  })
  return { rows, recordings, extent }
}
