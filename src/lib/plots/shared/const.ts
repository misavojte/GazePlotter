import { SYSTEM_SANS_SERIF_SMALL_STACK } from '$lib/shared/textMeasure'

export const FONT_PRIMARY = {
  SIZE: 12,
  FAMILY: SYSTEM_SANS_SERIF_SMALL_STACK,
}

/** The least height of a heatmap row of value spans (AOI Timeline, Metric Timeline): thinner rows cannot be told apart. */
export const HEAT_ROW_LEAST = 4

/** 1px light divider between stacked heatmap rows / stream strips. */
export const AREA_DIVIDER = {
  COLOR: 'rgba(255, 255, 255, 0.4)',
  WIDTH: 1,
}
