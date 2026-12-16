/**
 * The Fixation Heatmap on the plot engine: the stimulus as an image slot, the map as one smooth
 * grid field coloured by a ramp after interpolation, the fixations as dots and the slim colour bar;
 * its playback control stands under the sheet (chrome/playback.ts). No axes: the stimulus is the picture, and DATA is the stimulus stage
 * (chrome/stimulus.ts) round the world: the media, or the fixations' extent with its kernel margin.
 *
 * Playback. The parked map (every fixation of the time range) is the main scene. A moment is the
 * host's state.playback: the overlay draws the frame of the moment's window on the parked grid and
 * basis (core/frame.ts, incremental) with a ramp that takes the main scene's live domain, and the
 * tint makes the parked map, its dots and its title clear meanwhile, so a tick never rebuilds the
 * main scene. hit reads the moment from the placement: its time (PARKED while parked) and its trail.
 * The stimulus is image slot STIMULUS_SLOT, which the host fills with the picture or the frame.
 */
import { clamp } from '$lib/shared/math'
import { resolveScale, sampleRamp } from '$lib/color/scale'
import type { Rect } from '$lib/data/media/mediaAlignment'
import { bucketFixations, cellCentreOf, fixationsWithin, type FixationBuckets } from '$lib/metrics/core/fixationDensity'
import { cannotFitPlaceholder } from '$lib/plots/shared/placeholderContent'
import { timeRangeQualifier, withQualifiers } from '$lib/plots/shared/labels'
import type { DecideFrame, Decision, HitProbe } from '$lib/render/kit'
import { dataAt, isParked } from '$lib/render/placement'
import { BOX_STRIDE, FADE_CHANNELS, GRID_SMOOTH, PLACE_CHANNELS, RAMP_CLAMP, ROLE, type SceneBuilder } from '$lib/render/scene'
import { clockTrail } from '$lib/render/chrome/playback'
import { BARE_FRAME, BOX, cannotFit, COLORBAR_BAR_TOP, COLORBAR_TITLE_BELOW, COLORBAR_TITLE_LINE, FADE, frameBoxes, KIT_BOX, placeFrame, type FrameLayout } from '$lib/render/chrome/frame'
import { emitRing, hitChrome, regionAt, type ChromeTarget, type PlotHit, type PlotState, type TooltipRow } from '$lib/render/chrome/hover'
import { decideColorbar, emitColorbar, emitColorbarTitle, type ColorbarSpec } from '$lib/render/chrome/legend'
import { defineSceneKit, fitGuard, refuse, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { CHROME_COLOR_COUNT, chromeColor, emitChromeColors, INK, PAD_BOTTOM, PAD_SIDE, PAD_TOP, parseCssColor } from '$lib/render/chrome/tokens'
import { declareStage, emitPaper, emitPicture, stageOf, stageToDevice, STIMULUS_SLOT, type Stage } from '$lib/render/chrome/stimulus'
import { createFrameScratch, heatmapFrame, type FrameScratch } from './frame'
import { fadeIn, foldedField } from './sceneField'
import { buildHeatmapTooltipContent } from './tooltip'
import type { FixationHeatmapInput } from './view'
import { FIXATION_HEATMAP_COLORS as C, FIXATION_HEATMAP_LAYOUT as L } from '../const'
import type { FixationHeatmapAccumulate, FixationHeatmapData, FixationHeatmapNormalization } from '../types'

/**
 * The desk: the plot's width less its sides, from the top pad to the colour bar's title. The dots
 * and the hover ring are clipped to it, so a fixation off the media is drawn beside it, as before.
 */
export const BOX_DESK = KIT_BOX
/** Hit region over the colour bar's title: the map's notes. */
export const NOTES_REGION = 3

/** The kit's palette after the chrome's: paper, dot halo, dot, title, clear, then the map's ramp. */
const P_PAPER = CHROME_COLOR_COUNT
const P_HALO = P_PAPER + 1
const P_DOT = P_PAPER + 2
const P_TITLE = P_PAPER + 3
const P_CLEAR = P_PAPER + 4
const P_MAP = P_PAPER + 5
const KIT_COLORS: Float32Array = (() => {
  const out = new Float32Array(5 * 4)
  parseCssColor('#ffffff', out, 0)
  parseCssColor(C.dotHalo, out, 4)
  out[7] = C.dotAlpha
  parseCssColor(C.dot, out, 8)
  out[11] = C.dotAlpha
  chromeColor(INK.SCALE, out, 12)
  return out
})()
/** What a moment clears in the main scene, besides the map's ramp. */
const CLEARED_BY_MOMENT = [P_HALO, P_DOT, P_TITLE] as const

/** DATA narrower or lower than this (content px) cannot show a map: the fit placeholder. */
const MIN_DATA = 32
const DOT_RADIUS = 1.5
const HALO_RADIUS = 2.5
/** Pieces of the dashed hover ring, every other one drawn. */
const RING_SEGMENTS = 64
/** Colour bar stops of a continuous scale. */
const BAR_STOPS = L.legendStops

/** What a pointer finds: a cell of the map with the participants within R of it, the notes, or chrome. */
export type FixationHeatmapTarget =
  | { readonly kind: 'cell'; readonly cell: number; readonly participants: readonly number[] }
  | { readonly kind: 'notes' }
  | ChromeTarget

export interface FixationHeatmapDecision extends SceneDecision {
  data: FixationHeatmapData
}

// ---------------------------------------------------------------------------------------------
// The input, once per input object
// ---------------------------------------------------------------------------------------------

interface Prepared {
  data: FixationHeatmapData | null
  /** What DATA frames, in stimulus px. */
  stage: Stage | null
  /** The map's ramp: RGBA per stop, straight alpha. */
  stops: Float32Array
  stepped: boolean
  /** The palette entry below the domain (0 and the ground outside every radius). */
  below: number
  top: number
  colorbar: ColorbarSpec
  accumulate: FixationHeatmapAccumulate
  normalization: FixationHeatmapNormalization
}

const prepared = new WeakMap<FixationHeatmapInput, Prepared>()

/** Gaze rect framed by the plot: the media, or the fixation extent with its kernel margin. */
function worldOf(d: FixationHeatmapData): Rect {
  if (d.clip) return d.clip
  const r = d.radius
  const e = d.extent
  return { x: e.x - r, y: e.y - r, width: e.width + 2 * r, height: e.height + 2 * r }
}

/** Everything the map draws, stimulus px: its grid with the hover ring's reach and every fixation's dot. */
function reachOf(d: FixationHeatmapData): Rect {
  const g = d.grid
  let x0 = g.x0
  let y0 = g.y0
  let x1 = g.x0 + g.cols * g.cell
  let y1 = g.y0 + g.rows * g.cell
  for (let k = 0; k < d.xs.length; k++) {
    x0 = Math.min(x0, d.xs[k])
    x1 = Math.max(x1, d.xs[k])
    y0 = Math.min(y0, d.ys[k])
    y1 = Math.max(y1, d.ys[k])
  }
  const r = d.radius
  return { x: x0 - r, y: y0 - r, width: x1 - x0 + 2 * r, height: y1 - y0 + 2 * r }
}

function prepare(input: FixationHeatmapInput): Prepared {
  const known = prepared.get(input)
  if (known) return known
  const s = input.settings
  const data = input.data

  // The colouring: heat rises with the value, the opacity map's mask clears as it rises.
  // Floats, interpolated between stops.
  const mask = s.view === 'opacity'
  const opacity = clamp(mask ? s.maskOpacity : s.opacity, 0, 100) / 100
  const heat = mask ? null : resolveScale(s.colorScale, 'ylorrd')
  const stepped = heat?.stepped ?? false
  let stops: Float32Array
  if (mask) {
    stops = new Float32Array(8)
    parseCssColor(s.maskColor, stops, 0)
    parseCssColor(s.maskColor, stops, 4)
    stops[3] = opacity
    stops[7] = 0
  } else if (heat && stepped) {
    stops = new Float32Array(heat.colors.length * 4)
    for (let i = 0; i < heat.colors.length; i++) {
      parseCssColor(heat.colors[i], stops, i * 4)
      stops[i * 4 + 3] = opacity
    }
  } else {
    const n = L.lutSize
    stops = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      parseCssColor(heat ? sampleRamp(heat, t) : '#000000', stops, i * 4)
      stops[i * 4 + 3] = opacity * fadeIn(t)
    }
  }

  // The bar as the map shows it on paper: stops composited over white.
  const count = stepped ? stops.length / 4 : BAR_STOPS
  const bar = new Float32Array(count * 4)
  const at = new Float32Array(4)
  for (let i = 0; i < count; i++) {
    rampAt(stops, stepped, stepped ? (i + 0.5) / count : i / (count - 1), at)
    for (let k = 0; k < 3; k++) bar[i * 4 + k] = 1 + (at[k] - 1) * at[3]
    bar[i * 4 + 3] = 1
  }
  const result: Prepared = {
    data,
    stage: data ? stageOf(worldOf(data), reachOf(data)) : null,
    stops,
    stepped,
    below: mask ? RAMP_CLAMP : P_CLEAR,
    top: input.scaleTop > 0 ? input.scaleTop : 1,
    colorbar: {
      // In the kit's own ink, which a moment clears to write its own title in the overlay.
      title: input.legendTitle,
      titleInk: P_TITLE,
      lo: 0,
      hi: input.scaleTop,
      stops: bar,
      stepped,
      below: null,
      // An explicit Scale max: values above it take the top colour, shown as the cap.
      above: s.scaleMax > 0 ? bar.slice(bar.length - 4) : null,
    },
    accumulate: s.accumulate ?? 'duration',
    normalization: s.normalization ?? 'share',
  }
  prepared.set(input, result)
  return result
}

/** The ramp's colour at t, as the engine evaluates it (scene.ts, RAMPS). */
function rampAt(stops: Float32Array, stepped: boolean, t: number, out: Float32Array): void {
  const n = stops.length / 4
  if (stepped) {
    const i = Math.min(Math.floor(t * n), n - 1)
    for (let k = 0; k < 4; k++) out[k] = stops[i * 4 + k]
    return
  }
  const x = Math.min(Math.max(t, 0), 1) * (n - 1)
  const i = Math.min(Math.floor(x), n - 2)
  const f = x - i
  for (let k = 0; k < 4; k++) out[k] = stops[i * 4 + k] + (stops[(i + 1) * 4 + k] - stops[i * 4 + k]) * f
}

// ---------------------------------------------------------------------------------------------
// Maps: the parked one's field, and playback frames with theirs
// ---------------------------------------------------------------------------------------------

const parkedFields = new WeakMap<FixationHeatmapData, Float32Array>()

function parkedField(d: FixationHeatmapData): Float32Array {
  let field = parkedFields.get(d)
  if (!field) {
    field = foldedField(d.values, d.reach, d.grid.cols, d.grid.rows)
    parkedFields.set(d, field)
  }
  return field
}

interface Shown {
  data: FixationHeatmapData
  field: Float32Array
  window: { start: number; end: number } | null
}

interface FrameCache {
  scratch: FrameScratch
  last: { start: number; end: number; accumulate: FixationHeatmapAccumulate; normalization: FixationHeatmapNormalization; shown: Shown } | null
}

const frameCaches = new WeakMap<FixationHeatmapData, FrameCache>()

/**
 * The map shown at a moment: the playhead `time` with everything up to `trail` ms before it
 * (Infinity: the whole past), inside the time range; null time is parked. A frame's arrays are the
 * frame engine's scratch and are written again two frames on, so its field is folded at once into
 * an array of its own.
 */
function shownAt(input: FixationHeatmapInput, p: Prepared, time: number | null, trail: number): Shown | null {
  const parked = p.data
  if (!parked) return null
  if (time === null || input.playbackOff !== null) return { data: parked, field: parkedField(parked), window: null }
  const end = input.span.end > 0 ? Math.min(time, input.span.end) : time
  const window = { start: Math.max(input.span.start, time - trail), end }
  let cache = frameCaches.get(parked)
  if (!cache) {
    cache = { scratch: createFrameScratch(), last: null }
    frameCaches.set(parked, cache)
  }
  const last = cache.last
  if (last && last.start === window.start && last.end === window.end && last.accumulate === p.accumulate && last.normalization === p.normalization) {
    return last.shown
  }
  const data = heatmapFrame(parked, window.start, window.end, p.accumulate, p.normalization, cache.scratch)
  const shown = { data, field: foldedField(data.values, data.reach, data.grid.cols, data.grid.rows), window }
  cache.last = { ...window, accumulate: p.accumulate, normalization: p.normalization, shown }
  return shown
}

// ---------------------------------------------------------------------------------------------
// Hover: what lies within R of a cell's centre, per shown map
// ---------------------------------------------------------------------------------------------

interface CellIndex {
  index: FixationBuckets
  out: Uint32Array
  sums: Float64Array
  cell: number
  info: { rows: TooltipRow[]; ids: number[] } | null
}

const cellIndexes = new WeakMap<FixationHeatmapData, CellIndex>()

function cellInfo(d: FixationHeatmapData, cell: number, accumulate: FixationHeatmapAccumulate, normalization: FixationHeatmapNormalization): { rows: TooltipRow[]; ids: number[] } {
  let buckets = cellIndexes.get(d)
  if (!buckets) {
    buckets = {
      index: bucketFixations(d.xs, d.ys, d.xs.length, d.grid, d.radius),
      out: new Uint32Array(d.xs.length),
      sums: new Float64Array(d.participants.length),
      cell: -1,
      info: null,
    }
    cellIndexes.set(d, buckets)
  }
  if (buckets.cell === cell && buckets.info) return buckets.info
  const { x: cx, y: cy } = cellCentreOf(d.grid, cell)
  const n = fixationsWithin(buckets.index, d.xs, d.ys, cx, cy, d.radius, buckets.out)
  const share = normalization === 'share'
  const sums = buckets.sums
  sums.fill(0)
  let rawSum = 0
  let shareSum = 0
  for (let o = 0; o < n; o++) {
    const k = buckets.out[o]
    const p = d.participantIndex[k]
    const own = d.raw[k] / d.participants[p].total
    rawSum += d.raw[k]
    shareSum += own
    // Contributions in the map's own weighting: equal per person in share mode.
    sums[p] += share ? own : d.raw[k]
  }
  const ids: number[] = []
  let top = -1
  let contribution = 0
  for (let p = 0; p < sums.length; p++) {
    if (sums[p] <= 0) continue
    ids.push(d.participants[p].id)
    contribution += sums[p]
    if (top < 0 || sums[p] > sums[top]) top = p
  }
  const rows = buildHeatmapTooltipContent(
    {
      value: d.values[cell],
      x: cx,
      y: cy,
      radius: d.radius,
      fixations: n,
      rawSum,
      share: shareSum / d.participants.length,
      participants: ids.length,
      ofParticipants: d.participants.length,
      top: top >= 0 ? { name: d.participants[top].name, share: sums[top] / contribution } : null,
    },
    accumulate,
    normalization,
  )
  const info = { rows, ids }
  buckets.cell = cell
  buckets.info = info
  return info
}

// ---------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------

function decideMap(input: FixationHeatmapInput, frame: DecideFrame): FixationHeatmapDecision | Refusal {
  const p = prepare(input)
  if (p.data === null || p.stage === null) return refuse(input.unavailableMessage || null)
  const fades = new Float32Array(FADE_CHANNELS)
  const layout: FrameLayout = {
    ...BARE_FRAME,
    aspect: p.stage.aspect,
    colorbar: decideColorbar(p.colorbar, frame.text),
    titles: { ...BARE_FRAME.titles, colorbar: p.colorbar.title },
  }
  fitGuard(fades, frame, CANNOT_FIT, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, MIN_DATA, MIN_DATA))
  // The overlay's map, dots and ring go under this, since the overlay lies over the placeholder.
  fades[FADE.KIT] = 1 - fades[FADE.PLACEHOLDER]
  return { emitKey: 'map', fades, frame: layout, fit: CANNOT_FIT, data: p.data }
}

function placeMap(d: FixationHeatmapDecision, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  placeFrame(d, width, height, cs, boxes, channels)
  const side = PAD_SIDE * cs
  const top = PAD_TOP * cs
  // The desk ends at the colour bar's band, read back from where the frame put its box.
  const cb = d.frame.colorbar
  const bandAt = cb === null ? 0 : cb.bar ? COLORBAR_BAR_TOP : COLORBAR_TITLE_LINE / 2 - COLORBAR_TITLE_BELOW
  const bottom = cb !== null ? boxes[BOX.COLORBAR * BOX_STRIDE + 1] - bandAt * cs : height - PAD_BOTTOM * cs
  const o = BOX_DESK * BOX_STRIDE
  boxes[o] = side
  boxes[o + 1] = top
  boxes[o + 2] = Math.max(width - 2 * side, 0)
  boxes[o + 3] = Math.max(bottom - top, 0)
}

/** The palette after the chrome's, the same in the main scene and the overlay. Returns the map's ramp. */
function emitColors(b: SceneBuilder, p: Prepared, shared: boolean): number {
  emitChromeColors(b)
  b.colors(KIT_COLORS)
  const first = b.colors(p.stops)
  if (first !== P_MAP) throw new Error(`the heatmap's ramp landed at ${first}, not ${P_MAP}`)
  return b.ramp(P_MAP, p.stops.length / 4, 0, p.top, p.below, RAMP_CLAMP, RAMP_CLAMP, p.stepped, shared)
}

/** The map over its grid, clipped to DATA. */
function emitGrid(b: SceneBuilder, d: FixationHeatmapData, values: Float32Array, ramp: number): void {
  const g = d.grid
  const field = b.grid(values, g.cols, g.rows, ramp, GRID_SMOOTH)
  b.clip(BOX.DATA)
  b.gridMark(BOX.DATA, g.x0, g.y0, g.x0 + g.cols * g.cell, g.y0 + g.rows * g.cell, 0, 0, 0, 0, field)
}

/** Every halo before any dot, so overlapping dots never erase each other. On the desk: a fixation off the media shows beside it. */
function emitDots(b: SceneBuilder, d: FixationHeatmapData): void {
  const { xs, ys } = d
  b.clip(BOX_DESK)
  for (let k = 0; k < xs.length; k++) b.disc(BOX.DATA, xs[k], ys[k], 0, 0, HALO_RADIUS, P_HALO)
  for (let k = 0; k < xs.length; k++) b.disc(BOX.DATA, xs[k], ys[k], 0, 0, DOT_RADIUS, P_DOT)
}

/** The stimulus's image slot, the first the scene declares: the host fills STIMULUS_SLOT. */
function declareStimulus(b: SceneBuilder, m: { readonly width: number; readonly height: number }): void {
  const slot = b.image(m.width, m.height)
  if (slot !== STIMULUS_SLOT) throw new Error(`the heatmap's stimulus landed in slot ${slot}, not ${STIMULUS_SLOT}`)
}

/** The stimulus over the media in its background mode: an image always; a video's frame only under a moment's map. */
function emitStimulus(b: SceneBuilder, input: FixationHeatmapInput, clip: Rect): void {
  emitPicture(b, BOX.DATA, clip.x, clip.y, clip.x + clip.width, clip.y + clip.height, STIMULUS_SLOT, input.settings.background, P_PAPER)
}

/** The frame on the stage, and the desk. */
function declareMap(b: SceneBuilder, p: Prepared): void {
  if (p.stage !== null) declareStage(b, p.stage)
  b.box(BOX_DESK, ROLE.DATA)
}

function emitMap(input: FixationHeatmapInput, d: FixationHeatmapDecision, b: SceneBuilder): void {
  const p = prepare(input)
  const data = d.data
  const ramp = emitColors(b, p, false)
  declareMap(b, p)

  const clip = data.clip
  if (clip !== null) {
    // White inside the media outline, the picture over it (an empty slot, a picture still
    // decoding, leaves the white). A video's slot is declared too, for the overlay's frame.
    b.begin(ROLE.ANNOTATION, 1)
    emitPaper(b, BOX.DATA, clip.x, clip.y, clip.x + clip.width, clip.y + clip.height, P_PAPER)
    const m = input.medium
    if (m) {
      declareStimulus(b, m)
      if (m.kind === 'image') emitStimulus(b, input, clip)
    }
    b.end()
  }

  b.begin(ROLE.DATA, 1)
  emitGrid(b, data, parkedField(data), ramp)
  b.plain()
  b.end()
  if (input.settings.showFixations) {
    b.begin(ROLE.ANNOTATION, 2)
    emitDots(b, data)
    b.plain()
    b.end()
  }

  if (d.frame.colorbar) emitColorbar(b, p.colorbar, d.frame.colorbar, input.notes.length > 0 ? NOTES_REGION : 0)
}

const CANNOT_FIT = cannotFitPlaceholder('size')

function overlayMap(input: FixationHeatmapInput, d: FixationHeatmapDecision, state: PlotState<FixationHeatmapTarget>, b: SceneBuilder): void {
  const p = prepare(input)
  const ramp = emitColors(b, p, true)
  declareMap(b, p)
  // The stimulus's slot first, as in the main scene: a video's frame shows under a moment's map.
  const m = d.data.clip !== null ? input.medium : null
  if (m) declareStimulus(b, m)
  const shown = shownAt(input, p, state.playback.time, clockTrail(state.playback))
  if (shown && shown.window) {
    b.fade(PLACE_CHANNELS + FADE.KIT)
    if (d.data.clip !== null && m?.kind === 'video') emitStimulus(b, input, d.data.clip)
    b.begin(ROLE.DATA, 1)
    emitGrid(b, shown.data, shown.field, ramp)
    b.end()
    if (input.settings.showFixations) {
      b.begin(ROLE.ANNOTATION, 2)
      emitDots(b, shown.data)
      b.end()
    }
    b.plain()
    const [quantity, ...qualifiers] = input.legendTitleParts
    if (d.frame.colorbar) emitColorbarTitle(b, withQualifiers(quantity ?? '', ...qualifiers, timeRangeQualifier(shown.window.start, shown.window.end)), INK.SCALE, d.frame.colorbar)
  }
  const hover = state.hover
  if (shown && hover?.kind === 'cell' && hover.cell < shown.data.values.length) {
    // The dashed ring of radius R around the hovered cell's centre, in stimulus px, so it follows
    // the stage's scale and stays round (DATA holds the stage's shape).
    const c = cellCentreOf(shown.data.grid, hover.cell)
    const r = shown.data.radius
    b.fade(PLACE_CHANNELS + FADE.KIT)
    b.clip(BOX_DESK)
    emitRing(b, BOX.DATA, c.x, c.y, r, r, 0, 1, INK.CURSOR, true, RING_SEGMENTS)
    b.plain()
  }
}

/** While a moment shows, the parked map, its dots and its title are clear: the overlay draws the moment's. */
function tintMap(input: FixationHeatmapInput, _d: FixationHeatmapDecision, state: PlotState<FixationHeatmapTarget>, palette: Float32Array): void {
  const p = prepare(input)
  if (input.playbackOff !== null || state.playback.time === null) return
  for (const entry of CLEARED_BY_MOMENT) palette[entry * 4 + 3] = 0
  for (let i = 0; i < p.stops.length / 4; i++) palette[(P_MAP + i) * 4 + 3] = 0
}

function hitMap(input: FixationHeatmapInput, d: FixationHeatmapDecision, probe: HitProbe): PlotHit<FixationHeatmapTarget> | null {
  const chrome = hitChrome(probe, { colorbar: d.frame.colorbar })
  if (chrome) return chrome
  const { placement, x, y } = probe
  if (input.notes.length > 0 && regionAt(probe.scene, placement, x, y) === NOTES_REGION) {
    return { target: { kind: 'notes' }, rows: input.notes.map(value => ({ key: 'Note', value })), x, y }
  }
  const p = prepare(input)
  const shown = shownAt(input, p, isParked(placement.time) ? null : placement.time, placement.trail)
  if (!shown) return null
  const s = shown.data
  const wx = dataAt(probe.scene, placement, BOX.DATA, 0, x)
  const wy = dataAt(probe.scene, placement, BOX.DATA, 1, y)
  const c = s.clip
  if (c && (wx < c.x || wx > c.x + c.width || wy < c.y || wy > c.y + c.height)) return null
  const g = s.grid
  const i = Math.floor((wx - g.x0) / g.cell)
  const j = Math.floor((wy - g.y0) / g.cell)
  if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) return null
  const cell = j * g.cols + i
  // The tooltip points at the ring's bottom right corner.
  const centre = cellCentreOf(g, cell)
  const at = stageToDevice(probe, centre.x + s.radius, centre.y + s.radius)
  // Over a cell nobody looked at: the cell without rows (the old track-only hit).
  if (!(s.values[cell] > 0)) return { target: { kind: 'cell', cell, participants: [] }, rows: [], x: at.x, y: at.y }
  const info = cellInfo(s, cell, p.accumulate, p.normalization)
  // Hovering a cell points the other plots at the participants who looked within R of it.
  const target: FixationHeatmapTarget = { kind: 'cell', cell, participants: info.ids }
  if (info.ids.length === 0) return { target, rows: info.rows, x: at.x, y: at.y }
  return { target, rows: info.rows, x: at.x, y: at.y, cursor: { participants: info.ids } }
}

export const fixationHeatmapSceneKit = defineSceneKit<FixationHeatmapInput, FixationHeatmapDecision, PlotHit<FixationHeatmapTarget>, PlotState<FixationHeatmapTarget>>({
  name: 'fixation-heatmap',
  decide: decideMap,
  place: placeMap,
  emit: emitMap,
  overlay: overlayMap,
  tint: tintMap,
  hit: hitMap,
})
