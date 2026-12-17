import { getParticipant, getRecordedParticipantsIds } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ParticipantScope } from '$lib/data/types'
import type { DistributionAxis, DistributionSlot } from './types'
import { highlightRef, type HighlightKind } from '$lib/data/highlightRef'
import { resolveRanges, spansAt, type LeftOut } from '$lib/data/engine/timeRange'
import { columnRanges, comparisonColumns, type ColumnSettings } from '$lib/plots/shared/columns'
import { timeRangeOf, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'

/**
 * The participant dimension every comparison axis shares: one Scope and one
 * display name per participant of the plot's selection, bounded by its time
 * range. A plot's axis builder contributes only its slots and spreads this
 * in. `ids` are those recorded on the stimulus, unless the plot
 * measures something else than gaze. `aoiSelectionId` rides along where the plot has one, so scopes compute
 * against its reduced AOI alphabet; elsewhere it is undefined, meaning all.
 */
export function distributionParticipants(
  engine: DataEngine,
  settings: ParticipantScope &
    TimelineRangeSettings & {
      stimulusId: number
      aoiSelectionId?: number
    },
  ids = getRecordedParticipantsIds(engine, settings, settings.stimulusId)
): Pick<DistributionAxis, 'scopes' | 'participantNames' | 'leftOut'> {
  // Each participant's own window: an event range differs per trial.
  const windows = resolveRanges(
    engine,
    settings.stimulusId,
    ids,
    timeRangeOf(settings)
  )
  const { participantIds, leftOut } = windows
  return {
    scopes: participantIds.map((participantId, i) => ({
      engine,
      stimulusId: settings.stimulusId,
      participantId,
      spans: spansAt(windows, i),
      aoiSelectionId: settings.aoiSelectionId,
    })),
    participantNames: participantIds.map(id => getParticipant(engine, id).name),
    ...(leftOut ? { leftOut } : {}),
  }
}

/**
 * The axis whose slots are columns (`comparisonColumns`): the stimuli of the
 * plot's selection over the plot's time range, or lasting events of one stimulus. Each
 * slot has the participants recorded on its stimulus whose window is defined
 * there. One with no fixation on a stimulus was not shown it, and has no
 * value there rather than a zero.
 */
export function columnAxis(engine: DataEngine, settings: ParticipantScope & ColumnSettings, color: string): DistributionAxis {
  const columns = comparisonColumns(engine, settings)
  let leftOut: LeftOut | undefined
  const slotScopes = columns.map(column => {
    const { stimulusId } = column
    const ids = getRecordedParticipantsIds(engine, settings, stimulusId)
    const windows = columnRanges(engine, column, ids)
    if (windows.leftOut)
      leftOut = { count: (leftOut?.count ?? 0) + windows.leftOut.count, reason: leftOut?.reason ?? windows.leftOut.reason }
    return {
      scopes: windows.participantIds.map((participantId, i) => ({ engine, stimulusId, participantId, spans: spansAt(windows, i) })),
      participantNames: windows.participantIds.map(id => getParticipant(engine, id).name),
      ...(windows.leftOut ? { leftOut: windows.leftOut } : {}),
    }
  })
  return {
    slots: columns.map((column, slot) => ({ slot, label: column.label, color, ...(column.highlight === undefined ? {} : { id: column.highlight }) })),
    scopes: slotScopes.flatMap(s => s.scopes),
    participantNames: slotScopes.flatMap(s => s.participantNames),
    slotScopes,
    ...(leftOut ? { leftOut } : {}),
  }
}

/** One slot per entity of `kind`, labelled with its displayed name and highlighted by its ref. */
export const entitySlots = (
  kind: HighlightKind,
  entities: readonly { slot: number; id: number; name: string; color: string }[]
): DistributionSlot[] =>
  entities.map(e => ({ slot: e.slot, id: highlightRef(kind, e.id), label: e.name, color: e.color }))
