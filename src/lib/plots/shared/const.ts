import { SYSTEM_SANS_SERIF_SMALL_STACK } from '$lib/shared/textMeasure'
import { UI_COLORS } from '$lib/color'
import { GRID_ITEM_BODY_PADDING } from '$lib/workspace/grid/const'

export const GRIDLINE_SECONDARY = {
  COLOR: UI_COLORS.GRID_SECONDARY,
  WIDTH: 1,
}

export const GRIDLINE_PRIMARY = {
  COLOR: UI_COLORS.GRID_PRIMARY,
  WIDTH: 1,
}

export const FONT_PRIMARY = {
  COLOR: UI_COLORS.TEXT_PRIMARY,
  SIZE: 12,
  FAMILY: SYSTEM_SANS_SERIF_SMALL_STACK,
}

/**
 * Text the eye CONSULTS is muted: the scale (tick values, axis titles, index
 * numbers) and every legend (the colorbar and the categorical keys, whose
 * swatches carry the identity). Text that NAMES the data in place
 * (participants, AOIs, stimuli, metrics beside their rows and columns) keeps
 * `FONT_PRIMARY.COLOR`. The eye goes to the data and its names first, and
 * reads the scale and the key only when it looks for a value or a colour.
 * Still WCAG AA on white (6.2:1).
 */
export const SCALE_TEXT_COLOR = UI_COLORS.TEXT_SECONDARY

/** 1px light divider between stacked heatmap rows / stream strips. */
export const AREA_DIVIDER = {
  COLOR: 'rgba(255, 255, 255, 0.4)',
  WIDTH: 1,
}

// Legend specific settings to be used across all charts
export const LEGEND_FONT = {
  FAMILY: FONT_PRIMARY.FAMILY,
  SIZE: FONT_PRIMARY.SIZE,
  // The colorbar's title and values read its scale.
  COLOR: SCALE_TEXT_COLOR,
}

/**
 * Chrome height that has to be reclaimed from the grid-item's pixel
 * dimensions before sizing the figure. Composition:
 *   47 — grid-item header (`min-height: 47px` in GridItem.svelte)
 *   GRID_ITEM_BODY_PADDING × 2 — `.grid-item-body` padding top + bottom
 *    2 — `.grid-item-frame` border top + bottom (1px each; box-sizing
 *        is border-box so the border eats into the content area)
 */
export const PLOT_BASE_CHROME_HEIGHT = 47 + GRID_ITEM_BODY_PADDING * 2 + 2

/**
 * Gap in px between the plot-area border and adjacent per-row / per-category
 * text labels (participant names in scarf, AOI names in horizontal bar plot).
 * Keep in sync with plotArea's internal TICK_LABEL_GAP so row labels align
 * visually with tick labels on the same edge.
 */
export const ROW_LABEL_GAP = 10

/** Visual gap in px between tick labels and the axis title (X or Y). */
export const PLOT_AXIS_TITLE_GAP = 8

/** Visual gap in px between bottommost axis element and the top of the legend. */
export const PLOT_LEGEND_GAP = 14

/** Standard/default gap in px from the axis baseline to its tick labels. */
export const PLOT_TICK_LABEL_GAP = 10

/**
 * Breathing room in px above the data rect, so the top border (and the first row
 * of a row plot) never sits flush against the canvas edge. Declared as
 * `gutters.pad.top`; one value for every plot, rather than each figure carrying
 * its own near-identical margin constant.
 */
export const PLOT_EDGE_PAD_TOP = 5

/** The plot border's own pixel: the crisp 1px stroke lands one pixel past the floored rect's right edge. */
export const PLOT_BORDER_PX = 1
