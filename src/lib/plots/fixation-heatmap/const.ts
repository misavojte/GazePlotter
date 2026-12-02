import { UI_COLORS } from '$lib/color'

export const FIXATION_HEATMAP_LAYOUT = {
  /** A continuous scale's low end fades in over this share of the scale
      (smoothstep), so blobs have soft edges and a lone fixation under a
      dominant hot spot stays visible. Stepped scales have no fade: their first
      class shows everywhere at least one fixation reached (see heatLut). */
  fadeTop: 0.05,
  /** Opacity map's auto scale top as a share of the peak: Pro Lab's default
      Scale max of 0.5, so the most-viewed areas show clear, not just the peak. */
  maskAutoTopShare: 0.5,
  /** LUT entries: fine enough that the fade ramp has ~50 alpha steps. */
  lutSize: 1024,
  /** Texel budget of the heat image: it is drawn up to one texel per device
      pixel for hard contours, fewer past this (playback repaints it per frame). */
  maxTexels: 2_000_000,
  /** Legend bar samples of the LUT, composited over white like the map. */
  legendStops: 32,
  tooltipWidth: 170,
} as const

export const FIXATION_HEATMAP_COLORS = {
  dot: UI_COLORS.INK,
  dotHalo: '#ffffff',
  dotAlpha: 0.7,
  /** Opacity map mask, Pro Lab's default. */
  mask: '#000000',
} as const
