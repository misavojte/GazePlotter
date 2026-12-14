import type { ColouredItemView, EngineMetadata } from '$lib/data/types'
import { DEFAULT_CATEGORY_COLORS } from '$lib/color/palettes'

export const getDefaultCategoryColor = (index: number): string =>
  DEFAULT_CATEGORY_COLORS[index % DEFAULT_CATEGORY_COLORS.length]

/** The AOI in slot `slot` (its place in the study order), as plots and exports list it. */
export const getAoiAt = (slot: number, metadata: EngineMetadata): ColouredItemView => {
  const { aois } = metadata
  const id = aois.parts.order[slot]
  if (id === undefined) throw new Error(`There is no AOI in slot ${slot}`)
  return { id: slot, name: aois.parts.itemName[id], color: aois.parts.itemColor[id] }
}
