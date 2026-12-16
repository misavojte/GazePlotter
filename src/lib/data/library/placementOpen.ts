import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimulus, stimulusMedium } from '$lib/data/engine/selectors/entitySelectors'
import { needsScreen } from '$lib/data/media/placement'
import { COORDINATES_LABEL } from '$lib/data/media/screens'
import { plural } from './format'
import { showsOwnScreens } from './ownScreens'

/** What is said of where a stimulus's picture lay: still `rule` or `screen` to say ({@link placementOpen}), said to be `moved`, or nothing. */
export type PlacementState = 'rule' | 'screen' | 'moved' | null

/**
 * What must still be said before a stimulus's gaze positions and its
 * picture or video are known to line up, as AOI hits need: the `screen`
 * (its size, or how gaze coordinates count on it), asked first as the rules
 * rest on it, or the `rule` by which the experiment placed the picture.
 * Until a rule is said the picture counts at its own size from the screen's
 * top left; until the screen it waits for is said it has no place (`ShownMedium.unplaced`).
 * `moved`: the user said it has no one place, or that nobody knows it, or
 * the rule rests on a screen said not to be known, for some of them at least.
 * Null when nothing is open: no picture, no gaze with a position on a
 * screen (hits then come from the file, or the gaze was mapped onto the
 * picture), each participant's own video, or a picture as large as every
 * screen, which every rule but a typed position puts in the same place.
 * Of everyone recorded on it, or of `among`.
 */
export function placementState(engine: DataEngine, stimulus: number, among?: readonly number[]): PlacementState {
  const cells = engine.cells
  const shown = stimulusMedium(engine, stimulus)
  if (!cells || !shown || shown.kind === null || showsOwnScreens(engine, stimulus)) return null
  const { fit, width, height } = shown
  const gaze = cells.gazeOn(stimulus).filter(p => !among || among.includes(p))
  if (gaze.length === 0) return null
  const lost = gaze.some(p => isUnplaced(engine, stimulus, p)) ? 'moved' : null
  if (fit === 'unknown') return lost
  // A screen said not to be known is asked for no more; only where the picture lay on it.
  const people = gaze.filter(p => !cells.surface(stimulus, p)?.unknown)
  if (people.length === 0) return fit === null ? 'rule' : lost
  if (people.some(p => cells.unframedOn(stimulus, p) !== null)) return 'screen'
  const sizes = people.map(p => cells.screenOf(stimulus, p))
  if ((fit === null || needsScreen(fit)) && sizes.includes(null)) return 'screen'
  return fit === null && sizes.some(size => size?.width !== width || size.height !== height) ? 'rule' : lost
}

/** Whether the picture has no place among a participant's gaze (`ShownMedium.unplaced`). */
function isUnplaced(engine: DataEngine, stimulus: number, participant: number): boolean {
  const media = engine.metadata?.media
  return (media && engine.cells?.shown(media, stimulus, participant)?.unplaced) ?? false
}

/**
 * Why a stimulus's picture or video has no place among the gaze
 * (`ShownMedium.unplaced`), as a clause; null where nothing is missing.
 * The one wording for the plots, the stimulus's page and its picture.
 */
export function unplacedReason(engine: DataEngine, stimulus: number): string | null {
  const { cells } = engine
  const state = placementState(engine, stimulus)
  if (state === 'moved') return 'it had no one place on the screen'
  if (state !== 'screen' || !cells) return null
  return cells.gazeOn(stimulus).some(p => cells.unframedOn(stimulus, p) === 'start') ? 'nobody said where the gaze data start' : "the screen's size is not known"
}

/** {@link placementState}, only what the user still has to say. */
export function placementOpen(engine: DataEngine, stimulus: number): 'rule' | 'screen' | null {
  const state = placementState(engine, stimulus)
  return state === 'moved' ? null : state
}

/** The methods sentences on what is not known, or was only assumed or typed, of the gaze positions on these stimuli; empty when nothing is. */
export function positionsText(engine: DataEngine, stimuli: readonly number[]): string {
  const cells = engine.cells
  if (!cells) return ''
  const out: string[] = []
  const named = (ids: readonly number[]) => `${plural(ids.length, 'stimulus', 'stimuli')} (${ids.map(id => getStimulus(engine, id).name).join(', ')})`
  const pictured = stimuli.filter(id => !showsOwnScreens(engine, id) && stimulusMedium(engine, id)?.kind)
  // No rule said: taken at its own size, top left, wherever the gaze is in the screen's pixels.
  const assumed = pictured.filter(id => stimulusMedium(engine, id)?.fit === null && placementOpen(engine, id) !== null && cells.gazeOn(id).some(p => !isUnplaced(engine, id, p)))
  if (assumed.length > 0)
    out.push(`For ${named(assumed)}, how the picture or video lay on the screen was not known for every recording; where unknown, it was taken at its own size from the screen's top left corner, which AOI hits depend on.`)
  const lost = pictured.filter(id => cells.gazeOn(id).some(p => isUnplaced(engine, id, p)))
  const waiting = lost.filter(id => placementOpen(engine, id) !== null)
  if (waiting.length > 0) out.push(`For ${named(waiting)}, the screen's size or how gaze coordinates count on it was not known, for every recording or some, so the picture or video could not be placed and hits of AOIs drawn on it are missing there.`)
  const moved = lost.filter(id => !waiting.includes(id))
  if (moved.length > 0) out.push(`For ${named(moved)}, the picture or video moved on the screen or its place was not known, for every recording or some, so hits of AOIs drawn on it are missing there.`)

  const people = (id: number) => Array.from(cells.participantItems).filter(p => cells.recording(id, p) >= 0)
  const another = stimuli.filter(id =>
    people(id).some(p => {
      const tracker = cells.trackers[cells.recording(id, p)]
      const surface = cells.surface(id, p)
      return surface?.kind === 'screen' && (surface.pxFrom === 'typed' || surface.distanceFrom === 'typed') && ((tracker.display !== null && surface.pxFrom !== 'tracker') || (tracker.eyeMm !== null && surface.distanceFrom !== 'tracker'))
    })
  )
  if (another.length > 0) out.push(`For ${named(another)}, the screen and viewing distance are those typed in GazePlotter, in place of what the tracker recorded.`)
  const pictures = stimuli.filter(id => people(id).some(p => cells.surface(id, p)?.kind === 'picture' && cells.hasVisualAngle(id, p)))
  if (pictures.length > 0) out.push(`For ${named(pictures)}, whose gaze was mapped onto the picture, visual angles rest on the picture's real width and one viewing distance, both typed.`)

  // How coordinates were read where the file does not say: the count of recordings by reading.
  const readings = new Map<string, Set<number>>()
  const undescribed = new Set<number>()
  for (const id of stimuli) {
    for (const p of cells.gazeOn(id)) {
      const r = cells.recording(id, p)
      const { coordinates, from } = cells.readings[r]
      if (from === 'file') continue
      undescribed.add(r)
      const why = cells.unframedOn(id, p)
      const label = COORDINATES_LABEL[coordinates].replace(/^[A-Z]/, c => c.toLowerCase())
      const note =
        why === 'size' ? "set by hand, but not in pixels of the screen, as its size is not known"
        : why ? 'assumed, though the values do not look like it'
        : from === 'typed' ? 'set by hand' : 'assumed'
      const reading = `${label} (${note})`
      readings.set(reading, (readings.get(reading) ?? new Set()).add(r))
    }
  }
  if (readings.size > 0) out.push(`The file does not state how gaze coordinates count for ${plural(undescribed.size, 'recording', 'recordings')}; they were read as ${[...readings].map(([reading, n]) => (readings.size === 1 ? reading : `${reading} for ${n.size}`)).join('; ')}.`)
  return out.join(' ')
}
