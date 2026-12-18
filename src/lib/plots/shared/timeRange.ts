import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois, getNumberOfFixations, getParticipantsIds } from '$lib/data/engine'
import { getStimulus } from '$lib/data/engine/selectors/entitySelectors'
import type { SelectOption } from '$lib/shared/components/select'
import { buildAoiSlots, partlyShownSlots } from '$lib/metrics/core/aoiSlots'
import { getMetric } from '$lib/metrics/core/defineMetric'
import { resolveInstance } from '$lib/metrics/instances'
import {
  anchorName,
  anchorOccurrences,
  anchorTerm,
  endIsSameOccurrence,
  eventRangeText,
  finiteBound,
  ENDED_BEFORE,
  isDuring,
  nthWord,
  occurrenceWord,
  offsetText,
  recordingMsText,
  relMs,
  resolveRange,
  resolveRanges,
  usesEvents,
  type EventPoint,
  type LeftOut,
  type Ranges,
  type TimeRange,
} from '$lib/data/engine/timeRange'
import { lastingEvents, stimulusEvents } from '$lib/data/engine/lastingEvents'
import { formatPlaybackTime } from '$lib/shared/format'
import { roundHalfAway } from '$lib/shared/math'
import { timeRangeQualifier } from './labels'
import type { PlotPlaceholderContent } from './placeholderContent'
import { maskOf } from '$lib/data/capabilities'

const EVENTS = maskOf(['events'])

/**
 * The settings key of each `TimeRange` field: the one table between a plot's
 * settings and the engine's range, read both ways (`timeRangeOf`,
 * `rangeSettingsOf`) and typing the settings themselves.
 */
const RANGE_KEYS = {
  start: 'timelineStart',
  end: 'timelineEnd',
  startEvent: 'timelineStartEvent',
  endEvent: 'timelineEndEvent',
  startOccurrence: 'timelineStartOccurrence',
  endOccurrence: 'timelineEndOccurrence',
  startPoint: 'timelineStartPoint',
  endPoint: 'timelineEndPoint',
  startShown: 'timelineStartShown',
  endShown: 'timelineEndShown',
} as const satisfies Record<keyof TimeRange, `timeline${string}`>

/**
 * The time range every plot with one keeps in its settings, key by key a
 * `TimeRange` (see there for what each field means). Without an event,
 * `timelineStart`/`timelineEnd` are ms from time 0 (end 0 = the end of the
 * recording); with `timelineStartEvent`/`timelineEndEvent`, they are shifts
 * from an occurrence of that event in each recording.
 */
export type TimelineRangeSettings = { [K in keyof TimeRange as (typeof RANGE_KEYS)[K]]?: TimeRange[K] }

/** A `TimeRange` patch as the settings patch that makes it. */
export function rangeSettingsOf(patch: Partial<TimeRange>): TimelineRangeSettings {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(patch) as (keyof TimeRange)[]) out[RANGE_KEYS[key]] = patch[key]
  return out as TimelineRangeSettings
}

/** The settings' range in the engine's terms. */
export const timeRangeOf = (s: TimelineRangeSettings): TimeRange => ({
  start: s.timelineStart ?? 0,
  end: s.timelineEnd ?? 0,
  startEvent: s.timelineStartEvent || undefined,
  endEvent: s.timelineEndEvent || undefined,
  // A time bound has no occurrences: "every" without a start event means nothing.
  startOccurrence: s.timelineStartEvent ? s.timelineStartOccurrence : undefined,
  endOccurrence: s.timelineEndOccurrence,
  startPoint: s.timelineStartPoint,
  endPoint: s.timelineEndPoint,
  startShown: s.timelineStartShown || undefined,
  endShown: s.timelineEndShown || undefined,
})

/** Just the range fields of some settings, for a result that carries its range. */
export const rangeFields = (s: TimelineRangeSettings): TimelineRangeSettings =>
  Object.fromEntries(Object.values(RANGE_KEYS).map(key => [key, s[key]]))

/** An open End: Time, Auto. */
const OPEN_END: Partial<TimeRange> = { end: 0, endEvent: undefined, endShown: undefined, endOccurrence: undefined, endPoint: undefined }

/** The whole recording: both bounds at time 0 (end 0 = the end of the recording), no event. */
export const WHOLE_RECORDING: Partial<TimeRange> = {
  start: 0,
  startEvent: undefined,
  startShown: undefined,
  startOccurrence: undefined,
  startPoint: undefined,
  ...OPEN_END,
}

/** Onset or end of the occurrence: the end of a lasting event. */
export const POINT_OPTIONS = [
  { value: 'onset', label: 'Onset', detail: 'When it began' },
  { value: 'end', label: 'End', detail: 'When it ended' },
]

/** More than this many occurrences of one event in a recording are reached as "Last". */
export const MAX_LISTED_OCCURRENCES = 20

/**
 * The occurrences a bound can pick, from the data: 1st up to the most any
 * recording of these stimuli has (at most 20), then Last. A note appears
 * only as a warning: a start occurrence some recordings lack says how many
 * ("Missing in 1 of 30 recordings"), so a choice that leaves recordings out
 * shows before it is made. An end counts after each recording's own start, so
 * it has no fixed count and no note. A chosen occurrence no recording has stays listed,
 * marked, so it can be seen and changed. A start may take `every` occurrence
 * (first, when offered: not for a plot whose metrics compare one stretch of
 * gaze per participant); it leaves out the time between them.
 */
export function occurrenceOptions(
  engine: DataEngine,
  stimulusIds: readonly number[],
  event: string,
  shown: boolean,
  bound: 'start' | 'end',
  { current, every = false }: { current?: number; every?: boolean } = {}
): SelectOption[] {
  const counts: number[] = []
  for (const stimulusId of stimulusIds)
    for (const participantId of getParticipantsIds(engine, {}, stimulusId)) {
      if (getNumberOfFixations(engine, stimulusId, participantId) === 0) continue
      counts.push(event ? anchorOccurrences(engine, stimulusId, participantId, event, shown).occurrences.length : 0)
    }
  const recordings = counts.length
  const most = Math.min(Math.max(1, ...counts), MAX_LISTED_OCCURRENCES)
  // Ordinals throughout ("1st", "2nd", "Last"), as the summary writes them.
  const label = (n: number) => (n === 1 ? '1st' : n === -1 ? 'Last' : occurrenceWord(n))
  const detail = (n: number) => {
    if (bound === 'end') return {}
    const missing = counts.filter(c => c < n).length
    return missing > 0 ? { detail: `Missing in ${missing} of ${recordings} recordings` } : {}
  }
  const options: SelectOption[] = Array.from({ length: most }, (_, i) => i + 1).map(n => ({
    value: String(n),
    label: label(n),
    ...detail(n),
  }))
  if (current !== undefined && current > most)
    options.push({ value: String(current), label: label(current), detail: 'Missing in every recording' })
  options.push({ value: '-1', label: 'Last', ...detail(1) })
  if (every && bound === 'start') options.unshift({ value: '0', label: 'Every', detail: 'Time between occurrences left out' })
  return options
}

/**
 * Whether a plot's range may take every occurrence: none of its metrics
 * compares one stretch of gaze per participant (`MetricRecipe.oneSpan`), which
 * has no value over several.
 */
export function offersEvery(engine: DataEngine, metricInstanceIds: readonly string[] = []): boolean {
  const instances = engine.metadata?.metricInstances ?? []
  return !metricInstanceIds.some(id => {
    const baseId = resolveInstance(instances, id)?.baseId
    return baseId !== undefined && getMetric(baseId)?.meta.oneSpan === true
  })
}

/** What a range bound can count from, for some stimuli (the plot pane and the Metric Data export). */
export interface RangeSources {
  /** `Time` (value ''), then the events in order of their median first
   *  onset, a lasting one with its typical duration at the right ("12.0 s"),
   *  then the AOIs hidden for part of some participant's video (`Menu shown`).
   *  A detail is a warning only: on some of the stimuli, or not on them. */
  options: SelectOption[]
  /** Whether any of the stimuli has an event or such an AOI. */
  hasAnchors: boolean
  /** Without any: the state, naming the stimuli, and what events would add,
   *  for the metric export's note (never a menu row). The pane shows its own
   *  static "No events" row. */
  note: string | null
  /** The menu's search box placeholder, past 12 options; undefined below. */
  search: string | undefined
}

/** More options than this, and the source menu gets its search box. */
const SEARCH_FROM = 12

/**
 * The sources of a range bound: one list of events, never split by kind (an
 * event that lasts says so by its duration). A source menu with only `Time`
 * has no choice, so the callers show it only when `hasAnchors` (or a bound
 * already names an event, to switch it back) and show `note` instead:
 * information is text, never a disabled menu row.
 */
export function rangeSources(
  engine: DataEngine,
  stimulusIds: readonly number[],
  boundSources: readonly string[] = []
): RangeSources {
  const events = new Map<string, { stimuli: number; typicalMs: number }>()
  const shown = new Map<string, number>()
  for (const id of stimulusIds) {
    for (const event of stimulusEvents(engine, id)) {
      const seen = events.get(event.name)
      if (seen) seen.stimuli++
      else events.set(event.name, { stimuli: 1, typicalMs: event.lasts ? event.typicalMs : 0 })
    }
    const layout = buildAoiSlots(engine, id)
    if (!layout) continue
    const aois = getAois(engine, id)
    for (const name of new Set(partlyShownSlots(layout, getParticipantsIds(engine, {}, id)).map(a => aois[a].name.trim())))
      shown.set(name, (shown.get(name) ?? 0) + 1)
  }
  const coverage = (n: number) => (n < stimulusIds.length ? { detail: `On ${n} of ${stimulusIds.length} stimuli` } : {})
  const options: SelectOption[] = [
    { label: 'Time', value: '', detail: 'From time 0' },
    ...[...events.entries()].map(([name, e]) => ({
      label: name,
      value: sourceValue(name, false),
      ...(e.typicalMs > 0 ? { aside: formatPlaybackTime(e.typicalMs) } : {}),
      ...coverage(e.stimuli),
    })),
    ...[...shown.entries()].map(([name, n]) => ({ label: anchorName(name, true), value: sourceValue(name, true), ...coverage(n) })),
  ]
  for (const value of new Set(boundSources)) {
    if (!value || options.some(o => o.value === value)) continue
    const { name, shown: isShown } = sourceOf(value)
    options.push({ label: anchorName(name, isShown), value, detail: 'Not on these stimuli' })
  }

  const where = stimulusIds.length === 1 ? getStimulus(engine, stimulusIds[0]).name : 'these stimuli'
  const hasAnchors = events.size + shown.size > 0
  const note = hasAnchors
    ? null
    : `${engine.capable(EVENTS) ? `No events on ${where}.` : 'No event data.'} An event (stimulus onset, a response, a GSR or HRV threshold) can start or end the range.`
  return { options, hasAnchors, note, search: options.length > SEARCH_FROM ? 'Search events' : undefined }
}

// Source menu values: no event or AOI name starts with these control
// characters, so they never collide with a plain event's value.
const END_OF = '\u0001end-of:'
const SHOWN = '\u0002shown:'

/** A source menu's value: an event's name, an AOI's shown spans, or (`endOf`) the End at menu's "End of" it. */
export const sourceValue = (name: string, shown: boolean | undefined, endOf = false): string =>
  `${endOf ? END_OF : ''}${shown ? SHOWN : ''}${name}`

/** What a source menu value names: Time (name ''), an event or an AOI's shown spans, and whether it is "End of" it. */
export function sourceOf(value: string): { name: string; shown: boolean; endOf: boolean } {
  const endOf = value.startsWith(END_OF)
  const rest = endOf ? value.slice(END_OF.length) : value
  const shown = rest.startsWith(SHOWN)
  return { name: shown ? rest.slice(SHOWN.length) : rest, shown, endOf }
}

/** Whether the anchor lasts on these stimuli: an AOI's shown spans, or an event some occurrence of which ends after its onset. */
export function anchorLasts(engine: DataEngine, stimulusIds: readonly number[], name: string, shown: boolean | undefined): boolean {
  if (shown) return true
  const wanted = name.trim()
  return stimulusIds.some(id => lastingEvents(engine, id).some(e => e.name === wanted))
}

/**
 * Whether the anchor occurs more than once in some recording of these
 * stimuli: a fact of the stimuli, so the row that picks an occurrence never
 * appears or goes on a click.
 */
export function anchorRepeats(engine: DataEngine, stimulusIds: readonly number[], name: string, shown: boolean | undefined): boolean {
  const wanted = name.trim()
  if (!shown) return stimulusIds.some(id => stimulusEvents(engine, id).some(e => e.name === wanted && e.most > 1))
  return stimulusIds.some(id =>
    getParticipantsIds(engine, {}, id).some(p => anchorOccurrences(engine, id, p, wanted, true).occurrences.length > 1)
  )
}

/** Whether each bound's event repeats on these stimuli (`anchorRepeats`); false for a time bound. */
export function rangeRepeats(engine: DataEngine, stimulusIds: readonly number[], range: TimeRange): { start: boolean; end: boolean } {
  return {
    start: !!range.startEvent && anchorRepeats(engine, stimulusIds, range.startEvent, range.startShown),
    end: !!range.endEvent && anchorRepeats(engine, stimulusIds, range.endEvent, range.endShown),
  }
}

/**
 * The End at menu: the bound sources, led (when the start is an event that
 * lasts) by "End of <start event>", the one-pick way to the span of the
 * start's own occurrence. Picking it sets what `isDuring` reads: the end of
 * the start's own occurrence, shift 0.
 */
export function endSourceOptions(
  engine: DataEngine,
  stimulusIds: readonly number[],
  options: readonly SelectOption[],
  startEvent: string | undefined,
  startShown: boolean | undefined
): SelectOption[] {
  const event = startEvent?.trim()
  if (!event || !anchorLasts(engine, stimulusIds, event, startShown)) return [...options]
  const shortcut: SelectOption = { value: sourceValue(event, startShown, true), label: `End of ${anchorName(event, startShown)}` }
  return [options[0], shortcut, ...options.slice(1)]
}

/** A bound's source menu value: "End of" for the end of a range that `isDuring`, else its event or AOI, or '' (Time). */
export const boundSourceValue = (range: TimeRange, bound: 'start' | 'end'): string =>
  bound === 'start'
    ? sourceValue(range.startEvent ?? '', range.startShown)
    : sourceValue(isDuring(range) ? (range.endEvent ?? '').trim() : (range.endEvent ?? ''), range.endShown, isDuring(range))

/** Whether the End follows the Start when the Start's event changes: it is open, or "End of" the Start. */
export const endFollowsStart = (range: TimeRange): boolean =>
  isDuring(range) || (!range.endEvent && !finiteBound(range.end))

/**
 * The patch that picking a source at a bound makes. A bound restarts: shift
 * 0, onset. At Start, a lasting event (or an AOI's shown spans) takes every
 * occurrence where `every` is offered, else the 1st, and when the End
 * `follows` (`endFollowsStart`) the End becomes "End of" it: "During Task 3"
 * in one pick, and stepping the Start with the arrow keys keeps it so. An
 * instant takes its 1st occurrence and leaves the End alone. Time at Start
 * opens a following End again. "End of" at End is the end of the start's own
 * occurrence.
 */
export function sourcePatch(
  bound: 'start' | 'end',
  value: string,
  { lasts, every, follows }: { lasts: boolean; every: boolean; follows: boolean }
): Partial<TimeRange> {
  const { name, shown, endOf } = sourceOf(value)
  if (bound === 'end')
    return { end: 0, endEvent: name || undefined, endShown: shown || undefined, endOccurrence: undefined, endPoint: endOf ? 'end' : undefined }
  const start: Partial<TimeRange> = { start: 0, startEvent: name || undefined, startShown: shown || undefined, startPoint: undefined }
  if (!name) return { ...start, startOccurrence: undefined, ...(follows ? OPEN_END : {}) }
  if (!lasts) return { ...start, startOccurrence: 1 }
  return {
    ...start,
    startOccurrence: every ? 0 : 1,
    ...(follows ? { end: 0, endEvent: name, endShown: shown || undefined, endOccurrence: undefined, endPoint: 'end' } : {}),
  }
}

/**
 * The row under a bound with an event: which occurrence, when the event
 * repeats on the stimuli, and which point of it, when it lasts and the range
 * is not during it (a range during it is from its onset by definition). None
 * under an End that is "End of" the Start, which says both.
 */
export function followRow(
  range: TimeRange,
  bound: 'start' | 'end',
  { repeats, lasts }: { repeats: boolean; lasts: boolean }
): { occurrence: boolean; point: boolean } {
  const event = bound === 'start' ? range.startEvent : range.endEvent
  if (!event || (bound === 'end' && isDuring(range))) return { occurrence: false, point: false }
  return { occurrence: repeats, point: lasts && !isDuring(range) }
}

/** A shift in a summary: `+800 ms`, `−200 ms`. */
const shiftText = (ms: number): string => `${ms > 0 ? '+' : '−'}${Math.abs(roundHalfAway(ms))} ms`

/**
 * One bound of a summary: `Response −200 ms`, `End of 1st Task 3`, `2nd
 * Response`, `500 ms`; '' for an open End. An occurrence is named only where
 * the event repeats (the pane shows its row), never "every" (the summary ends
 * with it), and never at an End of the Start's own occurrence.
 */
function boundSummary(range: TimeRange, bound: 'start' | 'end', repeats: boolean): string {
  const isStart = bound === 'start'
  const event = isStart ? range.startEvent : range.endEvent
  const ms = finiteBound(isStart ? range.start : range.end) ?? 0
  if (!event) return isStart || ms > 0 ? `${relMs(ms)} ms` : ''
  const occurrence = (isStart ? range.startOccurrence : range.endOccurrence) ?? 1
  const named = isStart ? repeats && occurrence !== 0 : repeats && occurrence !== 1 && !endIsSameOccurrence(range)
  const name = anchorName(event, isStart ? range.startShown : range.endShown).trim()
  const core = named ? `${nthWord(occurrence)} ${name}` : name
  const point = (isStart ? range.startPoint : range.endPoint) === 'end' ? `End of ${core}` : core
  return ms ? `${point} ${shiftText(ms)}` : point
}

/**
 * The range in words, the pane's summary (and the CLI note and export message):
 * `Whole recording`, `From 500 ms`, `500–2000 ms`; during a lasting event
 * `During Task 3`, `During every Task 3` (it repeats), `During 2nd Task 3`;
 * else its bounds, `Response −200 ms → Response +800 ms, every`, `End of 1st
 * Task 3 →`. `repeats`: whether each bound's event repeats on the stimuli
 * (`rangeRepeats`).
 */
export function rangeSummary(range: TimeRange, repeats: { start: boolean; end: boolean }): string {
  if (!usesEvents(range)) {
    const a = finiteBound(range.start) ?? 0
    const b = finiteBound(range.end) ?? 0
    if (!a && !b) return 'Whole recording'
    if (!b) return `From ${relMs(a)} ms`
    return `${relMs(a)}–${relMs(b)} ms`
  }
  const every = !!range.startEvent && range.startOccurrence === 0
  if (isDuring(range) && range.startEvent) {
    const name = anchorName(range.startEvent, range.startShown).trim()
    if (!repeats.start) return `During ${name}`
    return `During ${every ? 'every' : nthWord(range.startOccurrence ?? 1)} ${name}`
  }
  const text = `${boundSummary(range, 'start', repeats.start)} → ${boundSummary(range, 'end', repeats.end)}`.trimEnd()
  return every ? `${text}, every` : text
}

/** Whether the settings' range takes every occurrence of its start event: a row is then its spans laid end to end. */
export const takesEvery = (s: TimelineRangeSettings): boolean =>
  !!s.timelineStartEvent?.trim() && s.timelineStartOccurrence === 0

/** What a covered time axis leaves out, said on the figure beside the axis words. */
export const COVERED_NOTE = 'time between occurrences left out'

/** The figure qualifier of the settings' range, or `null` for the whole recording. */
export const rangeQualifierOf = (s: TimelineRangeSettings): string | null =>
  eventRangeText(timeRangeOf(s)) ?? timeRangeQualifier(s.timelineStart ?? 0, s.timelineEnd ?? 0)

/** Whether the settings' range has an event bound at either end. */
export const hasEventBound = (s: TimelineRangeSettings): boolean =>
  !!(s.timelineStartEvent?.trim() || s.timelineEndEvent?.trim())

/** What a timeline plot is locked on (its start event, or `Menu shown`), or `null`. */
export const lockEventOf = (s: TimelineRangeSettings): string | null => {
  const name = s.timelineStartEvent?.trim()
  return name ? anchorName(name, s.timelineStartShown) : null
}

/** The empty state of a plot where no participant has a time range. */
export const noRangeMessage = (reason: string): string => `No participant has a time range here: ${reason}`

/** The same as a canvas placeholder, with the way out. */
export const noRangePlaceholder = (reason: string): PlotPlaceholderContent => ({
  message: noRangeMessage(reason),
  steps: [reason === ENDED_BEFORE ? 'Set an earlier Start in Time range, or clear it' : 'Pick another event or clear it in Time range'],
})

/**
 * The quantity of a time axis: elapsed time, or on an event-locked axis the
 * time from its anchor (`Time from Task start / ms`, `Time from GIS visible
 * onset / ms` where the window ends at that occurrence's end), or over
 * every occurrence the time within them (`Time within Task 3 / ms`).
 */
export function timeAxisQuantity(s: TimelineRangeSettings): string {
  const event = lockEventOf(s)
  if (!event) return 'Elapsed time / ms'
  const range = timeRangeOf(s)
  // Every occurrence: time spent in them, the gaps left out.
  if (takesEvery(s)) return isDuring(range) ? `Time within ${event} / ms` : 'Time within the range / ms'
  const paired = endIsSameOccurrence(range) && range.endPoint === 'end'
  return `Time from ${anchorTerm(event, s.timelineStartOccurrence, s.timelineStartPoint, { onset: paired })} / ms`
}

/**
 * The range qualifier beside a time axis. On an event-locked axis t is the
 * time from the anchor the quantity names, so the window is said in that t:
 * `t ∈ [0, next Response]`, `t ∈ [onset, end]`, `t ∈ [−500, 0] ms`,
 * `t ≥ 200 ms`, and nothing for an open window from the anchor itself.
 * Elsewhere, the range on recording time (`rangeQualifierOf`).
 */
export function axisRangeQualifierOf(s: TimelineRangeSettings): string | null {
  if (!lockEventOf(s)) return rangeQualifierOf(s)
  // A covered axis is not time from one anchor: the range is said on recording
  // time (the quantity already names a During range), and the gaps are said.
  if (takesEvery(s)) return [isDuring(timeRangeOf(s)) ? null : rangeQualifierOf(s), COVERED_NOTE].filter(Boolean).join('; ')
  const raw = timeRangeOf(s)
  // A non-finite bound is absent, cleaned once so every decision and print sees the same window.
  const range: TimeRange = {
    ...raw,
    start: finiteBound(raw.start),
    end: finiteBound(raw.end),
  }
  const start = range.start ?? 0
  if (isDuring(range)) return 't ∈ [onset, end]'
  if (range.endEvent) {
    if (endIsSameOccurrence(range) && (range.endPoint ?? 'onset') === (range.startPoint ?? 'onset'))
      return `t ∈ [${relMs(start)}, ${relMs(range.end ?? 0)}] ms`
    const term = endIsSameOccurrence(range)
      ? 'end'
      : anchorTerm(anchorName(range.endEvent, range.endShown), range.endOccurrence, range.endPoint, { following: true })
    const end = offsetText(term, range.end)
    return `t ∈ [${roundHalfAway(start) ? `${relMs(start)} ms` : '0'}, ${end}]`
  }
  // An end in recording ms has no place on a time-from-event axis: said as such.
  const endMs = recordingMsText(range.end)
  const recordingEnd = endMs ? `, recording t ≤ ${endMs}` : ''
  return roundHalfAway(start) || recordingEnd ? `t ≥ ${relMs(start)} ms${recordingEnd}` : null
}

/**
 * Where the participants' windows join on a covered time axis: the covered
 * start of each span after a participant's first, distinct to the ms,
 * ascending. Empty when every window is one span.
 */
export function coveredJoins(windows: Ranges): Float64Array {
  const joins = new Set<number>()
  const { offsets, spans } = windows
  for (let p = 0; p + 1 < offsets.length; p++) {
    let covered = 0
    for (let i = offsets[p] * 2; i < offsets[p + 1] * 2; i += 2) {
      if (i > offsets[p] * 2) joins.add(Math.round(covered))
      if (spans[i + 1] === Infinity) break
      covered += spans[i + 1] - Math.max(0, spans[i])
    }
  }
  return Float64Array.from([...joins].sort((a, b) => a - b))
}

/** The rows of an EVENT-LOCKED timeline plot. */
export interface LockedRows {
  /** The participants with a window, in order. */
  participantIds: number[]
  /** Their windows in recording ms, as `resolveRanges`. */
  windows: Ranges
  /**
   * Each one's time 0 on the axis, in recording ms: the start event's point in
   * their recording (the occurrence and point the range names), else 0 (an axis of
   * recording time, and every covered axis). A row is drawn at `t − anchor`,
   * so every row lines up on the event.
   */
  anchors: Float64Array
  /**
   * The range takes every occurrence: a row is its spans laid end to end, x
   * the covered time from its window's start (`coveredTime`), so rows line up
   * as time spent in the range. A tick marks each join.
   */
  covered: boolean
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
  const windows = resolveRanges(engine, stimulusId, participantIds, range)
  const { participantIds: kept, leftOut } = windows
  // The anchor is the start bound at offset 0 with no end: the same occurrence
  // and point the window resolved (a kept participant has it).
  const anchorRange: TimeRange = {
    startEvent: range.startEvent,
    startShown: range.startShown,
    startOccurrence: range.startOccurrence,
    startPoint: range.startPoint,
  }
  const covered = takesEvery(settings)
  const anchors = new Float64Array(kept.length)
  if (range.startEvent && !covered)
    kept.forEach((id, i) => {
      const at = resolveRange(engine, stimulusId, id, anchorRange)
      if (at.ok) anchors[i] = at.spans[0]
    })
  return { participantIds: kept, windows, anchors, covered, ...(leftOut ? { leftOut } : {}) }
}
