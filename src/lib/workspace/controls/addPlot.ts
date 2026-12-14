import { plotRegistry } from '$lib/plots/registry'
import { generateUniqueId } from '$lib/shared/uniqueId'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import type { GridState } from '$lib/workspace/grid/gridState.svelte'
import type { PlotType } from '$lib/workspace/grid/types'
import { lacking, maskOf, needsWords } from '$lib/data/capabilities'
import { remedyOf } from '$lib/data/ingest/formats/registry'
import { responsive } from '../responsive.svelte'
import type { ControlVisualization } from './config'

/** Every plot for the Add Visualization menus; one no trial can feed is unavailable, with what it needs and how to get it. */
export function addablePlots(engine: DataEngine): ControlVisualization[] {
  const study = engine.studyBits
  return (Object.keys(plotRegistry) as PlotType[]).map(id => {
    const def = plotRegistry[id]
    const missing = engine.capable(def.requiresMask) ? null : (lacking(study, def.requiresMask) ?? lacking(0, def.requiresMask))
    const remedy = missing && remedyOf(missing)
    const way = remedy && (remedy.needs === undefined || engine.capable(maskOf([remedy.needs]))) ? ` ${remedy.text}` : ''
    return {
      id,
      label: def.name,
      detail: def.tagline,
      group: def.group,
      keywords: def.keywords,
      unavailable: missing ? `${needsWords(missing)}.${way}` : undefined,
    }
  })
}

// Added while one plot is selected, a plot opens on that plot's stimulus
// and participants axis (selection ids are stimulus-independent).
function inheritedSettings(grid: GridState, vizType: PlotType) {
  const source = grid.selectedItem?.settings as Record<string, unknown> | undefined
  if (!source) return undefined
  const def = plotRegistry[vizType]
  const hasParticipants = def.paneSections.includes('participants')
  const inherits = (key: string) =>
    key === 'participantSelectionId' ? hasParticipants : key in def.getDefaultSettings()
  const settings: Record<string, unknown> = {}
  for (const key of ['stimulusId', 'participantSelectionId', 'hideEmptyParticipants']) {
    if (source[key] !== undefined && inherits(key)) settings[key] = source[key]
  }
  return Object.keys(settings).length > 0 ? settings : undefined
}

/** Adds a plot (at the cell `at` when it is free) and selects it; on desktop that also opens its pane. */
export function addPlot(
  { workspace, grid }: { workspace: WorkspaceCommandBus; grid: GridState },
  vizType: PlotType,
  at?: { x: number; y: number }
): void {
  const newId = generateUniqueId()
  const settings = inheritedSettings(grid, vizType)
  if (workspace.addGridItem(vizType, 'controls', newId, settings, at)) {
    grid.selectOnly(newId)
    if (!responsive.isMobile) grid.openPane(newId)
  }
}
