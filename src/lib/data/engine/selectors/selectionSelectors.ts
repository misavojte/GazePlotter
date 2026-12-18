import {
  FIXATION_CATEGORY_ID,
  type StoredSelection,
  type ParticipantScope,
  type ItemView,
} from '$lib/data/types'
import type { PartTable } from '$lib/data/parts/table'
import { groupsOf, MOST_GROUPS } from '$lib/data/variables/column'
import type { DataEngine } from '../dataEngine.svelte'
import { getStimuli, itemOfRow } from './entitySelectors'
import { getNumberOfFixations, getNumberOfSegments, getParticipantEndTime } from './segmentSelectors'
import { bitOf } from '$lib/data/capabilities'

const EVENTS = bitOf('events')

/** What a metric reads, which decides who was recorded for it: eye movements or events. */
export type Reads = 'eyeMovements' | 'events'

/**
 * Saved selections on the participants, stimuli and eye-movement types hold
 * rows; an item is in a selection when any of its rows is.
 */
export const itemsHeld = (table: PartTable, rows: readonly number[]): Set<number> => new Set(rows.map(row => itemOfRow(table, row)))

/**
 * Every set of participants a plot, an export or a command can name: the saved
 * selections, then the groups of each variable with 2 to `MOST_GROUPS` values.
 * The variable of the group `held` names stays in whatever its number of
 * values, so a plot of one group never turns to everyone because a value came.
 */
export const getParticipantsSelections = (engine: DataEngine, held = 0): StoredSelection<number>[] => [
  ...(engine.metadata?.participantsSelections ?? []),
  ...engine.participantsVariables.columns
    .filter(({ levels }) => (levels.length >= 2 && levels.length <= MOST_GROUPS) || levels.some(level => level.id === -held))
    .flatMap(groupsOf),
]

// Unknown id resolves to null and callers fall back to All participants —
// same self-healing contract as AOI selections (resolveAoiSelectionVisibleIds):
// deleting a selection a plot still points at must not throw the plot.
export const getStimuliSelections = (engine: DataEngine): StoredSelection<number>[] =>
  engine.metadata?.stimuliSelections ?? []

export const getCategoriesSelections = (engine: DataEngine): StoredSelection<number>[] =>
  engine.metadata?.categoriesSelections ?? []

/**
 * The eye-movement types (item ids) a per-plot `categorySelectionId` holds.
 * `null` for "All"/unset/unknown means NO narrowing. Fixation is item 0
 * (its part is never joined), so a plot may gate its fixation layer on it.
 */
export const resolveCategorySelectionMemberIds = (engine: DataEngine, categorySelectionId: number | undefined): Set<number> | null => {
  if (categorySelectionId == null || categorySelectionId <= 0) return null
  const meta = engine.metadata
  const selection = getCategoriesSelections(engine).find(s => s.id === categorySelectionId)
  if (!selection || !meta) return null
  return itemsHeld(meta.categories, selection.members)
}

/** Whether a plot's fixation LAYER survives its eye-movement-type SELECTION. */
export const fixationLayerVisible = (engine: DataEngine, categorySelectionId: number | undefined): boolean => {
  const held = resolveCategorySelectionMemberIds(engine, categorySelectionId)
  return held === null || held.has(FIXATION_CATEGORY_ID)
}

export const getEventsSelections = (engine: DataEngine): StoredSelection<string>[] =>
  engine.metadata?.eventsSelections ?? []

/**
 * Stimuli a plot ranges over under a stimulus selection. Unset/0 or an
 * unknown id resolves to ALL stimuli (self-healing, like AOI selections);
 * order follows the stimulus order, and a stimulus is in the selection when
 * any of its rows is.
 */
export const getStimuliInSelection = (engine: DataEngine, selectionId: number | undefined = undefined): ItemView[] => {
  const all = getStimuli(engine)
  const meta = engine.metadata
  if (!selectionId || !meta) return all
  const selection = getStimuliSelections(engine).find(s => s.id === selectionId)
  if (!selection) return all
  const held = itemsHeld(meta.stimuli, selection.members)
  return all.filter(s => held.has(s.id))
}

/**
 * Participant ids a plot ranges over: the single narrowing policy. Unset/0 or
 * an unknown selection id means all (self-healing, like AOI selections). A
 * selection holds rows; a participant is in it when any of its rows is.
 * `hideEmptyParticipants` then drops those with no recording on the stimulus.
 */
export const getParticipantsIds = (
  engine: DataEngine,
  scope: ParticipantScope = {},
  stimulusId = 0
): number[] => {
  const meta = engine.metadata
  if (!meta) throw new Error('Data engine metadata not available')
  const order = Array.from(meta.participants.order)
  const id = scope.participantSelectionId
  const selection = id ? getParticipantsSelections(engine, id).find(s => s.id === id) : undefined
  const memberSet = selection ? itemsHeld(meta.participants, selection.members) : null
  if (!memberSet && !scope.hideEmptyParticipants) return order
  return order.filter(
    pid =>
      (!memberSet || memberSet.has(pid)) &&
      (!scope.hideEmptyParticipants ||
        getNumberOfSegments(engine, stimulusId, pid) > 0)
  )
}

/**
 * Whether a participant was recorded on a stimulus for what a metric reads.
 * Eye movements: a fixation there (one with none was not shown it). Events:
 * a recording an event import covers (one without an occurrence then truly
 * has 0). Anyone else is left out of plots and exports: a zero would read as
 * data. The one rule; a time range then leaves out who it misses.
 */
export const isRecordedFor = (engine: DataEngine, stimulusId: number, participantId: number, reads: Reads): boolean =>
  reads === 'events' ? (engine.bitsOf(stimulusId, participantId) & EVENTS) !== 0 : getNumberOfFixations(engine, stimulusId, participantId) > 0

/** The participants a plot pools or averages on a stimulus: the scope's, recorded for what its metric reads ({@link isRecordedFor}). */
export const getRecordedParticipantsIds = (engine: DataEngine, scope: ParticipantScope, stimulusId: number, reads: Reads = 'eyeMovements'): number[] =>
  getParticipantsIds(engine, scope, stimulusId).filter(id => isRecordedFor(engine, stimulusId, id, reads))

/** Latest end time on a stimulus across the participants a plot ranges over. */
export const getParticipantsMaxEndTime = (
  engine: DataEngine,
  scope: ParticipantScope,
  stimulusId: number
): number =>
  Math.max(0, ...getParticipantsIds(engine, scope, stimulusId).map(id => getParticipantEndTime(engine, stimulusId, id)))
