/**
 * THE time window of one trial (participant × stimulus): a time range whose
 * bounds are either milliseconds from time 0 or an offset from an event
 * occurrence. Every consumer that turns a plot's or an export's time range into
 * a scan scope goes through `resolveTimeWindow`; none reads the bounds itself.
 *
 * An event bound names a channel (by displayed name, trimmed, as every name
 * reference; channels of one displayed name are one), an occurrence (the n-th
 * by onset, or the last) and a point of it (its onset or its end), plus an
 * offset in ms. The two bounds are resolved in order:
 *
 *   - the START counts occurrences from time 0;
 *   - the END counts only occurrences whose point + offset falls AFTER the
 *     window's start. So "Task start → Response" ends at the first Response
 *     after Task start (an earlier one is not the answer to this task),
 *     "GIS visible → GIS visible (end)" is exactly while it was visible (the
 *     same occurrence), and "Task start → Task start +2000" is two seconds of
 *     the same occurrence.
 *
 * A trial without the occurrence asked for has no window, with the reason:
 * never a silent fallback to the whole recording.
 */
import type { DataEngine } from './dataEngine.svelte'
import { roundHalfAway } from '$lib/shared/math'
import { typographicMinus } from '$lib/shared/format'
import { getEventChannels } from './selectors/eventDataSelectors'

/** Which point of an occurrence a bound is at. */
export type EventPoint = 'onset' | 'end'

/** A time range as settings hold it. Without an event, `start`/`end` are ms
 *  from time 0 and `end` 0 is open (the end of the recording). With an event,
 *  they are ms from that occurrence's point, and may be negative.
 *  `…Occurrence`: 1-based, -1 = the last (default 1); `…Point`: default onset. */
export interface TimeRange {
  start?: number
  end?: number
  startEvent?: string
  endEvent?: string
  startOccurrence?: number
  endOccurrence?: number
  startPoint?: EventPoint
  endPoint?: EventPoint
}

/** A trial's window as the engine's scope takes it, or why it has none. */
export type TrialWindow =
  | { ok: true; timeStart: number; timeEnd: number }
  | { ok: false; reason: string }

/** Whether a range is anchored on events at all. */
export const usesEvents = (range: TimeRange): boolean => !!(range.startEvent || range.endEvent)

/** The occurrences of the channel of that displayed name in one trial, by
 *  onset (ties keep channel order), each with its onset and end in ms. */
export function eventOccurrences(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  name: string
): { onset: number; end: number }[] {
  const wanted = name.trim()
  const reader = engine.getEventReader()
  const found: { onset: number; end: number }[] = []
  for (const channel of getEventChannels(engine, stimulusId)) {
    if (channel.displayedName.trim() !== wanted) continue
    const occurrences = reader.getOccurrences(stimulusId, channel.id, participantId)
    for (let i = 0; i < occurrences.length; i += 2)
      found.push({ onset: occurrences[i], end: occurrences[i] + occurrences[i + 1] })
  }
  return found.sort((a, b) => a.onset - b.onset)
}

/** First onset (ms) of the channel in one trial, or `null` when it has none. */
export function eventOnset(engine: DataEngine, stimulusId: number, participantId: number, name: string): number | null {
  return eventOccurrences(engine, stimulusId, participantId, name)[0]?.onset ?? null
}

/** `2nd`, `3rd`, `11th`, `last`; the first is unnamed (it is the default). */
export function occurrenceWord(n: number | undefined): string {
  if (n === undefined || n === 1) return ''
  if (n === -1) return 'last'
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

/**
 * A bound's anchor as figure text, in the eye-tracking terms: `Task start`,
 * `2nd Question`, `last Answer`; the end of an occurrence is its `offset`
 * (`GIS visible offset`), and `onset` is named where an offset of the same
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
  const suffix = point === 'end' ? ' offset' : opts.onset ? ' onset' : ''
  return `${word ? `${word} ` : ''}${event.trim()}${suffix}`
}

/**
 * Whether the end resolves to the start's own occurrence: the same event, its
 * first occurrence after the start, at the offset of it, or at the same point
 * later. Then the end is named as that occurrence (`GIS visible offset`,
 * `Task start + 2000 ms`), never as a "next" one.
 */
export function endIsSameOccurrence(range: TimeRange): boolean {
  const start = range.startEvent?.trim()
  if (!start || start !== range.endEvent?.trim() || (range.endOccurrence ?? 1) !== 1) return false
  const startPoint = range.startPoint ?? 'onset'
  const endPoint = range.endPoint ?? 'onset'
  if (startPoint === 'onset' && endPoint === 'end') return true
  return startPoint === endPoint && (finiteBound(range.end) ?? 0) > (finiteBound(range.start) ?? 0)
}

/**
 * Whether a range is exactly "during" one occurrence of an interval event: from
 * its onset to the end of that same occurrence, with no offsets (the end's
 * first occurrence after the start is the start's own). THE test every wording
 * of a range uses (subtitle, pane summary, axis title, End at menu), so the
 * rule lives once.
 */
export function isDuring(range: TimeRange): boolean {
  const start = range.startEvent?.trim()
  return (
    !!start &&
    start === range.endEvent?.trim() &&
    (range.startPoint ?? 'onset') === 'onset' &&
    range.endPoint === 'end' &&
    (range.endOccurrence ?? 1) === 1 &&
    !finiteBound(range.start) &&
    !finiteBound(range.end)
  )
}


/** A non-finite bound is absent: the engine and the labels both read it this way. */
export const finiteBound = (v: number | undefined): number | undefined => (Number.isFinite(v) ? v : undefined)

/**
 * The window of one trial. A window that would start before time 0 starts at
 * 0. See the module comment for how the bounds resolve.
 */
export function resolveTimeWindow(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  range: TimeRange
): TrialWindow {
  const at = (o: { onset: number; end: number }, point: EventPoint | undefined) => (point === 'end' ? o.end : o.onset)
  const pick = <T>(list: T[], occurrence: number | undefined): T | undefined =>
    occurrence === -1 ? list.at(-1) : list[(occurrence ?? 1) - 1]

  const startOffset = finiteBound(range.start) ?? 0
  const endOffset = finiteBound(range.end) ?? 0
  let timeStart = startOffset
  if (range.startEvent) {
    const all = eventOccurrences(engine, stimulusId, participantId, range.startEvent)
    const occurrence = pick(all, range.startOccurrence)
    if (!occurrence) return { ok: false, reason: `no ${anchorTerm(range.startEvent, range.startOccurrence)}` }
    timeStart = at(occurrence, range.startPoint) + startOffset
  }
  timeStart = Math.max(0, timeStart)

  let timeEnd = endOffset
  if (range.endEvent) {
    // Only what falls after the start can end the window.
    const offset = endOffset
    const after = eventOccurrences(engine, stimulusId, participantId, range.endEvent).filter(
      o => at(o, range.endPoint) + offset > timeStart
    )
    const occurrence = pick(after, range.endOccurrence)
    if (!occurrence) return { ok: false, reason: `no ${anchorTerm(range.endEvent, range.endOccurrence, range.endPoint)} after the start` }
    timeEnd = at(occurrence, range.endPoint) + offset
  } else if (timeEnd > 0 && !(timeEnd > timeStart)) {
    return { ok: false, reason: 'the end before the start' }
  }
  return { ok: true, timeStart, timeEnd }
}

/** Participants left out for having no window, and the first reason. */
export interface LeftOut {
  count: number
  reason: string
}

/**
 * The windows of several participants on one stimulus: those with a window, in
 * order, each with it, and how many have none (said by every view, never
 * silent). THE loop every plot and export runs over its participants.
 */
export function resolveWindows(
  engine: DataEngine,
  stimulusId: number,
  participantIds: readonly number[],
  range: TimeRange
): { participantIds: number[]; windows: { timeStart: number; timeEnd: number }[]; leftOut?: LeftOut } {
  const kept: number[] = []
  const windows: { timeStart: number; timeEnd: number }[] = []
  let leftOut: LeftOut | undefined
  for (const participantId of participantIds) {
    const window = resolveTimeWindow(engine, stimulusId, participantId, range)
    if (window.ok) {
      kept.push(participantId)
      windows.push({ timeStart: window.timeStart, timeEnd: window.timeEnd })
    } else leftOut = { count: (leftOut?.count ?? 0) + 1, reason: leftOut?.reason ?? window.reason }
  }
  return { participantIds: kept, windows, ...(leftOut ? { leftOut } : {}) }
}

/**
 * Who a time range left out, as a fact about the sample (the plot's subtitle,
 * beside its participants; never in an axis title): "2 without Task start",
 * or for any other reason "2 left out (the end before the start)".
 */
export const leftOutLabel = (leftOut: LeftOut | undefined): string | undefined => {
  if (!leftOut) return undefined
  const missing = /^no (.+)$/.exec(leftOut.reason)
  return missing ? `${leftOut.count} without ${missing[1]}` : `${leftOut.count} left out (${leftOut.reason})`
}

/** A relative time in figure text: `0`, `200`, `−500` (the unit follows the interval). */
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
 * time: `t ≥ Task start`, `t ∈ [Task start, next Response]`, `t ∈ GIS visible`
 * (one occurrence, onset to offset), `t ∈ [Task start − 500 ms, Task start]`.
 * `null` for a range without events (plain ms ranges keep their own wording).
 * The one wording of event ranges, for plot titles, the codebook and the CLI.
 */
export function eventRangeText(range: TimeRange): string | null {
  if (!usesEvents(range)) return null
  if (isDuring(range)) return `t ∈ ${anchorTerm(range.startEvent!, range.startOccurrence)}`
  const same = endIsSameOccurrence(range)
  const paired = same && range.endPoint === 'end'
  const start = range.startEvent
    ? offsetText(anchorTerm(range.startEvent, range.startOccurrence, range.startPoint, { onset: paired }), range.start)
    : recordingMsText(range.start)
  const end = range.endEvent
    ? offsetText(
        same
          ? anchorTerm(range.endEvent, range.startOccurrence, range.endPoint)
          : anchorTerm(range.endEvent, range.endOccurrence, range.endPoint, { following: true }),
        range.end
      )
    : recordingMsText(range.end)
  if (!end) return `t ≥ ${start}`
  if (!start) return `t ≤ ${end}`
  return `t ∈ [${start}, ${end}]`
}
