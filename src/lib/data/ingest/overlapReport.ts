import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois, getStimuli } from '$lib/data/engine'
import { aoiOverlaps, buildAoiSlots, overlapMessage } from '$lib/metrics/core/aoiSlots'
import { getRecipe } from '$lib/metrics/core/defineMetric'

/**
 * What the AOI overlap rule means for a study, worked out from its current
 * AOIs whenever the import report or `inspect` reads it, never saved: one line per
 * stimulus whose AOIs share fixations (the pair sharing the most, then the count of the rest),
 * then one line for the plots that need one AOI per fixation. Nothing when
 * no two AOIs share a fixation. Every AOI of the stimulus counts, as in a
 * plot with no AOI selection, and every fixation of every participant
 * ({@link aoiOverlaps}). Read after the load: it needs the hit index, so a
 * reactive reader also reads `hitEpoch`.
 */
export function overlapReport(engine: DataEngine): string[] {
  const lines: string[] = []
  if (!engine.metadata) return lines
  for (const { id, name } of getStimuli(engine)) {
    const names = getAois(engine, id).map(a => a.name)
    // One AOI shares nothing: its hits stay unread.
    if (names.length < 2) continue
    const slots = buildAoiSlots(engine, id)
    const overlaps = slots ? aoiOverlaps(slots) : null
    if (overlaps && overlaps.length > 0) lines.push(overlapMessage(overlaps, names, name))
  }
  if (lines.length > 0) lines.push('Plots that need one AOI per fixation stop on these stimuli.')
  return lines
}

/**
 * A study just opened from a version 6 file, loaded: when its AOIs share
 * fixations, the one-time load note that version 6 plots counted those
 * fixations differently. Never saved. Null when no two AOIs share one.
 */
export function v6OverlapNote(engine: DataEngine): string | null {
  const meta = engine.metadata
  if (!meta || overlapReport(engine).length === 0) return null
  // Version 6 left multi-AOI fixations out of AOI recurrence.
  const rqa = meta.metricInstances.some(inst => getRecipe(inst.baseId)?.category === 'rqa-aoi')
  return `Plots that need one AOI per fixation now stop where AOIs share a fixation, instead of counting it twice${rqa ? ' or leaving it out' : ''}.`
}
