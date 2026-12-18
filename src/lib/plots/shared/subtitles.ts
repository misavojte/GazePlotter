import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getParticipantsIds, getParticipantsSelections, participantItemOf, stimulusItemOf, uncheckedCopies } from '$lib/data/engine'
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
  const name = (id && getParticipantsSelections(engine, id).find(s => s.id === id)?.name) || ALL_PARTICIPANTS_LABEL
  return scope.hideEmptyParticipants ? `${name}, non-empty` : name
}

type PooledSubtitleParams = {
  item: { settings: ParticipantScope & { stimulusId: number } }
  engine: DataEngine
}

/**
 * Shared grid-header subtitle builders — a plot's subtitle is its filter
 * facts, and the two variants mirror the 'participants' and 'participant' pane
 * sections. Structurally typed so a definition can pass them directly:
 * `getSubtitle: stimulusParticipantsSubtitle`. A plot that reads AOIs also
 * says on how many participants it counts copied outlines nobody checked.
 */
export function stimulusParticipantsSubtitle(params: PooledSubtitleParams): PlotSubtitleParts | undefined {
  const { settings } = params.item
  return subtitleParts(...pooledFacts(params), ['Copied outlines', uncheckedOf(params.engine, settings)])
}

/** The subtitle of a pooled plot that reads no AOIs (Fixation Heatmap). */
export const stimulusParticipantsGazeSubtitle = (params: PooledSubtitleParams): PlotSubtitleParts | undefined =>
  subtitleParts(...pooledFacts(params))

/** The stimulus, then the participants; a selection or a group goes first, since it tells two plots of one stimulus apart and a long line is cut at its end. */
function pooledFacts({ item: { settings }, engine }: PooledSubtitleParams): [string, string | undefined][] {
  const whom = participantScopeLabel(engine, settings)
  const facts: [string, string | undefined][] = [
    ['Active stimulus', optionLabel(getStimuliOptions(engine), stimulusItemOf(engine, settings.stimulusId))],
    ['Active participant selection', whom],
  ]
  return whom.startsWith(ALL_PARTICIPANTS_LABEL) ? facts : facts.reverse()
}

/** "Not checked on 3 participants": the plot counts outlines copied onto their videos that nobody looked at. */
function uncheckedOf(engine: DataEngine, settings: ParticipantScope & { stimulusId: number }) {
  const n = uncheckedCopies(engine, settings.stimulusId, getParticipantsIds(engine, settings, settings.stimulusId))
  return n === 0 ? undefined : `Not checked on ${n} participant${n === 1 ? '' : 's'}`
}

export function stimulusParticipantSubtitle(params: {
  item: { settings: { stimulusId: number; participantId: number } }
  engine: DataEngine
}): PlotSubtitleParts | undefined {
  const { settings } = params.item
  return subtitleParts(
    ['Active stimulus', optionLabel(getStimuliOptions(params.engine), stimulusItemOf(params.engine, settings.stimulusId))],
    ['Active participant', optionLabel(getParticipantOptions(params.engine), participantItemOf(params.engine, settings.participantId))]
  )
}
