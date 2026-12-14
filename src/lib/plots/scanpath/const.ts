import { UI_COLORS } from '$lib/color'

/** Layout constants: visual primitives only; the scene kit measures the rest. */
export const SCANPATH_LAYOUT = {
  /** Marker radius range (CSS px); area is linear in duration. */
  minRadius: 4,
  maxRadius: 15,
  /** Above this many fixations the radius range shrinks progressively
      (√ falloff, floored at half) so dense recordings stay readable. */
  densityThreshold: 150,

  /** Padding around the data bounding box, fraction of bbox side length. */
  bboxPadding: 0.05,

  numberFontSize: 10,
  numberOffset: 4,

  polylineWidth: 1.75,
  circleStrokeWidth: 1.5,

  /** Mark opacity: strong enough to read over a full-color image or video frame. */
  fixationFillAlpha: 0.85,
  polylineAlpha: 0.8,
} as const

/**
 * Visual palette. A warm-orange fill is the cross-tool
 * convention (Tobii Pro Lab, BeGaze) for scanpath fixation markers.
 */
export const SCANPATH_COLORS = {
  fixationFill: '#e07a3a',
  polyline: UI_COLORS.CONNECTOR,
  numberLabel: UI_COLORS.TEXT_PRIMARY,
  /** White separation halo behind marks and labels, for legibility over
      reference imagery. */
  halo: 'rgba(255, 255, 255, 0.85)',
} as const
