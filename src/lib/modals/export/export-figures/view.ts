import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { PlotView } from '$lib/plots/definePlot'
import { snapshotSettings } from '$lib/plots/shared/plotData.svelte'
import { resolvePlotRuntime } from '$lib/plots/registry'
import type { AllGridTypes, GridState } from '$lib/workspace/grid'
import type { GridItemMap, PlotType } from '$lib/workspace/grid/types'
import { getWorkspaceCanvasExportDimensions } from '../shared/helpers'
import type { PlotExportProps } from './types'

/**
 * Resolve a grid item's export view-model via its plot's `deriveView`: the
 * same single source the on-screen container renders from. Returns `null`
 * when the plot has nothing to draw.
 */
export function deriveItemView<K extends PlotType>(
  engine: DataEngine,
  item: GridItemMap[K]
): PlotView | null {
  const config = resolvePlotRuntime(item.type).view
  // Same reactive/plain boundary the on-screen containers apply (usePlotData):
  // deriveView receives a plain frozen snapshot, never a live `$state` proxy.
  const settings = snapshotSettings(item.settings)
  return config.deriveView(engine, settings, {
    itemWidth: item.w,
    itemHeight: item.h,
  })
}

/** The highlights an item's plot draws: its `highlights` setting when it declares them. */
export function itemHighlights(item: AllGridTypes): readonly number[] {
  if (!resolvePlotRuntime(item.type).highlights) return []
  return (item.settings as { highlights?: readonly number[] }).highlights ?? []
}

/** One figure's page: its sheet on the board with the uniform export margin around it, CSS px. */
export function itemExportProps(
  item: AllGridTypes,
  grid: GridState,
  margin: number
): PlotExportProps {
  const { width, height } = getWorkspaceCanvasExportDimensions(item, grid.config, margin)
  return { width, height, margin }
}
