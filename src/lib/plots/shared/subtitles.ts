import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getParticipantsIds, getParticipantsSelections } from '$lib/data/engine'
import { leftOutLabel, resolveWindows } from '$lib/data/engine/timeWindow'
import { hasEventBound, timeRangeOf, type TimelineRangeSettings } from './timeRange'
import { ALL_SELECTION_LABEL, type ParticipantScope } from '$lib/data/types'
import type { PlotSubtitleParts } from '$lib/plots/definePlot'
import { getStimuliOptions, getParticipantOptions } from './selectOptionsGetters'

/** The label of the option whose value is `id`. */
export const optionLabel = (options: readonly { value: string; label: string }[], id: number) =>
  options.find(o => o.value === String(id))?.label

/** One part per fact that resolved to a non-empty label; undefined when none did. */
export function subtitleParts(...facts: [string, string | undefined][]): PlotSubtitleParts | undefined {
  const parts = facts.flatMap(([label, value]) => (value ? [{ label, value }] : []))
  return parts.length === 0 ? undefined : parts
}

/** The everyone-selection, spelled out: a bare "All" means nothing outside the pane. */
const ALL_PARTICIPANTS_LABEL = `${ALL_SELECTION_LABEL} participants`

/** The participants a plot ranges over: its selection's name plus the empty-participant filter. */
export function participantScopeLabel(engine: DataEngine, scope: ParticipantScope): string {
  const id = scope.participantSelectionId
  const name = (id && getParticipantsSelections(engine).find(s => s.id === id)?.name) || ALL_PARTICIPANTS_LABEL
  return scope.hideEmptyParticipants ? `${name}, non-empty` : name
}

/**
 * Shared grid-header subtitle builders — a plot's subtitle is its filter
 * facts, and the two variants mirror the 'participants' and 'participant' pane
 * sections. Structurally typed so a definition can pass them directly:
 * `getSubtitle: stimulusParticipantsSubtitle`.
 */
export function stimulusParticipantsSubtitle(params: {
  item: { settings: ParticipantScope & TimelineRangeSettings & { stimulusId: number } }
  engine: DataEngine
}): PlotSubtitleParts | undefined {
  const { settings } = params.item
  return subtitleParts(
    ['Active stimulus', optionLabel(getStimuliOptions(params.engine), settings.stimulusId)],
    ['Active participant selection', participantScopeLabel(params.engine, settings)],
    ['Left out by the time range', leftOutOf(params.engine, settings)]
  )
}

/** Who the plot's event range leaves out on its stimulus ("2 without Task start"), a fact about the sample. */
function leftOutOf(engine: DataEngine, settings: ParticipantScope & TimelineRangeSettings & { stimulusId: number }) {
  if (!hasEventBound(settings)) return undefined
  const ids = getParticipantsIds(engine, settings, settings.stimulusId)
  return leftOutLabel(resolveWindows(engine, settings.stimulusId, ids, timeRangeOf(settings)).leftOut)
}

export function stimulusParticipantSubtitle(params: {
  item: { settings: { stimulusId: number; participantId: number } }
  engine: DataEngine
}): PlotSubtitleParts | undefined {
  const { settings } = params.item
  return subtitleParts(
    ['Active stimulus', optionLabel(getStimuliOptions(params.engine), settings.stimulusId)],
    ['Active participant', optionLabel(getParticipantOptions(params.engine), settings.participantId)]
  )
}
