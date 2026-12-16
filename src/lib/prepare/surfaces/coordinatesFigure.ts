import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { stimulusMedium } from '$lib/data/engine'
import { COORDINATES_OF, toOwnFrame, type Coordinates, type Units } from '$lib/data/media/screens'
import { placedRegion, type ScreenPx } from '$lib/data/media/placement'
import type { Rect } from '$lib/data/media/mediaAlignment'

/** The same gaze under each way its file may count it: a stimulus people saw, its picture, and its fixations as each reading puts them. */
export interface ReadingsShown {
  stimulus: number
  screen: ScreenPx
  region: Rect | null
  readings: { coordinates: Coordinates; dots: Float64Array }[]
}

/** The fixations a figure draws. */
const DOTS = 400

/** Recordings whose file does not say how their gaze counts, by what their values can count in: one answer each. */
export interface ReadingKind {
  units: Units
  recordings: readonly number[]
  participants: readonly number[]
  /** What was said of all of them; null while nobody said, or where they differ. */
  value: Coordinates | null
}

/** The kinds of gaze values these participants' files hold, those that still need an answer first; a recording without a gaze position is asked nothing. */
export function readingKinds(engine: DataEngine, participants: readonly number[]): ReadingKind[] {
  const cells = engine.cells
  if (!cells) return []
  const by = new Map<Units, { recordings: Set<number>; participants: Set<number>; open: boolean }>()
  for (const p of participants) for (let s = 0; s < cells.stimuliCount; s++) {
    const r = cells.recording(s, p)
    const units = r < 0 || cells.readings[r].from === 'file' ? null : cells.units[r]
    if (!units) continue
    const kind = by.get(units) ?? { recordings: new Set(), participants: new Set(), open: false }
    kind.recordings.add(r)
    kind.participants.add(p)
    kind.open ||= cells.unframedOn(s, p) === 'start'
    by.set(units, kind)
  }
  return [...by]
    .sort(([, a], [, b]) => Number(b.open) - Number(a.open) || b.recordings.size - a.recordings.size)
    .map(([units, kind]) => {
      const said = new Set([...kind.recordings].map(r => (cells.readings[r].from === 'typed' ? cells.readings[r].coordinates : null)))
      return { units, recordings: [...kind.recordings], participants: [...kind.participants], value: said.size === 1 ? [...said][0] : null }
    })
}

/** {@link ReadingsShown} of one kind of values, on the stimulus with a picture and the most fixations; null without gaze. Read from the positions as imported, so it stays the same once one is chosen. */
export function readingsShown(engine: DataEngine, { units, participants }: ReadingKind): ReadingsShown | null {
  const cells = engine.cells
  const seg = engine.evidence?.segments
  if (!cells || !seg?.x || !seg.y) return null
  let best = { stimulus: -1, score: 0 }
  for (let s = 0; s < cells.stimuliCount; s++) {
    if (cells.stimulusOf(s) !== s) continue
    let n = 0
    for (const p of participants) {
      const { startIndex, endIndex } = cells.fixationRange(s, p)
      n += endIndex - startIndex
    }
    // A picture shows which way is up.
    const score = n * (stimulusMedium(engine, s)?.kind ? 1000 : 1)
    if (score > best.score) best = { stimulus: s, score }
  }
  if (best.stimulus < 0) return null
  const xs: number[] = []
  const ys: number[] = []
  for (const p of participants) {
    const { startIndex, endIndex } = cells.fixationRange(best.stimulus, p)
    for (let k = startIndex; k < endIndex && xs.length < DOTS; k++) {
      const i = cells.fixationIndex[k]
      if (!Number.isFinite(seg.x[i]) || !Number.isFinite(seg.y[i])) continue
      xs.push(seg.x[i])
      ys.push(seg.y[i])
    }
  }
  // Without the screen's size, shares still place on any screen; pixels on one as large as the gaze reaches.
  const reach = (values: number[]) => Math.max(1, ...values.map(Math.abs)) * (units === 'centred-px' ? 2 : 1)
  const screen = cells.commonScreen(best.stimulus) ?? (units === 'px' || units === 'centred-px' ? { width: reach(xs), height: reach(ys) } : { width: 1600, height: 900 })
  const medium = stimulusMedium(engine, best.stimulus)
  return {
    stimulus: best.stimulus,
    screen,
    region: medium?.kind ? placedRegion(medium.fit ?? 'fit', medium.fit === 'custom' ? medium.region : null, medium.width, medium.height, screen) : null,
    readings: COORDINATES_OF[units].map(coordinates => {
      const x = Float32Array.from(xs)
      const y = Float32Array.from(ys)
      toOwnFrame(coordinates, screen, x, y, 0, x.length)
      return { coordinates, dots: Float64Array.from({ length: x.length * 2 }, (_, i) => (i % 2 === 0 ? x[i >> 1] : y[i >> 1])) }
    }),
  }
}
