// The vertical layout inside one scarf row, as an affine function of the row's pitch, so the scene
// states it once in unit positions and content-pixel offsets and every size follows by arithmetic.
//
// A row of pitch P (content px) holds a flexible part P - F, shared by the gaze bar, its top pad
// and the event lanes in fixed proportions, and F fixed pixels: the seam gap between the bar and
// the event band and the gap between rows. A position is a pair (a, b): a share a of the flexible
// part plus b content px from the row's top. For row p of n inside a box of height H:
//
//   y = H * (p + a) / n + (b - a * F) * content scale
//
// so a mark takes unit (p + a) / n and offset b - a * F. The proportions are those of the app's
// scarf at scale 1 (SCARF_LAYOUT): bar 15, pad 5, lane 6, seam gap 2 or more, row gap 3 or more.
//
// Two variants: spacious (a pad above and below the bar) and compact (no pad; every event lane at
// its floor MIN_EVENT_LANE_H and the bar taking the rest, as calculateOverlayLayout, whose lanes
// max(3, 6 * scale) stay at 3 px for every compact scale). Both are emitted and cross-faded, so a
// switch never moves a mark.
import { NAME_PITCH } from '$lib/render/chrome/tokens'
import { SCARF_LAYOUT } from '../const'

const BAR = SCARF_LAYOUT.HEIGHT_BAR_DEFAULT
const PAD = SCARF_LAYOUT.SPACE_ABOVE_RECT_DEFAULT
const LANE = SCARF_LAYOUT.EVENT_LANE_H
/** The seam gap's floor (calculateOverlayLayout keeps it at 2 px or more). */
const SEAM = 2
const ROW_GAP = SCARF_LAYOUT.MIN_ROW_GAP

/** One variant of the row layout. Shares a, offsets b in content px. */
export interface RowGeometry {
  /** Fixed content px of the row (seam gap and row gap). */
  readonly fixed: number
  readonly barTop: number
  readonly barBottom: number
  /**
   * Share where lane 0 starts and the lanes' fixed offset (the seam gap); one lane is laneShare of
   * the flexible part plus laneFixed content px, so lane k starts at
   * (laneTop + k * laneShare, laneOffset + k * laneFixed).
   */
  readonly laneTop: number
  readonly laneShare: number
  readonly laneOffset: number
  readonly laneFixed: number
  readonly lanes: number
}

/** The layout of a row: plain rows (no event band) or rows with an event band of `lanes` lanes. */
export function rowGeometry(overlay: boolean, lanes: number, compact: boolean): RowGeometry {
  if (!overlay) {
    const pad = compact ? 0 : PAD / (BAR + 2 * PAD)
    return { fixed: 0, barTop: pad, barBottom: 1 - pad, laneTop: 1, laneShare: 0, laneOffset: 0, laneFixed: 0, lanes: 0 }
  }
  const seam = lanes > 0 ? SEAM : 0
  if (compact) {
    const floor = SCARF_LAYOUT.MIN_EVENT_LANE_H
    return { fixed: ROW_GAP + seam + lanes * floor, barTop: 0, barBottom: 1, laneTop: 1, laneShare: 0, laneOffset: seam, laneFixed: floor, lanes }
  }
  const whole = PAD + BAR + LANE * lanes
  return {
    fixed: ROW_GAP + seam,
    barTop: PAD / whole,
    barBottom: (PAD + BAR) / whole,
    laneTop: (PAD + BAR) / whole,
    laneShare: LANE / whole,
    laneOffset: seam,
    laneFixed: 0,
    lanes,
  }
}

/** Content px from the row's top of a position (a, b) at a pitch in content px. */
export function rowPx(g: RowGeometry, a: number, b: number, pitch: number): number {
  return a * (pitch - g.fixed) + b
}

/** The bar's height at a pitch, content px. */
export function barPx(g: RowGeometry, pitch: number): number {
  return (g.barBottom - g.barTop) * (pitch - g.fixed)
}

/** The app's compact mode: the spacious bar would be thinner than COMPACT_MODE_THRESHOLD. */
export function isCompactAt(overlay: boolean, lanes: number, pitch: number): boolean {
  return barPx(rowGeometry(overlay, lanes, false), pitch) < SCARF_LAYOUT.COMPACT_MODE_THRESHOLD
}

/**
 * The pitch the legend gives way to (namedRowBandHeight): spacious rows at the compact threshold,
 * and never under a name's line, so the rows keep their names before the legend keeps its items.
 */
export function namedPitch(overlay: boolean, lanes: number): number {
  const g = rowGeometry(overlay, lanes, false)
  return Math.max(g.fixed + SCARF_LAYOUT.COMPACT_MODE_THRESHOLD / (g.barBottom - g.barTop), NAME_PITCH)
}

/** The pitch where the spacious bar reaches MAX_BAR_SCALE: rows grow no further. */
export function maxPitch(overlay: boolean, lanes: number): number {
  const g = rowGeometry(overlay, lanes, false)
  return g.fixed + (BAR * SCARF_LAYOUT.MAX_BAR_SCALE) / (g.barBottom - g.barTop)
}

/**
 * The least pitch the plot reads at (the fit guard, calculateOverlayMinRowPitch): the compact row
 * with its bar at its floor, one event lane's floor when there are lanes (a gaze row is never
 * thinner than one event strip), else MIN_BAR_HEIGHT. The lanes hold their floor already.
 */
export function minPitch(overlay: boolean, lanes: number): number {
  if (!overlay) return SCARF_LAYOUT.MIN_BAR_HEIGHT
  const barFloor = lanes > 0 ? SCARF_LAYOUT.MIN_EVENT_LANE_H : SCARF_LAYOUT.MIN_BAR_HEIGHT
  return rowGeometry(true, lanes, true).fixed + barFloor
}
