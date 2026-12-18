import type { CellView } from '$lib/data/engine/cellView'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimuli, getStimulus, stimulusMedium } from '$lib/data/engine/selectors/entitySelectors'
import type { ScreenValues, Trial } from '$lib/data/media/screenChange'
import { recordingReaches, trialReaches, type Reach } from '$lib/data/media/reach'
import { maskOf } from '$lib/data/capabilities'
import type { Fit, Placement, ScreenPx } from '$lib/data/media/placement'
import { COORDINATES_LABEL, COORDINATES_OF, typedRows, type Coordinates, type Surface, type SurfaceSource, type Units } from '$lib/data/media/screens'
import { medianSorted } from '$lib/metrics/core/numeric'
import { placementState } from './placementOpen'
import { showsOwnScreens } from './ownScreens'
import { PLACEMENT_WORDS } from './placementWords'
import { cm, plural } from './format'

/**
 * What a study's gaze was measured on, as the Stimuli library shows it and
 * `inspect` prints it: the trials grouped by the surface they share (a
 * screen by its size in px and cm; the pictures gaze was mapped onto, all
 * together), each group with its checks. Groups are read off the trials,
 * never named or stored. This is the one source of the checks: the web and
 * the command line say the same.
 */

/**
 * How a check stands:
 * - `known`: nothing to do;
 * - `needed`: results that use it may be wrong until the user says it;
 * - `optional`: only degrees of visual angle need it;
 * - `unknown`: the user said it cannot be known; what needs it is missing.
 */
export type CheckState = 'known' | 'needed' | 'optional' | 'unknown'

export type CheckKey = 'screen' | 'size' | 'distance' | 'placement' | 'coordinates'

export interface Check {
  key: CheckKey
  /** What is checked: "Screen", "Real size". */
  label: string
  state: CheckState
  value: string
  /** Where the value comes from, in words, where it matters: "tracker", "typed". */
  from: string | null
  /** How its values spread where `value` is their median: "52.3 to 71.8 cm"; null where they do not. */
  spread: string | null
  /** The stimuli it is still open on, or where it cannot be known. */
  stimuli: readonly number[]
}

/** One way pictures were shown on a surface, with the size of one shown so. */
export interface PlacedAs extends Placement {
  width: number
  height: number
}

export interface SurfaceGroup {
  key: string
  kind: Surface['kind']
  trials: readonly Trial[]
  /** Stimulus and participant items, in library order. */
  stimuli: readonly number[]
  participants: readonly number[]
  px: ScreenPx | null
  mm: { width: number; height: number } | null
  /** The least, median and most viewing distance in mm of the trials that have one; null without. */
  distance: { least: number; median: number; most: number } | null
  /** Where its trials' values come from, each source once. */
  pxFrom: readonly SurfaceSource[]
  mmFrom: readonly SurfaceSource[]
  distanceFrom: readonly SurfaceSource[]
  /** Pixels per degree at the centre, the least and the most; null where a trial has none. */
  pxPerDegree: readonly [number, number] | null
  /** Whether its trials' screen was typed for their stimuli, in place of their recordings'. */
  another: boolean
  /** Whether it was said that nobody knows its size and distance. */
  unknown: boolean
  /** The ways its pictures were shown, each rule said once, the most common first; a picture as large as its screen counts as stretched over it. */
  placements: readonly PlacedAs[]
  /** The ways its gaze positions count, each once; empty where one is still to be said. */
  coordinates: readonly Coordinates[]
  checks: Check[]
  /**
   * The operations that answer what is open, each once, with … where a
   * value goes or the choices between bars. A `screen` line is one whole
   * screen, so it holds what was typed before and every part still open.
   */
  operations: string[]
}

const sizeText = (a: string | number, b: string | number) => `${a} × ${b}`
const rangeText = (least: string, most: string) => (least === most ? least : `${least} to ${most}`)
const sourcesText = (from: readonly SurfaceSource[]): string | null => {
  const words = (['tracker', 'typed'] as const).filter(w => from.includes(w))
  return words.length > 0 ? words.join(' and ') : null
}

/** Names as an operation lists them, quoted where they need it. */
export type NameWords = (names: readonly string[]) => string

interface Built {
  key: string
  surface: Surface
  trials: Trial[]
  /** Those whose stimulus has a row of its own: their line says `of`. */
  stated: Trial[]
}

/** What the operations are written with: every trial a line without `of` may change, and every recording whose file does not say how its gaze counts. */
interface Lines {
  engine: DataEngine
  cells: CellView
  names: NameWords
  onRecordings: readonly Trial[]
  undescribed: readonly Trial[]
}

/** What a surface matters to: without gaze samples and positions there is nothing to measure on it. */
const GAZE = maskOf(['gazePositions']) | maskOf(['gazeSamples'])

/** The study's surfaces with their checks, the one with the most trials first; `names` writes names into the operations. Read `mediaVersion` and `hitEpoch` to follow it. */
export function surfaceGroups(engine: DataEngine, names: NameWords): SurfaceGroup[] {
  const cells = engine.cells
  const media = engine.metadata?.media
  if (!cells || !media || (engine.studyBits & GAZE) === 0) return []
  const order = new Map(getStimuli(engine).map(({ id }, i) => [id, i]))
  const groups = new Map<string, Built>()
  const lines: Lines & { onRecordings: Trial[]; undescribed: Trial[] } = { engine, cells, names, onRecordings: [], undescribed: [] }
  for (const s of order.keys())
    for (const p of cells.participantItems) {
      const surface = cells.surface(s, p)
      if (!surface) continue
      const trial: Trial = [s, p]
      const rows = typedRows(media, cells.sourceStimulus(s, p), cells.recording(s, p))
      const key = surface.unknown ? `unknown ${surface.kind}` : surface.kind === 'picture' ? 'picture' : `${surface.widthPx} ${surface.heightPx} ${surface.widthMm.toFixed(1)} ${surface.heightMm.toFixed(1)}`
      const group = groups.get(key) ?? { key, surface, trials: [], stated: [] }
      group.trials.push(trial)
      if (surface.kind === 'picture' || rows.stated) group.stated.push(trial)
      // A line changes nothing of what the tracker recorded whole: it may reach those too.
      else if (surface.pxFrom !== 'tracker' || surface.mmFrom !== 'tracker' || surface.distanceFrom !== 'tracker') lines.onRecordings.push(trial)
      if (surface.kind === 'screen' && cells.readings[cells.recording(s, p)].from !== 'file') lines.undescribed.push(trial)
      groups.set(key, group)
    }
  return [...groups.values()].sort((a, b) => b.trials.length - a.trials.length).map(g => describe(lines, g))
}

/**
 * What was typed of a screen's group, the values a change of one of them
 * keeps: NaN where the tracker recorded it for every trial, where nothing
 * was typed, and for a distance typed differently for different trials.
 */
export function typedValues(cells: CellView, group: SurfaceGroup): ScreenValues {
  const typed = (from: readonly SurfaceSource[]) => from.some(f => f === 'typed')
  const distances = new Set(group.trials.flatMap(([s, p]) => {
    const surface = cells.surface(s, p)
    return surface?.distanceFrom === 'typed' ? [surface.distanceMm] : []
  }))
  const px = typed(group.pxFrom) ? group.px : null
  const mm = typed(group.mmFrom) ? group.mm : null
  return {
    widthPx: px?.width ?? Number.NaN,
    heightPx: px?.height ?? Number.NaN,
    widthMm: mm?.width ?? Number.NaN,
    heightMm: mm?.height ?? Number.NaN,
    distanceMm: distances.size === 1 ? [...distances][0] : Number.NaN,
  }
}

/** Where a line holds, in its words: '' for the study's recordings. */
function reachWords({ engine, names }: Lines, { stimuli, people }: Reach): string {
  const of = stimuli ? ` of ${names(stimuli.map(s => getStimulus(engine, s).name))}` : ''
  return `${of}${people ? ` for ${names(people.map(p => engine.metadata?.participants.itemName[p] ?? ''))}` : ''}`
}

function describe(lines: Lines, group: Built): SurfaceGroup {
  const { engine, cells, names } = lines
  const { key, surface, trials } = group
  const { unknown } = surface
  const surfaces = trials.map(([s, p]) => cells.surface(s, p)).filter(s => s !== null)
  const stimuli = [...new Set(trials.map(t => t[0]))]
  const participants = [...new Set(trials.map(t => t[1]))]
  const picture = surface.kind === 'picture'
  const distances = surfaces.map(s => s.distanceMm).filter(Number.isFinite).sort((a, b) => a - b)
  const degrees = trials.map(([s, p]) => cells.pxPerDegree(s, p))
  const angles = degrees.filter(d => d !== null)
  const px = surface.pxFrom && !picture ? { width: surface.widthPx, height: surface.heightPx } : null
  const mm = surface.mmFrom && !picture ? { width: surface.widthMm, height: surface.heightMm } : null
  const distance = distances.length > 0 ? { least: distances[0], median: medianSorted(distances), most: distances[distances.length - 1] } : null
  const pxFrom = [...new Set(surfaces.map(s => s.pxFrom))]
  const mmFrom = [...new Set(surfaces.map(s => s.mmFrom))]
  const distanceFrom = [...new Set(surfaces.map(s => s.distanceFrom))]
  const lacking = (has: (s: Surface) => boolean) => [...new Set(trials.filter((_, i) => !has(surfaces[i])).map(t => t[0]))]

  const states = new Map(stimuli.map(s => [s, placementState(engine, s, trials.flatMap(t => (t[0] === s ? [t[1]] : [])))]))
  const needsPx = stimuli.filter(s => states.get(s) === 'screen')
  const unframed = stimuli.filter(s => participants.some(p => cells.unframedOn(s, p) === 'start'))
  const checks: Check[] = []
  let placements: readonly PlacedAs[] = []
  let coordinates: readonly Coordinates[] = []
  const operations: string[] = unknown ? [] : screenLines(lines, group)

  if (picture) {
    // The proportions and the pixels per degree come from the picture itself.
    const bare = lacking(s => s.pxFrom !== null)
    checks.push({ key: 'screen', label: 'Measured on', state: bare.length > 0 ? 'optional' : 'known', value: `${plural(stimuli.length, 'real picture', 'real pictures')}${bare.length > 0 ? `, ${bare.length === stimuli.length ? '' : `${bare.length} `}not attached` : ''}`, from: null, spread: null, stimuli: bare })
  }
  else
    checks.push({
      key: 'screen',
      label: 'Screen',
      state: px ? 'known' : needsPx.some(s => !unframed.includes(s)) || participants.some(p => stimuli.some(s => cells.unframedOn(s, p) === 'size')) ? 'needed' : 'optional',
      value: px ? `${sizeText(px.width, px.height)} px` : 'Not known',
      from: px ? sourcesText(pxFrom) : null,
      spread: null,
      stimuli: px ? [] : stimuli,
    })

  const unsized = lacking(s => s.mmFrom !== null)
  const widths = [...new Set(surfaces.flatMap(s => (s.mmFrom ? [s.widthMm] : [])))].sort((a, b) => a - b)
  checks.push({
    key: 'size',
    label: 'Real size',
    state: unsized.length === 0 ? 'known' : 'optional',
    value: picture
      ? unsized.length === 0 ? `${rangeText(cm(widths[0]), cm(widths[widths.length - 1]))} cm wide`
        : widths.length > 0 ? `${stimuli.length - unsized.length} of ${stimuli.length} known` : 'Not known'
      : mm ? `${sizeText(cm(mm.width), cm(mm.height))} cm` : 'Not known',
    from: sourcesText(mmFrom),
    spread: null,
    stimuli: unsized,
  })

  const unplaced = lacking(s => s.distanceFrom !== null)
  checks.push({
    key: 'distance',
    label: 'Eye distance',
    state: unplaced.length === 0 ? 'known' : 'optional',
    value: !distance ? 'Not known'
      : !picture ? `${cm(distance.median)} cm`
      : unplaced.length > 0 ? `${stimuli.length - unplaced.length} of ${stimuli.length} known` : `${rangeText(cm(distance.least), cm(distance.most))} cm`,
    from: sourcesText(distanceFrom),
    spread: !picture && distance && cm(distance.least) !== cm(distance.most) ? `${cm(distance.least)} to ${cm(distance.most)} cm` : null,
    stimuli: unplaced,
  })

  if (!picture) {
    const placement = placementCheck(engine, stimuli, states, names)
    if (placement) {
      checks.push(placement.check)
      placements = placement.ways
    }
    if (placement?.operation) operations.push(placement.operation)
  }

  // Asked only where the values cannot be the assumed pixels from the top left; what was typed is still shown.
  const readings = new Set(trials.map(([s, p]) => cells.readings[cells.recording(s, p)]).filter(r => r.from === 'typed' || (r.from === null && cells.hasSpatialData)))
  if (readings.size > 0 && !picture) {
    const open = participants.filter(p => stimuli.some(s => cells.unframedOn(s, p) === 'start'))
    if (open.length === 0) coordinates = [...new Set([...readings].map(r => r.coordinates))]
    checks.push({
      key: 'coordinates',
      label: 'Gaze starts',
      state: open.length > 0 ? 'needed' : 'known',
      value: open.length > 0 ? 'Not known' : coordinates.map(c => COORDINATES_LABEL[c]).join(', '),
      from: open.length > 0 ? null : [...readings].every(r => r.from === 'typed') ? 'typed' : 'assumed',
      spread: null,
      stimuli: unframed,
    })
    operations.push(...coordinateLines(lines, trials))
  }
  // Said not to be known: it is nobody's to fill in.
  if (unknown) for (const check of checks) if ((check.key === 'screen' || check.key === 'size' || check.key === 'distance') && check.state !== 'known') check.state = 'unknown'
  return {
    key,
    kind: surface.kind,
    trials,
    stimuli,
    participants,
    px,
    mm,
    distance,
    pxFrom,
    mmFrom,
    distanceFrom,
    pxPerDegree: angles.length > 0 && angles.length === degrees.length ? [Math.min(...angles), Math.max(...angles)] : null,
    another: group.stated.length === trials.length,
    unknown,
    placements,
    coordinates,
    checks,
    operations,
  }
}

/** The `screen` lines for what is open of a group's size and distance, each covering exactly the trials it completes and holding what was typed of them. */
function screenLines(lines: Lines, { surface, trials, stated }: Built): string[] {
  const { cells } = lines
  const of = ([s, p]: Trial) => cells.surface(s, p)
  const isOpen = (t: Trial) => {
    const at = of(t)
    return at !== null && ((at.kind === 'screen' && !at.pxFrom) || !at.mmFrom || !at.distanceFrom)
  }
  const pair = (from: SurfaceSource, width: string, height: string, unit: string) => (from ? `${width} x ${height} ${unit}` : `… x … ${unit}`)
  const px = pair(surface.pxFrom, String(surface.widthPx), String(surface.heightPx), 'px')
  const mm = pair(surface.mmFrom, cm(surface.widthMm), cm(surface.heightMm), 'cm')
  const distance = (t: Trial) => {
    const at = of(t)
    return at?.distanceFrom === 'typed' ? `${cm(at.distanceMm)} cm` : '… cm'
  }
  const line = (reach: Reach, parts: readonly string[]) => `screen${reachWords(lines, reach)} = ${parts.join(', ')}`
  const alike = (some: readonly Trial[], text: (t: Trial) => string) => {
    const by = new Map<string, Trial[]>()
    for (const t of some) by.set(text(t), [...(by.get(text(t)) ?? []), t])
    return [...by]
  }
  // Each picture has a width of its own, so a line of its own.
  if (surface.kind === 'picture')
    return [...new Set(trials.map(t => t[0]))].flatMap(s =>
      alike(trials.filter(t => t[0] === s && isOpen(t)), t => `${of(t)?.mmFrom ? cm(of(t)?.widthMm ?? 0) : '…'} cm wide, ${distance(t)}`).flatMap(([text, at]) => trialReaches(cells, at).map(reach => line(reach, [text])))
    )

  const out = alike(stated.filter(isOpen), distance).flatMap(([text, at]) => trialReaches(cells, at).map(reach => line(reach, [px, mm, text])))
  // The rest are on their recordings' screen, where what the tracker recorded wins value by value: a line may cover those it leaves as they are.
  const apart = new Set(stated)
  const based = trials.filter(t => !apart.has(t))
  const typedDistance = (t: Trial) => of(t)?.distanceFrom === 'typed'
  const rows = based.some(t => !isOpen(t) && typedDistance(t)) ? based.filter(isOpen) : based
  const parts = [...(based.every(t => of(t)?.pxFrom === 'tracker') ? [] : [px]), ...(based.every(t => of(t)?.mmFrom === 'tracker') ? [] : [mm])]
  for (const [, at] of alike(rows, t => (typedDistance(t) ? distance(t) : ''))) {
    if (!at.some(isOpen)) continue
    const eye = typedDistance(at[0]) || at.some(t => !of(t)?.distanceFrom) ? [distance(at.find(t => of(t)?.distanceFrom !== 'tracker') ?? at[0])] : []
    const { whole, rest } = recordingReaches(cells, at, lines.onRecordings)
    if (whole) out.push(line(whole, [...parts, ...eye]))
    // Said of their stimuli, a screen replaces the tracker's: only where it recorded none.
    const untracked = rest.filter(t => isOpen(t) && !cells.isTracked(...t))
    for (const reach of trialReaches(cells, untracked)) out.push(line(reach, [px, mm, ...eye]))
  }
  return out
}

/** The `coordinates` lines for the recordings of a group whose gaze cannot be the assumed pixels, by what their values can count in. */
function coordinateLines(lines: Lines, trials: readonly Trial[]): string[] {
  const { cells } = lines
  const by = new Map<Units, Trial[]>()
  for (const [s, p] of trials) {
    const units = cells.units[cells.recording(s, p)]
    if (units && cells.unframedOn(s, p) === 'start') by.set(units, [...(by.get(units) ?? []), [s, p]])
  }
  return [...by].flatMap(([units, at]) => {
    const { whole, rest } = recordingReaches(cells, at, lines.undescribed)
    return [...(whole ? [whole] : []), ...trialReaches(cells, rest)].map(reach => `coordinates${reachWords(lines, reach)} = ${COORDINATES_OF[units].join(' | ')}`)
  })
}

/** Where the pictures of a group's stimuli lay: the rules chosen, those still to choose, those nobody can know; null without a picture to place. A rule chosen waits for nothing here: the screen it needs is the screen's own check. */
function placementCheck(engine: DataEngine, stimuli: readonly number[], states: ReadonlyMap<number, ReturnType<typeof placementState>>, names: NameWords): { check: Check; operation: string | null; ways: readonly PlacedAs[] } | null {
  const placed = stimuli.flatMap(s => {
    const shown = stimulusMedium(engine, s)
    return shown && shown.kind !== null && !showsOwnScreens(engine, s) ? [{ s, fit: shown.fit, region: shown.region, width: shown.width, height: shown.height }] : []
  })
  if (placed.length === 0) return null
  const base = { key: 'placement', label: 'Placement', from: null, spread: null } as const
  const all = placed.length === getStimuli(engine).length && !getStimuli(engine).some(s => s.name === '*')
  const open = placed.filter(({ s, fit }) => states.get(s) === 'rule' || (states.get(s) === 'screen' && fit === null)).map(({ s }) => s)
  if (open.length > 0) {
    const every = open.length === placed.length
    return {
      check: { ...base, state: 'needed', stimuli: open, value: every ? 'Not said' : `Not said for ${open.length}` },
      operation: `placement of ${every && all ? '*' : names(open.map(s => getStimulus(engine, s).name))} = fitted | centred | top-left | stretched | at x y width height | unknown`,
      ways: [],
    }
  }
  const moved = placed.filter(({ s }) => states.get(s) === 'moved').map(({ s }) => s)
  if (moved.length > 0) return { check: { ...base, state: 'unknown', value: moved.length === placed.length ? 'Not known' : `Not known for ${moved.length}`, stimuli: moved }, operation: null, ways: [] }
  const rules = new Map<Fit | null, typeof placed>()
  for (const p of placed) rules.set(p.fit, [...(rules.get(p.fit) ?? []), p])
  const shown = [...rules.values()].sort((a, b) => b.length - a.length)
  const ways = shown.map(([{ fit, region, width, height }]) => ({ fit: fit ?? 'stretch', rect: fit === 'custom' ? region : null, width, height }))
  const label = (fit: Fit | null) => (fit === null ? 'Fills the screen' : PLACEMENT_WORDS[fit].label)
  // Several: how many each, "9 own size, centred; 1 fitted".
  const value = shown.length === 1
    ? label(shown[0][0].fit)
    : shown.map(of => `${of.length} ${of[0].fit === null ? 'filling the screen' : label(of[0].fit).toLowerCase()}`).join('; ')
  return { check: { ...base, state: 'known', stimuli: [], value }, operation: null, ways }
}
