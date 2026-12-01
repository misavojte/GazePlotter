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

interface BaseHandlers {
  onrenameInstance: (id: string, label: string) => void
  oncreateInstance: CreateInstanceHandler
  ondeleteInstance: (id: string) => void
}

export interface SingleSelectMetricHandlers extends BaseHandlers {
  onchange: (ids: string[]) => void
}

export interface MultiSelectMetricHandlers extends BaseHandlers {
  onchange: (ids: string[]) => void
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

function baseHandlers(
  engine: DataEngine,
  workspace: WorkspaceCommandBus,
  onCreated: (newId: string, forkOf?: string) => void,
  onDeleted: (id: string) => void,
): BaseHandlers {
  return {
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
    // A fork ("Save as new") swaps in for its original on this plot only.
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
      if (replacingId == null) onCreated(inst.id, forkOf)
    },
    ondeleteInstance: id => {
      workspace.apply({
        type: 'updateMetricInstances',
        instances: currentInstances(engine).filter(i => i.id !== id),
        source: 'metricLibrary.delete',
      })
      onDeleted(id)
    },
  }
}

export function singleSelectMetricHandlers(
  engine: DataEngine,
  workspace: WorkspaceCommandBus,
  getSelected: () => string | null,
  setSelected: (id: string | null) => void,
): SingleSelectMetricHandlers {
  return {
    onchange: ids => setSelected(ids[0] ?? null),
    ...baseHandlers(
      engine,
      workspace,
      newId => setSelected(newId),
      id => {
        if (getSelected() === id) setSelected(null)
      },
    ),
  }
}

export function multiSelectMetricHandlers(
  engine: DataEngine,
  workspace: WorkspaceCommandBus,
  getSelected: () => string[],
  setSelected: (ids: string[]) => void,
): MultiSelectMetricHandlers {
  return {
    onchange: ids => setSelected(ids),
    ...baseHandlers(
      engine,
      workspace,
      (newId, forkOf) => {
        const current = getSelected()
        setSelected(
          forkOf != null && current.includes(forkOf)
            ? current.map(id => (id === forkOf ? newId : id))
            : [...current, newId],
        )
      },
      id => setSelected(getSelected().filter(x => x !== id)),
    ),
  }
}
