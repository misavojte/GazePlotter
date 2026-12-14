import { GRIDLINE_PRIMARY, GRIDLINE_SECONDARY, FONT_PRIMARY, PLOT_AXIS_TITLE_GAP, PLOT_TICK_LABEL_GAP, SCALE_TEXT_COLOR } from './const'
import { indexStride } from './ticks'
import { withQualifiers } from './labels'
import {
  estimateTextWidth,
  truncateTextToPixelWidth,
  wrapTextToWidth,
} from '$lib/shared/textMeasure'

/** Max wrapped lines for an axis title before it ellipsises (bounds the gutter). */
const MAX_AXIS_TITLE_LINES = 2

/**
 * Height (px) of ONE line of axis-title text. The single owner of that step:
 * title draws stack by it, gutter reservations are multiples of it, and callers
 * that need to reason about "one line more or less" (tests, probes) ask here
 * instead of restating the number.
 */
export const axisTitleLineHeight = (fontSize: number = FONT_PRIMARY.SIZE) =>
  Math.ceil(fontSize * 1.25)

/**
 * Reserved height (px) for an axis title wrapped to `maxExtent` — the plot WIDTH
 * for a horizontal (bottom/top) title, the plot HEIGHT for a rotated (left/right)
 * one. `0` for an empty title. Callers reserve this so a wrapped (≤2-line) title
 * never overflows its gutter.
 */
export function measureAxisTitleHeight(
  label: string,
  maxExtent: number,
  fontSize: number = FONT_PRIMARY.SIZE,
  fontFamily: string = FONT_PRIMARY.FAMILY
): number {
  return wrapAxisTitle(label, maxExtent, fontSize, fontFamily).length * axisTitleLineHeight(fontSize)
}

/**
 * An axis title's wrapped lines (≤ {@link MAX_AXIS_TITLE_LINES}, ellipsis
 * beyond), empty for an empty title. The single wrap rule, so a layout that
 * reserves per-line space (matrixLayout) and the draw that stacks the lines
 * can never disagree on the count.
 */
export function wrapAxisTitle(
  label: string,
  maxExtent: number,
  fontSize: number = FONT_PRIMARY.SIZE,
  fontFamily: string = FONT_PRIMARY.FAMILY
): string[] {
  if (!label) return []
  return wrapTextToWidth(label, maxExtent, fontSize, fontFamily, MAX_AXIS_TITLE_LINES)
}

/**
 * Truncated row labels for a heatmap's left gutter. Caps the reserved width
 * (one long name must not eat the plot; capped against the CANVAS width too, or
 * long names on a narrow card reserve everything and the plot draws nothing)
 * and pre-truncates, so the gutter reserves exactly what the figure draws.
 */
export function truncatedRowLabels(
  labels: readonly string[],
  canvasWidth: number
): string[] {
  return rowLabelColumn(labels, Math.min(ROW_LABEL_MAX_COLUMN, canvasWidth * 0.4)).labels
}

/** Widest a row-label column (labels + PLOT_TICK_LABEL_GAP) may grow. */
const ROW_LABEL_MAX_COLUMN = 200

/** Labels truncated so their column (widest label + PLOT_TICK_LABEL_GAP) fits `maxColumnWidth`, plus that width. */
export function rowLabelColumn(
  labels: readonly string[],
  maxColumnWidth: number
): { labels: string[]; width: number } {
  const budget = Math.max(0, maxColumnWidth - PLOT_TICK_LABEL_GAP)
  let max = 0
  const truncated = labels.map(label => {
    const text = truncateTextToPixelWidth(label, budget, AXIS_CONFIG.fontSize, AXIS_CONFIG.fontFamily, '…')
    max = Math.max(max, estimateTextWidth(text, AXIS_CONFIG.fontSize, AXIS_CONFIG.fontFamily))
    return text
  })
  return { labels: truncated, width: labels.length ? Math.ceil(max) + PLOT_TICK_LABEL_GAP : 0 }
}

interface AxisConfig {
  tickLength: number
  fontSize: number
  fontFamily: string
  color: string
  gridColor: string
  baselineColor: string
  tickLabelOffset: number
  labelOffset: number
}

export const AXIS_CONFIG: AxisConfig = {
  tickLength: 5,
  fontSize: FONT_PRIMARY.SIZE,
  fontFamily: FONT_PRIMARY.FAMILY,
  color: SCALE_TEXT_COLOR,
  gridColor: GRIDLINE_SECONDARY.COLOR,
  baselineColor: GRIDLINE_PRIMARY.COLOR,
  tickLabelOffset: 10,
  labelOffset: 24,
}

/**
 * Draws the main X-axis label (axis title, below tick labels). Wraps to the plot
 * width (≤ {@link MAX_AXIS_TITLE_LINES} lines, ellipsis beyond) so a long
 * composed label never runs past the plot edge; extra lines stack downward.
 */
export function drawXAxisLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  plotLeft: number,
  plotAreaWidth: number,
  plotBottom: number,
  offset: number = AXIS_CONFIG.labelOffset,
  config: AxisConfig = AXIS_CONFIG
): void {
  ctx.save()
  ctx.font = `${config.fontSize}px ${config.fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillStyle = config.color

  const floorLeft = Math.floor(plotLeft)
  const floorWidth = Math.floor(plotAreaWidth)
  const labelX = (floorLeft + floorWidth / 2) | 0
  const labelY = plotBottom + offset

  const lines = wrapTextToWidth(label, floorWidth, config.fontSize, config.fontFamily, MAX_AXIS_TITLE_LINES)
  const lineHeight = axisTitleLineHeight(config.fontSize)
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], labelX + 0.5, labelY + i * lineHeight)
  }
  ctx.restore()
}

/**
 * Draws the main Y-axis label (rotated 90°, outside the left edge of the plot).
 * Wraps to the plot height (≤ {@link MAX_AXIS_TITLE_LINES} lines), stacked by
 * {@link fillRotatedTitleLines} within the reserved gutter.
 */
export function drawYAxisMainLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  plotLeft: number,
  plotTop: number,
  plotAreaHeight: number,
  offset: number = 36,
  config: AxisConfig = AXIS_CONFIG
): void {
  ctx.save()
  const labelX = plotLeft - offset
  const labelY = plotTop + plotAreaHeight / 2

  ctx.translate(labelX, labelY)
  ctx.rotate(-Math.PI / 2)
  ctx.font = `${config.fontSize}px ${config.fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillStyle = config.color

  const lines = wrapTextToWidth(label, Math.floor(plotAreaHeight), config.fontSize, config.fontFamily, MAX_AXIS_TITLE_LINES)
  fillRotatedTitleLines(ctx, lines, axisTitleLineHeight(config.fontSize))
  ctx.restore()
}

/**
 * Stacks a wrapped title in a context already rotated by -90 degrees (text reads
 * bottom to top), anchored at local y = 0 next to the plot. Local -y points away
 * from the plot and the lines read left to right on screen, so the first line
 * goes farthest out and the last line sits at the anchor. Every rotated left
 * title stacks through here.
 */
export function fillRotatedTitleLines(
  ctx: Pick<CanvasRenderingContext2D, 'fillText'>,
  lines: readonly string[],
  lineHeight: number
): void {
  const last = lines.length - 1
  for (let i = 0; i <= last; i++) {
    ctx.fillText(lines[i], 0, (i - last) * lineHeight)
  }
}

/** The canvas members an axis text draw uses. */
export type AxisTextContext = Pick<
  CanvasRenderingContext2D,
  'save' | 'restore' | 'translate' | 'rotate' | 'fillText' | 'font' | 'fillStyle' | 'textAlign' | 'textBaseline'
>

/** Gap (px) from the plot's left edge to the right-aligned index tick labels. */
const INDEX_AXIS_TICK_GAP = 8

/** The participant-index axis title, in the one label grammar. */
const PARTICIPANT_INDEX_TITLE = withQualifiers('Participants', 'order indices')

/** Distance (px) from the plot's left edge to the centre of the rotated index title (two lines at most). */
function indexAxisTitleOffset(count: number, config: AxisConfig = AXIS_CONFIG): number {
  const widest = estimateTextWidth(String(Math.max(0, count - 1)), config.fontSize, config.fontFamily)
  return INDEX_AXIS_TICK_GAP + Math.ceil(widest) + PLOT_AXIS_TITLE_GAP + axisTitleLineHeight(config.fontSize)
}

/** Left gutter (px) {@link drawParticipantIndexAxis} needs for `count` rows, derived from the draw. */
export const participantIndexAxisWidth = (count: number): number =>
  indexAxisTitleOffset(count) + axisTitleLineHeight(AXIS_CONFIG.fontSize)

/**
 * Rotated participant-index Y axis for compact participant-row plots (scarf,
 * evolving-metrics heatmap): a "Participants (order indices)" title, on two
 * lines (before the qualifier) where the rows are too short for one, in the left gutter plus index labels every {@link indexStride} rows (the
 * same rule as every axis), with the last index always shown.
 */
export function drawParticipantIndexAxis(
  ctx: AxisTextContext,
  count: number,
  plotLeft: number,
  plotTop: number,
  rowPitch: number,
  config: AxisConfig = AXIS_CONFIG
): void {
  ctx.save()
  ctx.font = `${config.fontSize}px ${config.fontFamily}`
  ctx.fillStyle = config.color
  ctx.textBaseline = 'middle'

  ctx.save()
  ctx.textAlign = 'center'
  ctx.translate(plotLeft - indexAxisTitleOffset(count, config), plotTop + (count * rowPitch) / 2)
  ctx.rotate(-Math.PI / 2)
  const lineHeight = axisTitleLineHeight(config.fontSize)
  // One line where the rows are tall enough, else broken before the qualifier, never inside it nor cut (a short plot lets it run past the rows).
  const split = PARTICIPANT_INDEX_TITLE.indexOf(' (')
  const lines =
    estimateTextWidth(PARTICIPANT_INDEX_TITLE, config.fontSize, config.fontFamily) <= count * rowPitch
      ? [PARTICIPANT_INDEX_TITLE]
      : [PARTICIPANT_INDEX_TITLE.slice(0, split), PARTICIPANT_INDEX_TITLE.slice(split + 1)]
  lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * lineHeight))
  ctx.restore()

  ctx.textAlign = 'right'
  const tickX = plotLeft - INDEX_AXIS_TICK_GAP
  const step = indexStride(count, count * rowPitch)
  for (let i = 0; i < count; i += step) {
    ctx.fillText(String(i), tickX, plotTop + i * rowPitch + rowPitch / 2)
  }
  const lastIdx = count - 1
  if (lastIdx % step !== 0) {
    ctx.fillText(String(lastIdx), tickX, plotTop + lastIdx * rowPitch + rowPitch / 2)
  }
  ctx.restore()
}

/** Pre-truncated row labels right-aligned PLOT_TICK_LABEL_GAP left of the plot. Leaves the axis text state set. */
export function drawRowLabels(
  ctx: CanvasRenderingContext2D,
  labels: readonly string[],
  plotLeft: number,
  plotTop: number,
  rowPitch: number
): void {
  ctx.font = `${AXIS_CONFIG.fontSize}px ${AXIS_CONFIG.fontFamily}`
  // Row labels NAME the data (participants, AOIs), so they keep the primary ink.
  ctx.fillStyle = FONT_PRIMARY.COLOR
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  for (let i = 0; i < labels.length; i++) {
    ctx.fillText(labels[i], plotLeft - PLOT_TICK_LABEL_GAP, plotTop + i * rowPitch + rowPitch / 2)
  }
}

/** The compact index axis without `labels`, else {@link drawRowLabels}. Leaves the axis text state set. */
export function drawParticipantRowAxis(
  ctx: CanvasRenderingContext2D,
  count: number,
  labels: readonly string[] | null,
  plotLeft: number,
  plotTop: number,
  rowPitch: number
): void {
  if (labels) return drawRowLabels(ctx, labels, plotLeft, plotTop, rowPitch)
  ctx.font = `${AXIS_CONFIG.fontSize}px ${AXIS_CONFIG.fontFamily}`
  ctx.fillStyle = AXIS_CONFIG.color
  ctx.textBaseline = 'middle'
  drawParticipantIndexAxis(ctx, count, plotLeft, plotTop, rowPitch)
}

/**
 * Calculates the vertical offset from the bottom of the plot area to the top of the X-axis label.
 */
export function getXAxisLabelOffset(
  tickLabelHeight: number,
  tickLabelOffset: number = PLOT_TICK_LABEL_GAP
): number {
  return tickLabelOffset + tickLabelHeight + PLOT_AXIS_TITLE_GAP
}

/**
 * Calculates the total vertical height required for the X-axis layout elements.
 */
export function getXAxisHeight(
  tickLabelHeight: number,
  axisTitleHeight: number,
  tickLabelOffset: number = PLOT_TICK_LABEL_GAP
): number {
  return getXAxisLabelOffset(tickLabelHeight, tickLabelOffset) + axisTitleHeight
}

/**
 * Calculates the horizontal offset from the left of the plot area to the rotated baseline of the Y-axis label.
 */
export function getYAxisLabelOffset(
  tickLabelWidth: number,
  tickLabelOffset: number = PLOT_TICK_LABEL_GAP
): number {
  return tickLabelOffset + tickLabelWidth + PLOT_AXIS_TITLE_GAP
}
