import type { GridItemSnapshot } from './types'
import type { GridConfig } from './types'
import { maskOf, meets } from '$lib/data/capabilities'

/**
 * Initial layout of visualizations used when no custom state is provided.
 */
export const DEFAULT_GRID_STATE_DATA: GridItemSnapshot[] = [
  { type: 'scarf', x: 0, y: 0 },
  { type: 'transitionMatrix', x: 20, y: 0, w: 12, h: 13 },
  { type: 'aoiComparison', x: 0, y: 13, w: 12, h: 13 },
  { type: 'aoiStreamPlot', x: 12, y: 13, w: 12, h: 13 },
]

/**
 * Initial layout for event-only datasets (no eye movements): every plot in
 * the default layout above is gaze analysis, so an event-only load starts
 * from the one plot its data can feed.
 */
export const EVENT_ONLY_GRID_STATE_DATA: GridItemSnapshot[] = [
  { type: 'eventComparison', x: 0, y: 0, w: 20, h: 13 },
]

// Spatial data opens with the scanpath on top, the full-width scarf below.
const SPATIAL_GRID_STATE_DATA: GridItemSnapshot[] = [
  { type: 'scanpath', x: 0, y: 0, w: 20, h: 13 },
  { type: 'transitionMatrix', x: 20, y: 0, w: 12, h: 13 },
  { type: 'scarf', x: 0, y: 13, w: 32 },
  { type: 'aoiComparison', x: 0, y: 26, w: 12, h: 13 },
  { type: 'aoiStreamPlot', x: 12, y: 26, w: 12, h: 13 },
]

/**
 * The layout a dataset opens with when it carries none, chosen by what the
 * data contains. A host layout replaces the gaze layouts; event-only data
 * always gets the one plot it can feed.
 */
export function defaultLayoutFor(
  /** The study's capability bits (`DataEngine.studyBits`). */
  bits: number,
  hostLayout?: GridItemSnapshot[]
): GridItemSnapshot[] {
  if (!meets(bits, EYE_MOVEMENTS) && meets(bits, EVENTS)) return EVENT_ONLY_GRID_STATE_DATA
  if (hostLayout) return hostLayout
  return meets(bits, GAZE_POSITIONS) ? SPATIAL_GRID_STATE_DATA : DEFAULT_GRID_STATE_DATA
}

const EYE_MOVEMENTS = maskOf(['eyeMovements'])
const GAZE_POSITIONS = maskOf(['gazePositions'])
const EVENTS = maskOf(['events'])

// Default grid configuration
export const DEFAULT_GRID_CONFIG: GridConfig = {
  cellSize: { width: 30, height: 30 },
  gap: 20,
  minWidth: 3,
  minHeight: 3,
}

// --- Constants ---
export const WORKSPACE_BOTTOM_PADDING = 90
export const WORKSPACE_RIGHT_PADDING = 0
export const MIN_WORKSPACE_HEIGHT = 300 // Also used as fallback in height calculation
export const DEFAULT_WORKSPACE_WIDTH = 1000
// Shared by GridItem visual padding and plot size calculations. Applied
// on all four sides of `.grid-item-body`. Total horizontal padding
// (subtracted from figure width) is this × 2; same for vertical.
export const GRID_ITEM_BODY_PADDING = 24
/** The band on the desk above every sheet, where the plot's name stands. */
export const GRID_ITEM_HEADER_HEIGHT = 40
/** The strip on the board under the sheet of a plot that plays, where its playback stands (render/chrome/playback.ts). */
export const GRID_ITEM_FOOT_HEIGHT = 32
