// Submodule paths, not the `$lib/plots/shared` barrel: the scarf kit reaches
// this module and must reach no runes module (tests/plotKitBoundary.test.ts).
import { participantIndexAxisWidth, rowLabelColumn } from '$lib/plots/shared/axisUtils'
import { PLOT_BORDER_PX, PLOT_EDGE_PAD_TOP } from '$lib/plots/shared/const'
import type { FrameGutters } from '$lib/plots/shared/frame'
import { rangeQualifier, withQualifiers } from '$lib/plots/shared/labels'
import { rangeQualifierOf, timeAxisQuantity, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { leftOutQualifier, type LeftOut } from '$lib/data/engine/timeWindow'
import { computeGroupedLegendGeometry, LEGEND_CONFIG } from '$lib/plots/shared/legendRendering'
import { SCARF_LAYOUT } from '../const'
import type { ScarfPlotSettings, ScarfStyling } from '../types'

/**
 * The scarf's frame declaration: the label column and border pixel as padding,
 * the legend as a reserved bottom block, so `frame.x`/`frame.width` are the plot
 * columns.
 *
 * ONE owner, called twice. The kit passes the real `leftLabelWidth` for the
 * frame it draws in, and `LEFT_LABEL_MAX_WIDTH` to probe the row band: pinning
 * the left inset at its cap keeps the probe independent of compact mode (which
 * is what the band decides) and wraps the axis title at its narrowest, so the
 * probe never reserves less than the real frame does.
 */
export function scarfFrameGutters(opts: {
  leftLabelWidth: number
  legendSpace: number
  /** Row-stack height: rows stop growing at MAX_BAR_SCALE, so on a tall canvas
   *  the frame is capped here and centred instead of stretching past the rows. */
  maxHeight?: number
}): FrameGutters {
  return {
    pad: {
      top: PLOT_EDGE_PAD_TOP,
      left: opts.leftLabelWidth,
      right: PLOT_BORDER_PX,
    },
    legendHeight: opts.legendSpace,
    maxHeight: opts.maxHeight,
  }
}

/**
 * Calculates if compact mode should be active based on available vertical space.
 */
export function calculateIsCompactMode(
  participantCount: number,
  availableHeight: number
): boolean {
  if (participantCount === 0) return false
  const rawScale =
    availableHeight /
    (participantCount *
      (SCARF_LAYOUT.HEIGHT_BAR_DEFAULT +
        SCARF_LAYOUT.SPACE_ABOVE_RECT_DEFAULT * 2))
  const prelimScale = Math.max(
    SCARF_LAYOUT.MIN_BAR_HEIGHT / SCARF_LAYOUT.HEIGHT_BAR_DEFAULT,
    Math.min(SCARF_LAYOUT.MAX_BAR_SCALE, rawScale)
  )
  return (
    SCARF_LAYOUT.HEIGHT_BAR_DEFAULT * prelimScale <
    SCARF_LAYOUT.COMPACT_MODE_THRESHOLD
  )
}

/**
 * The left label column: names truncated to fit LEFT_LABEL_MAX_WIDTH, or in
 * compact mode no names and the index axis's width.
 */
export function scarfLabelColumn(
  isCompact: boolean,
  participantLabels: readonly string[]
): { labels: string[] | null; width: number } {
  if (isCompact) return { labels: null, width: participantIndexAxisWidth(participantLabels.length) }
  if (participantLabels.length === 0) return { labels: [], width: SCARF_LAYOUT.LEFT_LABEL_MAX_WIDTH }
  return rowLabelColumn(participantLabels, SCARF_LAYOUT.LEFT_LABEL_MAX_WIDTH)
}

/**
 * Computes the vertical layout and scaling factors.
 */
export function calculatePlotLayout(
  participantCount: number,
  availableHeight: number,
  isCompact: boolean
) {
  const defaultBH = SCARF_LAYOUT.HEIGHT_BAR_DEFAULT
  const defaultSAR = SCARF_LAYOUT.SPACE_ABOVE_RECT_DEFAULT
  const defaultNFH = SCARF_LAYOUT.HEIGHT_NON_FIXATION_DEFAULT
  const defaultWrap = defaultBH + defaultSAR * 2

  const targetHeightOfBarWrap =
    participantCount > 0 ? availableHeight / participantCount : defaultWrap

  let scale: number
  if (isCompact) {
    scale = Math.max(
      SCARF_LAYOUT.MIN_BAR_HEIGHT / defaultBH,
      Math.min(SCARF_LAYOUT.MAX_BAR_SCALE, targetHeightOfBarWrap / defaultBH)
    )
  } else {
    scale = Math.max(
      SCARF_LAYOUT.MIN_BAR_HEIGHT / defaultBH,
      Math.min(SCARF_LAYOUT.MAX_BAR_SCALE, targetHeightOfBarWrap / defaultWrap)
    )
  }

  const scaledBH = defaultBH * scale
  const scaledSAR = isCompact ? 0 : defaultSAR * scale
  const scaledNFH = defaultNFH * scale
  const scaledWrap = isCompact ? scaledBH : scaledBH + scaledSAR * 2

  return {
    heightOfBar: scaledBH,
    spaceAboveRect: scaledSAR,
    nonFixationHeight: scaledNFH,
    heightOfBarWrap: scaledWrap,
    scaleFactor: scale,
    isCompact,
  }
}

/**
 * Resolves the event band: ONE separate, non-overlapping strip per concurrent
 * lane, always.
 *
 * Overlapping events are never acceptable — painting one event on top of another
 * hides that something is happening, silently destroying data. So the band shows
 * every lane (band = lanes × laneHeight) and is NOT capped at the gaze bar; if
 * concurrency is high the band may grow taller than the bar, which is correct —
 * an oversized-but-honest band beats a compact-but-lying one. Lanes shrink with
 * the plot scale only down to `laneHeight`'s legibility floor (see
 * `naturalLaneHForScale`); when even that no longer fits the available height the
 * plot asks for more room (`calculateOverlayMinRowPitch`) rather than merging.
 */
function resolveEventBand(
  lanes: number,
  laneHeight: number
): { bandHeight: number; laneHeight: number } {
  if (lanes <= 0) return { bandHeight: 0, laneHeight: 0 }
  return { bandHeight: lanes * laneHeight, laneHeight }
}

/**
 * Computes the vertical layout for COMBINED (overlay) mode.
 *
 * The row is symmetric about a central SEAM = the shared baseline (bottom edge)
 * of the gaze segments. Fixations and non-fixations are both bottom-aligned to
 * the seam; the gaze sequence rises UP from it and the event band HANGS DOWN
 * from it. Every concurrent lane gets its own non-overlapping strip (see
 * `resolveEventBand`) — the band is never capped into overlap; `concurrency` is
 * the OBSERVED max simultaneous events, so the band — and the row pitch — is
 * uniform across rows. A single scale drives bar and band; the bar is floored at
 * MIN_BAR_HEIGHT and the row gap at MIN_ROW_GAP.
 */
export function calculateOverlayLayout(
  participantCount: number,
  concurrency: number,
  availableHeight: number
) {
  const baseBar = SCARF_LAYOUT.HEIGHT_BAR_DEFAULT
  const baseSAR = SCARF_LAYOUT.SPACE_ABOVE_RECT_DEFAULT
  const baseNFH = SCARF_LAYOUT.HEIGHT_NON_FIXATION_DEFAULT
  const baseLane = SCARF_LAYOUT.EVENT_LANE_H
  const baseSeamGap = SCARF_LAYOUT.EVENT_ZONE_GAP
  const baseRowGap = SCARF_LAYOUT.MIN_ROW_GAP
  const lanes = Math.max(0, Math.floor(concurrency))

  const naturalLaneHForScale = (s: number) =>
    lanes > 0 ? Math.max(SCARF_LAYOUT.MIN_EVENT_LANE_H, baseLane * s) : 0

  // Natural (scale 1) pitch: top pad + bar + seam gap + band + bottom gap.
  const seamGap1 = lanes > 0 ? baseSeamGap : 0
  const naturalPitch =
    baseSAR +
    baseBar +
    seamGap1 +
    resolveEventBand(lanes, naturalLaneHForScale(1)).bandHeight +
    baseRowGap

  const targetPitch =
    participantCount > 0 ? availableHeight / participantCount : naturalPitch

  // Helper function to compute the height of the bar wrap for a given scale.
  const getWrapHeightForScale = (s: number) => {
    const isComp = baseBar * s < SCARF_LAYOUT.COMPACT_MODE_THRESHOLD
    const hBar = baseBar * s
    const sSAR = isComp ? 0 : baseSAR * s
    const { bandHeight } = resolveEventBand(lanes, naturalLaneHForScale(s))
    const sGap = lanes > 0 ? Math.max(2, baseSeamGap * s) : 0
    const rGap = Math.max(baseRowGap, baseRowGap * s)
    return sSAR + hBar + sGap + bandHeight + rGap
  }

  // Overlay: a gaze row is never thinner than a single event lane — the gaze bar
  // must read as at least as tall as one event strip. Floor the scale there;
  // below it the plot asks for more height instead of squishing the gaze into a
  // hairline (see calculateOverlayMinRowPitch + the kit's fit guard).
  const barFloor = lanes > 0 ? SCARF_LAYOUT.MIN_EVENT_LANE_H : SCARF_LAYOUT.MIN_BAR_HEIGHT
  const minScale = barFloor / baseBar
  const maxScale = SCARF_LAYOUT.MAX_BAR_SCALE

  let scale = minScale
  if (getWrapHeightForScale(minScale) <= targetPitch) {
    let low: number = minScale
    let high: number = maxScale
    // Binary search to find the largest scale where wrap height <= targetPitch.
    // 15 iterations provide highly precise scaling (1 in 32,768 precision).
    for (let iter = 0; iter < 15; iter++) {
      const mid = (low + high) / 2
      if (getWrapHeightForScale(mid) <= targetPitch) {
        scale = mid
        low = mid
      } else {
        high = mid
      }
    }
  }

  const isCompact = baseBar * scale < SCARF_LAYOUT.COMPACT_MODE_THRESHOLD

  const heightOfBar = baseBar * scale
  const spaceAboveRect = isCompact ? 0 : baseSAR * scale
  const nonFixationHeight = baseNFH * scale
  const band = resolveEventBand(lanes, naturalLaneHForScale(scale))
  const eventLaneHeight = band.laneHeight
  const eventZoneHeight = band.bandHeight
  // A real whitespace gap separates the gaze baseline (seam) from the event band
  // — a hue-independent separator so same-coloured events never merge into the
  // gaze. Kept ≥ 2px even when scaled down.
  const seamGap = lanes > 0 ? Math.max(2, baseSeamGap * scale) : 0
  const rowGap = Math.max(baseRowGap, baseRowGap * scale)

  // Seam = gaze baseline (bottom of the bottom-aligned gaze segments). The event
  // band hangs below it across the gap; gaze segments are never overdrawn.
  const eventBandTop = spaceAboveRect + heightOfBar + seamGap
  const heightOfBarWrap = eventBandTop + eventZoneHeight + rowGap

  return {
    heightOfBar,
    spaceAboveRect,
    nonFixationHeight,
    heightOfBarWrap,
    scaleFactor: scale,
    isCompact,
    eventLaneHeight,
    eventZoneHeight,
    eventBandTop,
  }
}

/**
 * The minimum row pitch for overlay mode at the legibility floor — used to
 * decide whether the plot can render or must ask for more height. Because every
 * lane keeps its own non-overlapping strip (no merging, ever), concurrency DOES
 * inflate this: the band needs `lanes × MIN_EVENT_LANE_H` at the floor, so a
 * high-concurrency stimulus genuinely demands more height rather than stacking
 * events on top of each other.
 */
export function calculateOverlayMinRowPitch(concurrency: number): number {
  const lanes = Math.max(0, Math.floor(concurrency))
  const seamGap = lanes > 0 ? 2 : 0
  const band = lanes * SCARF_LAYOUT.MIN_EVENT_LANE_H
  // The gaze bar's floor matches calculateOverlayLayout: one event lane in overlay
  // (so a gaze row is never thinner than one event strip), else the bare minimum.
  const barFloor = lanes > 0 ? SCARF_LAYOUT.MIN_EVENT_LANE_H : SCARF_LAYOUT.MIN_BAR_HEIGHT
  return barFloor + seamGap + band + SCARF_LAYOUT.MIN_ROW_GAP
}

/**
 * Computes the x-axis label: bare quantity + IUPAC unit (`"Elapsed time / ms"`,
 * `"Elapsed time / %"`, or the categorical `"Order index"`). When the view is
 * clipped to a sub-extent (not the full stimulus) the range trails as a mid-dot
 * qualifier in math-interval notation, so a researcher (and a static export)
 * can see the analysis is not on the full recording — relative `%` ticks and
 * order-index ticks otherwise hide the absolute / index bounds. An absolute
 * axis locked on a start event is the time from it (`"Time from Task start /
 * ms"`), and participants an event range left out are said last.
 */
export function getXAxisLabel(
  settings: TimelineRangeSettings & Pick<ScarfPlotSettings, 'timeline' | 'ordinalStart' | 'ordinalEnd'>,
  leftOut?: LeftOut
): string {
  if (settings.timeline === 'ordinal') {
    return withQualifiers('Order index', rangeQualifier('i', settings.ordinalStart ?? 0, settings.ordinalEnd ?? 0))
  }
  const quantity = settings.timeline === 'absolute' ? timeAxisQuantity(settings) : 'Elapsed time / %'
  return withQualifiers(quantity, rangeQualifierOf(settings), leftOutQualifier(leftOut))
}
/**
 * Creates a unified identifier mapping system for Scarf Plots, indexed in
 * style order (AOIs, categories, events); empty without styling.
 */
export function getScarfIdentifierSystem(styling?: ScarfStyling) {
  const idToIndex = new Map<string, number>()
  const indexToId = new Map<number, string>()
  const items = styling ? [...styling.aoi, ...styling.category, ...styling.event] : []
  let idx = 0
  for (const { identifier } of items) {
    indexToId.set(idx, identifier)
    idToIndex.set(identifier, idx++)
  }
  return { idToIndex, indexToId, totalIdentifiers: idx }
}

/**
 * The legend's height from its data and the width it lays out in.
 */
export function calculateLegendStructuralHeight(
  groups: {
    title: string
    items: { identifier: string; name: string; color: string }[]
  }[],
  chartWidth: number
): number {
  if (groups.length === 0) return 0

  const dummyGroups = groups.map(g => ({
    title: g.title,
    items: g.items.map(i => ({
      identifier: i.identifier,
      name: i.name,
      color: i.color,
      type: 'fixation' as const,
    })),
  }))

  const tempLayout = computeGroupedLegendGeometry(
    dummyGroups,
    LEGEND_CONFIG,
    0,
    0,
    chartWidth
  )
  return tempLayout.totalHeight
}

