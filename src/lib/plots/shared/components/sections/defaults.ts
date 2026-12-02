import type { SectionField } from '$lib/plots/definePlot'

/**
 * "Changed from default": the pane shows a setting the analyst moved off the
 * plot's default with its label in ink, and offers a reset per section.
 * Reviewers' first question about a figure is what was changed; this answers
 * it at a glance.
 *
 * Tracked: every field holding a setting with a meaningful default. Not
 * tracked: data picks (the stimulus or participant a plot shows has no
 * "default", only a starting value), the metric (always chosen), the colour
 * scale (its own control), and display-only text.
 */
export function tracksDefault(field: SectionField): boolean {
  switch (field.kind) {
    case 'info':
    case 'metrics':
    case 'colorScale':
    case 'scaleRange':
    case 'stimulusColorRange':
      return false
    case 'enum':
      return !(field.valueKind === 'number' && field.key.endsWith('Id'))
    default:
      return true
  }
}

/** The field's default: the plot's default setting, else the field's own. */
export function fieldDefault(field: SectionField, defaults: Record<string, unknown>): unknown {
  if (!('key' in field)) return undefined
  if (field.key in defaults) return defaults[field.key]
  return 'default' in field ? field.default : undefined
}

/** Settings compare by value (arrays and objects included); unset equals null. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
