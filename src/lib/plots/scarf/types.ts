import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { HighlightRef } from '$lib/data/highlightRef'
/**
 * Consolidated Scarf Plot Type Definitions
 *
 * This file contains all type definitions for the scarf plot component.
 * Types have been simplified and consolidated from the previous nested structure.
 */

import type { TimelineDomain } from '$lib/plots/shared'
import type { ParticipantScope } from '$lib/data/types'
import type { LeftOut } from '$lib/data/engine/timeRange'

export type ScarfPlotSettings = ParticipantScope & TimelineRangeSettings & {
  stimulusId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  /** Per-plot eye-movement-type SELECTION id; unset/0 = all types. The fixation
      baseline is a full SELECTION-domain member, so a row without id 0 gates the
      fixation layer off. */
  categorySelectionId?: number
  /** Per-plot event SELECTION id; unset/0 = all event channels. A row holding no
      names turns the overlay off. */
  eventSelectionId?: number
  timeline: 'absolute' | 'relative' | 'ordinal'
  highlights?: HighlightRef[]
  ordinalStart?: number
  ordinalEnd?: number
  /** Exclude fixations with no AOI coverage from timeline rendering. */
  hideNoAoi?: boolean
}


// ============================================================================
// Styling Types
// ============================================================================

/**
 * Styling information for a single scarf plot segment type.
 * Data-only: no layout or sizing information (heights are computed in presentation layer).
 *
 * @property name - Display name shown in the legend.
 * @property identifier - The entity's highlight ref.
 * @property color - Fill/stroke color for the segment.
 */
export interface ScarfStyleItem {
  name: string
  identifier: HighlightRef
  color: string
}

/**
 * Collection of styling information for the scarf plot.
 * Contains arrays for AOI styling, category styling, and event styling.
 */
export interface ScarfStyling {
  aoi: ScarfStyleItem[]
  category: ScarfStyleItem[]
  event: ScarfStyleItem[]
  /** The AOIs hidden for part of some participant's video: a strip of when each is shown, after the event channels' ("Shown"). */
  shown: ScarfStyleItem[]
}

// ============================================================================
// Legend Types (Data-Only, No Layout)
// ============================================================================

/**
 * Style type for legend items, determining how the icon is rendered.
 * - 'fixation': Full-height rectangle (AOI fixations)
 * - 'nonFixation': Thin rectangle (saccades, other events)
 * - 'event': Thin strip hanging under the bar (event channels)
 */
export type ScarfLegendStyleType = 'fixation' | 'nonFixation' | 'event'

/**
 * A single legend item with its display properties.
 * This is data-only; layout geometry (including heights) is computed in the Svelte component.
 */
export interface ScarfLegendItem {
  /** The entity's highlight ref, for click handling and highlighting */
  identifier: HighlightRef
  /** Display name shown next to the icon */
  name: string
  /** Color for the icon */
  color: string
  /** Semantic style type - the renderer uses this to determine appropriate heights */
  styleType: ScarfLegendStyleType
}

/**
 * A group of legend items with a descriptive title.
 * Groups provide semantic categorization (e.g., "Fixations", "Non-fixations", "AOI Visibility").
 */
export interface ScarfLegendGroup {
  /** Group title displayed above items */
  title: string
  /** Items belonging to this group */
  items: ScarfLegendItem[]
}

/**
 * Complete legend data structure for the scarf plot.
 * This is a data-only representation; geometry is computed at render time.
 */
export interface ScarfLegendData {
  groups: ScarfLegendGroup[]
}

// ============================================================================
// Participant Types
// ============================================================================

/**
 * Participant information for the scarf plot.
 * Contains the participant's ID, display label, and width in the plot.
 */
export interface ScarfParticipant {
  id: number
  label: string
  width: number // decimal 0-1 (instead of percentage string)
}

// ============================================================================
// Gaze render source (binary, single-pass)
// ============================================================================

/** Minimal structural view of the cell view the gaze render needs
 *  (kept structural so this module doesn't import the data-engine types). */
export interface FusedSegmentReader {
  readonly startMs: Float64Array
  readonly endMs: Float64Array
  readonly category: Uint32Array
  range(
    stimulusId: number,
    participantId: number
  ): { startIndex: number; endIndex: number }
}

/**
 * Everything the render/hover/highlight need to reproduce the gaze rects directly
 * from the binary segment store — WITHOUT materializing per-style rect buckets. The
 * gaze geometry is composited in one pass over the binary segments; per-participant
 * `projPieces`/`projScale` project raw start/end to the normalized [0,1] x-axis
 * (clamp-then-normalize, piece by piece), and each segment's AOI/category resolves to style
 * indices through the precomputed maps/slices below.
 */
export interface ScarfGazeSource {
  reader: FusedSegmentReader
  participantIds: number[]
  stimulusId: number
  /** Ordinal mode uses the segment's local index as its x-position (not time). */
  isOrdinal: boolean
  /**
   * Per row, the pieces of its window the axis shows, as triples `[clipMin,
   * clipMax, x0]`: row p's pieces at `projPieces[3 * projOffsets[p] .. 3 *
   * projOffsets[p + 1])`. A raw t in `[clipMin, clipMax)` draws at the
   * normalized x `x0 + (t − clipMin) × projScale[p]`. One piece per row,
   * except over every occurrence of an event: its spans laid end to end
   * (covered time), a join between each two.
   */
  projOffsets: Uint32Array
  projPieces: Float64Array
  /** Per row: normalized x per raw unit. */
  projScale: Float32Array
  /** raw category id → gaze style index; -1 if not mapped. Built from the KEPT
   *  displayed-name groups only, so -1 also encodes everything narrowed away by
   *  the plot's eye-movement-type SELECTION — the ONLY narrowing gate the
   *  paint/hover/highlight loops consult. */
  categoryStyleIdxMap: Int16Array
  /** Frame-invariant resolved AOI slices (CSR; built once per resolution
   *  signature in the transformer): a fixation's visible style indices live in
   *  `resolvedSliceStyles[resolvedSliceStart[slot] .. resolvedSliceStart[slot+1])`
   *  where `slot = resolvedSlotBase[pIndex] + localSegmentIndex`. A fixation
   *  in no shown AOI holds its entry's style (No AOI, Outside the stimulus);
   *  an empty range draws nothing (a Missing fixation, a hidden entry, a gated
   *  fixation layer). */
  resolvedSlotBase: Int32Array
  resolvedSliceStart: Uint32Array
  resolvedSliceStyles: Int16Array
  /** Transpose of the slices for the ring painter: per (style, participant)
   *  bucket `b = styleIdx * participantIds.length + pIndex`, the contributing
   *  segment slots in time order live in
   *  `resolvedOccSlot[resolvedOccStart[b] .. resolvedOccStart[b+1])`. */
  resolvedOccStart: Uint32Array
  resolvedOccSlot: Uint32Array
}

// ============================================================================
// Main Scarf Data Type
// ============================================================================

/**
 * Object that contains all information needed to draw a scarf plot for a single stimulus.
 * It is generated from raw data and scarf settings by ScarfService.
 * Raw data are too complicated to be used directly in the scarf component.
 *
 * Layout geometry (bar/wrap/chart heights, label/plot-area widths) is computed
 * at render time from the live layout context, not stored here.
 *
 * @property id - Unique identifier for this scarf data instance
 * @property stimulusId - ID of the stimulus to be plotted
 * @property timeline - TimelineDomain object containing information about the timeline ticks and bounds
 * @property stylingAndLegend - ScarfStyling object containing styling info for rendering segments
 * @property legendData - Group-aware legend data for viewport-driven legend rendering
 * @property participants - array of ScarfParticipant objects containing information about participants
 * @property gazeSource - binary source the renderer/hover/highlight composite gaze from
 * @property visualEventBuckets - Precomputed visual buffers for event strip markers
 */
export type ScarfData = {
  id: number
  stimulusId: number
  participants: ScarfParticipant[]
  timeline: TimelineDomain
  /** Styling data for rendering segments */
  stylingAndLegend: ScarfStyling
  /** Every item the legend can list, by group; geometry is computed at render time. */
  legendData: ScarfLegendData
  /** Refs the legend lists: every shown AOI, other items only where a row draws them, or a synced group's union. */
  listed: ReadonlySet<HighlightRef>

  /**
   * Combined-mode (overlay) event-strip buffers per style, one array per style
   * index (OVERLAY_EVENT_STRIDE = 5): [xNormalized, pIndex, widthNormalized,
   * laneIndex, isPoint]. Events are still materialized (they are few); gaze is not.
   */
  visualEventBuckets: Float32Array[]

  /**
   * The gaze render source: the renderer, hover hit-test and highlight markers
   * composite/scan gaze segments straight from the binary segment store via this
   * (no intermediate per-style rect buffers). See {@link ScarfGazeSource}.
   */
  gazeSource: ScarfGazeSource

  /** Whether the event overlay (strips below the gaze baseline) is drawn. */
  isOverlay: boolean

  /**
   * Overlay only: observed max simultaneous events across all participants. The
   * event band height = this × lane height, uniform across rows so the AOI seam
   * sits at a constant y. 0 when there is no event band.
   */
  eventZoneConcurrency?: number
  /** Participants without a time window (an event range their trial lacks): no row, said on the x axis. */
  leftOut?: LeftOut
}

export interface ScarfRectStyle {
  normal: { fill: string }
  dimmed: { fill: string; opacity: number }
}

export interface ScarfEventStyle {
  normal: { fill: string; stroke: string; strokeWidth: number }
  dimmed: { fill: string; stroke: string; strokeWidth: number; opacity: number }
}

