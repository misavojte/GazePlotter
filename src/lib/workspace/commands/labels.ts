import type { SelectionsAxis, WorkspaceCommand } from './types'
import { classifierLabel } from '$lib/data/eyeMovements/methods'
import type { LibraryKey } from '$lib/data/libraries'
import { shortcutLabel } from '../keys'
import { defaultInstanceLabel, type MetricInstance } from '$lib/metrics'
import { mediaLabel, type MediaVerb } from '$lib/data/media/mediaChange'
import { mediaKindOf } from '$lib/data/media/stimulusMedia'
import { NONE } from '$lib/data/parts/table'
import { mediaWord, plural } from '$lib/data/library/format'

/** Removal has no confirmation, so its toast names the way back. */
const UNDO_HINT = `(${shortcutLabel('undo')} to undo)`

/**
 * Command Label Registry
 *
 * Provides human-readable labels for workspace commands based on their type
 * and history state (undo/redo/undefined).
 */

interface CommandLabels {
  /** Mid-sentence noun phrase; prefixed with "Undo"/"Redo" for history labels. */
  action: string
  /** Label for normal command execution (the success toast). */
  default: string
}

/** `noun` leads the toast; `sentenceNoun` sits mid-sentence in undo/redo. */
const selectionsLabels = (
  noun: string,
  sentenceNoun = noun.toLowerCase()
): CommandLabels => ({
  action: `${sentenceNoun} selections update`,
  default: `${noun} selections updated`,
})

const SELECTIONS_LABELS: Record<SelectionsAxis, CommandLabels> = {
  participant: selectionsLabels('Participant'),
  stimulus: selectionsLabels('Stimulus'),
  category: selectionsLabels('Eye-movement'),
  event: selectionsLabels('Event'),
}

/** Several edits of one library applied as one command, named per axis. */
const AXIS_LABELS: Record<'stimulus' | 'participant' | 'aoi' | 'event' | 'category', CommandLabels> = {
  participant: { action: 'participants update', default: 'Participants updated' },
  stimulus: { action: 'stimuli update', default: 'Stimuli updated' },
  aoi: { action: 'AOI update', default: 'AOIs updated' },
  event: { action: 'events update', default: 'Events updated' },
  category: { action: 'eye-movement types update', default: 'Eye-movement types updated' },
}

/** A library change is labelled by its library. */
const LIBRARY_LABELS: Record<LibraryKey, CommandLabels> = {
  participants: AXIS_LABELS.participant,
  stimuli: AXIS_LABELS.stimulus,
  categories: AXIS_LABELS.category,
  channels: AXIS_LABELS.event,
}

/** An import adds an entry holding occurrences; a Delete adds only emptied cells. */
const eventsPutLabels = (command: Extract<WorkspaceCommand, { type: 'events.put' }>): CommandLabels =>
  command.add.every(entry => entry.occurrences.length === 0) ? { action: 'event deletion', default: 'Events deleted' } : { action: 'event import', default: 'Events added' }

/** A settings edit that only switched stimuli (Alt+Up/Down, the Stimulus picker). */
const STIMULUS_CHANGE_LABELS: CommandLabels = {
  action: 'stimulus change',
  default: 'Stimulus changed',
}

const isStimulusSwitch = (command: WorkspaceCommand): boolean =>
  command.type === 'updateSettings' &&
  command.updates.every(({ settings }) => {
    const keys = Object.keys(settings)
    return keys.length === 1 && keys[0] === 'stimulusId'
  })

/**
 * Registry mapping workspace command types to their human-readable labels.
 * `updateSelections`, `applyAxisEdits` and `library.put` labels are per axis (above).
 */
const WORKSPACE_COMMAND_LABELS: Record<
  Exclude<
    WorkspaceCommand['type'],
    'updateSelections' | 'library.put' | 'applyAxisEdits' | 'removeGridItems' | 'duplicateGridItems' | 'aoi.put' | 'events.put' | 'media.put' | 'classification.put'
  >,
  CommandLabels
> = {
  // Data change commands
  'aoi.order': { action: 'AOI reorder', default: 'AOIs reordered' },
  'part.put': { action: 'AOI move', default: 'AOI names moved' },
  'aoi.restore': { action: 'AOI update', default: 'AOIs updated' },

  'track.put': { action: 'AOI outline edit', default: 'AOI outlines updated' },
  'track.edit': { action: 'AOI outline edit', default: 'AOI outline updated' },
  'group.put': selectionsLabels('AOI', 'AOI'),
  'noAoi.put': { action: 'No AOI update', default: 'No AOI updated' },

  noop: { action: '', default: '' },

  updateMetricInstances: {
    action: 'metric library update',
    default: 'Metric library updated',
  },

  updatePalettes: {
    action: 'palette library update',
    default: 'Palettes updated',
  },

  // Settings change command
  updateSettings: { action: 'plot update', default: 'Plot updated' },

  updateLayout: { action: 'layout update', default: 'Layout updated' },

  translateLayout: { action: 'layout update', default: 'Layout updated' },

  // Grid item management commands
  addGridItem: {
    action: 'plot addition',
    default: 'Added plot to the nearest empty space in the workspace',
  },

  removeGridItem: {
    action: 'plot removal',
    default: `Removed plot from workspace ${UNDO_HINT}`,
  },


  setLayoutState: {
    action: 'layout reset',
    default: 'Workspace layout returned to the initial state',
  },
}

/**
 * A media change named by what it does and how many stimuli it reaches
 * ("Undo attach pictures to 3 stimuli"): files it brings are attached, a
 * mapping alone places, media left without a file remove it, else the start
 * moved. Only the count is known here; Prepare's steps name the stimulus.
 */
function mediaPutLabels(command: Extract<WorkspaceCommand, { type: 'media.put' }>): CommandLabels {
  if (command.coordinates) return { action: 'gaze coordinates change', default: 'Gaze coordinates changed' }
  if (command.screens && !command.files && !command.media && !command.mappings) return { action: 'screen change', default: 'Screen changed' }
  const kinds = (command.files ?? []).flatMap(({ row }) => {
    const kind = row ? mediaKindOf({ type: row.mime, name: row.name }) : null
    return kind ? [kind] : []
  })
  const verb: MediaVerb =
    kinds.length > 0
      ? 'attach'
      : command.mappings && !command.media
        ? 'place'
        : (command.media ?? []).every(({ row }) => row === null || row.file === NONE)
          ? 'remove'
          : 'start'
  const label = mediaLabel(verb, kinds.length > 0 ? mediaWord(kinds) : 'picture or video', plural(command.stimuli, 'stimulus', 'stimuli'))
  return { action: label.charAt(0).toLowerCase() + label.slice(1), default: label }
}

/** Named by the row picked: "Classification by I-VT, Fixation preset", "Classification by the files". */
function classificationPutLabels(command: Extract<WorkspaceCommand, { type: 'classification.put' }>): CommandLabels {
  const label = `Classification by ${classifierLabel(command.classification)}`
  return { action: label.charAt(0).toLowerCase() + label.slice(1), default: label }
}

/** A put that only deletes says so; anything else it does is an update. */
function aoiPutLabels(command: Extract<WorkspaceCommand, { type: 'aoi.put' }>): CommandLabels {
  if (command.put.length > 0 || command.remove.length === 0) return { action: 'AOI update', default: 'AOIs updated' }
  const noun = command.remove.length === 1 ? 'AOI' : 'AOIs'
  return { action: `${noun} deletion`, default: `${noun} deleted` }
}

/** Removal and duplication act on a set of plots; the noun follows its size. */
function gridSetLabels(
  command: Extract<WorkspaceCommand, { type: 'removeGridItems' | 'duplicateGridItems' }>
): CommandLabels {
  const noun = command.itemIds.length === 1 ? 'plot' : 'plots'
  return command.type === 'removeGridItems'
    ? { action: `${noun} removal`, default: `Removed ${noun} from workspace ${UNDO_HINT}` }
    : {
        action: `${noun} duplication`,
        default: `Duplicated ${noun} to the nearest empty space in the workspace`,
      }
}

/**
 * Gets the appropriate label for a workspace command based on its type (and,
 * for `updateSelections`, its axis) and history state.
 */
const HISTORY_PREFIX = {
  undo: 'Undo',
  redo: 'Redo',
  undone: 'Undone:',
  redone: 'Redone:',
} as const

/** `undo`/`redo` name the control; `undone`/`redone` report it in a toast. */
export function getCommandLabel(
  command: WorkspaceCommand,
  history?: keyof typeof HISTORY_PREFIX
): string | null {
  const labels =
    command.type === 'updateSelections'
      ? SELECTIONS_LABELS[command.axis]
      : command.type === 'applyAxisEdits'
        ? AXIS_LABELS[command.axis]
        : command.type === 'library.put'
          ? LIBRARY_LABELS[command.library]
        : isStimulusSwitch(command)
          ? STIMULUS_CHANGE_LABELS
          : command.type === 'removeGridItems' || command.type === 'duplicateGridItems'
            ? gridSetLabels(command)
            : command.type === 'aoi.put'
              ? aoiPutLabels(command)
              : command.type === 'events.put'
                ? eventsPutLabels(command)
                : command.type === 'media.put'
                  ? mediaPutLabels(command)
                  : command.type === 'classification.put'
                    ? classificationPutLabels(command)
                    : WORKSPACE_COMMAND_LABELS[command.type]

  if (!history) return labels.default
  if (!labels.action) return ''
  return `${HISTORY_PREFIX[history]} ${labels.action}`
}

const metricName = (instance: MetricInstance) =>
  `"${instance.label || defaultInstanceLabel(instance.baseId)}"`

/** One added, removed or edited metric, by name; null for anything broader. */
function describeMetricLibraryChange(
  before: readonly MetricInstance[],
  after: readonly MetricInstance[]
): string | null {
  const beforeById = new Map(before.map(instance => [instance.id, instance]))
  const afterIds = new Set(after.map(instance => instance.id))
  const added = after.filter(instance => !beforeById.has(instance.id))
  const removed = before.filter(instance => !afterIds.has(instance.id))
  const edited = after.filter(instance => {
    const previous = beforeById.get(instance.id)
    return previous !== undefined && JSON.stringify(previous) !== JSON.stringify(instance)
  })
  if (added.length + removed.length + edited.length !== 1) return null
  if (added.length) return `Added metric ${metricName(added[0])}`
  if (removed.length) return `Removed metric ${metricName(removed[0])}`
  return `Updated metric ${metricName(edited[0])}`
}

/**
 * The success toast for a command just applied. `reverse` holds the state it
 * replaced, so a metric library change can say which metric it touched.
 */
export function getSuccessLabel(
  command: WorkspaceCommand,
  reverse: WorkspaceCommand | null
): string | null {
  if (
    command.type === 'updateMetricInstances' &&
    reverse?.type === 'updateMetricInstances'
  ) {
    const change = describeMetricLibraryChange(reverse.instances, command.instances)
    if (change) return change
  }
  return getCommandLabel(command)
}
