import type { SectionField } from '$lib/plots/definePlot'

/** The longest option label that shows in full in a segment of the pane's
 *  224px control column: two segments hold about 16 characters, three about 10. */
export const SEGMENT_MAX_LABEL = { 2: 16, 3: 10 } as const

/**
 * THE rule for when an enum renders as a segmented control instead of a select:
 * its options are fixed in code (not computed from data, so a control never
 * changes type between datasets), there are 2 or 3 of them, and every label
 * shows in full. Otherwise it is a select. One rule users can predict: a
 * short, fixed choice is always visible; a list is a menu.
 */
export function segmentable(field: SectionField): boolean {
  if (field.kind !== 'enum' || typeof field.options === 'function') return false
  const n = field.options.length
  if (n !== 2 && n !== 3) return false
  const max = SEGMENT_MAX_LABEL[n]
  return field.options.every(o => o.label.length <= max)
}
