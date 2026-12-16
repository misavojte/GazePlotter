import type { CellView } from '$lib/data/engine/cellView'
import { hasVisualAngle, type RecordingScreen, type Unframed } from '$lib/data/media/screens'
import { medianSorted } from '$lib/metrics/core/numeric'

/**
 * What the Screen page and the Stimuli library's Screen row say of the
 * study's screens: the recordings grouped by the screen they resolve to,
 * so a study on one monitor reads as one line and a combined study as a
 * few. Recordings whose gaze an export mapped onto a picture are on no
 * screen and only counted.
 */

/** Recordings sharing one resolved screen, and whether their gaze is in its pixels (`CellView.unframed`). */
export interface ScreenGroup {
  screen: RecordingScreen
  inPixels: boolean
  recordings: number[]
}

export interface ScreenSummary {
  groups: ScreenGroup[]
  /** Recordings whose gaze an export mapped onto a picture. */
  mapped: number
  /** The Screen row's word: the one size, "Mixed sizes", or "Size unknown"; null without recordings on a screen. */
  word: string | null
  /** Recordings that give visual angle, and the recordings on a screen. */
  angle: { has: number; of: number }
  /** Recordings whose format does not state its coordinates: the typed coordinates count for them. */
  unstated: number
  /** Recordings whose gaze is not in screen pixels, counted by why. */
  unframed: Record<Unframed, number>
}

const keyOf = (s: RecordingScreen) => [s.widthPx, s.heightPx, s.pxFrom, s.widthMm.toFixed(1), s.heightMm.toFixed(1), s.mmFrom, s.distanceFrom === 'typed' ? s.distanceMm : '', s.distanceFrom, s.coordinates].join('|')

export function screenSummary(cells: CellView): ScreenSummary {
  const byKey = new Map<string, ScreenGroup>()
  let mapped = 0
  let has = 0
  let unstated = 0
  const unframed: Record<Unframed, number> = { size: 0, share: 0, centred: 0 }
  for (const why of cells.unframed.values()) unframed[why]++
  cells.screens.forEach((screen, r) => {
    if (cells.frames[r] === 'picture') {
      mapped++
      return
    }
    const inPixels = !cells.unframed.has(r)
    if (inPixels && hasVisualAngle(screen)) has++
    if (cells.frames[r] === 'unknown') unstated++
    const key = `${keyOf(screen)}|${inPixels}`
    const group = byKey.get(key)
    if (group) group.recordings.push(r)
    else byKey.set(key, { screen, inPixels, recordings: [r] })
  })
  // A group the tracker measured shows its recordings' median viewing distance.
  const groups = [...byKey.values()]
    .map(g => (g.screen.distanceFrom === 'tracker' ? { ...g, screen: { ...g.screen, distanceMm: medianSorted(g.recordings.map(r => cells.screens[r].distanceMm).filter(Number.isFinite).sort((a, b) => a - b)) } } : g))
    .sort((a, b) => b.recordings.length - a.recordings.length)
  const sizes = new Set(groups.map(g => (g.screen.pxFrom ? `${g.screen.widthPx} × ${g.screen.heightPx} px` : 'Size unknown')))
  const word = groups.length === 0 ? null : sizes.size === 1 ? [...sizes][0] : 'Mixed sizes'
  return { groups, mapped, word, angle: { has, of: cells.screens.length - mapped }, unstated, unframed }
}

/** Typed values that look wrong, by where they are typed: said beside them, never refused. */
export function implausible(values: { widthPx: number; heightPx: number; widthMm: number; heightMm: number; distanceMm: number }): { size: string[]; distance: string[] } {
  const size: string[] = []
  const distance: string[] = []
  const { widthPx, heightPx, widthMm, heightMm, distanceMm } = values
  const typed = (v: number) => !Number.isNaN(v)
  if ([widthPx, heightPx, widthMm, heightMm].some(v => typed(v) && !(v > 0))) size.push('A size must be above 0: such a value is not used.')
  if (typed(widthPx) !== typed(heightPx) || typed(widthMm) !== typed(heightMm)) size.push('A size needs both its width and its height.')
  if (widthPx > 0 && widthMm > 0) {
    const perMm = widthPx / widthMm
    if (perMm < 1 || perMm > 10) size.push(`That is ${perMm.toFixed(1)} px per mm; screens have 1 to 10. Check that the millimetres are the lit area's width.`)
    if (heightPx > 0 && heightMm > 0 && Math.abs(heightPx / heightMm / perMm - 1) > 0.1) size.push("The pixels per mm differ by more than 10 % across and down: check both sizes, or the screen's pixels are not square.")
  }
  if (typed(distanceMm) && !(distanceMm > 0)) distance.push('A distance must be above 0: such a value is not used.')
  else if (distanceMm > 0 && (distanceMm < 300 || distanceMm > 1500)) distance.push(`${Math.round(distanceMm)} mm is outside the usual 300 to 1500 mm for a screen: check the unit.`)
  return { size, distance }
}
