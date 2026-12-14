// The scangraph on the plot engine: Scanpath Similarity's graph view. Participants are discs at
// the positions of a force layout run once per edge list in a fixed square, so a resize only
// stretches the unit positions over the data box. A link joins two participants whose similarity
// clears the threshold; its width encodes the value. The selected clique is part of the input, so
// it is emitted. The persisted highlights arrive in the state: the overlay draws the highlighted
// nodes, their links and their neighbours over the scene, and the tint brings back the names a
// clique dimmed. The hover and the plot cursor mark a node's neighbourhood in the overlay.
//
// Sizes. The node radius follows the data box (min side over 1.2 per node,
// 3 to 8 px), continuously: place writes it into the discs' size channels, and moves the names'
// box up by it. A name sits above its node, centred, and anchored toward the inside near the left
// and right edges. decide finds which names collide at its stepped size; each name has a fade
// channel of its own, so names fade in and out one by one. The name size (the old 8 to 11 px)
// is the emitKey.
import { countText, toFixedMinus } from '$lib/shared/format'
import { NO_PARTICIPANTS_MESSAGE, cannotFitPlaceholder, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { highlightRef } from '$lib/data/highlightRef'
import type { DecideFrame, Decision, HitProbe } from '$lib/render/kit'
import { BOX_STRIDE, PLACE_CHANNELS, FADE_CHANNELS, ROLE, type SceneBuilder } from '$lib/render/scene'
import { BARE_FRAME, BOX, FADE, KIT_BOX, KIT_CHANNEL, boxValue, cannotFit, declareFrame, frameBoxes, placeFrame, type FrameLayout } from '$lib/render/chrome/frame'
import { overlayPoint, type ChromeTarget, type PlotHit, type PlotState, type TooltipRow } from '$lib/render/chrome/hover'
import { defineSceneKit, fitGuard, refuse, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { CHROME_COLOR_COUNT, FACE, INK, chromeColor, cssRgba, emitChromeColors } from '$lib/render/chrome/tokens'
import { contains } from '$lib/render/chrome/tint'
import { PALETTE_STRIDE } from '$lib/render/scene'
import { SCANGRAPH_LAYOUT } from '../const'
import type { ScangraphData } from '../types'
import { computeForceLayout, distanceToSegment } from './forceLayout'
import type { ScangraphInput } from './view'

// ---------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------

/** The square the force simulation runs in; positions are divided by it into unit space. */
const CANON = 1000
const ITERATIONS = 500
/** The fit guard: the least spacing per node, min side over 1.2 per node, in content px. */
const MIN_NODE_SPACING = 3
/** The node radius range, content px. */
const RADIUS_MIN = 3
const RADIUS_MAX = 8
/** Everything outside an active clique recedes to this strength (the old DIM_ALPHA). */
const DIM_ALPHA = 0.25
/** Rim widths of a plain and of a stroked (highlighted or neighbouring) node. */
const RIM = 1.5
const RIM_STROKED = 2
/** The cursor's ring: its centre line stands this far outside a node, 1 px wide; the halo's alpha. */
const RING_OUT = 3
const HALO_ALPHA = 0.2
/**
 * Names: how far a name's baseline stands above its node's centre, the largest radius and a gap,
 * so the names' box moves with DATA alone and never turns back under a zoom as the radius grows;
 * and the line's extra height.
 */
const NAME_LIFT = RADIUS_MAX + 3
const NAME_LEAD = 2
/** Near the left and right edges a name turns from centred to anchored at its node over this share of the width. */
const NAME_EDGE_SHARE = 0.15
/** Pointer tolerances, content px. */
const NODE_HIT_PAD = 4
const EDGE_HIT_TOLERANCE = 4
/** Where the tooltip points: this far right of a node's centre, content px (the old anchor). */
const NODE_TIP_OFFSET = 10
const MAX_TOOLTIP_CONNECTIONS = 4
const MAX_CONNECTION_LABEL_CHARS = 18
/** The old tooltip's pair arrow and ellipsis. */
const PAIR_ARROW = String.fromCodePoint(0x2194)
const ELLIPSIS = String.fromCodePoint(0x2026)
/** Semantic ids: node i is i + 1, link k is LINK_ID + k. */
export const LINK_ID = 0x100000

const FIT_STEPS = ['Reduce the number of participants in Plot Settings > Participants']

/** The names' box: DATA moved up by NAME_LIFT, so a name's baseline follows its node. */
const NAMES_BOX = KIT_BOX
/** Place channels: radii in content px, the discs' size factors on a radius of 1. */
export const CH = {
  RIM: KIT_CHANNEL,
  RIM_STROKED: KIT_CHANNEL + 1,
  FILL: KIT_CHANNEL + 2,
  FILL_STROKED: KIT_CHANNEL + 3,
  /** The cursor's ring about a node, outer edge then inner (overlayPoint). */
  RING_EDGE: KIT_CHANNEL + 4,
  RING_IN: KIT_CHANNEL + 5,
} as const
/** Fades: one that stays 0, then one per name, node index order. Names past the channels stay hidden. */
const NAME_HIDDEN = FADE.KIT
export const NAME_FADE0 = FADE.KIT + 1
export const NAME_SLOTS = FADE_CHANNELS - NAME_FADE0

/** The kit's own colours, right after the chrome palette. */
const COLOR = {
  NODE: 0,
  NODE_DIM: 1,
  ISOLATED_DIM: 2,
  FILLED: 3,
  STROKE: 4,
  LINK: 5,
  LINK_DIM: 6,
  LINK_EMPHASIS: 7,
  NAME_DIM: 8,
  HALO: 9,
} as const
const KIT_COLOR0 = CHROME_COLOR_COUNT
const KIT_COLOR_COUNT = 10
/** One ink per name after the kit's colours, so the tint can bring back one name alone. */
const NAME_INK0 = KIT_COLOR0 + KIT_COLOR_COUNT

const NAME_RGBA = new Float32Array(4)
chromeColor(INK.NAME, NAME_RGBA, 0)

const KIT_COLORS: Float32Array = (() => {
  const out = new Float32Array(KIT_COLOR_COUNT * 4)
  const scale = new Float32Array(4)
  const cursor = new Float32Array(4)
  chromeColor(INK.SCALE, scale, 0)
  chromeColor(INK.CURSOR, cursor, 0)
  // A receding entry is its colour at `alpha` over the white sheet, but opaque, so a disc still
  // ends the links that meet it at its rim.
  const put = (k: number, rgba: Float32Array, alpha = 1, opaque = false) => {
    for (let c = 0; c < 3; c++) out[k * 4 + c] = opaque ? rgba[c] * alpha + (1 - alpha) : rgba[c]
    out[k * 4 + 3] = opaque ? 1 : rgba[3] * alpha
  }
  put(COLOR.NODE, cssRgba(SCANGRAPH_LAYOUT.nodeFill))
  put(COLOR.NODE_DIM, cssRgba(SCANGRAPH_LAYOUT.nodeFill), DIM_ALPHA, true)
  put(COLOR.ISOLATED_DIM, scale, DIM_ALPHA, true)
  put(COLOR.FILLED, cssRgba(SCANGRAPH_LAYOUT.highlightFill))
  put(COLOR.STROKE, cssRgba(SCANGRAPH_LAYOUT.highlightColor))
  put(COLOR.LINK, cssRgba(SCANGRAPH_LAYOUT.linkColor), SCANGRAPH_LAYOUT.linkOpacity)
  put(COLOR.LINK_DIM, cssRgba(SCANGRAPH_LAYOUT.linkColor), SCANGRAPH_LAYOUT.linkOpacity * DIM_ALPHA)
  put(COLOR.LINK_EMPHASIS, cssRgba(SCANGRAPH_LAYOUT.highlightColor), 0.8)
  put(COLOR.NAME_DIM, NAME_RGBA, DIM_ALPHA, true)
  put(COLOR.HALO, cursor, HALO_ALPHA, true)
  return out
})()

// ---------------------------------------------------------------------------------------------
// The input as typed arrays, once per input
// ---------------------------------------------------------------------------------------------

/** Per node style bits. */
const FILLED = 1
const STROKED = 2
const DIMMED = 4

interface Prepared {
  n: number
  /** Unit position of every node in the data box. */
  ux: Float64Array
  uy: Float64Array
  degree: Uint32Array
  labels: readonly string[]
  /** Per node, its participant's id (the plot cursor's channel) and highlight ref (what a click toggles). */
  ids: Float64Array
  refs: Float64Array
  /** Links: endpoints, similarity, and whether the link is drawn in the emphasis colour (inside the clique). */
  source: Uint32Array
  target: Uint32Array
  value: Float64Array
  emphasis: Uint8Array
  /** Per node, FILLED | STROKED | DIMMED from the clique alone. */
  style: Uint8Array
  /** Whether everything outside the clique recedes (a clique is selected). */
  dimming: boolean
  clique: Uint8Array
  /** Node indices, clique members first: the order names claim their room in. */
  order: Uint32Array
  threshold: number
}

/** The force layout as unit positions, keyed on the edge list only: a rename or a clique pick reuses it. */
const layouts = new WeakMap<ScangraphData['links'], Float64Array>()
const prepared = new WeakMap<ScangraphInput, Prepared>()

function unitLayout(data: ScangraphData): Float64Array {
  const known = layouts.get(data.links)
  if (known && known.length === data.nodes.length * 2) return known
  const layout = computeForceLayout(data, CANON, CANON, ITERATIONS)
  const xy = new Float64Array(data.nodes.length * 2)
  for (let i = 0; i < layout.nodes.length; i++) {
    xy[i * 2] = layout.nodes[i].x / CANON
    xy[i * 2 + 1] = layout.nodes[i].y / CANON
  }
  layouts.set(data.links, xy)
  return xy
}

/** The width of a link, content px: one rule for the marks and the hit test (the old linkWidth). */
function linkWidth(threshold: number, value: number): number {
  const range = 1 - threshold
  return 0.5 + (range > 0 ? (value - threshold) / range : 0) * 3.5
}

/** The node radius, content px, for a data box of w by h content px (the old rule, unrounded). */
export function nodeRadius(w: number, h: number, n: number): number {
  return Math.min(Math.max(Math.min(w, h) / (Math.max(n, 1) * 1.2), RADIUS_MIN), RADIUS_MAX)
}

/** Name size at a radius: 1.6 px of type per px of radius, 8 to 11 px. */
function nameSize(radius: number): number {
  return Math.min(Math.max(Math.round(radius * 1.6), 8), 11)
}

/** Where a name stands on its node: centred, turning to start or end at the node near the edges. Continuous in ux. */
function nameAlign(ux: number): number {
  if (ux < NAME_EDGE_SHARE) return (0.5 * Math.max(ux, 0)) / NAME_EDGE_SHARE
  if (ux > 1 - NAME_EDGE_SHARE) return 1 - (0.5 * Math.max(1 - ux, 0)) / NAME_EDGE_SHARE
  return 0.5
}

/**
 * A node's style: a highlighted node or a clique member (while a clique is selected) is filled and
 * stroked, a neighbour of a highlight stroked, and everything not emphasised recedes while a clique
 * is selected.
 */
function styleOf(clique: boolean, highlighted: boolean, connected: boolean, hasClique: boolean, hasHighlights: boolean): number {
  const emphasised = clique || highlighted || connected
  const filled = highlighted || (hasClique && clique)
  const stroked = filled || (hasHighlights && connected)
  return (filled ? FILLED : 0) | (stroked ? STROKED : 0) | (hasClique && !emphasised ? DIMMED : 0)
}

// The graph arrives as arrays of node and link objects (ScangraphData); they are read into typed
// arrays here once per input.
function prepare(input: ScangraphInput): Prepared {
  const known = prepared.get(input)
  if (known) return known
  const data = input.data
  const n = data.nodes.length
  const xy = unitLayout(data)
  const ux = new Float64Array(n)
  const uy = new Float64Array(n)
  const ids = new Float64Array(n).fill(NaN)
  const refs = new Float64Array(n).fill(NaN)
  for (let i = 0; i < n; i++) {
    ux[i] = xy[i * 2]
    uy[i] = xy[i * 2 + 1]
    const id = input.participantIds[i]
    if (id === undefined) continue
    ids[i] = id
    refs[i] = highlightRef('participant', id)
  }
  const m = data.links.length
  const source = new Uint32Array(m)
  const target = new Uint32Array(m)
  const value = new Float64Array(m)
  const degree = new Uint32Array(n)
  for (let k = 0; k < m; k++) {
    const link = data.links[k]
    source[k] = link.source
    target[k] = link.target
    value[k] = link.value
    degree[link.source]++
    degree[link.target]++
  }
  const clique = new Uint8Array(n)
  for (const i of input.cliqueMembers) if (i >= 0 && i < n) clique[i] = 1
  const hasClique = clique.includes(1)
  const style = new Uint8Array(n)
  const order = new Uint32Array(n)
  let at = 0
  for (let i = 0; i < n; i++) {
    style[i] = styleOf(clique[i] === 1, false, false, hasClique, false)
    if (clique[i]) order[at++] = i
  }
  for (let i = 0; i < n; i++) if (!clique[i]) order[at++] = i
  // A link inside the clique is drawn in the emphasis colour; a link leaving the clique stays
  // plain: the clique is its members and their mutual links.
  const emphasis = new Uint8Array(m)
  for (let k = 0; k < m; k++) emphasis[k] = hasClique && clique[source[k]] && clique[target[k]] ? 1 : 0
  const result: Prepared = {
    n, ux, uy, degree, labels: data.nodes.map(node => node.label), ids, refs, source, target, value, emphasis, style,
    dimming: hasClique, clique, order, threshold: input.threshold,
  }
  prepared.set(input, result)
  return result
}

/** The persisted highlights on the graph: which nodes, and every node's style with them. */
interface Highlighted {
  /** Per node, 1 when highlighted. */
  nodes: Uint8Array
  /** Per node, the style with the highlights (prepare's style while none is on the graph). */
  style: Uint8Array
  count: number
}

function highlightedOf(prep: Prepared, highlights: readonly number[]): Highlighted {
  const nodes = new Uint8Array(prep.n)
  let count = 0
  if (highlights.length > 0) {
    for (let i = 0; i < prep.n; i++) {
      if (contains(highlights, prep.refs[i])) {
        nodes[i] = 1
        count++
      }
    }
  }
  if (count === 0) return { nodes, style: prep.style, count }
  const connected = new Uint8Array(prep.n)
  for (let k = 0; k < prep.source.length; k++) {
    const s = prep.source[k]
    const t = prep.target[k]
    if (nodes[s] && !nodes[t]) connected[t] = 1
    if (nodes[t] && !nodes[s]) connected[s] = 1
  }
  const style = new Uint8Array(prep.n)
  for (let i = 0; i < prep.n; i++) style[i] = styleOf(prep.clique[i] === 1, nodes[i] === 1, connected[i] === 1, prep.dimming, true)
  return { nodes, style, count }
}

// ---------------------------------------------------------------------------------------------
// Decide and place
// ---------------------------------------------------------------------------------------------

export interface ScangraphDecision extends SceneDecision {
  /** Node count, for place's radius. */
  n: number
  /** Name size, content px. */
  size: number
}

const FIT_PLACEHOLDER = cannotFitPlaceholder('size', FIT_STEPS)

function dataPlaceholder(input: ScangraphInput): PlotPlaceholderContent | null {
  if (input.refusal) return input.refusal
  return input.data.nodes.length === 0 ? NO_PARTICIPANTS_MESSAGE : null
}

function rectHitsCircle(x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number): boolean {
  const dx = Math.min(Math.max(cx, x0), x1) - cx
  const dy = Math.min(Math.max(cy, y0), y1) - cy
  return dx * dx + dy * dy < r * r
}

/**
 * Which names fit at a size: in priority order, a name is shown when its line stays in the data
 * box and clears every node and every name already shown (at the name's one place: centred, or
 * anchored toward the inside near the edges).
 */
function shownNames(prep: Prepared, widths: Float64Array, x0: number, y0: number, w: number, h: number, r: number, size: number): Uint8Array {
  const shown = new Uint8Array(prep.n)
  const lineH = size + NAME_LEAD
  const placed = new Float64Array(prep.n * 4)
  let count = 0
  for (let o = 0; o < prep.n; o++) {
    const i = prep.order[o]
    if (i >= NAME_SLOTS) continue
    const cx = x0 + prep.ux[i] * w
    const cy = y0 + prep.uy[i] * h
    const lw = widths[i] * size
    const left = cx - nameAlign(prep.ux[i]) * lw
    const right = left + lw
    const bottom = cy - NAME_LIFT
    const top = bottom - lineH
    if (left < x0 || top < y0 || right > x0 + w || bottom > y0 + h) continue
    let blocked = false
    for (let j = 0; j < prep.n && !blocked; j++) {
      blocked = rectHitsCircle(left, top, right, bottom, x0 + prep.ux[j] * w, y0 + prep.uy[j] * h, r + 1)
    }
    for (let p = 0; p < count && !blocked; p++) {
      blocked = left < placed[p * 4 + 2] && right > placed[p * 4] && top < placed[p * 4 + 3] && bottom > placed[p * 4 + 1]
    }
    if (blocked) continue
    placed[count * 4] = left
    placed[count * 4 + 1] = top
    placed[count * 4 + 2] = right
    placed[count * 4 + 3] = bottom
    count++
    shown[i] = 1
  }
  return shown
}

function decideScangraph(input: ScangraphInput, frame: DecideFrame): ScangraphDecision | Refusal {
  const placeholder = dataPlaceholder(input)
  if (placeholder !== null) return refuse(placeholder)
  const fades = new Float32Array(FADE_CHANNELS)
  const prep = prepare(input)
  const boxes = frameBoxes(BARE_FRAME, frame.width, frame.height)
  const x0 = boxValue(boxes, BOX.DATA, 0)
  const y0 = boxValue(boxes, BOX.DATA, 1)
  const w = boxValue(boxes, BOX.DATA, 2)
  const h = boxValue(boxes, BOX.DATA, 3)
  const least = prep.n * 1.2 * MIN_NODE_SPACING
  fitGuard(fades, frame, FIT_PLACEHOLDER, (fw, fh) => cannotFit(frameBoxes(BARE_FRAME, fw, fh), BOX.DATA, least, least))
  const r = nodeRadius(w, h, prep.n)
  const size = nameSize(r)
  const widths = new Float64Array(prep.n)
  for (let i = 0; i < prep.n; i++) widths[i] = frame.text.measure(prep.labels[i], FACE.REGULAR)
  const shown = shownNames(prep, widths, x0, y0, w, h, r, size)
  for (let i = 0; i < prep.n && i < NAME_SLOTS; i++) fades[NAME_FADE0 + i] = shown[i]
  return { emitKey: `s${size}`, fades, frame: BARE_FRAME, fit: FIT_PLACEHOLDER, n: prep.n, size }
}

function placeScangraph(d: ScangraphDecision, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  placeFrame(d, width, height, cs, boxes, channels)
  const data = BOX.DATA * BOX_STRIDE
  const r = nodeRadius(boxes[data + 2] / cs, boxes[data + 3] / cs, d.n)
  channels[CH.RIM] = r + RIM / 2
  channels[CH.RIM_STROKED] = r + RIM_STROKED / 2
  channels[CH.FILL] = r - RIM / 2
  channels[CH.FILL_STROKED] = r - RIM_STROKED / 2
  channels[CH.RING_EDGE] = r + RING_OUT + 0.5
  channels[CH.RING_IN] = r + RING_OUT - 0.5
  const names = NAMES_BOX * BOX_STRIDE
  boxes[names] = boxes[data]
  boxes[names + 1] = boxes[data + 1] - NAME_LIFT * cs
  boxes[names + 2] = boxes[data + 2]
  boxes[names + 3] = boxes[data + 3]
}

// ---------------------------------------------------------------------------------------------
// Emit
// ---------------------------------------------------------------------------------------------

/** The names' own inks, node order: the name's ink, receding with its node while a clique is selected. */
function nameInks(prep: Prepared): Float32Array {
  const out = new Float32Array(prep.n * PALETTE_STRIDE)
  for (let i = 0; i < prep.n; i++) {
    const from = (prep.style[i] & DIMMED) !== 0 ? KIT_COLORS.subarray(COLOR.NAME_DIM * 4, COLOR.NAME_DIM * 4 + 4) : NAME_RGBA
    out.set(from, i * PALETTE_STRIDE)
  }
  return out
}

/** One node in a style: the rim, then the fill inside it, both following the radius through their size channels. */
function emitNode(b: SceneBuilder, prep: Prepared, i: number, s: number): void {
  const dim = (s & DIMMED) !== 0
  const plain = prep.degree[i] > 0 ? KIT_COLOR0 + (dim ? COLOR.NODE_DIM : COLOR.NODE) : dim ? KIT_COLOR0 + COLOR.ISOLATED_DIM : INK.SCALE
  const fill = (s & FILLED) !== 0 ? KIT_COLOR0 + COLOR.FILLED : plain
  const stroked = (s & STROKED) !== 0
  b.disc(BOX.DATA, prep.ux[i], prep.uy[i], 0, 0, 1, stroked ? KIT_COLOR0 + COLOR.STROKE : INK.SHEET, 0, 0, stroked ? CH.RIM_STROKED : CH.RIM)
  b.disc(BOX.DATA, prep.ux[i], prep.uy[i], 0, 0, 1, fill, 0, 0, stroked ? CH.FILL_STROKED : CH.FILL)
}

function emitScangraph(input: ScangraphInput, d: ScangraphDecision, b: SceneBuilder): void {
  emitChromeColors(b)
  const prep = prepare(input)
  b.colors(KIT_COLORS)
  b.colors(nameInks(prep))
  declareFrame(b)

  // Links in two passes, so the emphasis never sits under plain strokes. Centre to centre: every
  // disc is opaque and ends the line at its rim.
  b.begin(ROLE.DATA)
  const plain = KIT_COLOR0 + (prep.dimming ? COLOR.LINK_DIM : COLOR.LINK)
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < prep.source.length; k++) {
      if (prep.emphasis[k] !== pass) continue
      const s = prep.source[k]
      const t = prep.target[k]
      b.begin(ROLE.DATA, LINK_ID + k, prep.value[k])
      b.line(BOX.DATA, prep.ux[s], prep.uy[s], prep.ux[t], prep.uy[t], 0, 0, 0, 0, linkWidth(prep.threshold, prep.value[k]), pass === 1 ? KIT_COLOR0 + COLOR.LINK_EMPHASIS : plain)
      b.end()
    }
  }
  for (let i = 0; i < prep.n; i++) {
    b.begin(ROLE.DATA, i + 1, prep.degree[i])
    emitNode(b, prep, i, prep.style[i])
    b.end()
  }
  b.end()

  // Names above their nodes, each under its own fade, on a halo of the sheet over the links (the
  // line box decide kept clear of nodes and other names). Every name is in the scene.
  b.begin(ROLE.ANNOTATION)
  b.clip(BOX.DATA, true)
  for (let o = 0; o < prep.n; o++) {
    const i = prep.order[o]
    const ink = NAME_INK0 + i
    const align = nameAlign(prep.ux[i])
    const lw = b.text.measure(prep.labels[i], FACE.REGULAR) * d.size
    b.fade(PLACE_CHANNELS + (i < NAME_SLOTS ? NAME_FADE0 + i : NAME_HIDDEN))
    b.begin(ROLE.ANNOTATION, i + 1)
    b.rect(NAMES_BOX, prep.ux[i], prep.uy[i], prep.ux[i], prep.uy[i], -align * lw, -(d.size + NAME_LEAD), (1 - align) * lw, 0, INK.HALO, NAME_LEAD)
    b.label(prep.labels[i], FACE.REGULAR, d.size, NAMES_BOX, prep.ux[i], prep.uy[i], 0, -d.size * 0.25, ink, align)
    b.end()
  }
  b.plain()
  b.end()
}

// ---------------------------------------------------------------------------------------------
// Overlay: the designated node's neighbourhood
// ---------------------------------------------------------------------------------------------

/**
 * What the pointer is on. A node is one participant; an edge is a pair, like a similarity-matrix
 * cell, so it designates both endpoints. null is the empty graph space inside the data box: no
 * tooltip, nothing designated.
 */
export type ScangraphTarget =
  | { readonly kind: 'node'; readonly node: number }
  | { readonly kind: 'edge'; readonly source: number; readonly target: number; readonly value: number }
  | null

export type ScangraphState = PlotState<ScangraphTarget | ChromeTarget>

/**
 * What is designated now, and whether it is a pair: one rule for a node hover, an edge hover and
 * the cursor. A pair keeps the marks on its two endpoints and their one link; a node fans out to
 * its neighbourhood.
 */
function designated(prep: Prepared, state: ScangraphState): { nodes: Uint8Array; pair: boolean; count: number } {
  const n = prep.n
  const nodes = new Uint8Array(n)
  const hover = state.hover
  let pair = false
  if (hover?.kind === 'edge') {
    pair = true
    if (hover.source < n) nodes[hover.source] = 1
    if (hover.target < n) nodes[hover.target] = 1
  } else if (hover?.kind === 'node') {
    if (hover.node < n) nodes[hover.node] = 1
  } else if (state.cursor.participants.length > 0) {
    for (let i = 0; i < n; i++) if (contains(state.cursor.participants, prep.ids[i])) nodes[i] = 1
  }
  let count = 0
  for (let i = 0; i < n; i++) count += nodes[i]
  return { nodes, pair, count }
}

/**
 * Over the scene, first the persisted highlights: the links touching a highlighted node in the
 * emphasis colour, then every node again in its style with the highlights, so nodes stay over the
 * links as in the scene. Then the cursor's marks: the designated node's links in the cursor's ink,
 * a 1 px ring round each endpoint (a neighbour's on the sheet, the designated node's on its halo),
 * and the node again over it. The ring follows the radius continuously, so it is solid: a dashed
 * disc has no mark.
 */
function overlayScangraph(input: ScangraphInput, d: ScangraphDecision, state: ScangraphState, b: SceneBuilder): void {
  emitChromeColors(b)
  b.colors(KIT_COLORS)
  declareFrame(b)
  // Under a placeholder nothing is marked: the sheet says why the graph is not drawn.
  if (d.fades[FADE.PLACEHOLDER] === 1) return
  const prep = prepare(input)
  const lit = highlightedOf(prep, state.highlights)
  if (lit.count > 0) {
    for (let k = 0; k < prep.source.length; k++) {
      const s = prep.source[k]
      const t = prep.target[k]
      if (!(lit.nodes[s] || lit.nodes[t])) continue
      b.line(BOX.DATA, prep.ux[s], prep.uy[s], prep.ux[t], prep.uy[t], 0, 0, 0, 0, linkWidth(prep.threshold, prep.value[k]), KIT_COLOR0 + COLOR.LINK_EMPHASIS)
    }
    for (let i = 0; i < prep.n; i++) emitNode(b, prep, i, lit.style[i])
  }

  const { nodes: marked, pair, count } = designated(prep, state)
  if (count === 0) return
  // Links: for a pair the one link (both ends marked), for a participant every link it has.
  const ring = new Uint8Array(prep.n)
  for (let k = 0; k < prep.source.length; k++) {
    const s = prep.source[k]
    const t = prep.target[k]
    if (pair ? !(marked[s] && marked[t]) : !(marked[s] || marked[t])) continue
    b.line(BOX.DATA, prep.ux[s], prep.uy[s], prep.ux[t], prep.uy[t], 0, 0, 0, 0, linkWidth(prep.threshold, prep.value[k]), INK.CURSOR)
    if (!pair) {
      if (!marked[s]) ring[s] = 1
      if (!marked[t]) ring[t] = 1
    }
  }
  for (let i = 0; i < prep.n; i++) {
    if (!(marked[i] || ring[i])) continue
    overlayPoint(b, BOX.DATA, prep.ux[i], prep.uy[i], 1, marked[i] ? KIT_COLOR0 + COLOR.HALO : INK.SHEET, CH.RING_EDGE)
    emitNode(b, prep, i, lit.style[i])
  }
}

/** The names a clique dimmed come back when a highlight emphasises their node. */
function tintScangraph(input: ScangraphInput, _d: ScangraphDecision, state: ScangraphState, palette: Float32Array): void {
  const prep = prepare(input)
  if (!prep.dimming || state.highlights.length === 0) return
  const lit = highlightedOf(prep, state.highlights)
  for (let i = 0; i < prep.n; i++) {
    if ((prep.style[i] & DIMMED) !== 0 && (lit.style[i] & DIMMED) === 0) palette.set(NAME_RGBA, (NAME_INK0 + i) * PALETTE_STRIDE)
  }
}

// ---------------------------------------------------------------------------------------------
// Hit
// ---------------------------------------------------------------------------------------------

/**
 * A node (a click toggles the participant's highlight; hovering it publishes the participant), a
 * link (publishes the pair), or the null target on empty graph space.
 */
export type ScangraphHit = PlotHit<ScangraphTarget | ChromeTarget>

function clipLabel(label: string): string {
  return label.length > MAX_CONNECTION_LABEL_CHARS ? label.slice(0, MAX_CONNECTION_LABEL_CHARS - 1) + ELLIPSIS : label
}

/** A node's links, strongest first, the first few by name and the rest as a count (the old tooltip). */
function connectionItems(prep: Prepared, node: number): TooltipRow[] {
  const others: number[] = []
  const values: number[] = []
  for (let k = 0; k < prep.source.length; k++) {
    if (prep.source[k] === node) others.push(prep.target[k])
    else if (prep.target[k] === node) others.push(prep.source[k])
    else continue
    values.push(prep.value[k])
  }
  const byValue = others.map((_, i) => i).sort((a, b) => values[b] - values[a])
  const shown = Math.min(byValue.length, MAX_TOOLTIP_CONNECTIONS)
  const items: TooltipRow[] = []
  for (let i = 0; i < shown; i++) {
    const at = byValue[i]
    items.push({ key: '', value: `${toFixedMinus(values[at], 3)} ${clipLabel(prep.labels[others[at]])}` })
  }
  const remaining = byValue.length - shown
  if (remaining > 0) items.push({ key: '', value: `+ ${countText(remaining, 'connection')} ${ELLIPSIS}` })
  return items
}

function hitScangraph(input: ScangraphInput, d: ScangraphDecision, probe: HitProbe): ScangraphHit | null {
  const prep = prepare(input)
  const boxes = probe.placement.boxes
  const cs = probe.placement.contentScale
  const x0 = boxValue(boxes, BOX.DATA, 0)
  const y0 = boxValue(boxes, BOX.DATA, 1)
  const w = boxValue(boxes, BOX.DATA, 2)
  const h = boxValue(boxes, BOX.DATA, 3)
  // Nodes win: an endpoint is a participant, not the pair it sits on.
  const hitR = (nodeRadius(w / cs, h / cs, prep.n) + NODE_HIT_PAD) * cs
  for (let i = 0; i < prep.n; i++) {
    const dx = probe.x - (x0 + prep.ux[i] * w)
    const dy = probe.y - (y0 + prep.uy[i] * h)
    if (dx * dx + dy * dy > hitR * hitR) continue
    const rows: TooltipRow[] = [{ key: 'Participant', value: prep.labels[i] }]
    const items = connectionItems(prep, i)
    if (items.length > 0) {
      rows.push({ key: 'Connections', value: items[0].value })
      for (let k = 1; k < items.length; k++) rows.push(items[k])
    }
    const id = prep.ids[i]
    const known = Number.isFinite(id)
    return {
      target: { kind: 'node', node: i },
      rows,
      x: x0 + prep.ux[i] * w + NODE_TIP_OFFSET * cs,
      y: y0 + prep.uy[i] * h,
      toggle: known ? { ref: prep.refs[i], name: prep.labels[i] } : undefined,
      cursor: known ? { participants: [id] } : undefined,
    }
  }
  // The nearest link, its tolerance measured from the stroke's edge, so a thick link is as easy
  // to hit as it looks.
  let best = -1
  let bestSlack = EDGE_HIT_TOLERANCE
  for (let k = 0; k < prep.source.length; k++) {
    const s = prep.source[k]
    const t = prep.target[k]
    const distance = distanceToSegment(probe.x, probe.y, x0 + prep.ux[s] * w, y0 + prep.uy[s] * h, x0 + prep.ux[t] * w, y0 + prep.uy[t] * h)
    const slack = distance / cs - linkWidth(prep.threshold, prep.value[k]) / 2
    if (slack < bestSlack) {
      bestSlack = slack
      best = k
    }
  }
  if (best < 0) {
    const inside = probe.x >= x0 && probe.x < x0 + w && probe.y >= y0 && probe.y < y0 + h
    return inside ? { target: null, rows: [], x: probe.x, y: probe.y } : null
  }
  const s = prep.source[best]
  const t = prep.target[best]
  const pair = [prep.ids[s], prep.ids[t]].filter(Number.isFinite).sort((a, b) => a - b)
  return {
    target: { kind: 'edge', source: s, target: t, value: prep.value[best] },
    cursor: pair.length > 0 ? { participants: pair } : undefined,
    rows: [
      { key: 'Participants', value: `${clipLabel(prep.labels[s])} ${PAIR_ARROW} ${clipLabel(prep.labels[t])}` },
      { key: 'Similarity', value: toFixedMinus(prep.value[best], 3) },
    ],
    x: x0 + ((prep.ux[s] + prep.ux[t]) / 2) * w,
    y: y0 + ((prep.uy[s] + prep.uy[t]) / 2) * h,
  }
}

/** What the scene must hold for an input, for tests and readers: nodes, links, links in the emphasis colour. */
export function scangraphCounts(input: ScangraphInput): { nodes: number; links: number; emphasised: number } {
  if (dataPlaceholder(input) !== null) return { nodes: 0, links: 0, emphasised: 0 }
  const prep = prepare(input)
  let emphasised = 0
  for (let k = 0; k < prep.emphasis.length; k++) emphasised += prep.emphasis[k]
  return { nodes: prep.n, links: prep.source.length, emphasised }
}

export const scangraphSceneKit = defineSceneKit<ScangraphInput, ScangraphDecision, ScangraphHit, ScangraphState>({
  name: 'scangraph',
  decide: decideScangraph,
  place: placeScangraph,
  emit: emitScangraph,
  overlay: overlayScangraph,
  tint: tintScangraph,
  hit: hitScangraph,
})
