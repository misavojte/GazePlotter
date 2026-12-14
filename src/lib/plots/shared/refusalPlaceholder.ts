import type { AoiNarrowing } from '$lib/data/engine'
import { getAois } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { meetsNeed, refusalMessage, unmetNeed, type Refusal } from '$lib/metrics/core/aoiSlots'
import type { MetricInstance } from '$lib/metrics/instances'
import type { PlotPlaceholderContent } from './drawCanvasPlaceholder'

/**
 * The placeholder of a plot whose metric the shown AOIs refuse on the
 * stimulus ({@link Refusal}, under the plot's `aoiSelectionId`): the reason,
 * then one step. Shared fixations add what the plot needs. The step is
 * `step` when the plot has its own way out (a layout that does not need it),
 * else an existing AOI selection that meets the need on this stimulus, else
 * a new one: AOIs that share fixations go to separate plots; for unknown
 * visibility, a selection without the AOI named when there is one, else of
 * AOIs counted by drawn outlines.
 */
export function refusalPlaceholder(args: {
  engine: DataEngine
  stimulusId: number
  aoiSelectionId: AoiNarrowing | undefined
  refusal: Refusal
  step?: string | null
}): PlotPlaceholderContent {
  const { engine, stimulusId, refusal } = args
  const names = getAois(engine, stimulusId, args.aoiSelectionId).map(a => a.name)
  const step = args.step ?? existingSelectionStep(engine, stimulusId, refusal) ?? newSelectionStep(refusal, names)
  const message = refusalMessage(refusal, names, null)
  return { message: refusal.need === 'partition' ? `${message} This plot needs one AOI per fixation.` : message, steps: [step] }
}

/** The placeholder of a metric the shown AOIs refuse on the stimulus, or null when they meet its need. */
export function refusalOf(
  engine: DataEngine,
  instance: MetricInstance,
  stimulusId: number,
  aoiSelectionId: AoiNarrowing | undefined,
): PlotPlaceholderContent | null {
  const refusal = unmetNeed(engine, instance, stimulusId, aoiSelectionId)
  return refusal ? refusalPlaceholder({ engine, stimulusId, aoiSelectionId, refusal }) : null
}

function existingSelectionStep(engine: DataEngine, stimulusId: number, refusal: Refusal): string | null {
  for (const selection of engine.metadata?.aois.selections ?? []) {
    if (meetsNeed(engine, stimulusId, selection.id, refusal.need)) return `Pick '${selection.name}' in Areas of Interest`
  }
  return null
}

function newSelectionStep(refusal: Refusal, names: readonly string[]): string {
  if (refusal.need === 'known-visibility') {
    return refusal.unknown.length > 1
      ? 'Make a selection in Areas of Interest of AOIs counted by drawn outlines'
      : `Make a selection without ${names[refusal.unknown[0]] ?? ''} in Areas of Interest`
  }
  return 'Show them in separate plots with a selection'
}
