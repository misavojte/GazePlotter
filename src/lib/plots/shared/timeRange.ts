import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getEventChannels } from '$lib/data/engine/selectors/eventDataSelectors'
import { getNumberOfFixations, getParticipantsIds } from '$lib/data/engine'
import { getStimulus } from '$lib/data/engine/selectors/entitySelectors'
import type { SelectOption } from '$lib/shared/components/select'
import {
  anchorTerm,
  endIsSameOccurrence,
  eventRangeText,
  eventOccurrences,
  finiteBound,
  isDuring,
  occurrenceWord,
  offsetText,
  recordingMsText,
  relMs,
  resolveTimeWindow,
  resolveWindows,
  type EventPoint,
  type LeftOut,
  type TimeRange,
} from '$lib/data/engine/timeWindow'
import { roundHalfAway } from '$lib/shared/math'
import { timeRangeQualifier } from './labels'
import type { PlotPlaceholderContent } from './drawCanvasPlaceholder'

/**
 * The time range every plot with one keeps in its settings. Without an event,
 * `timelineStart`/`timelineEnd` are ms from time 0 (end 0 = the end of the
 * recording); with `timelineStartEvent`/`timelineEndEvent`, they are offsets
 * from an occurrence of that event in each trial: the n-th (`…Occurrence`,
 * 1-based, -1 = last; default the first) at its onset or end (`…Point`). The
 * end counts only occurrences after the start (see `resolveTimeWindow`).
 */
export type TimelineRangeSettings = {
  timelineStart?: number
  timelineEnd?: number
  timelineStartEvent?: string
  timelineEndEvent?: string
  timelineStartOccurrence?: number
  timelineEndOccurrence?: number
  timelineStartPoint?: EventPoint
  timelineEndPoint?: EventPoint
}

/** Onset or end of the occurrence: the end makes an interval event a window of its own. */
export const POINT_OPTIONS = [
  { value: 'onset', label: 'Onset', detail: 'When it began' },
  { value: 'end', label: 'Offset', detail: 'When it ended' },
]

/** More than this many occurrences of one event in a trial are reached as "Last". */
const MAX_LISTED_OCCURRENCES = 20

/**
 * The occurrences a bound can pick, from the data: 1st up to the most any
 * recorded trial of these stimuli has (at most 20), then Last. A note appears
 * only as a warning: a start occurrence some trials lack says how many
 * ("Missing in 2 of 13 trials"), so a choice that leaves trials out shows
 * before it is made. An end counts after each trial's own start, so it has no
 * fixed count and no note. A chosen occurrence no trial has stays listed,
 * marked, so it can be seen and changed.
 */
export function occurrenceOptions(
  engine: DataEngine,
  stimulusIds: readonly number[],
  event: string,
  bound: 'start' | 'end',
  current?: number
): SelectOption[] {
  const counts: number[] = []
  for (const stimulusId of stimulusIds)
    for (const participantId of getParticipantsIds(engine, {}, stimulusId)) {
      if (getNumberOfFixations(engine, stimulusId, participantId) === 0) continue
      counts.push(event ? eventOccurrences(engine, stimulusId, participantId, event).length : 0)
    }
  const trials = counts.length
  const most = Math.min(Math.max(1, ...counts), MAX_LISTED_OCCURRENCES)
  // Ordinals throughout ("1st", "2nd", "Last"), as the summary writes them.
  const label = (n: number) => (n === 1 ? '1st' : n === -1 ? 'Last' : occurrenceWord(n))
  const detail = (n: number) => {
    if (bound === 'end') return {}
    const missing = counts.filter(c => c < n).length
    return missing > 0 ? { detail: `Missing in ${missing} of ${trials} trials` } : {}
  }
  const options: SelectOption[] = Array.from({ length: most }, (_, i) => i + 1).map(n => ({
    value: String(n),
    label: label(n),
    ...detail(n),
  }))
  if (current !== undefined && current > most)
    options.push({ value: String(current), label: label(current), detail: 'Missing in every trial' })
  options.push({ value: '-1', label: 'Last', ...detail(1) })
  return options
}

/** What a range bound can count from, for some stimuli (the plot pane and the Metric Data export). */
export interface RangeSources {
  /** `Time` (value '') and the event channels by displayed name, each partial one
   *  with its coverage, plus any event a bound names that these stimuli lack. */
  options: SelectOption[]
  /** Whether any of the stimuli has an event channel. */
  hasEvents: boolean
  /** Without any: the state, naming the stimuli, and what events would add,
   *  for the metric export's note (never a menu row). The pane shows its own
   *  static "No events" row. */
  note: string | null
}

/**
 * The sources of a range bound. A source menu with only `Time` has no choice,
 * so the callers show it only when `hasEvents` (or a bound already names an
 * event, to switch it back) and show `note` instead: information is text, never
 * a disabled menu row.
 */
export function rangeSources(
  engine: DataEngine,
  stimulusIds: readonly number[],
  boundEvents: readonly string[] = []
): RangeSources {
  const counts = new Map<string, number>()
  for (const id of stimulusIds) {
    for (const name of new Set(getEventChannels(engine, id).map(c => c.displayedName.trim())))
      counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const options: SelectOption[] = [
    { label: 'Time', value: '', detail: 'From time 0' },
    ...[...counts.entries()].map(([name, n]) => ({
      label: name,
      value: name,
      ...(n < stimulusIds.length ? { detail: `On ${n} of ${stimulusIds.length} stimuli` } : {}),
    })),
  ]
  for (const name of new Set(boundEvents.filter(e => e && !counts.has(e))))
    options.push({ label: name, value: name, detail: 'Not on these stimuli' })

  const where = stimulusIds.length === 1 ? getStimulus(engine, stimulusIds[0]).displayedName : 'these stimuli'
  const note =
    counts.size > 0
      ? null
      : `${engine.capabilities.event ? `No events on ${where}.` : 'No event data.'} An event (stimulus onset, a response, a GSR or HRV threshold) can start or end the range.`
  return { options, hasEvents: counts.size > 0, note }
}

// The End at value of "End of <event>": no event name starts with this control
// character, so it never collides with a plain event option.
const END_OF = '\u0001end-of:'

/** The End at menu's value for "End of <event>". */
export const endOfValue = (event: string): string => `${END_OF}${event}`

/** The event an End at value is "End of", or `null` for Time or a plain event. */
export const endOfEvent = (value: string): string | null => (value.startsWith(END_OF) ? value.slice(END_OF.length) : null)

/** Whether any occurrence of the event on these stimuli lasts (ends after its onset). */
function eventHasDuration(engine: DataEngine, stimulusIds: readonly number[], event: string): boolean {
  for (const stimulusId of stimulusIds)
    for (const participantId of getParticipantsIds(engine, {}, stimulusId))
      if (eventOccurrences(engine, stimulusId, participantId, event).some(o => o.end > o.onset)) return true
  return false
}

/**
 * The End at menu: the bound sources, led (when the start is an event that
 * lasts in the data) by "End of <start event>", the one-pick way to the span of
 * the start's own occurrence. Picking it sets what `isDuring` reads: the end
 * of the first occurrence after the start, offset 0.
 */
export function endSourceOptions(
  engine: DataEngine,
  stimulusIds: readonly number[],
  options: readonly SelectOption[],
  startEvent: string | undefined
): SelectOption[] {
  const event = startEvent?.trim()
  if (!event || !eventHasDuration(engine, stimulusIds, event)) return [...options]
  const shortcut: SelectOption = { value: endOfValue(event), label: `End of ${event}`, detail: 'While it lasts' }
  return [options[0], shortcut, ...options.slice(1)]
}

/** The End at menu's value for a range: "End of" while it is `isDuring`, else the end event or '' (Time). */
export const endSourceValue = (range: TimeRange): string =>
  isDuring(range) ? endOfValue(range.endEvent!.trim()) : (range.endEvent ?? '')

/** The settings' range in the engine's terms. */
export const timeRangeOf = (s: TimelineRangeSettings): TimeRange => ({
  start: s.timelineStart ?? 0,
  end: s.timelineEnd ?? 0,
  startEvent: s.timelineStartEvent || undefined,
  endEvent: s.timelineEndEvent || undefined,
  startOccurrence: s.timelineStartOccurrence,
  endOccurrence: s.timelineEndOccurrence,
  startPoint: s.timelineStartPoint,
  endPoint: s.timelineEndPoint,
})

/** Just the range fields of some settings, for a result that carries its range. */
export const rangeFields = (s: TimelineRangeSettings): TimelineRangeSettings => ({
  timelineStart: s.timelineStart,
  timelineEnd: s.timelineEnd,
  timelineStartEvent: s.timelineStartEvent,
  timelineEndEvent: s.timelineEndEvent,
  timelineStartOccurrence: s.timelineStartOccurrence,
  timelineEndOccurrence: s.timelineEndOccurrence,
  timelineStartPoint: s.timelineStartPoint,
  timelineEndPoint: s.timelineEndPoint,
})

/** The subtitle qualifier of the settings' range, or `null` for the whole recording. */
export const rangeQualifierOf = (s: TimelineRangeSettings): string | null =>
  eventRangeText(timeRangeOf(s)) ?? timeRangeQualifier(s.timelineStart ?? 0, s.timelineEnd ?? 0)

/** Whether the settings' range has an event bound at either end. */
export const hasEventBound = (s: TimelineRangeSettings): boolean =>
  !!(s.timelineStartEvent?.trim() || s.timelineEndEvent?.trim())

/** The event a timeline plot is locked on (its start event), or `null`. */
export const lockEventOf = (s: TimelineRangeSettings): string | null => s.timelineStartEvent?.trim() || null

/** The empty state of a plot where no participant has a time window. */
export const noWindowMessage = (reason: string): string => `No participant has a time window here: ${reason}`

/** The same as a canvas placeholder, with the way out. */
export const noWindowPlaceholder = (reason: string): PlotPlaceholderContent => ({
  message: noWindowMessage(reason),
  steps: ['Pick another event or clear it in Time range'],
})

/**
 * The quantity of a time axis: elapsed time, or on an event-locked axis the
 * time from its anchor (`Time from Task start / ms`, `Time from GIS visible
 * onset / ms` where the window ends at that occurrence's offset).
 */
export function timeAxisQuantity(s: TimelineRangeSettings): string {
  const event = lockEventOf(s)
  if (!event) return 'Elapsed time / ms'
  const range = timeRangeOf(s)
  const paired = endIsSameOccurrence(range) && range.endPoint === 'end'
  return `Time from ${anchorTerm(event, s.timelineStartOccurrence, s.timelineStartPoint, { onset: paired })} / ms`
}

/**
 * The range qualifier beside a time axis. On an event-locked axis t is the
 * time from the anchor the quantity names, so the window is said in that t:
 * `t ∈ [0, next Response]`, `t ∈ [onset, offset]`, `t ∈ [−500, 0] ms`,
 * `t ≥ 200 ms`, and nothing for an open window from the anchor itself.
 * Elsewhere, the range on recording time (`rangeQualifierOf`).
 */
export function axisRangeQualifierOf(s: TimelineRangeSettings): string | null {
  if (!lockEventOf(s)) return rangeQualifierOf(s)
  const raw = timeRangeOf(s)
  // A non-finite bound is absent, cleaned once so every decision and print sees the same window.
  const range: TimeRange = {
    ...raw,
    start: finiteBound(raw.start),
    end: finiteBound(raw.end),
  }
  const start = range.start ?? 0
  if (isDuring(range)) return 't ∈ [onset, offset]'
  if (range.endEvent) {
    if (endIsSameOccurrence(range) && (range.endPoint ?? 'onset') === (range.startPoint ?? 'onset'))
      return `t ∈ [${relMs(start)}, ${relMs(range.end ?? 0)}] ms`
    const term = endIsSameOccurrence(range)
      ? 'offset'
      : anchorTerm(range.endEvent, range.endOccurrence, range.endPoint, { following: true })
    const end = offsetText(term, range.end)
    return `t ∈ [${roundHalfAway(start) ? `${relMs(start)} ms` : '0'}, ${end}]`
  }
  // An end in recording ms has no place on a time-from-event axis: said as such.
  const endMs = recordingMsText(range.end)
  const recordingEnd = endMs ? `, recording t ≤ ${endMs}` : ''
  return roundHalfAway(start) || recordingEnd ? `t ≥ ${relMs(start)} ms${recordingEnd}` : null
}

/** The rows of an EVENT-LOCKED timeline plot. */
export interface LockedRows {
  /** The participants with a window, in order. */
  participantIds: number[]
  /** Each one's window in recording ms (end 0 = open), as `resolveWindows`. */
  windows: { timeStart: number; timeEnd: number }[]
  /**
   * Each one's time 0 on the axis, in recording ms: the start event's point in
   * their trial (the occurrence and point the range names), else 0 (an axis of
   * recording time). A row is drawn at `t − anchor`, so every row lines up on
   * the event.
   */
  anchors: number[]
  leftOut?: LeftOut
}

/**
 * The rows of a timeline plot (Scarf, AOI Timeline, Metric Timeline) over an
 * event range: the windows every plot resolves, plus each row's anchor. A
 * participant without the event has no window and no row (`leftOut`).
 */
export function lockedRows(
  engine: DataEngine,
  stimulusId: number,
  participantIds: readonly number[],
  settings: TimelineRangeSettings
): LockedRows {
  const range = timeRangeOf(settings)
  const { participantIds: kept, windows, leftOut } = resolveWindows(engine, stimulusId, participantIds, range)
  // The anchor is the start bound at offset 0 with no end: the same occurrence
  // and point the window resolved (a kept participant has it).
  const anchorRange: TimeRange = { startEvent: range.startEvent, startOccurrence: range.startOccurrence, startPoint: range.startPoint }
  const anchors = kept.map(id => {
    if (!range.startEvent) return 0
    const at = resolveTimeWindow(engine, stimulusId, id, anchorRange)
    return at.ok ? at.timeStart : 0
  })
  return { participantIds: kept, windows, anchors, ...(leftOut ? { leftOut } : {}) }
}
