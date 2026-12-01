import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAllCategories, getAois, getEventChannels, getStimuli } from '$lib/data/engine/selectors'
import { METRIC_EXPORT_CONTRACT_LONG, METRIC_EXPORT_CONTRACT_WIDE } from '$lib/data/export/mappers/metrics'
import type { DataCapabilities } from '$lib/data/types'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import { leafOf, projectionOutputShape } from '$lib/metrics/core/projection'
import { datasetCanFeed, instanceMatchesContract, metricRequiredCapability } from '$lib/metrics/filters'
import { type MetricInstance } from '$lib/metrics/instances'
import { nearOrAll } from './entities'

/**
 * Why the table cannot hold this instance, or `null` when it can.
 * `instanceMatchesContract` decides; the reasons below name its gates, the
 * last one standing for any other.
 */
export function unfit(inst: MetricInstance, format: 'long' | 'wide', caps: DataCapabilities): string | null {
  const contract = format === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE
  if (instanceMatchesContract(inst, contract, caps)) return null
  const recipe = getRecipe(inst.baseId)
  if (recipe && !datasetCanFeed(inst, caps)) {
    const need = { event: 'event data', spatial: 'fixation coordinates', segmented: 'gaze segments' }
    return `needs ${need[metricRequiredCapability(recipe)]}, which these files do not have`
  }
  if (inst.projection.kind === 'windowed' && format === 'wide')
    return 'is cut into time windows, which only --format long holds'
  return (
    `gives ${projectionOutputShape(inst.projection)}, which the table does not hold; ` +
    `help metrics ${inst.baseId} lists its projections`
  )
}

/** A projection naming an AOI, type, or channel that no stimulus of the files
 *  has. One that only some have is computed, empty on the others. */
export function missingReferences(engine: DataEngine, chosen: MetricInstance[]): { id: string; why: string }[] {
  const names = (list: readonly { displayedName: string }[]) => list.map(item => item.displayedName)
  const stimulusIds = getStimuli(engine).map(s => s.id)
  const aois = new Set(stimulusIds.flatMap(id => names(getAois(engine, id))))
  const events = new Set(stimulusIds.flatMap(id => names(getEventChannels(engine, id))))
  const categories = new Set(names(getAllCategories(engine)))
  return chosen.flatMap(inst => {
    const leaf = leafOf(inst.projection) as unknown as Record<string, { by?: string; name?: string } | string>
    const absent = (known: Set<string>, what: string, name: unknown) =>
      typeof name === 'string' && !known.has(name)
        ? [{ id: inst.id, why: `metric ${inst.id}: no ${what} ${name}.${nearOrAll(name, [...known])}` }]
        : []
    return [
      ...['aoiRef', 'fromAoi', 'toAoi'].flatMap(key => {
        const ref = leaf[key]
        return typeof ref === 'object' && ref.by === 'name' ? absent(aois, 'AOI', ref.name) : []
      }),
      // The engine resolves these two trimmed, and an AOI as written.
      ...absent(categories, 'eye-movement type', typeof leaf.categoryName === 'string' && leaf.categoryName.trim()),
      ...absent(events, 'event channel', typeof leaf.eventName === 'string' && leaf.eventName.trim()),
    ]
  })
}
