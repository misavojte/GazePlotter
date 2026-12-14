/**
 * Unified constants for the Scarf Plot, and its axis label.
 */
import { leftOutQualifier, rangeQualifier, withQualifiers, type Sample } from '$lib/plots/shared/labels'
import { axisRangeQualifierOf, rangeQualifierOf, timeAxisQuantity, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { ScarfPlotSettings } from './types'

export const SCARF_LAYOUT = {
  // --- Basic Dimensions ---
  HEIGHT_BAR_DEFAULT: 15,
  HEIGHT_NON_FIXATION_DEFAULT: 4,
  SPACE_ABOVE_RECT_DEFAULT: 5,

  // --- Dynamic Scaling & Compact Mode ---
  MAX_BAR_SCALE: 2.0,
  MIN_BAR_HEIGHT: 1,
  // The least height of the rows together, content px. The legend gives way and the names go to
  // indices first, so a small tile still draws its rows.
  MIN_PLOT_HEIGHT_COMPACT: 48,
  COMPACT_MODE_THRESHOLD: 7,

  // --- Combined-mode (overlay) symmetric layout ---
  // Each row is built around a central SEAM = the shared bottom edge (baseline)
  // of the gaze segments. Fixations AND non-fixations are bottom-aligned to the
  // seam; the event band (packed strips) hangs below it, separated by a
  // whitespace gap. That gap is the hue-independent separator —
  // events stay distinct from same-coloured fixations regardless of the colours
  // the user sets, with no outline/line needed. Gray is reserved for the
  // dividers BETWEEN participants. Band height is H × (observed max concurrency),
  // uniform across rows so the column scan stays even. Rows are always separated
  // by ≥ MIN_ROW_GAP of whitespace; if that cannot be met at the legibility
  // floor, the plot does not render.
  EVENT_LANE_H: 6, // lane (strip slot) height at scale 1
  // Legibility floor for a single lane (export/projector survival). EVERY
  // concurrent event always gets its own lane at ≥ this height — events are
  // never stacked into one strip, because overlapping them hides that something
  // is happening. High concurrency therefore demands a taller band (and more
  // plot height), never an occluding overlay.
  MIN_EVENT_LANE_H: 3,
  EVENT_LANE_GAP: 1, // gap inside a lane slot → texture separation between stacked strips
  MIN_ROW_GAP: 3, // minimum whitespace between participant rows (hard floor)
  MIN_INTERVAL_PX: 1, // a thin interval must never sub-pixel-vanish
  MIN_POINT_PX: 3, // point events are min-width clamped + drawn distinct from intervals

  // --- Highlight locator rings ---
  // When an identifier is highlighted, non-highlighted segments desaturate and
  // the highlighted ones keep full colour. But a highlighted segment whose true
  // duration is too brief to paint a full pixel of colour gets diluted by the
  // neighbours sharing its pixel and washes out — invisible among them. Rather
  // than inflate its width (which would falsify the duration) or alter the blend,
  // we RING its location: a scale-independent annotation that points at "it's
  // here" without distorting the timeline. Adjacent faint occurrences collapse
  // into one ring at their centroid so a burst of micro-fixations reads as one.
  HIGHLIGHT_WINDOW_PX: 30, // width (logical px) of the legibility window; coverage is summed over same-colour segments whose centres fall within it. Measured in DATA space so a pan can't flicker the verdict.
  HIGHLIGHT_SELF_LEGIBLE_LIMIT: 8, // width (logical px) where a segment is considered easily visible/legible on its own without needing a ring.
  HIGHLIGHT_SINGLE_VISIBLE_LIMIT: 4, // width (logical px) of a single segment above which it is considered clearly visible, suppressing rings for itself and any neighboring segments in its window.
  HIGHLIGHT_MARKER_RADIUS: 8, // desired ring radius (shrunk to fit short rows)
  HIGHLIGHT_MARKER_MIN_RADIUS: 2, // below this the row is too short to host a ring — skip it
  HIGHLIGHT_MARKER_RING_WIDTH: 1, // colored ring stroke; a white halo is drawn beneath for contrast
} as const

// --- Buffer Strides ---
/** Event overlay strip buffer: [xNorm, pIndex, wNorm, laneIndex, isPoint]. */
export const OVERLAY_EVENT_STRIDE = 5

/**
 * Computes the x-axis label: bare quantity + IUPAC unit (`"Elapsed time / ms"`,
 * `"Elapsed time / %"`, or the categorical `"Order index"`). When the view is
 * clipped to a sub-extent (not the full stimulus) the range trails as a mid-dot
 * qualifier in math-interval notation, so a researcher (and a static export)
 * can see the analysis is not on the full recording: relative `%` ticks and
 * order-index ticks otherwise hide the absolute / index bounds. An absolute
 * axis locked on a start event is the time from it (`"Time from Task start /
 * ms"`), and the rows when an event range left participants out (`N = 28
 * of 30`) are said last.
 */
export function getScarfXAxisLabel(
  settings: TimelineRangeSettings & Pick<ScarfPlotSettings, 'timeline' | 'ordinalStart' | 'ordinalEnd'>,
  sample: Sample
): string {
  const leftOut = leftOutQualifier([sample])
  if (settings.timeline === 'ordinal') {
    return withQualifiers('Order index', rangeQualifier('i', settings.ordinalStart ?? 0, settings.ordinalEnd ?? 0), leftOut)
  }
  const absolute = settings.timeline === 'absolute'
  const quantity = absolute ? timeAxisQuantity(settings) : 'Elapsed time / %'
  return withQualifiers(quantity, absolute ? axisRangeQualifierOf(settings) : rangeQualifierOf(settings), leftOut)
}
