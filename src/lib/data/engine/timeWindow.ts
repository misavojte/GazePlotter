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

/** A bound's event in words: `Question`, `2nd Question`, `GIS visible (end)`. */
export function anchorText(event: string, occurrence?: number, point?: EventPoint): string {
  const word = occurrenceWord(occurrence)
  return `${word ? `${word} ` : ''}${event.trim()}${point === 'end' ? ' (end)' : ''}`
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
    !range.start &&
    !range.end
  )
}

/** A "during" range in words, from `prefix`: `t during GIS visible`, `During 2nd GIS visible`. */
export const duringText = (range: TimeRange, prefix = 't during'): string =>
  `${prefix} ${anchorText(range.startEvent ?? '', range.startOccurrence)}`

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

  let timeStart = range.start ?? 0
  if (range.startEvent) {
    const all = eventOccurrences(engine, stimulusId, participantId, range.startEvent)
    const occurrence = pick(all, range.startOccurrence)
    if (!occurrence) return { ok: false, reason: `no ${anchorText(range.startEvent, range.startOccurrence)}` }
    timeStart = at(occurrence, range.startPoint) + (range.start ?? 0)
  }
  timeStart = Math.max(0, timeStart)

  let timeEnd = range.end ?? 0
  if (range.endEvent) {
    // Only what falls after the start can end the window.
    const offset = range.end ?? 0
    const after = eventOccurrences(engine, stimulusId, participantId, range.endEvent).filter(
      o => at(o, range.endPoint) + offset > timeStart
    )
    const occurrence = pick(after, range.endOccurrence)
    if (!occurrence) return { ok: false, reason: `no ${anchorText(range.endEvent, range.endOccurrence, range.endPoint)} after the start` }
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

/** The qualifier saying who was left out, or `null`. */
export const leftOutQualifier = (leftOut: LeftOut | undefined): string | null =>
  leftOut ? `${leftOut.count} left out: ${leftOut.reason}` : null

/**
 * A range with an event bound, in words: `t ∈ [2nd Task start +200 ms,
 * Response]`, or `t during GIS visible` for one occurrence's own span
 * (`isDuring`). `null` for a range without events (each view words those its
 * own way). The one wording of event ranges, for plot subtitles and the
 * codebook alike.
 */
export function eventRangeText(range: TimeRange): string | null {
  if (!usesEvents(range)) return null
  if (isDuring(range)) return duringText(range)
  const bound = (event: string | undefined, occurrence: number | undefined, point: EventPoint | undefined, ms: number, open: string) => {
    const v = Math.round(ms)
    if (!event) return v ? `${v} ms` : open
    const name = anchorText(event, occurrence, point)
    return v ? `${name} ${v > 0 ? '+' : '−'}${Math.abs(v)} ms` : name
  }
  return `t ∈ [${bound(range.startEvent, range.startOccurrence, range.startPoint, range.start ?? 0, '0')}, ${bound(range.endEvent, range.endOccurrence, range.endPoint, range.end ?? 0, 'end')}]`
}
