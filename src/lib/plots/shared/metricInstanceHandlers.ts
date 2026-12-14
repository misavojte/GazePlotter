import type { DataEngine } from '$lib/data/engine'
import type { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { createMetricInstance } from '$lib/metrics'
import { withFreeSuffix } from '$lib/shared/namePattern'
import type { GroupReduction, MetricInstance, Projection } from '$lib/metrics'

/**
 * THE create/replace-instance callback signature — shared by every consumer
 * (metric-library modal steps, `MetricSelect`, the handler factories below) so
 * the parameter list can never drift between them.
 */
export type CreateInstanceHandler = (
  baseId: string,
  params: Record<string, unknown>,
  label: string,
  projection: Projection,
  replacingId?: string,
  reduction?: GroupReduction,
  forkOf?: string,
) => void

interface MetricHandlers {
  onchange: (ids: string[]) => void
  onrenameInstance: (id: string, label: string) => void
  oncreateInstance: CreateInstanceHandler
  ondeleteInstance: (id: string) => void
}

// Every mutation is a delta of the full instances array dispatched as ONE
// `updateMetricInstances` command (single undo step; bumps the redraw epoch
// on all items). Nothing edits `engine.metadata.metricInstances` directly.

function currentInstances(engine: DataEngine): MetricInstance[] {
  return engine.metadata?.metricInstances ?? []
}

function renamed(
  instances: MetricInstance[],
  id: string,
  label: string
): MetricInstance[] | null {
  const trimmed = label.trim()
  if (trimmed.length === 0) return null
  const idx = instances.findIndex(i => i.id === id)
  if (idx < 0) return null
  const next = [...instances]
  next[idx] = { ...next[idx], label: trimmed }
  return next
}

// A new instance never shares a label: "Dwell time" -> "Dwell time (2)".
function uniqueLabel(instances: MetricInstance[], label: string): string {
  const taken = new Set(instances.map(i => i.label))
  if (!taken.has(label)) return label
  const base = label.replace(/ \(\d+\)$/, '')
  return withFreeSuffix(base, name => taken.has(name))
}

/**
 * The metric library's handlers for one selection. A single-select plot holds
 * at most one id: a new instance replaces it. A multi-select plot appends a new
 * instance, and a fork ("Save as new") swaps in for its original on this plot
 * only. Deleting an instance drops it from the selection.
 */
export function metricHandlers(
  engine: DataEngine,
  workspace: WorkspaceCommandBus,
  multiSelect: boolean,
  getSelected: () => string[],
  setSelected: (ids: string[]) => void,
): MetricHandlers {
  return {
    onchange: ids => setSelected(multiSelect ? ids : ids.slice(0, 1)),
    onrenameInstance: (id, label) => {
      const next = renamed(currentInstances(engine), id, label)
      if (next) {
        workspace.apply({
          type: 'updateMetricInstances',
          instances: next,
          source: 'metricLibrary.rename',
        })
      }
    },
    // Replacing keeps the id and the list position, so every plot pointing at
    // the instance follows the edit.
    oncreateInstance: (baseId, params, label, projection, replacingId, reduction, forkOf) => {
      const current = currentInstances(engine)
      const inst = createMetricInstance({
        baseId,
        params,
        projection,
        label: replacingId != null ? label : uniqueLabel(current, label),
        reduction,
        id: replacingId,
      })
      if (!inst) return
      const next =
        replacingId != null
          ? current.map(i => (i.id === replacingId ? inst : i))
          : [...current, inst]
      workspace.apply({
        type: 'updateMetricInstances',
        instances: next,
        source: 'metricLibrary.create',
      })
      if (replacingId != null) return
      const selected = getSelected()
      if (!multiSelect) setSelected([inst.id])
      else if (forkOf != null && selected.includes(forkOf)) setSelected(selected.map(id => (id === forkOf ? inst.id : id)))
      else setSelected([...selected, inst.id])
    },
    ondeleteInstance: id => {
      workspace.apply({
        type: 'updateMetricInstances',
        instances: currentInstances(engine).filter(i => i.id !== id),
        source: 'metricLibrary.delete',
      })
      const selected = getSelected()
      if (selected.includes(id)) setSelected(selected.filter(x => x !== id))
    },
  }
}
