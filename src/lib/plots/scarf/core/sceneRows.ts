// The vertical layout inside one scarf row. Every position is linear in the row's pitch P (content
// px) within a form: u * P + o content px from the row's top, so the scene states it once as a unit
// and an offset and every size follows by arithmetic. For row p of n inside a box of height H:
//
//   y = H * (p + u) / n + o * content scale
//
// A row holds the gaze bar, under a seam gap the event lanes (one per concurrent event, never
// stacked), and a row gap at its bottom. At its roomiest it keeps the proportions of the app's
// scarf at scale 1 (SCARF_LAYOUT): pad 5, bar 15, lane 6, a 1 px gap at the top of each lane.
//
// One shrink order as the pitch falls, each step a form:
//   1. the gap inside the lanes goes, whole, once a strip would be under its floor with it;
//   2. below the pitch where the bar is COMPACT_MODE_THRESHOLD (or the lanes MIN_EVENT_LANE_H, if
//      that comes first), the pads give way, linearly to none, the bar and lanes holding;
//   3. then the bar gives way, the lanes at their floor (the app's compact rows).
// The forms meet where one ends and the next begins, so a change of form moves no mark, for any
// number of lanes. Rows without an event band lose their dividers once their bars touch.
import { NAME_PITCH } from '$lib/render/chrome/tokens'
import { SCARF_LAYOUT } from '../const'

const BAR = SCARF_LAYOUT.HEIGHT_BAR_DEFAULT
const PAD = SCARF_LAYOUT.SPACE_ABOVE_RECT_DEFAULT
const LANE = SCARF_LAYOUT.EVENT_LANE_H
const FLOOR = SCARF_LAYOUT.MIN_EVENT_LANE_H
const GAP = SCARF_LAYOUT.EVENT_LANE_GAP
/** The seam gap's floor (calculateOverlayLayout keeps it at 2 px or more). */
const SEAM = 2
const ROW_GAP = SCARF_LAYOUT.MIN_ROW_GAP
const THRESHOLD = SCARF_LAYOUT.COMPACT_MODE_THRESHOLD

/** A position in a row: u * pitch + o content px from the row's top. */
export interface RowPos {
  readonly u: number
  readonly o: number
}

/** The row forms, from the roomiest: the steps of the shrink order. */
export const ROW_FORM = { SPACIOUS: 0, UNGAPPED: 1, UNPADDED: 2, COMPACT: 3 } as const

/** One form of the row layout. */
export interface RowGeometry {
  readonly barTop: RowPos
  readonly barBottom: RowPos
  /** Where lane 0 starts; lane k starts k * lane further down. */
  readonly laneTop: RowPos
  /** One lane's height. */
  readonly lane: RowPos
  /** The gap at the top of each lane, between stacked strips, content px: whole or none. */
  readonly laneGap: number
  /** The line between this row and the next, in the middle of the row gap; null where bars touch. */
  readonly divider: RowPos | null
  readonly lanes: number
}

/** Content px from the row's top of a position at a pitch. */
export function rowPx(pos: RowPos, pitch: number): number {
  return pos.u * pitch + pos.o
}

/** The bar's height at a pitch, content px. */
export function barPx(g: RowGeometry, pitch: number): number {
  return rowPx(g.barBottom, pitch) - rowPx(g.barTop, pitch)
}

const at = (u: number, o: number): RowPos => ({ u, o })

/** The row's measures: fixed px (seam and row gap), the proportions' sum, and where the order turns. */
interface Measures {
  readonly overlay: boolean
  readonly lanes: number
  readonly seam: number
  readonly fixed: number
  /** Sum of the proportions: PAD + BAR + LANE per lane, or both pads and the bar for plain rows. */
  readonly whole: number
  /** The proportions' scale where the pads start to give way: the bar at THRESHOLD, the lanes at FLOOR. */
  readonly hold: number
}

function measures(overlay: boolean, lanes: number): Measures {
  const n = overlay ? lanes : 0
  const seam = n > 0 ? SEAM : 0
  const hold = Math.max(THRESHOLD / BAR, n > 0 ? FLOOR / LANE : 0)
  return { overlay, lanes: n, seam, fixed: overlay ? ROW_GAP + seam : 0, whole: overlay ? PAD + BAR + LANE * n : BAR + 2 * PAD, hold }
}

/** The pitches where the gap goes (the proportional lane at FLOOR + GAP), the pads start to give way, and the bar does. */
function turns(m: Measures): [number, number, number] {
  const padded = m.fixed + m.whole * m.hold
  const unpadded = m.fixed + (BAR + LANE * m.lanes) * m.hold
  const gapped = m.lanes > 0 ? Math.max(m.fixed + (m.whole * (FLOOR + GAP)) / LANE, padded) : padded
  return [gapped, padded, unpadded]
}

/** The layout of a row in a form: plain rows (no event band) or rows with an event band of `lanes` lanes. */
export function rowGeometry(overlay: boolean, lanes: number, form: number): RowGeometry {
  const m = measures(overlay, lanes)
  if (!overlay) {
    if (form <= ROW_FORM.UNGAPPED) {
      const pad = PAD / m.whole
      return { barTop: at(pad, 0), barBottom: at(1 - pad, 0), laneTop: at(1, 0), lane: at(0, 0), laneGap: 0, divider: at(1, 0), lanes: 0 }
    }
    if (form === ROW_FORM.UNPADDED) {
      const bar = BAR * m.hold
      return { barTop: at(0.5, -bar / 2), barBottom: at(0.5, bar / 2), laneTop: at(1, 0), lane: at(0, 0), laneGap: 0, divider: at(1, 0), lanes: 0 }
    }
    return { barTop: at(0, 0), barBottom: at(1, 0), laneTop: at(1, 0), lane: at(0, 0), laneGap: 0, divider: null, lanes: 0 }
  }
  const gap = at(1, -ROW_GAP / 2)
  if (form <= ROW_FORM.UNGAPPED) {
    // The flexible part P - fixed in proportions PAD, BAR, LANE per lane.
    const share = (s: number, o = 0): RowPos => at(s / m.whole, o - (m.fixed * s) / m.whole)
    return { barTop: share(PAD), barBottom: share(PAD + BAR), laneTop: share(PAD + BAR, m.seam), lane: share(LANE), laneGap: form === ROW_FORM.SPACIOUS && m.lanes > 0 ? GAP : 0, divider: gap, lanes: m.lanes }
  }
  // The bar and the lanes held, from the row's bottom up; the pad takes what is left, then the bar does.
  const lane = LANE * m.hold
  const band = m.fixed + m.lanes * lane
  const barTop = form === ROW_FORM.UNPADDED ? at(1, -band - BAR * m.hold) : at(0, 0)
  return { barTop, barBottom: at(1, -band), laneTop: at(1, m.seam - band), lane: at(0, lane), laneGap: 0, divider: gap, lanes: m.lanes }
}

/** The form at a pitch: the step of the shrink order it is in. */
export function rowFormAt(overlay: boolean, lanes: number, pitch: number): number {
  const [gapped, padded, unpadded] = turns(measures(overlay, lanes))
  if (pitch >= gapped) return ROW_FORM.SPACIOUS
  if (pitch >= padded) return ROW_FORM.UNGAPPED
  return pitch > unpadded ? ROW_FORM.UNPADDED : ROW_FORM.COMPACT
}

/**
 * The pitch the legend gives way to (namedRowBandHeight): rows where they start to give way, and
 * never under a name's line, so the rows keep their names before the legend keeps its items.
 */
export function namedPitch(overlay: boolean, lanes: number): number {
  return Math.max(turns(measures(overlay, lanes))[1], NAME_PITCH)
}

/** The pitch where the spacious bar reaches MAX_BAR_SCALE: rows grow no further. */
export function maxPitch(overlay: boolean, lanes: number): number {
  const m = measures(overlay, lanes)
  return m.fixed + m.whole * SCARF_LAYOUT.MAX_BAR_SCALE
}

/**
 * The least pitch the plot reads at (the fit guard, calculateOverlayMinRowPitch): the compact row
 * with its bar at its floor, one event lane's floor when there are lanes (a gaze row is never
 * thinner than one event strip), else MIN_BAR_HEIGHT. The lanes hold their floor already.
 */
export function minPitch(overlay: boolean, lanes: number): number {
  if (!overlay) return SCARF_LAYOUT.MIN_BAR_HEIGHT
  const m = measures(true, lanes)
  return m.fixed + m.lanes * LANE * m.hold + (m.lanes > 0 ? FLOOR : SCARF_LAYOUT.MIN_BAR_HEIGHT)
}
