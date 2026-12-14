import { isKind, isStimulusScoped, type HighlightKind, type HighlightRef } from '$lib/data/highlightRef'

/** A plot's highlights as the platform links them; `stimulusId` is the stimulus item it shows, if it has one. */
export type HighlightTarget = {
  id: number
  kinds: readonly HighlightKind[]
  settings: { stimulusId?: number; highlights?: readonly HighlightRef[] }
}

/**
 * The `highlights` updates of one click: the clicked plot toggles `ref`, and
 * every other target that shows its kind (on the same stimulus, for a
 * per-stimulus kind) takes the clicked plot's new state (set, not toggled, so
 * differing plots converge).
 */
export function linkedHighlightUpdates(
  clicked: HighlightTarget,
  ref: HighlightRef,
  others: readonly HighlightTarget[]
): { itemId: number; settings: { highlights: HighlightRef[] } }[] {
  const own = clicked.settings.highlights ?? []
  const on = !own.includes(ref)
  const toggled = (current: readonly HighlightRef[]) => (on ? [...current, ref] : current.filter(h => h !== ref))
  const updates = [{ itemId: clicked.id, settings: { highlights: toggled(own) } }]
  const scoped = isStimulusScoped(ref)
  for (const other of others) {
    const current = other.settings.highlights ?? []
    if (!other.kinds.some(kind => isKind(ref, kind))) continue
    if (scoped && other.settings.stimulusId !== clicked.settings.stimulusId) continue
    if (current.includes(ref) === on) continue
    updates.push({ itemId: other.id, settings: { highlights: toggled(current) } })
  }
  return updates
}
