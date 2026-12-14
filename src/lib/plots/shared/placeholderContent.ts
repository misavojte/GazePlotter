import { SYSTEM_SANS_SERIF_STACK } from '$lib/shared/textMeasure'

/**
 * Standardized "empty state" copy. A plot shows it in place of its data when
 * the contracted metric resolution failed, so exports include the message
 * instead of rendering blank. Single-select plots use
 * METRIC_MISSING_MESSAGE; multi-select (metric-correlation) uses
 * METRIC_MISSING_MULTI_MESSAGE because "select a metric" is misleading when
 * the user actually needs ≥ 2.
 */
export const METRIC_MISSING_MESSAGE = 'Select a metric in Plot Settings > Metric'
export const METRIC_MISSING_MULTI_MESSAGE =
  'Select at least two metrics in Plot Settings > Metrics'
/** The selection resolves to nobody with data on the stimulus. */
export const NO_PARTICIPANTS_MESSAGE: PlotPlaceholderContent = {
  message: 'No participants in this selection have data on this stimulus.',
  steps: ['Pick another Stimulus or a selection in Participants'],
}
/** A plot that fits its tile at zoom 1 and only the board's zoom leaves it too small. */
export const ZOOM_IN_MESSAGE = 'Zoom in to see this plot'
const PLOT_CANNOT_FIT_HEIGHT_MESSAGE = 'The plot cannot fit the current height. Either:'
const PLOT_CANNOT_FIT_WIDTH_MESSAGE = 'The plot cannot fit the current width. Either:'
const PLOT_CANNOT_FIT_SIZE_MESSAGE = 'The plot cannot fit the current size. Either:'

export type PlotPlaceholderContent =
  | string
  | { message: string; steps?: string[]; kind?: 'warning' | 'error' }

/**
 * Standard cannot-fit placeholder for a kit's fit guard: the axis picks
 * the message and the "extend the plot" first step; `extraSteps` add the
 * plot-specific remedies (merge AOIs, reduce participants, ...).
 */
export function cannotFitPlaceholder(
  axis: 'width' | 'height' | 'size',
  extraSteps: string[] = []
): PlotPlaceholderContent {
  const message =
    axis === 'width'
      ? PLOT_CANNOT_FIT_WIDTH_MESSAGE
      : axis === 'height'
        ? PLOT_CANNOT_FIT_HEIGHT_MESSAGE
        : PLOT_CANNOT_FIT_SIZE_MESSAGE
  const firstStep =
    axis === 'size'
      ? 'Extend the width or height of the plot'
      : `Extend the ${axis} of the plot`
  return { message, steps: [firstStep, ...extraSteps] }
}

/** The band's height: two reserved lines (the fact, then the step) above the picture. */
export const BAND_HEIGHT = 52

/**
 * The `band` placement (AOI library): a permanent fact about what a picture
 * area cannot do, written on the canvas itself above the picture (the
 * caller fits the picture below it), so it covers no pixel of the picture
 * or its marks and survives an export. Two lines, no body behind them: the
 * fact in body text, the step in secondary text, left-aligned with the
 * picture's inset (24).
 */
export function drawCanvasBand(ctx: CanvasRenderingContext2D, width: number, fact: string, step: string): void {
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const fit = (text: string, size: number): string => {
    ctx.font = `${size}px ${SYSTEM_SANS_SERIF_STACK}`
    const room = width - 48
    if (ctx.measureText(text).width <= room) return text
    let cut = text
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > room) cut = cut.slice(0, -1)
    return `${cut}…`
  }
  ctx.fillStyle = '#1e293b'
  ctx.fillText(fit(fact, 13), 24, 16 + 8)
  if (step) {
    ctx.fillStyle = '#64748b'
    ctx.fillText(fit(step, 12), 24, 16 + 8 + 19)
  }
  ctx.restore()
}
