import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAllCategories, getAois, getEventChannels, getStimuli } from '$lib/data/engine/selectors'
import { METRIC_EXPORT_CONTRACT_LONG, METRIC_EXPORT_CONTRACT_WIDE } from '$lib/data/export/mappers/metrics'
import { lacking } from '$lib/data/capabilities'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import { leafOf, namedReferences, projectionOutputShape } from '$lib/metrics/core/projection'
import { leafRuledOutBy } from '$lib/metrics/core/validation'
import { instanceMatchesContract, metricRequires } from '$lib/metrics/filters'
import { type MetricInstance } from '$lib/metrics/instances'
import { nearOrAll } from '$lib/data/analysis'

/** Why the table cannot hold this instance, or `null`. `instanceMatchesContract` decides; the last reason stands for any other gate. */
export function unfit(inst: MetricInstance, format: 'long' | 'wide', bits: number): string | null {
  const contract = format === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE
  if (instanceMatchesContract(inst, contract, bits)) return null
  const recipe = getRecipe(inst.baseId)
  const missing = recipe && lacking(bits, metricRequires(recipe).mask)
  if (missing) return `needs ${missing.what}, which these files do not have`
  const ruledOut = recipe && leafRuledOutBy(recipe.params, leafOf(inst.projection).kind, inst.params)
  if (ruledOut) return `takes no ${leafOf(inst.projection).kind} scope with ${ruledOut.id}=true; help metrics ${inst.baseId} says what each parameter rules out`
  if (inst.projection.kind === 'windowed' && format === 'wide')
    return 'is cut into time windows, which only --format long holds'
  return (
    `gives ${projectionOutputShape(inst.projection)}, which the table does not hold; ` +
    `help metrics ${inst.baseId} lists its projections`
  )
}

/** A projection naming an AOI, type or channel that no stimulus has; one that only some have is computed, empty on the others. */
export function missingReferences(engine: DataEngine, chosen: MetricInstance[]): { id: string; why: string }[] {
  // The engine trims a type and a channel on both sides, and takes an AOI as written.
  const trimmed = (list: readonly { name: string }[]) => list.map(item => item.name.trim())
  const stimulusIds = getStimuli(engine).map(s => s.id)
  const tables = {
    AOI: new Set(stimulusIds.flatMap(id => getAois(engine, id).map(aoi => aoi.name))),
    'eye-movement type': new Set(trimmed(getAllCategories(engine))),
    'event channel': new Set(stimulusIds.flatMap(id => trimmed(getEventChannels(engine, id)))),
  }
  return chosen.flatMap(inst =>
    namedReferences(inst.projection).flatMap(({ what, name: written }) => {
      const name = what === 'AOI' ? written : written.trim()
      const known = tables[what]
      if (known.has(name)) return []
      return [{ id: inst.id, why: `metric ${inst.id}: no ${what} ${name}.${nearOrAll(name, [...known])}` }]
    })
  )
}
