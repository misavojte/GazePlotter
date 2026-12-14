/**
 * The Scanpath kit on the plot engine: one participant's fixations over the stimulus as timed
 * discs (area follows duration as in the app's kit), the order line under them and the fixation
 * numbers over them, the stimulus picture or video frame in an image slot and the onset colour
 * bar; its playback control stands under the sheet (chrome/playback.ts). No axes: the stimulus is the picture itself, DATA holds its
 * aspect and is centred by the frame.
 *
 * Playback never re-emits. Every fixation mark is timed from its onset to its end; the placement's
 * time and trail show the moment. A disc grows over its own dwell from the minimum radius as a
 * finished fixation of the elapsed dwell would be drawn, stays whole until its end and fades over
 * the trail after it. Parked (no time) shows everything.
 *
 * Numbers thin out by fades, not by a new scene: each number gets a level of a zoom ladder once per
 * input and decide turns on the levels that fit the size. There are two ladders. Parked, the old
 * kit's newest-first pass; playing, an oldest-first pass over the input's trail, so a number only
 * ever gives way to one on screen when it appears (a timed mark can appear at its onset but never
 * vanish before its end). tint shows the ladder of the state; the driver's trail is the input's.
 */
import { getColorForValue, mixOklab } from '$lib/color'
import { resolveScale } from '$lib/color/scale'
import type { Rect } from '$lib/data/media/mediaAlignment'
import { pictureRegion } from '$lib/data/media/table'
import { cannotFitPlaceholder } from '$lib/plots/shared/placeholderContent'
import { formatQuantity } from '$lib/plots/shared/labels'
import { intervalAt } from '$lib/plots/shared/timelineUtils'
import type { Typesetter } from '$lib/render/font'
import type { DecideFrame, Decision, HitProbe } from '$lib/render/kit'
import { PARKED, timedAlpha, timedProgress } from '$lib/render/placement'
import { FADE_CHANNELS, PLACE_CHANNELS, ROLE, TIME_TICKS_PER_MS, type SceneBuilder } from '$lib/render/scene'
import { clockTrail } from '$lib/render/chrome/playback'
import { BARE_FRAME, BOX, boxValue, cannotFit, FADE, frameBoxes, insideBox, KIT_CHANNEL, placeFrame, type FrameLayout } from '$lib/render/chrome/frame'
import { overlayPoint, type ChromeTarget, type PlotHit, type PlotState } from '$lib/render/chrome/hover'
import { decideColorbar, emitColorbar, type ColorbarSpec } from '$lib/render/chrome/legend'
import { defineSceneKit, fitGuard, refuse, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { capHeight, chromeInks, cssPalette, cssRgba, emitChromeColors, FACE, INK } from '$lib/render/chrome/tokens'
import { declareStage, emitPaper, emitPicture, grabPoint, stageOf, stageToDevice, type Stage } from '$lib/render/chrome/stimulus'
import { SCANPATH_COLORS, SCANPATH_LAYOUT as L } from '../const'
import { buildScanpathTooltipContent } from './tooltip'
import type { ScanpathInput } from './view'

/** A fixation (its index), the bare panel (no tooltip, still a cursor), or the chrome. */
export type ScanpathTarget = { readonly kind: 'fixation'; readonly index: number } | { readonly kind: 'panel' } | ChromeTarget

/** The host's state: playback, the hit target under the pointer, the shared cursor (its times in recording ms). */
export type ScanpathState = PlotState<ScanpathTarget>

export type ScanpathDecision = SceneDecision

/** Number levels use fade channels FADE.KIT to FADE.KIT + NUMBER_LEVELS - 1. */
export const NUMBER_LEVELS = 13
/** Rung k of the ladder is a data rect whose longer side is NUMBER_RUNG0 * 2^(k / 2) content px. */
export const NUMBER_RUNG0 = 48
/** Numbers decide their side at a view of this longer side (content px): at any larger view they stay inside; below it they may pass the edge. */
const NUMBER_SIDE_VIEW = 240
/**
 * Under a view of this longer side (content px) the discs shrink with it, down to DISC_LEAST of
 * their size, and the numbers are gone: a small scanpath reads as its path, not as a heap of discs.
 */
const DISC_VIEW = NUMBER_SIDE_VIEW
const DISC_LEAST = 0.3
/** Place channel of the discs' scale. */
const DISC_SCALE = KIT_CHANNEL
/** The numbers' collision cells, content px. */
export const NUMBER_CELL = 6
/** Under this many content px on either side the data rect shows the fit placeholder. */
const MIN_DATA = 48
/** The glow behind a number, in place of a 2.5 px halo stroke. */
const NUMBER_GLOW = 1.25
/** The crosshair ring's gap past the disc; the grab, at least this radius plus a margin (content px). */
const CROSSHAIR_GAP = 3
const GRAB_MIN = 6
const GRAB_MARGIN = 2

/** The fixations read into typed arrays, the colours and the gaze rect the plot frames. */
interface Prepared {
  n: number
  /** Gaze px, recording ms, per fixation. */
  xs: Float64Array
  ys: Float64Array
  starts: Float64Array
  ends: Float64Array
  /** The span of the time window each fixation lies in: no order line joins two. */
  spans: Uint32Array
  /** Final radius, and the radius at onset, content px. */
  radius: Float32Array
  startRadius: number
  /** Index of each fixation's colour among the distinct ones. */
  colorOf: Uint32Array
  /** Fill (alpha L.fixationFillAlpha) and outline RGBA per distinct colour. */
  fills: Float32Array
  strokes: Float32Array
  /** The data rect in gaze px: the world grown to the held aspect. */
  stage: Stage
  region: Rect | null
  imageWidth: number
  imageHeight: number
  colorbar: ColorbarSpec | null
}

/** The numbers: text, width and offset from the disc's centre (content px), and the level each first shows at on each ladder (-1 never). */
export interface Numbers {
  text: string[]
  width: Float32Array
  dx: Float32Array
  dy: Float32Array
  parked: Int8Array
  playing: Int8Array
}

const prepared = new WeakMap<ScanpathInput, Prepared>()
const numbered = new WeakMap<ScanpathInput, Numbers>()

const HALO = cssRgba(SCANPATH_COLORS.halo)
const LINE = cssRgba(SCANPATH_COLORS.polyline, L.polylineAlpha)
const LINE_HALO = cssRgba(SCANPATH_COLORS.halo, L.polylineAlpha)
/** The numbers' text and glow inks, parked ladder then playing ladder; the scene shows the parked one, tint swaps them while a moment is shown. */
function numberInks(hidden: number): Float32Array {
  const inks = cssPalette([SCANPATH_COLORS.numberLabel, SCANPATH_COLORS.halo, SCANPATH_COLORS.numberLabel, SCANPATH_COLORS.halo])
  inks[hidden * 8 + 3] = 0
  inks[hidden * 8 + 7] = 0
  return inks
}
const NUMBER_INKS = numberInks(1)
const NUMBER_INKS_PLAYING = numberInks(0)

/** The gaze rect the plot frames: the shown stimulus grown to any fixation off it, else the padded fixation extent. */
function worldOf(input: ScanpathInput, region: Rect | null): Rect {
  const data = input.data
  if (!data) return { x: 0, y: 0, width: 1, height: 1 }
  const { minX, maxX, minY, maxY } = data.bbox
  if (region) {
    const x = Math.min(region.x, minX)
    const y = Math.min(region.y, minY)
    return { x, y, width: Math.max(region.x + region.width, maxX) - x, height: Math.max(region.y + region.height, maxY) - y }
  }
  const padX = maxX > minX ? (maxX - minX) * L.bboxPadding : 0.5
  const padY = maxY > minY ? (maxY - minY) * L.bboxPadding : 0.5
  return { x: minX - padX, y: minY - padY, width: maxX - minX + 2 * padX, height: maxY - minY + 2 * padY }
}

function prepare(input: ScanpathInput): Prepared {
  const known = prepared.get(input)
  if (known) return known
  const s = input.settings
  const fixations = input.data?.fixations ?? []
  const n = fixations.length
  const region = pictureRegion(input.medium)
  const stage = stageOf(worldOf(input, region))

  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  const starts = new Float64Array(n)
  const ends = new Float64Array(n)
  const spans = new Uint32Array(n)
  const radius = new Float32Array(n)
  const colorOf = new Uint32Array(n)
  const density = n <= L.densityThreshold ? 1 : Math.max(0.5, Math.sqrt(L.densityThreshold / n))
  const maxDuration = input.data?.maxDuration ?? 0
  const solid = (s.colorMode ?? 'time') === 'solid'
  const solidColor = s.solidColor ?? SCANPATH_COLORS.fixationFill
  const ramp = resolveScale(s.colorScale, 'ylorrd')
  // The rendered onset span, fixed through playback; a lone fixation reads as the start colour.
  const t0 = n > 0 ? fixations[0].start : 0
  const t1 = n > 0 && fixations[n - 1].start > t0 ? fixations[n - 1].start : t0 + 1
  // Fixations that land on the same colour share a palette entry.
  const colorIndex = new Map<string, number>()
  const distinct: string[] = []
  for (let i = 0; i < n; i++) {
    const f = fixations[i]
    xs[i] = f.x
    ys[i] = f.y
    starts[i] = f.start
    ends[i] = f.start + f.duration
    spans[i] = f.span
    // Area linear in duration: the radius grows with its square root (Tobii Pro Lab, BeGaze, OGAMA).
    radius[i] = maxDuration > 0
      ? (L.minRadius + (L.maxRadius - L.minRadius) * Math.sqrt(Math.max(0, f.duration) / maxDuration)) * density
      : ((L.minRadius + L.maxRadius) / 2) * density
    const fill = solid ? solidColor : getColorForValue((f.start - t0) / (t1 - t0), 0, 1, ramp)
    let c = colorIndex.get(fill)
    if (c === undefined) {
      c = distinct.length
      colorIndex.set(fill, c)
      distinct.push(fill)
    }
    colorOf[i] = c
  }
  const medium = input.medium
  const result: Prepared = {
    n, xs, ys, starts, ends, spans, radius, colorOf, stage, region,
    // minRadius + range * sqrt(elapsed / maxDuration) is start + (final - start) * sqrt(elapsed / duration) with this start.
    startRadius: maxDuration > 0 ? L.minRadius * density : ((L.minRadius + L.maxRadius) / 2) * density,
    fills: cssPalette(distinct, L.fixationFillAlpha),
    strokes: cssPalette(distinct.map(fill => mixOklab(fill, '#000000', 0.35))),
    imageWidth: medium && medium.width > 0 ? medium.width : Math.max(region?.width ?? 1, 1),
    imageHeight: medium && medium.height > 0 ? medium.height : Math.max(region?.height ?? 1, 1),
    colorbar: n > 0 && !solid
      ? { title: formatQuantity('Fixation onset', 's'), titleInk: INK.SCALE, lo: fixations[0].start / 1000, hi: fixations[n - 1].start / 1000, stops: cssPalette(ramp.colors), stepped: false, below: null, above: null }
      : null,
  }
  prepared.set(input, result)
  return result
}

/**
 * The numbers' offsets and their two ladders. A number stands right of its disc, or left where it
 * would pass the view's right edge at a view of NUMBER_SIDE_VIEW, and is held inside the view's top
 * and bottom there; both only move away from the edge as the view grows. At rung k the view maps
 * gaze px to content px by z_k; in the ladder's order a number joins the first rung where its cells
 * meet none of the numbers already shown there: newest first parked, oldest first playing, where only numbers on screen at the same time meet.
 */
export function numbersOf(input: ScanpathInput, text: Typesetter): Numbers {
  const known = numbered.get(input)
  if (known) return known
  const { n, xs, ys, starts, ends, radius, stage } = prepare(input)
  const view = stage.view
  const fixations = input.data?.fixations ?? []
  const labels: string[] = []
  const width = new Float32Array(n)
  const dx = new Float32Array(n)
  const dy = new Float32Array(n)
  const longer = Math.max(view.width, view.height)
  const half = L.numberFontSize / 2
  const zs = NUMBER_SIDE_VIEW / longer
  for (let i = 0; i < n; i++) {
    labels.push(String(fixations[i].rank))
    width[i] = text.measure(labels[i], FACE.REGULAR) * L.numberFontSize
    const px = (xs[i] - view.x) * zs
    const py = (ys[i] - view.y) * zs
    const right = px + radius[i] + L.numberOffset + width[i] <= view.width * zs
    dx[i] = right ? radius[i] + L.numberOffset : -radius[i] - L.numberOffset - width[i]
    dy[i] = Math.max(Math.min(-radius[i] * 0.4, view.height * zs - py - half), half - py)
  }
  // While playing, two numbers meet only if both are on screen at once: each from its onset to its
  // end plus the input's trail (all of the past for 0).
  const trail = input.trailLength > 0 ? input.trailLength : Infinity
  const meet = (i: number, j: number): boolean => starts[i] < ends[j] + trail && starts[j] < ends[i] + trail
  const taken = new Map<number, number[]>()
  // Marks the cells of number i at zoom z, or (mark false) says whether no number met there holds one.
  const cells = (z: number, i: number, mark: boolean, timed: boolean): boolean => {
    const tx = (xs[i] - view.x) * z + dx[i]
    const ty = (ys[i] - view.y) * z + dy[i]
    for (let cx = Math.floor(tx / NUMBER_CELL); cx <= (tx + width[i]) / NUMBER_CELL; cx++) {
      for (let cy = Math.floor((ty - half) / NUMBER_CELL); cy <= (ty + half) / NUMBER_CELL; cy++) {
        const key = cx * 100003 + cy
        const held = taken.get(key)
        if (mark) {
          if (held) held.push(i)
          else taken.set(key, [i])
        } else if (held && (!timed || held.some(j => meet(i, j)))) return false
      }
    }
    return true
  }
  const ladder = (playing: boolean): Int8Array => {
    const level = new Int8Array(n).fill(-1)
    for (let k = 0; k < NUMBER_LEVELS; k++) {
      const z = (NUMBER_RUNG0 * Math.pow(2, k / 2)) / longer
      taken.clear()
      for (let i = 0; i < n; i++) if (level[i] >= 0) cells(z, i, true, playing)
      for (let j = 0; j < n; j++) {
        const i = playing ? j : n - 1 - j
        if (level[i] >= 0 || !cells(z, i, false, playing)) continue
        cells(z, i, true, playing)
        level[i] = k
      }
    }
    return level
  }
  const result = { text: labels, width, dx, dy, parked: ladder(false), playing: ladder(true) }
  numbered.set(input, result)
  return result
}

function isEmpty(input: ScanpathInput): boolean {
  return input.unavailableMessage !== null || !input.data || input.data.fixations.length === 0
}

const FIT_PLACEHOLDER = cannotFitPlaceholder('size')

/** Radius of fixation i at a placement time and trail, content px, as the painter grows it; -1 where it is not drawn. */
function shownRadius(p: Prepared, i: number, time: number, trail: number): number {
  const t0 = Math.round(p.starts[i] * TIME_TICKS_PER_MS)
  const t1 = Math.round(p.ends[i] * TIME_TICKS_PER_MS)
  if (!(timedAlpha(t0, t1, time, trail) > 0)) return -1
  return p.startRadius + (p.radius[i] - p.startRadius) * Math.sqrt(timedProgress(t0, t1, time))
}

function decideScanpath(input: ScanpathInput, frame: DecideFrame): ScanpathDecision | Refusal {
  if (isEmpty(input)) return refuse(input.unavailableMessage)
  const fades = new Float32Array(FADE_CHANNELS)
  const p = prepare(input)
  const layout: FrameLayout = {
    ...BARE_FRAME,
    aspect: p.stage.aspect,
    colorbar: p.colorbar === null ? null : decideColorbar(p.colorbar, frame.text),
    titles: { ...BARE_FRAME.titles, colorbar: p.colorbar?.title ?? '' },
  }
  const boxes = frameBoxes(layout, frame.width, frame.height)
  const viewW = boxValue(boxes, BOX.DATA, 2)
  const viewH = boxValue(boxes, BOX.DATA, 3)
  fitGuard(fades, frame, FIT_PLACEHOLDER, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, MIN_DATA, MIN_DATA))
  // Every rung the view's longer side reaches shows its numbers, none while the discs are shrunk.
  const side = Math.max(viewW, viewH)
  for (let k = 0; k < NUMBER_LEVELS; k++) fades[FADE.KIT + k] = side >= DISC_VIEW && NUMBER_RUNG0 * Math.pow(2, k / 2) <= side ? 1 : 0
  return { emitKey: 'scanpath', fades, frame: layout, fit: FIT_PLACEHOLDER }
}

function emitScanpath(input: ScanpathInput, d: ScanpathDecision, b: SceneBuilder): void {
  const numberInk = emitChromeColors(b).next
  b.colors(NUMBER_INKS)
  const p = prepare(input)
  const s = input.settings
  const fills = b.colors(p.fills)
  const strokes = b.colors(p.strokes)
  const halo = b.colors(HALO)
  const line = b.colors(LINE)
  const lineHalo = b.colors(LINE_HALO)
  declareStage(b, p.stage)
  const { n, xs, ys, starts, ends, spans, radius, startRadius } = p
  const D = BOX.DATA

  // The stimulus: white paper in its outline, the picture or video frame over it, in the first
  // image slot (STIMULUS_SLOT), where the host puts the picture or the clock's frame.
  const background = s.background ?? 'image'
  const r = p.region
  if (r) {
    emitPaper(b, D, r.x, r.y, r.x + r.width, r.y + r.height, INK.SHEET)
    if (background !== 'none') emitPicture(b, D, r.x, r.y, r.x + r.width, r.y + r.height, b.image(p.imageWidth, p.imageHeight), background, INK.SHEET)
  }

  b.begin(ROLE.DATA)
  // The order line under the discs, its white halo first; a segment lives as long as its newer end.
  if (s.showFixationOrder ?? true) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < n; i++) {
        if (spans[i] !== spans[i - 1]) continue
        b.during(starts[i], ends[i])
        if (pass === 0) b.line(D, xs[i - 1], ys[i - 1], xs[i], ys[i], 0, 0, 0, 0, L.polylineWidth + 1.5, lineHalo, 0, 0, true)
        else b.line(D, xs[i - 1], ys[i - 1], xs[i], ys[i], 0, 0, 0, 0, L.polylineWidth, line, 0, 0, true)
      }
    }
    b.plain()
  }
  // Discs: the translucent fill, the darker outline centred on its edge, a white ring just outside.
  const o = L.circleStrokeWidth / 2
  for (let i = 0; i < n; i++) {
    b.begin(ROLE.DATA, i + 1, ends[i] - starts[i])
    b.id(i + 1)
    b.during(starts[i], ends[i], true)
    const c = p.colorOf[i]
    b.disc(D, xs[i], ys[i], 0, 0, radius[i], fills + c, 0, startRadius, DISC_SCALE)
    b.disc(D, xs[i], ys[i], 0, 0, radius[i] + o, strokes + c, 2 * o, startRadius + o, DISC_SCALE)
    b.disc(D, xs[i], ys[i], 0, 0, radius[i] + o + 2, halo, 2, startRadius + o + 2, DISC_SCALE)
    b.end()
  }
  b.plain()
  // Numbers, each under its level's fade and on a white glow, once per ladder.
  if (s.showNumbers ?? true) {
    const numbers = numbersOf(input, b.text)
    const size = L.numberFontSize
    const half = (capHeight(b.text, FACE.REGULAR) * size) / 2
    for (const [levels, ink] of [[numbers.parked, numberInk], [numbers.playing, numberInk + 2]] as const) {
      for (let i = 0; i < n; i++) {
        const level = levels[i]
        if (level < 0) continue
        const x0 = numbers.dx[i]
        const x1 = x0 + numbers.width[i]
        const cy = numbers.dy[i]
        b.begin(ROLE.ANNOTATION, i + 1)
        b.fade(PLACE_CHANNELS + FADE.KIT + level)
        b.during(starts[i], ends[i])
        b.shadow(D, xs[i], ys[i], xs[i], ys[i], x0 - 1, cy - half - 1, x1 + 1, cy + half + 1, NUMBER_GLOW, ink + 1)
        b.label(numbers.text[i], FACE.REGULAR, size, D, xs[i], ys[i], x0, cy + half, ink)
        b.plain()
        b.end()
      }
    }
  }
  b.end()

  if (p.colorbar !== null && d.frame.colorbar !== null) emitColorbar(b, p.colorbar, d.frame.colorbar)
}

/** While a moment is shown the playing ladder's numbers show instead of the parked ones. */
function tintScanpath(input: ScanpathInput, d: ScanpathDecision, state: ScanpathState, palette: Float32Array): void {
  if (state.playback.time !== null) palette.set(NUMBER_INKS_PLAYING, chromeInks({}).next * 4)
}

/** Fixations the overlay marks: shown and active at a cursor time or the playing time, then the hovered one. */
export function markedFixations(input: ScanpathInput, state: ScanpathState): number[] {
  if (isEmpty(input)) return []
  const p = prepare(input)
  const time = state.playback.time ?? PARKED
  const trail = clockTrail(state.playback)
  const times = [...state.cursor.times]
  if (state.playback.playing && state.playback.time !== null) times.push(state.playback.time)
  const out: number[] = []
  for (const t of times) {
    const i = intervalAt(p.n, k => p.starts[k], k => p.ends[k], t)
    if (i >= 0 && shownRadius(p, i, time, trail) >= 0 && !out.includes(i)) out.push(i)
  }
  const hover = state.hover
  if (hover !== null && hover.kind === 'fixation' && hover.index < p.n && shownRadius(p, hover.index, time, trail) >= 0) out.push(hover.index)
  return out
}

/** The point mark on each marked fixation, CROSSHAIR_GAP past the shown disc. */
function overlayScanpath(input: ScanpathInput, d: ScanpathDecision, state: ScanpathState, b: SceneBuilder): void {
  emitChromeColors(b)
  const p = prepare(input)
  declareStage(b, p.stage)
  const time = state.playback.time ?? PARKED
  const trail = clockTrail(state.playback)
  for (const i of markedFixations(input, state)) {
    overlayPoint(b, BOX.DATA, p.xs[i], p.ys[i], Math.max(shownRadius(p, i, time, trail), 0) + CROSSHAIR_GAP, INK.CURSOR_STRIP)
  }
}

/**
 * The nearest shown fixation whose disc, grown to a grab radius, holds
 * the pointer; a tie goes to the later one, which is drawn on top. Elsewhere on the sheet the bare
 * panel. Time and trail are the placement's, so a fixation the trail left behind is not hoverable.
 * The cursor names this one participant everywhere: with the fixation's midpoint on a fixation (the
 * recurrence plot's convention).
 */
function hitScanpath(input: ScanpathInput, d: ScanpathDecision, probe: HitProbe): PlotHit<ScanpathTarget> | null {
  const data = input.data
  if (!data) return null
  const { placement } = probe
  const participants = [input.participant]
  if (!insideBox(placement.boxes, BOX.PLOT, probe.x, probe.y)) return null
  const p = prepare(input)
  const shown = (i: number) => shownRadius(p, i, placement.time, placement.trail)
  const best = grabPoint(probe, p.xs, p.ys, p.n, shown, GRAB_MIN, GRAB_MARGIN)
  if (best < 0) return { target: { kind: 'panel' }, rows: [], x: probe.x, y: probe.y, cursor: { participants } }
  const at = stageToDevice(probe, p.xs[best], p.ys[best])
  const f = data.fixations[best]
  return {
    target: { kind: 'fixation', index: best },
    rows: buildScanpathTooltipContent(f),
    x: at.x,
    y: at.y + shown(best) * placement.contentScale,
    cursor: { times: [f.start + f.duration / 2], participants },
  }
}

/** The frame, and the discs' scale from the view's longer side. */
function placeScanpath(d: ScanpathDecision, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  placeFrame(d, width, height, cs, boxes, channels)
  const side = Math.max(boxValue(boxes, BOX.DATA, 2), boxValue(boxes, BOX.DATA, 3)) / cs
  channels[DISC_SCALE] = Math.min(Math.max(side / DISC_VIEW, DISC_LEAST), 1)
}

export const scanpathSceneKit = defineSceneKit<ScanpathInput, ScanpathDecision, PlotHit<ScanpathTarget>, ScanpathState>({
  name: 'scanpath',
  decide: decideScanpath,
  place: placeScanpath,
  emit: emitScanpath,
  overlay: overlayScanpath,
  tint: tintScanpath,
  hit: hitScanpath,
})
