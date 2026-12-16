import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimulus, stimulusMedium } from '$lib/data/engine/selectors/entitySelectors'
import { needsScreen } from '$lib/data/media/placement'
import { COORDINATES_LABEL, screenPx } from '$lib/data/media/screens'
import { plural } from './format'
import { showsOwnScreens } from './ownScreens'

/**
 * What must still be said before a stimulus's gaze positions and its
 * picture or video are known to line up, as AOI hits need: the `screen`
 * (its size, or how gaze coordinates count on it), asked first as the rules
 * rest on it, or the `rule` by which the experiment placed the picture.
 * Until then the picture counts at its own size from the screen's top left.
 * Null when nothing is open: no picture, no gaze with a position on a
 * screen (hits then come from the file, or the gaze was mapped onto the
 * picture), each participant's own video, or a picture as large as every
 * screen, which every rule but a typed position puts in the same place.
 */
export function placementOpen(engine: DataEngine, stimulus: number): 'rule' | 'screen' | null {
  const cells = engine.cells
  const shown = stimulusMedium(engine, stimulus)
  if (!cells || !shown || shown.kind === null || showsOwnScreens(engine, stimulus)) return null
  const recordings = cells.gazeOn(stimulus)
  if (recordings.length === 0) return null
  if (recordings.some(r => cells.unframed.has(r))) return 'screen'
  const { fit, width, height } = shown
  const sizes = recordings.map(r => screenPx(cells.screens[r]))
  if ((fit === null || needsScreen(fit)) && sizes.includes(null)) return 'screen'
  return fit === null && sizes.some(size => size?.width !== width || size.height !== height) ? 'rule' : null
}

/** The methods sentences on what is not known, or was only assumed, of the gaze positions on these stimuli; empty when nothing is. */
export function positionsText(engine: DataEngine, stimuli: readonly number[]): string {
  const cells = engine.cells
  if (!cells) return ''
  const out: string[] = []
  const open = stimuli.filter(id => placementOpen(engine, id) !== null)
  if (open.length > 0)
    out.push(`For ${plural(open.length, 'stimulus', 'stimuli')} (${open.map(id => getStimulus(engine, id).name).join(', ')}), how the picture or video and the gaze lay on the screen was not known for every recording; where unknown, the picture was taken at its own size from the screen's top left corner, which AOI hits depend on.`)

  // How coordinates were read where the file does not say: the count of recordings by reading.
  const readings = new Map<string, number>()
  const undescribed = new Set(stimuli.flatMap(id => cells.gazeOn(id)).filter(r => cells.screens[r].coordinatesFrom !== 'tracker'))
  for (const r of undescribed) {
    const { coordinates, coordinatesFrom } = cells.screens[r]
    const why = cells.unframed.get(r)
    const label = COORDINATES_LABEL[coordinates].replace(/^[A-Z]/, c => c.toLowerCase())
    const note =
      why === 'size' ? "set by hand, but not converted, as the screen's size is not known"
      : why ? 'assumed, though the values lie within 2 of zero, so they are unlikely to be pixels'
      : coordinatesFrom === 'typed' ? 'set by hand' : 'assumed'
    const reading = `${label} (${note})`
    readings.set(reading, (readings.get(reading) ?? 0) + 1)
  }
  if (readings.size > 0) out.push(`The file does not state how gaze coordinates count for ${plural(undescribed.size, 'recording', 'recordings')}; they were read as ${[...readings].map(([reading, n]) => (readings.size === 1 ? reading : `${reading} for ${n}`)).join('; ')}.`)
  return out.join(' ')
}
