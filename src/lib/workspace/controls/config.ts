import type { MenuItem } from '$lib/context-menu'
import { PLOT_GROUPS, type PlotGroup } from '$lib/plots/groups'
import { PLOT_GLYPHS } from '$lib/plots/glyphs'
import type { PlotType } from '$lib/workspace/grid/types'

export interface ControlVisualization {
  id: PlotType
  label: string
  detail?: string
  group: PlotGroup
  keywords?: string
  /** Why the loaded dataset cannot feed this plot; unset when it can. */
  unavailable?: string
}

/** The add-visualization menu: wide enough for a thumbnail beside the
 *  tagline; past the height cap the list scrolls and search finds the rest. */
export const ADD_MENU_WIDTH = 280
export const ADD_MENU_MAX_HEIGHT = 440

/**
 * One flat list: a heading per non-empty group in PLOT_GROUPS order, then
 * its plots, each with its thumbnail. Plots the dataset cannot feed go to a
 * last section, disabled, each with its reason, so the usable list above
 * runs uninterrupted.
 */
export function addVisualizationItems(
  visualizations: ControlVisualization[],
  onAdd: (id: PlotType) => void
): MenuItem[] {
  const toItem = (v: ControlVisualization): MenuItem => ({
    label: v.label,
    detail: v.detail,
    keywords: [v.detail, v.keywords].filter(Boolean).join(' '),
    thumbnail: PLOT_GLYPHS[v.id],
    disabled: v.unavailable !== undefined,
    disabledReason: v.unavailable,
    onAction: () => onAdd(v.id),
  })
  const section = (label: string, items: ControlVisualization[]): MenuItem[] =>
    items.length === 0 ? [] : [{ isDivider: true, label }, ...items.map(toItem)]
  const available = visualizations.filter(v => v.unavailable === undefined)
  return [
    ...PLOT_GROUPS.flatMap(group => section(group.label, available.filter(v => v.group === group.key))),
    ...section('Not available for this data', visualizations.filter(v => v.unavailable !== undefined)),
  ]
}
