/**
 * THE time range of one recording (participant × stimulus): a Start and an
 * End, each either milliseconds from time 0 or a shift from an event
 * occurrence. Every consumer that turns a plot's or an export's time range into
 * a scan scope goes through `resolveRange`; none reads the bounds itself.
 *
 * An event bound names a channel item (by name, trimmed, as every name
 * reference; an item gathers all of its parts), an occurrence (the n-th
 * by onset, or the last) and a point of it (its onset or its end), plus a
 * shift in ms. The two bounds are resolved in order:
 *
 *   - the START counts occurrences from time 0;
 *   - an END at the start's own occurrence (`endIsSameOccurrence`: the same
 *     event, at its end, or at the same point with a larger shift) is taken
 *     from that occurrence, never searched: "Response −200 → Response +800"
 *     ends 800 ms after each span's own Response, however close the next one
 *     is, and "During Task 3" ends at each Task 3's own end;
 *   - any other END counts only occurrences whose point + shift falls AFTER
 *     the span's start. So "Task start → Response" ends at the first Response
 *     after Task start (an earlier one is not the answer to this task).
 *
 * A bound may count from an AOI instead (`…Shown`): its occurrences are the
 * spans that AOI is shown on the participant's screen, so "Menu shown → End
 * of Menu shown" is the first time the menu was on screen, per participant.
 *
 * The start may take EVERY occurrence (`startOccurrence` 0): the range is
 * then a list of spans, one per occurrence, each ended as above counting
 * after its own start. Overlapping spans are joined (no time counts twice);
 * touching ones stay apart, so nothing that runs in time (a visit, a
 * transition) continues from one occurrence into the next.
 *
 * A recording without the occurrence asked for has no range, with the
 * reason ("no Task 5"): never a silent fallback to the whole recording. Nor has
 * a recording where a lasting event the range is anchored on skipped a marker
 * in pairing: there no occurrence of it has a defined extent, so it has none.
 *
 * Every range is cut to the recorded part, from time 0 to the recording's
 * end (`CellView.endTime`: where the source says the stimulus ended, never
 * stretched by events), so plots, exports and the command line count the
 * same time. A span that would start before time 0 is kept from 0, one
 * past the end stops there, and an occurrence of 0 ms gives no time. A
 * recording the range misses has no range ("recording ended before the
 * range"): what was not recorded is never counted as 0.
 */
import type { DataEngine } from './dataEngine.svelte'
import { roundHalfAway } from '$lib/shared/math'
import { typographicMinus } from '$lib/shared/format'
import { getEventChannels } from './selectors/eventDataSelectors'
import { getParticipantEndTime } from './selectors/segmentSelectors'
import { shownOccurrences } from '$lib/metrics/core/aoiSlots'

/** Which point of an occurrence a bound is at. */
export type EventPoint = 'onset' | 'end'

/** A time range as settings hold it. Without an event, `start`/`end` are ms
 *  from time 0 and `end` 0 is open (the end of the recording). With an event,
 *  they are ms from that occurrence's point, and may be negative.
 *  `startOccurrence`: 1-based, -1 = the last, 0 = every occurrence (default 1).
 *  `endOccurrence`: 1-based or -1, counted after each span's own start; 0 is
 *  not valid there. `…Point`: default onset. */
export interface TimeRange {
  start?: number
  end?: number
  startEvent?: string
  endEvent?: string
  startOccurrence?: number
  endOccurrence?: number
  startPoint?: EventPoint
  endPoint?: EventPoint
  /** The bound's name is an AOI: it counts the spans that AOI is shown. */
  startShown?: boolean
  endShown?: boolean
}

/**
 * One recording's range as the engine's scope takes it: `[start, end)` spans
 * in ms on the cell clock, as pairs, ascending and never overlapping. A
 * resolved bound is >= 0 (a range asked to start before the recording starts
 * at 0); the whole recording is `[-Infinity, Infinity]`. An occurrence of 0 ms
 * gives no span. Or why the recording has none.
 */
export type RecordingRange = { ok: true; spans: Float64Array } | { ok: false; reason: string }

/** The whole recording, a fresh array each call (a typed array with elements cannot be frozen). */
export const wholeRecording = (): Float64Array => Float64Array.of(-Infinity, Infinity)

/** Covered time from time 0 (or the range's first start) to recording time `t`: the gaps between spans left out. */
export function coveredTime(spans: ArrayLike<number>, t: number): number {
  let covered = 0
  for (let i = 0; i < spans.length; i += 2) {
    const start = Math.max(spans[i], 0)
    if (t <= start) break
    covered += Math.min(t, spans[i + 1]) - start
  }
  return covered
}

/** A recording time inside the spans: itself, or between two spans the next one's start, past the last its end. */
export function intoSpans(spans: ArrayLike<number>, t: number): number {
  for (let i = 0; i < spans.length; i += 2) {
    if (t < Math.max(spans[i], 0)) return Math.max(spans[i], 0)
    if (t <= spans[i + 1]) return t
  }
  return spans.length > 0 ? spans[spans.length - 1] : t
}

/**
 * The recorded time a range covers, summed over its spans: each from time 0
 * at the earliest to `recordingEnd` at the latest. The denominator of every
 * share of time: time after the recording ended was not recorded, so it is
 * not time without fixations.
 */
export function coveredLength(spans: ArrayLike<number>, recordingEnd: number): number {
  let covered = 0
  for (let i = 0; i < spans.length; i += 2) {
    const length = Math.min(spans[i + 1], recordingEnd) - Math.max(spans[i], 0)
    if (length > 0) covered += length
  }
  return covered
}

/** Whether a range is anchored on events at all. */
export const usesEvents = (range: TimeRange): boolean => !!(range.startEvent || range.endEvent)

/** One occurrence of an anchor in a recording, its onset and end in ms. */
export interface Occurrence {
  onset: number
  end: number
}

/** The occurrences of an anchor in one recording, by onset, and whether pairing left them undefined there. */
export interface AnchorOccurrences {
  occurrences: Occurrence[]
  /** An interval channel of the name skipped a marker in pairing on this recording's rows. */
  unpaired: boolean
}

/**
 * The occurrences of the channel of that name in one recording, by onset, each
 * with its onset and end in ms, and whether an interval part of the name
 * skipped a marker on the recording's rows (see `IntervalDerivation`): then its
 * occurrences have no defined extent there.
 */
export function eventOccurrences(engine: DataEngine, stimulusId: number, participantId: number, name: string): AnchorOccurrences {
  const wanted = name.trim()
  const view = engine.events
  const meta = engine.metadata
  const occurrences: Occurrence[] = []
  let unpaired = false
  if (!view || !meta) return { occurrences, unpaired }
  for (const channel of getEventChannels(engine, stimulusId)) {
    if (channel.name.trim() !== wanted) continue
    const found = view.occurrences(stimulusId, channel.id, participantId)
    for (let i = 0; i < found.length; i += 2) occurrences.push({ onset: found[i], end: found[i] + found[i + 1] })
    if (!unpaired) unpaired = skippedOnRecording(engine, stimulusId, participantId, channel.id)
  }
  occurrences.sort((a, b) => a.onset - b.onset)
  return { occurrences, unpaired }
}

/** Whether an interval part of the channel item skipped a marker on a row of the recording's items. */
function skippedOnRecording(engine: DataEngine, stimulusId: number, participantId: number, channelItem: number): boolean {
  const meta = engine.metadata
  const intervals = engine.intervals
  if (!meta || intervals.byPart.size === 0) return false
  const parts = meta.channels.partsOf(channelItem).filter(part => intervals.byPart.has(part))
  if (parts.length === 0) return false
  const stimuli = meta.stimuli.partsOf(meta.stimuli.partItem[stimulusId])
  const participants = meta.participants.partsOf(meta.participants.partItem[participantId])
  return parts.some(part => stimuli.some(s => participants.some(p => intervals.unpaired(part, s, p))))
}

/** The occurrences a bound counts: of the event, or (`shown`) the spans the AOI of that name is shown (always paired). */
export const anchorOccurrences = (
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  name: string,
  shown: boolean | undefined
): AnchorOccurrences =>
  shown
    ? { occurrences: shownOccurrences(engine, stimulusId, participantId, name), unpaired: false }
    : eventOccurrences(engine, stimulusId, participantId, name)

/** A bound's anchor as text names it: the event, or `Menu shown` for the spans an AOI is shown. */
export const anchorName = (name: string, shown: boolean | undefined): string => (shown ? `${name.trim()} shown` : name)

/** `2nd`, `3rd`, `11th`, `last`, `every`; the first is unnamed (it is the default). */
export function occurrenceWord(n: number | undefined): string {
  if (n === undefined || n === 1) return ''
  if (n === -1) return 'last'
  if (n === 0) return 'every'
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

/**
 * A bound's anchor as figure text, in the eye-tracking terms: `Task start`,
 * `2nd Question`, `last Answer`; the end of an occurrence is `end of` it
 * (`end of GIS visible`), and `onset` is named where the end of the same
 * occurrence pairs with it. An end bound counts after the start, so its first
 * is the `next` and its n-th the `2nd following`.
 */
export function anchorTerm(
  event: string,
  occurrence?: number,
  point?: EventPoint,
  opts: { following?: boolean; onset?: boolean } = {}
): string {
  const n = occurrence ?? 1
  const word = opts.following ? (n === -1 ? 'last' : n === 1 ? 'next' : `${occurrenceWord(n)} following`) : occurrenceWord(n)
  const named = `${word ? `${word} ` : ''}${event.trim()}`
  return point === 'end' ? `end of ${named}` : opts.onset ? `${named} onset` : named
}

/**
 * Whether the end is at the start's own occurrence: the same event, its first
 * occurrence (no other asked for), at the end of it, or at the same point with
 * a larger shift. Then `resolveRange` takes the end from that occurrence,
 * never from a search, and the end is named as it (`end of GIS visible`,
 * `Task start + 2000 ms`), never as a "next" one. The same point without a
 * larger shift ("Response → Response") is the next occurrence.
 */
export function endIsSameOccurrence(range: TimeRange): boolean {
  const start = range.startEvent?.trim()
  if (!start || start !== range.endEvent?.trim() || !range.startShown !== !range.endShown || (range.endOccurrence ?? 1) !== 1) return false
  const startPoint = range.startPoint ?? 'onset'
  const endPoint = range.endPoint ?? 'onset'
  if (startPoint === 'onset' && endPoint === 'end') return true
  return startPoint === endPoint && (finiteBound(range.end) ?? 0) > (finiteBound(range.start) ?? 0)
}

/**
 * Whether a range is exactly "during" one occurrence of a lasting event: from
 * its onset to the end of that same occurrence, with no offsets (the end's
 * first occurrence after the start is the start's own). THE test every wording
 * of a range uses (pane summary, axis title, End at menu), so the
 * rule lives once.
 */
export function isDuring(range: TimeRange): boolean {
  const start = range.startEvent?.trim()
  return (
    !!start &&
    start === range.endEvent?.trim() &&
    !range.startShown === !range.endShown &&
    (range.startPoint ?? 'onset') === 'onset' &&
    range.endPoint === 'end' &&
    (range.endOccurrence ?? 1) === 1 &&
    !finiteBound(range.start) &&
    !finiteBound(range.end)
  )
}

/** The range during a lasting event: from each chosen occurrence's onset to its own end (`isDuring`); occurrence as `TimeRange.startOccurrence`. */
export const duringRange = (name: string, occurrence: number): TimeRange => ({
  startEvent: name,
  startOccurrence: occurrence,
  startPoint: 'onset',
  endEvent: name,
  endPoint: 'end',
})

/**
 * A range during a lasting event in words: `During Task 3` over every occurrence,
 * `During 1st Task 3`, `During last Task 3` over one; `null` for any other
 * range. One wording for the pane and a table's `Time_Range`.
 */
export function duringText(range: TimeRange): string | null {
  if (!range.startEvent || !isDuring(range)) return null
  const name = anchorName(range.startEvent, range.startShown).trim()
  const n = range.startOccurrence ?? 1
  return `During ${n === 0 ? name : `${nthWord(n)} ${name}`}`
}

/** A non-finite bound is absent: the engine and the labels both read it this way. */
export const finiteBound = (v: number | undefined): number | undefined => (Number.isFinite(v) ? v : undefined)

/** Scratch the resolution writes spans into, grown to the largest recording and reused. */
let scratch = new Float64Array(16)

function scratchFor(pairs: number): Float64Array {
  if (scratch.length < pairs * 2) scratch = new Float64Array(Math.max(pairs * 2, scratch.length * 2))
  return scratch
}

/** `1st`, `2nd`, `last`, `every`: an occurrence named on its own, as a reason or an option says it. */
export const nthWord = (n: number): string => (n === 1 ? '1st' : occurrenceWord(n))

/** Why a recording has no range when the range lies after its end. */
export const ENDED_BEFORE = 'recording ended before the range'

/**
 * The range of one recording, cut to its recorded part `[0, end]`. See the
 * module comment for how the bounds resolve.
 */
export function resolveRange(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  range: TimeRange
): RecordingRange {
  const resolved = resolveBounds(engine, stimulusId, participantId, range)
  return resolved.ok ? withinRecording(resolved.spans, getParticipantEndTime(engine, stimulusId, participantId)) : resolved
}

/** `spans` cut to `[0, end]`: what is left of them, or no range when nothing is. */
function withinRecording(spans: Float64Array, end: number): RecordingRange {
  let n = 0
  const out = new Float64Array(spans.length)
  for (let i = 0; i < spans.length; i += 2) {
    const start = Math.max(spans[i], 0)
    const stop = Math.min(spans[i + 1], end)
    if (stop <= start) continue
    out[n++] = start
    out[n++] = stop
  }
  return n > 0 ? { ok: true, spans: out.slice(0, n) } : { ok: false, reason: ENDED_BEFORE }
}

/** The range's spans from its bounds alone, before the cut to the recording. */
function resolveBounds(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  range: TimeRange
): RecordingRange {
  const at = (o: Occurrence, point: EventPoint | undefined) => (point === 'end' ? o.end : o.onset)
  const pick = <T>(list: T[], occurrence: number | undefined): T | undefined =>
    occurrence === -1 ? list.at(-1) : list[(occurrence ?? 1) - 1]

  const startOffset = finiteBound(range.start) ?? 0
  const endOffset = finiteBound(range.end) ?? 0
  const msEnd = !range.endEvent && endOffset > 0
  if (!range.startEvent && !range.endEvent && !msEnd && startOffset <= 0) return { ok: true, spans: wholeRecording() }

  // Starts, in order of onset.
  let starts: Occurrence[] = []
  const startName = range.startEvent ? anchorName(range.startEvent, range.startShown) : ''
  const every = !!range.startEvent && range.startOccurrence === 0
  if (range.startEvent) {
    const anchor = anchorOccurrences(engine, stimulusId, participantId, range.startEvent, range.startShown)
    if (anchor.unpaired) return { ok: false, reason: `no ${startName.trim()}` }
    if (every) {
      if (anchor.occurrences.length === 0) return { ok: false, reason: `no ${startName.trim()}` }
      starts = anchor.occurrences
      // By onset; from their offsets, overlapping occurrences can end out of
      // order, and the join below needs the starts ascending.
      if (range.startPoint === 'end') starts.sort((a, b) => a.end - b.end)
    } else {
      const occurrence = pick(anchor.occurrences, range.startOccurrence)
      if (!occurrence) return { ok: false, reason: `no ${anchorTerm(startName, range.startOccurrence)}` }
      starts = [occurrence]
    }
  }
  const own = endIsSameOccurrence(range)
  let ends: Occurrence[] = []
  if (range.endEvent && !own) {
    const anchor = anchorOccurrences(engine, stimulusId, participantId, range.endEvent, range.endShown)
    if (anchor.unpaired) return { ok: false, reason: `no ${anchorName(range.endEvent, range.endShown).trim()}` }
    ends = anchor.occurrences
  }
  const count = Math.max(1, starts.length)
  const out = scratchFor(count)
  let n = 0
  let inverted = false
  for (let k = 0; k < count; k++) {
    const occurrence = starts[k]
    const asked = (occurrence ? at(occurrence, range.startPoint) : 0) + startOffset
    const spanStart = Math.max(0, asked)
    let spanEnd = Infinity
    if (own && occurrence) {
      // The end of the start's own occurrence: no search, so a close next one never ends it.
      spanEnd = at(occurrence, range.endPoint) + endOffset
      if (!(spanEnd > spanStart)) {
        // An occurrence of 0 ms gives no time; an end before the start is said if nothing is left.
        if (occurrence.end !== occurrence.onset) inverted = true
        continue
      }
    } else if (range.endEvent) {
      // Only what falls after this span's start can end it.
      const after = ends.filter(o => at(o, range.endPoint) + endOffset > spanStart)
      const end = pick(after, range.endOccurrence)
      if (!end) {
        const term = anchorTerm(anchorName(range.endEvent, range.endShown), range.endOccurrence, range.endPoint)
        return { ok: false, reason: every ? `no ${term} after the ${nthWord(k + 1)} ${startName.trim()}` : `no ${term} after the start` }
      }
      spanEnd = at(end, range.endPoint) + endOffset
    } else if (msEnd) {
      if (!(endOffset > spanStart)) return { ok: false, reason: 'the end before the start' }
      spanEnd = endOffset
    }
    // A 0 ms span covers no time.
    if (spanEnd === spanStart) continue
    if (n > 0 && spanStart < out[n * 2 - 1]) {
      // Overlapping occurrences are joined: their union counts once.
      if (spanEnd > out[n * 2 - 1]) out[n * 2 - 1] = spanEnd
      continue
    }
    out[n * 2] = spanStart
    out[n * 2 + 1] = spanEnd
    n++
  }
  if (n === 0) {
    if (inverted) return { ok: false, reason: 'the end before the start' }
    return { ok: false, reason: `${(startName || range.endEvent || '').trim()} lasts 0 ms` }
  }
  return { ok: true, spans: out.slice(0, n * 2) }
}

/** Recordings left out for having no range, and the first reason. */
export interface LeftOut {
  count: number
  reason: string
}

/**
 * The ranges of several participants on one stimulus, packed: those with a
 * range, in order, participant i's spans at `spans[2 * offsets[i] .. 2 *
 * offsets[i + 1])`; how many have none, with the first reason (said by
 * every view, never silent).
 */
export interface Ranges {
  participantIds: number[]
  /** Participants + 1, in pairs (span counts). */
  offsets: Uint32Array
  spans: Float64Array
  leftOut?: LeftOut
}

/** The spans of the `index`-th participant of `ranges`: a view, never a copy. */
export const spansAt = (ranges: Ranges, index: number): Float64Array =>
  ranges.spans.subarray(ranges.offsets[index] * 2, ranges.offsets[index + 1] * 2)

/** Every participant over one shared span `[start, end)`; the whole recording by default. */
export function sharedRanges(participantIds: readonly number[], start = -Infinity, end = Infinity): Ranges {
  const spans = new Float64Array(participantIds.length * 2)
  const offsets = new Uint32Array(participantIds.length + 1)
  for (let i = 0; i < participantIds.length; i++) {
    spans[i * 2] = start
    spans[i * 2 + 1] = end
    offsets[i + 1] = i + 1
  }
  return { participantIds: [...participantIds], offsets, spans }
}

/** THE loop every plot and export runs over its participants: their ranges on one stimulus. */
export function resolveRanges(
  engine: DataEngine,
  stimulusId: number,
  participantIds: readonly number[],
  range: TimeRange
): Ranges {
  const kept: number[] = []
  const offsets: number[] = [0]
  let packed = new Float64Array(Math.max(2, participantIds.length * 2))
  let length = 0
  let leftOut: LeftOut | undefined
  for (const participantId of participantIds) {
    const resolved = resolveRange(engine, stimulusId, participantId, range)
    if (!resolved.ok) {
      leftOut = { count: (leftOut?.count ?? 0) + 1, reason: leftOut?.reason ?? resolved.reason }
      continue
    }
    if (length + resolved.spans.length > packed.length) {
      const grown = new Float64Array(Math.max(packed.length * 2, length + resolved.spans.length))
      grown.set(packed.subarray(0, length))
      packed = grown
    }
    packed.set(resolved.spans, length)
    length += resolved.spans.length
    kept.push(participantId)
    offsets.push(length / 2)
  }
  return {
    participantIds: kept,
    offsets: Uint32Array.from(offsets),
    spans: packed.slice(0, length),
    ...(leftOut ? { leftOut } : {}),
  }
}

/** A relative time in figure text: `0`, `200`, `−500` (the unit follows it). */
export const relMs = (v: number): string => {
  return typographicMinus(String(roundHalfAway(v)))
}

/** A recording-ms bound as `200 ms`; a bound that rounds to 0 ms (or is absent) is `null`. */
export const recordingMsText = (v: number | undefined): string | null => {
  if (v === undefined || !Number.isFinite(v)) return null
  const rounded = relMs(v)
  return rounded === '0' ? null : `${rounded} ms`
}

/** An anchor term with its ms offset: `Task start + 200 ms`; an offset that rounds to 0 ms prints none. */
export const offsetText = (term: string, ms: number | undefined): string => {
  const signed = recordingMsText(ms)
  if (!signed) return term
  return `${term} ${signed.startsWith('−') ? `− ${signed.slice(1)}` : `+ ${signed}`}`
}

/**
 * A range with an event bound as figure text, in interval notation on recording
 * time: `t ≥ Task start`, `t ∈ [Task start, next Response]`, `t ∈ 1st GIS
 * visible` (one occurrence, onset to end), `t ∈ every Task 3` (each
 * occurrence), `t ∈ [Task start − 500 ms, Task start]`.
 * `null` for a range without events (plain ms ranges keep their own wording).
 * The one wording of event ranges, for plot titles, the codebook and the CLI.
 */
export function eventRangeText(range: TimeRange): string | null {
  if (!usesEvents(range)) return null
  const startName = range.startEvent ? anchorName(range.startEvent, range.startShown) : null
  const endName = range.endEvent ? anchorName(range.endEvent, range.endShown) : null
  // A lasting event may occur more than once, so its first occurrence is named, beside `every`.
  if (isDuring(range) && startName) return `t ∈ ${(range.startOccurrence ?? 1) === 1 ? `1st ${startName.trim()}` : anchorTerm(startName, range.startOccurrence)}`
  const same = endIsSameOccurrence(range)
  const paired = same && range.endPoint === 'end'
  const start = startName
    ? offsetText(anchorTerm(startName, range.startOccurrence, range.startPoint, { onset: paired }), range.start)
    : recordingMsText(range.start)
  const end = endName
    ? offsetText(
        same
          ? anchorTerm(endName, range.startOccurrence, range.endPoint)
          : anchorTerm(endName, range.endOccurrence, range.endPoint, { following: true }),
        range.end
      )
    : recordingMsText(range.end)
  if (!end) return `t ≥ ${start}`
  if (!start) return `t ≤ ${end}`
  return `t ∈ [${start}, ${end}]`
}
