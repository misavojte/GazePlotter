import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimuli, getStimuliInSelection, resolveEventSelectionNames } from '$lib/data/engine'
import { duringRange, nthWord, resolveRanges, type TimeRange, type Ranges } from '$lib/data/engine/timeRange'
import { highlightRef, type HighlightRef } from '$lib/data/highlightRef'
import { MAX_LISTED_OCCURRENCES, offersEvery, timeRangeOf, type TimelineRangeSettings } from './timeRange'
import { lastingEvents } from '$lib/data/engine/lastingEvents'

/**
 * What the columns of a plot that compares stimuli are (Metric Matrix,
 * Stimulus Comparison). A column is a (stimulus, time range) pair: with
 * `columns` unset or `'stimuli'`, each stimulus of the selection over the
 * plot's own time range; with `'events'`, the lasting events of one stimulus
 * in the event selection, each over the time during it. Missing keys mean
 * stimuli over the whole recording.
 */
export type ColumnSettings = TimelineRangeSettings & {
  /** Per-plot stimulus SELECTION id; unset/0 = all stimuli. Read by `'stimuli'` columns. */
  stimulusSelectionId?: number
  columns?: 'stimuli' | 'events'
  /** The stimulus whose events are the columns; unset or unknown = the first stimulus. */
  columnStimulusId?: number
  /** Per-plot event SELECTION id; unset/0 = every lasting event of the stimulus. Instants are never columns. */
  eventSelectionId?: number
  /**
   * The occurrence each event column covers, as a range's start occurrence:
   * 0 every, 1-based, -1 the last. Unset: every occurrence, or the 1st where a
   * metric compares one stretch of gaze (`offersEvery`). Its own key, not the
   * plot's `timelineStartOccurrence`: event columns hide the plot's range, and
   * unset means every here, the 1st there.
   */
  columnOccurrence?: number
  metricInstanceIds: readonly string[]
}

/** One column: the stimulus and the time range its scopes take, and how the axis names it. */
export interface ComparisonColumn {
  stimulusId: number
  range: TimeRange
  label: string
  /**
   * A stimulus column's stimulus. An event column has none: an event
   * highlight links plots on one stimulus, and these plots have no stimulus
   * of their own to link on.
   */
  highlight?: HighlightRef
}

const numberOr = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)

/** The column settings of untyped settings, as the pane's schema fields hold them. */
export const columnSettingsOf = (s: Record<string, unknown>): ColumnSettings => ({
  stimulusSelectionId: numberOr(s.stimulusSelectionId),
  columns: s.columns === 'events' ? 'events' : 'stimuli',
  columnStimulusId: numberOr(s.columnStimulusId),
  eventSelectionId: numberOr(s.eventSelectionId),
  columnOccurrence: numberOr(s.columnOccurrence),
  metricInstanceIds: Array.isArray(s.metricInstanceIds) ? s.metricInstanceIds.filter(id => typeof id === 'string') : [],
})

/** What a new plot that compares stimuli starts with: stimulus columns, every occurrence where event columns are picked. */
export const COLUMN_DEFAULTS = { columns: 'stimuli', columnOccurrence: 0 } as const satisfies Partial<ColumnSettings>

/** The Time range section of a plot that compares stimuli: it hides under event columns, each during its event. */
export const COLUMN_RANGE_SECTION = {
  key: 'timelineRange',
  props: { shownWhen: (s: Pick<ColumnSettings, 'columns'>) => !eventColumns(s) },
}

/** Whether the columns are the lasting events of one stimulus. */
export const eventColumns = (settings: Pick<ColumnSettings, 'columns'>): boolean => settings.columns === 'events'

/**
 * The occurrence event columns cover. Every occurrence only where no metric
 * of the plot compares one stretch of gaze per participant, which has no
 * value over several: such a plot takes the 1st, so no column is refused.
 */
export function columnOccurrenceOf(engine: DataEngine, settings: ColumnSettings): number {
  const asked = settings.columnOccurrence ?? 0
  return asked === 0 && !offersEvery(engine, settings.metricInstanceIds) ? 1 : asked
}

/**
 * The occurrences event columns can cover: Every (where offered), 1st up to
 * the most any recording has of a column's event (at most 20), then Last.
 */
export function columnOccurrenceOptions(engine: DataEngine, settings: ColumnSettings): { value: string; label: string; detail?: string }[] {
  const stimulus = columnStimulus(engine, settings)
  const events = stimulus ? columnEvents(engine, stimulus.id, settings.eventSelectionId) : []
  const most = Math.min(Math.max(1, ...events.map(e => e.most)), MAX_LISTED_OCCURRENCES)
  return [
    ...(offersEvery(engine, settings.metricInstanceIds) ? [{ value: '0', label: 'Every', detail: 'Time between occurrences left out' }] : []),
    ...Array.from({ length: most }, (_, i) => ({ value: String(i + 1), label: nthWord(i + 1) })),
    { value: '-1', label: 'Last' },
  ]
}

/** The stimulus whose events are the columns, or null for a study without stimuli. */
export function columnStimulus(engine: DataEngine, settings: Pick<ColumnSettings, 'columnStimulusId'>) {
  const stimuli = getStimuli(engine)
  return stimuli.find(s => s.id === settings.columnStimulusId) ?? stimuli[0] ?? null
}

/** The events that are columns: the lasting events of the stimulus in the event selection (all when unset), in order. */
function columnEvents(engine: DataEngine, stimulusId: number, eventSelectionId: number | undefined) {
  const names = resolveEventSelectionNames(engine, eventSelectionId)
  return lastingEvents(engine, stimulusId).filter(e => !names || names.has(e.name))
}

/** THE column list of a plot that compares stimuli, in drawn order. */
export function comparisonColumns(engine: DataEngine, settings: ColumnSettings): ComparisonColumn[] {
  if (!eventColumns(settings)) {
    const range = timeRangeOf(settings)
    return getStimuliInSelection(engine, settings.stimulusSelectionId).map(s => ({
      stimulusId: s.id,
      range,
      label: s.name,
      highlight: highlightRef('stimulus', s.id),
    }))
  }
  const stimulus = columnStimulus(engine, settings)
  if (!stimulus) return []
  const occurrence = columnOccurrenceOf(engine, settings)
  return columnEvents(engine, stimulus.id, settings.eventSelectionId).map(e => ({ stimulusId: stimulus.id, range: duringRange(e.name, occurrence), label: e.name }))
}

/** A column's ranges for some participants: the one loop every plot runs (`resolveRanges`). */
export const columnRanges = (engine: DataEngine, column: ComparisonColumn, participantIds: readonly number[]): Ranges =>
  resolveRanges(engine, column.stimulusId, participantIds, column.range)
