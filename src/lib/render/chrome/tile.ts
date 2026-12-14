// The tile a plot stands on: the sheet with its shadows, the plot's name and what it shows in the
// band above the sheet, the selection's ring and the grips, drawn on the board under the plot, so
// the frame and the plot share one placement and never drift apart under zoom, pan, move or
// resize. The DOM keeps an unseen mirror of the tile for the pointer, focus and menus.
//
// The tile's rectangle is, in board px, TILE_REACH over the gap above it, the band and the sheet.
// The band is GRID_ITEM_HEADER_HEIGHT board px tall: its share of the tile comes from the input's
// height, so the sheet's box is exactly the plot's rectangle at every zoom. Everything drawn is in
// content px.
//
// The name's baseline stands NAME_BASELINE content px above the sheet at every zoom. Zoomed out,
// the band shrinks faster than the content scale and the name rises out of it, over the gap above
// the tile and into the strip of a tile above, which is board there: a plot's playback shows only
// at sizes whose band holds the name. Where even that reach no longer holds the line, what the plot
// shows fades out, then the name. Both stay on hover. Which shadows show
// (resting, selected, in hand) is a tint of their palette entries; the rings and grips are the
// overlay. The grips lie outside the sheet, so the plot drawn over the sheet never covers them.
import { GRID_ITEM_FOOT_HEIGHT, GRID_ITEM_HEADER_HEIGHT } from '$lib/workspace/grid/const'
import type { DecideFrame, Decision, HitProbe, PlotKit } from '../kit'
import { emitPlaceholder, showPlaceholder } from './placeholder'
import type { Typesetter } from '../font'
import { BOX_STRIDE, FADE_CHANNELS, PALETTE_STRIDE, PLACE_CHANNELS, ROLE, type SceneBuilder } from '../scene'
import { regionAt, type PlotHit, type TooltipRow } from './hover'
import { CHROME_COLOR_COUNT, FACE, INK, SHEET_RADIUS, ascent, chromeColor, cssRgba, descent, emitChromeColors } from './tokens'

export interface TileInput {
  readonly title: string
  /** What the plot shows, in order: each part's value, and what its tooltip names it. */
  readonly subtitle: readonly { readonly label: string; readonly value: string }[]
  /** Why the plot could not be drawn; null while it draws. */
  readonly failure: string | null
  /** The tile's height in board px, TILE_REACH included, for the reach's and the band's share of it. */
  readonly height: number
}

export interface TileState {
  readonly selected: boolean
  /** Selected with others: the group's contour is its one line. */
  readonly mate: boolean
  /** The pointer is over the tile, or a list row points at it. */
  readonly hovered: boolean
  /** Its right-click menu is open. */
  readonly menu: boolean
  /** The sole selection: the corners can be grabbed. */
  readonly grips: boolean
  /** In hand: moved or resized. */
  readonly dragging: boolean
}

export type TileTarget = { readonly kind: 'title' } | { readonly kind: 'subtitle'; readonly part: number }

export interface TileDecision extends Decision {
  /** The reach's and the band's shares of the tile's height. */
  readonly reach: number
  readonly band: number
  /** The name as drawn, cut with an ellipsis to the band's width, and its width in content px. */
  readonly title: string
  readonly titleWidth: number
  readonly clipped: boolean
  /** What the plot shows as drawn, cut to the room the name leaves; '' for none. */
  readonly subtitle: string
  /** Where each drawn part of the subtitle ends, content px from the subtitle's start. */
  readonly partEnds: readonly number[]
  /** How many parts are cut by the ellipsis (the last drawn one, and every one after it). */
  readonly partsWhole: number
  /** The name's ascent, content px: how far its line reaches above the baseline. */
  readonly ascent: number
}

const BOX_TILE = 0
const BOX_SHEET = 1
const BOX_BAND = 2
/** The name's line: the tile from its top down to the baseline. */
const BOX_NAME = 3

/** The name's inset from the sheet's left edge and its baseline above the band's bottom at rest; the gap before what it shows. */
const NAME_INSET = 4
const NAME_BASELINE = 8
const NAME_GAP = 8
const NAME_SIZE = 13
/**
 * How far over the gap above it a tile is drawn, board px: as tall as the strip under a tile, so a
 * risen name stays in the gap and that strip, clear of the sheet above.
 */
export const TILE_REACH = GRID_ITEM_FOOT_HEIGHT
const ELLIPSIS = '…'
/** Fade channels of the name and of what the plot shows. */
const FADE_TITLE = 0
const FADE_SUBTITLE = 1
/** The selection's ring; the grips' weight and how far each reaches along an edge from the corner. */
const RING = 2
const GRIP_WEIGHT = 4
const GRIP_REACH = 18
const GRIP_STEPS = 8
/** The hover ring's share of the accent. */
const HOVER_ALPHA = 0.4

/** The whole band: what the name says, while it is hidden. */
const REGION_BAND = 2
const REGION_TITLE = 1
const REGION_SUBTITLE = 0x100

const SHADOW_INK = cssRgba('#1a1b22')

/**
 * The sheet's shadows, one look per state, as CSS box-shadows: `ring` the alpha of a 1 px ring
 * round the sheet (0 for none), then [y offset, blur, spread, alpha] each.
 */
interface Look {
  readonly ring: number
  readonly shadows: readonly (readonly [number, number, number, number])[]
}
const RESTING = 0
const SELECTED = 1
const IN_HAND = 2
const LOOKS: readonly Look[] = [
  { ring: 0.05, shadows: [[1, 2, 0, 0.05], [8, 24, -8, 0.1]] },
  { ring: 0, shadows: [[2, 4, 0, 0.06], [16, 40, -12, 0.22]] },
  { ring: 0.05, shadows: [[4, 8, 0, 0.08], [24, 48, -12, 0.28]] },
]

/**
 * One mark of a look. A wide blur is the engine's SHADOW mark: its square corners sit under the
 * rounded sheet or melt in the blur. A narrow one would show those corners past the sheet's round
 * ones, so it is a few rounded rects grown step by step, each as dark as the Gaussian's falloff
 * over its step: `grow` is how far past the sheet's edge it reaches.
 */
interface ShadowMark {
  readonly look: number
  readonly kind: 'ring' | 'blur' | 'step'
  readonly y: number
  readonly sigma: number
  readonly spread: number
  readonly grow: number
  readonly alpha: number
}

/** Where the steps of a narrow shadow end, in sigmas past its edge. */
const STEPS = [0.6, 1.2, 1.8, 2.6]

/** The Gaussian's tail: the share of a blurred edge's darkness `x` sigmas outside the edge (Abramowitz and Stegun 7.1.26). */
function tail(x: number): number {
  const z = x / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * z)
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  return 0.5 * poly * Math.exp(-z * z)
}

const SHADOW_MARKS: readonly ShadowMark[] = LOOKS.flatMap((look, k): ShadowMark[] => {
  const marks: ShadowMark[] = []
  // Painted in reverse, so the first CSS shadow lies on top, as in CSS.
  for (const [y, blur, spread, alpha] of [...look.shadows].reverse()) {
    const sigma = blur / 2
    if (2 * sigma >= SHEET_RADIUS || -spread >= SHEET_RADIUS * (1 - Math.SQRT1_2)) {
      marks.push({ look: k, kind: 'blur', y, sigma, spread, grow: 0, alpha })
      continue
    }
    // Each step's own alpha, from the outermost in, so the steps over a point compose to the
    // Gaussian's darkness at the middle of that point's step.
    const cover = STEPS.map((end, i) => alpha * tail((end + (i === 0 ? 0 : STEPS[i - 1])) / 2))
    const own: number[] = []
    for (let i = STEPS.length - 1; i >= 0; i--) {
      own[i] = i === STEPS.length - 1 ? cover[i] : 1 - (1 - cover[i]) / (1 - cover[i + 1])
    }
    STEPS.forEach((end, i) => marks.push({ look: k, kind: 'step', y, sigma, spread, grow: spread + end * sigma, alpha: own[i] }))
  }
  if (look.ring > 0) marks.push({ look: k, kind: 'ring', y: 0, sigma: 0, spread: 1, grow: 1, alpha: look.ring })
  return marks
})

/** The first palette entry of the shadows: right after the chrome's. */
const SHADOW_FIRST = CHROME_COLOR_COUNT

const HOVER_RING: Float32Array = (() => {
  const c = new Float32Array(4)
  chromeColor(INK.ACCENT, c, 0)
  c[3] *= HOVER_ALPHA
  return c
})()

function look(state: TileState): number {
  return state.dragging ? IN_HAND : state.selected ? SELECTED : RESTING
}

function emitShadows(b: SceneBuilder): void {
  for (const m of SHADOW_MARKS) {
    const ink = b.color(SHADOW_INK[0], SHADOW_INK[1], SHADOW_INK[2], m.alpha)
    const g = m.grow
    if (m.kind === 'blur') b.shadow(BOX_SHEET, 0, 0, 1, 1, -m.spread, m.y - m.spread, m.spread, m.y + m.spread, m.sigma, ink)
    else if (m.kind === 'ring') b.rect(BOX_SHEET, 0, 0, 1, 1, -g, -g, g, g, ink, SHEET_RADIUS + g, g)
    else b.rect(BOX_SHEET, 0, 0, 1, 1, -g, m.y - g, g, m.y + g, ink, Math.max(0, SHEET_RADIUS + g))
  }
}

/**
 * The grip at one corner of the sheet: along both edges and round the corner, just outside the
 * sheet's outline, as wide outward as the ring and then some.
 */
function emitGrip(b: SceneBuilder, ux: 0 | 1, uy: 0 | 1, color: number): void {
  const sx = ux === 0 ? 1 : -1
  const sy = uy === 0 ? 1 : -1
  const r = SHEET_RADIUS
  const out = GRIP_WEIGHT / 2
  const line = (ax: number, ay: number, cx: number, cy: number) =>
    b.line(BOX_SHEET, ux, uy, ux, uy, sx * ax, sy * ay, sx * cx, sy * cy, GRIP_WEIGHT, color, 0, 0, true)
  line(GRIP_REACH, -out, r, -out)
  for (let i = 0; i < GRIP_STEPS; i++) {
    const a0 = (i / GRIP_STEPS) * (Math.PI / 2)
    const a1 = ((i + 1) / GRIP_STEPS) * (Math.PI / 2)
    line(r - (r + out) * Math.cos(a0), r - (r + out) * Math.sin(a0), r - (r + out) * Math.cos(a1), r - (r + out) * Math.sin(a1))
  }
  line(-out, r, -out, GRIP_REACH)
}

function declareBoxes(b: SceneBuilder): void {
  b.box(BOX_SHEET, ROLE.PLOT)
  b.box(BOX_BAND, ROLE.TITLE)
  b.box(BOX_NAME, ROLE.TITLE)
}

/** `text` cut to `room` content px with an ellipsis: the longest start that fits, '' when not even the ellipsis does. */
function cut(text: Typesetter, s: string, face: number, room: number): string {
  const width = (t: string) => text.measure(t, face) * NAME_SIZE
  if (width(s) <= room) return s
  if (width(ELLIPSIS) > room) return ''
  const points = Array.from(s)
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (width(points.slice(0, mid).join('').trimEnd() + ELLIPSIS) <= room) lo = mid
    else hi = mid - 1
  }
  return points.slice(0, lo).join('').trimEnd() + ELLIPSIS
}

const regionRect = new Float64Array(4)

export const tileKit: PlotKit<TileInput, TileDecision, PlotHit<TileTarget>, TileState> = {
  name: 'tile',

  decide(input: TileInput, frame: DecideFrame): TileDecision {
    const line = Math.max(0, frame.width - 2 * NAME_INSET)
    const width = (s: string, face: number) => frame.text.measure(s, face) * NAME_SIZE
    // The name keeps its room; what the plot shows gives way first, its last part first.
    const title = cut(frame.text, input.title, FACE.SEMIBOLD, line)
    const clipped = title !== input.title
    const titleWidth = width(title, FACE.SEMIBOLD)
    const values = input.subtitle.map((part) => part.value)
    const left = line - titleWidth - NAME_GAP
    const subtitle = clipped || values.length === 0 || left <= 0 ? '' : cut(frame.text, values.join(', '), FACE.REGULAR, left)
    const shown = width(subtitle, FACE.REGULAR)
    const partEnds: number[] = []
    let partsWhole = 0
    if (subtitle !== '') {
      for (let i = 0; i < values.length; i++) {
        const end = width(values.slice(0, i + 1).join(', ') + (i < values.length - 1 ? ', ' : ''), FACE.REGULAR)
        partEnds.push(Math.min(end, shown))
        if (end > shown) break
        partsWhole++
      }
    }
    const reach = input.height > 0 ? Math.min(1, TILE_REACH / input.height) : 0
    const band = input.height > 0 ? Math.min(1 - reach, GRID_ITEM_HEADER_HEIGHT / input.height) : 0
    // The reach and the band in content px at the stepped size, against the name's line: whole at
    // rest, then only its ascent and descent.
    const room = frame.height * (reach + band)
    const up = ascent(frame.text, FACE.SEMIBOLD) * NAME_SIZE
    const down = descent(frame.text, FACE.SEMIBOLD) * NAME_SIZE
    const fades = new Float32Array(FADE_CHANNELS)
    fades[FADE_TITLE] = room >= up + down ? 1 : 0
    fades[FADE_SUBTITLE] = room >= up + NAME_BASELINE ? 1 : 0
    if (input.failure !== null) showPlaceholder(fades, frame.text, input.failure, frame.width, frame.height - room, false)
    return {
      emitKey: `${title}\n${subtitle}`,
      fades,
      reach,
      band,
      title,
      titleWidth,
      clipped,
      subtitle,
      partEnds,
      partsWhole,
      ascent: up,
    }
  },

  place(d: TileDecision, width: number, height: number, contentScale: number, boxes: Float32Array): void {
    const reach = height * d.reach
    const top = reach + height * d.band
    boxes[BOX_TILE] = 0
    boxes[BOX_TILE + 1] = 0
    boxes[BOX_TILE + 2] = width
    boxes[BOX_TILE + 3] = height
    const s = BOX_SHEET * BOX_STRIDE
    boxes[s] = 0
    boxes[s + 1] = top
    boxes[s + 2] = width
    boxes[s + 3] = height - top
    const t = BOX_BAND * BOX_STRIDE
    boxes[t] = 0
    boxes[t + 1] = reach
    boxes[t + 2] = width
    boxes[t + 3] = top - reach
    // The baseline NAME_BASELINE above the sheet, or lower where even the reach is short: the
    // name's ascent meets the tile's top.
    const n = BOX_NAME * BOX_STRIDE
    boxes[n] = 0
    boxes[n + 1] = 0
    boxes[n + 2] = width
    boxes[n + 3] = Math.max(top - NAME_BASELINE * contentScale, Math.min(d.ascent * contentScale, top))
  },

  emit(input: TileInput, d: TileDecision, b: SceneBuilder): void {
    emitChromeColors(b)
    declareBoxes(b)
    emitShadows(b)
    b.rect(BOX_SHEET, 0, 0, 1, 1, 0, 0, 0, 0, INK.SHEET, SHEET_RADIUS)
    // The name, then what the plot shows, on one line that ends in an ellipsis at the band's width.
    b.region(ROLE.TITLE, REGION_BAND, BOX_BAND, 0, 0, 1, 1, 0, 0, 0, 0)
    // The name may rise over the reach: clipped to the tile, never to the band.
    b.clip(BOX_TILE)
    if (d.title !== '') {
      b.fade(PLACE_CHANNELS + FADE_TITLE)
      b.label(d.title, FACE.SEMIBOLD, NAME_SIZE, BOX_NAME, 0, 1, NAME_INSET, 0, INK.NAME)
      b.region(ROLE.TITLE, REGION_TITLE, BOX_BAND, 0, 0, 0, 1, NAME_INSET, 0, NAME_INSET + d.titleWidth, 0)
    }
    if (d.subtitle !== '') {
      const x = NAME_INSET + d.titleWidth + NAME_GAP
      b.fade(PLACE_CHANNELS + FADE_SUBTITLE)
      b.label(d.subtitle, FACE.REGULAR, NAME_SIZE, BOX_NAME, 0, 1, x, 0, INK.SCALE)
      d.partEnds.forEach((end, i) => {
        const start = i === 0 ? 0 : d.partEnds[i - 1]
        b.region(ROLE.TITLE, REGION_SUBTITLE + i, BOX_BAND, 0, 0, 0, 1, x + start, 0, x + end, 0)
      })
    }
    b.plain()
    if (input.failure !== null) emitPlaceholder(b, input.failure, BOX_SHEET)
  },

  tint(_input: TileInput, _d: TileDecision, state: TileState, palette: Float32Array): void {
    const shown = look(state)
    SHADOW_MARKS.forEach((m, i) => {
      if (m.look !== shown) palette[(SHADOW_FIRST + i) * PALETTE_STRIDE + 3] = 0
    })
  },

  overlay(_input: TileInput, _d: TileDecision, state: TileState, b: SceneBuilder): void {
    emitChromeColors(b)
    declareBoxes(b)
    // The ring lies outside the sheet, RING wide; a member of a group has the group's contour instead.
    const ring = state.selected ? (state.mate ? null : INK.ACCENT) : state.hovered || state.menu ? b.colors(HOVER_RING) : null
    if (ring !== null) b.rect(BOX_SHEET, 0, 0, 1, 1, -RING, -RING, RING, RING, ring, SHEET_RADIUS + RING, RING)
    if (state.grips && !state.dragging) {
      emitGrip(b, 0, 0, INK.ACCENT)
      emitGrip(b, 1, 0, INK.ACCENT)
      emitGrip(b, 0, 1, INK.ACCENT)
      emitGrip(b, 1, 1, INK.ACCENT)
    }
  },

  hit(input: TileInput, d: TileDecision, probe: HitProbe): PlotHit<TileTarget> | null {
    const region = regionAt(probe.scene, probe.placement, probe.x, probe.y, regionRect)
    // The tooltip stands under the text it names.
    const y = regionRect[3]
    // A hidden name, or a name without what the plot shows: the whole of it on hover.
    const bare = d.fades[FADE_SUBTITLE] === 0 && input.subtitle.length > 0
    if (region !== 0 && (d.fades[FADE_TITLE] === 0 || (bare && region !== REGION_BAND))) {
      const rows: TooltipRow[] = [{ key: '', value: input.title }, ...input.subtitle.map((part) => ({ key: part.label, value: part.value }))]
      return { target: { kind: 'title' }, rows, x: probe.x, y }
    }
    if (region === REGION_TITLE) {
      if (!d.clipped) return null
      const rows: TooltipRow[] = [{ key: '', value: input.title }]
      return { target: { kind: 'title' }, rows, x: probe.x, y }
    }
    const part = region - REGION_SUBTITLE
    if (region !== 0 && part >= 0 && part < d.partEnds.length) {
      const { label, value } = input.subtitle[part]
      // A part the ellipsis cuts names its value in full.
      const rows: TooltipRow[] = part < d.partsWhole ? [{ key: '', value: label }] : [{ key: label, value }]
      return { target: { kind: 'subtitle', part }, rows, x: probe.x, y }
    }
    return null
  },
}
