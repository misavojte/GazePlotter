/**
 * Gradient Legend Utilities - Functional approach for canvas-based gradient legend rendering
 *
 * This module provides pure functions for computing gradient legend geometry and drawing it.
 * Designed to be plot-agnostic.
 */


// ============================================================================
// TYPES
// ============================================================================

import { groupThousands, typographicMinus } from '$lib/shared/format'
import { clamp } from '$lib/shared/math'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'
import { LEGEND_FONT } from './const'
import { COLOR_FALLBACKS, UI_COLORS, rampGradientStops, type ColorRamp } from '$lib/color'
import { estimateTextWidth, wrapTextToWidth } from '$lib/shared/textMeasure'

/** Max wrapped lines for the colorbar title before it ellipsises (bounds the
 *  reserved legend height so the layout never has to grow unpredictably). */
const MAX_LEGEND_TITLE_LINES = 2

/**
 * Decimals that resolve the bar's span to about three significant digits:
 * 100 to 1476.652 reads "100" to "1477", 0 to 1 reads "0" to "1".
 */
function legendDecimals(span: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 0
  return clamp(2 - Math.floor(Math.log10(span)), 0, 3)
}

/** A legend value at `decimals`, trailing zeros stripped, large integers grouped. */
function formatLegendValue(val: number, decimals: number): string {
  const rounded = Number(val.toFixed(decimals))
  return Number.isInteger(rounded) ? groupThousands(rounded) : typographicMinus(rounded.toString())
}

export interface GradientLegendConfig {
  /** Top X coordinate */
  x: number
  /** Top Y coordinate (or base Y from where we stack upwards if simpler, but standard is top-down logic) */
  y: number
  /** Total available width for legend to center itself in */
  availableWidth: number
  /** Total available height (determines minimalist vs full mode) */
  availableHeight: number
  /** The bar's ramp */
  colorRamp: ColorRamp
  /** [min, max] values */
  valueRange: [number, number]
  /** Effective max value (e.g. calculated auto-max) */
  effectiveMaxValue: number
  /** Legend Title */
  title: string
  /** Optional color for values below the range minimum. Its cap is drawn only
   *  while `valueRange[0]` is above 0, as no colour-mapped value is negative. */
  belowMinColor?: string | null
  /** Optional color for values above the range maximum. Its cap is drawn only
   *  while `valueRange[1]` is explicit (non-zero): at auto nothing can exceed
   *  the data max, so there is nothing to cap. */
  aboveMaxColor?: string | null
  /**
   * Pin the bar to a stable max length (no grid-proportional `* 0.8`
   * shortening). For plots whose grid width varies with the data (the metric
   * matrix: participants × stimuli), so the legend stays ONE fixed length
   * instead of shrinking with a narrow grid. Pass `availableWidth` as the
   * figure width in that case so the fixed bar centers under the whole plot.
   */
  fixedWidth?: boolean
  /** The title alone, no bar or value labels: a caption for a figure whose
   *  colour only echoes values printed in it (the SPLOM's r tint). */
  titleOnly?: boolean
}

export interface LegendRect {
  x: number
  y: number
  width: number
  height: number
}

export interface GradientLegendGeometry {
  isMinimalist: boolean
  /** Title only (see GradientLegendConfig.titleOnly): no bar is drawn. */
  titleOnly: boolean
  totalHeight: number
  width: number
  x: number
  y: number

  // Paint inputs carried from the config so drawing needs only the geometry.
  colorRamp: ColorRamp
  belowMinColor?: string | null
  aboveMaxColor?: string | null
  /** Printed range ends, for the caps' hover notes. */
  minText: string
  maxText: string

  // Layout components. `title.lines` is the (1–2) wrapped title lines, drawn
  // stacked from `title.y`.
  title?: { lines: string[]; x: number; y: number }
  gradientRect: LegendRect
  labels?: {
    min?: { text: string; x: number; y: number }
    max?: { text: string; x: number; y: number }
  }

  // Optional out-of-bounds end caps flanking the gradient bar
  belowMinRect?: LegendRect
  aboveMaxRect?: LegendRect
}

// ============================================================================
// VERTICAL SIZING CONSTANTS
// ============================================================================

/** Gap between the title baseline and the top of the gradient bar. */
const GRADIENT_LEGEND_TITLE_GAP = 3

/** Height of the gradient colour bar itself. */
const GRADIENT_LEGEND_BAR_HEIGHT = 12

/** Width of an out-of-bounds end cap flanking the gradient bar. */
const GRADIENT_LEGEND_CAP_WIDTH = 15

/** Gap between the bottom of the gradient bar and the value labels (no tick marks between). */
const GRADIENT_LEGEND_LABEL_GAP = 4

/** Minimum available height before the legend switches to minimalist mode. */
const GRADIENT_LEGEND_MINIMALIST_THRESHOLD = 30

/** Minimum available height for the min/max value labels under the bar. */
const GRADIENT_LEGEND_LABELS_MIN_HEIGHT = 35

/**
 * Height of the full gradient legend: title, bar and value labels (`titleOnly`:
 * the title alone). With `width`, reserves the lines `title` wraps to; else the
 * 2-line worst case.
 */
export function getGradientLegendRequiredHeight(title?: string, width?: number, titleOnly = false): number {
  const { SIZE, FAMILY } = LEGEND_FONT
  const lines =
    title !== undefined && width !== undefined
      ? wrapTextToWidth(title, width, SIZE, FAMILY, MAX_LEGEND_TITLE_LINES).length
      : MAX_LEGEND_TITLE_LINES
  const titleHeight = lines * Math.ceil(SIZE * 1.25)
  if (titleOnly) return titleHeight
  return (
    titleHeight +
    (lines ? GRADIENT_LEGEND_TITLE_GAP : 0) +
    GRADIENT_LEGEND_BAR_HEIGHT +
    GRADIENT_LEGEND_LABEL_GAP +
    SIZE // value-label text height
  )
}

// ============================================================================
// GEOMETRY COMPUTATION
// ============================================================================

/**
 * Compute the layout geometry for a gradient legend based on available space.
 * Switch between minimalist (bar only) and full (title + bar + labels) automatically.
 */
export function computeGradientLegendGeometry(
  config: GradientLegendConfig
): GradientLegendGeometry {
  const {
    x,
    y,
    availableWidth,
    availableHeight,
    valueRange,
    effectiveMaxValue,
    title,
  } = config

  // Constants
  const MINIMALIST_HEIGHT = 8
  const MAX_WIDTH = 300

  const titleOnly = config.titleOnly ?? false
  // The thresholds size a bar; a caption needs only its own line height.
  const isMinimalist = !titleOnly && availableHeight < GRADIENT_LEGEND_MINIMALIST_THRESHOLD

  // Out-of-bounds caps flank the bar, each only while a value can fall past its end.
  const hasBelowMin = !!config.belowMinColor && valueRange[0] > 0
  const hasAboveMax = !!config.aboveMaxColor && valueRange[1] !== 0
  const capsWidth =
    (hasBelowMin ? GRADIENT_LEGEND_CAP_WIDTH : 0) +
    (hasAboveMax ? GRADIENT_LEGEND_CAP_WIDTH : 0)
  // `fixedWidth` skips the `* 0.8` shortening. The value labels centre on the
  // bar's ends, so the half-label past each end's cap needs room or it leaves the canvas.
  const decimals = legendDecimals(effectiveMaxValue - valueRange[0])
  const minText = formatLegendValue(valueRange[0], decimals)
  const maxText = formatLegendValue(effectiveMaxValue, decimals)
  const hasLabels = !isMinimalist && availableHeight > GRADIENT_LEGEND_LABELS_MIN_HEIGHT
  const overhang = (text: string, cap: number) =>
    hasLabels ? Math.max(0, estimateTextWidth(text, LEGEND_FONT.SIZE, LEGEND_FONT.FAMILY) / 2 - cap) : 0
  const overhangLeft = overhang(minText, hasBelowMin ? GRADIENT_LEGEND_CAP_WIDTH : 0)
  const overhangRight = overhang(maxText, hasAboveMax ? GRADIENT_LEGEND_CAP_WIDTH : 0)
  const maxBarWidth = Math.max(0, availableWidth - capsWidth - overhangLeft - overhangRight)
  const barWidth = Math.min(
    maxBarWidth,
    config.fixedWidth ? MAX_WIDTH : Math.min(MAX_WIDTH, availableWidth * 0.8)
  )
  const totalBarWidth = barWidth + capsWidth

  const legendX =
    x + ((availableWidth - totalBarWidth - overhangLeft - overhangRight) >> 1) + overhangLeft
  const gradientX = hasBelowMin ? legendX + GRADIENT_LEGEND_CAP_WIDTH : legendX
  const aboveMaxX = gradientX + barWidth
  const capRect = (cx: number, cy: number, height: number): LegendRect => ({
    x: cx,
    y: cy,
    width: GRADIENT_LEGEND_CAP_WIDTH,
    height,
  })

  if (isMinimalist) {
    // Minimalist: gradient bar only, no title — there is no vertical room for
    // one below the minimalist threshold.
    const barY = y + 5

    return {
      isMinimalist: true,
      titleOnly: false,
      totalHeight: MINIMALIST_HEIGHT + 10, // approximate
      width: totalBarWidth,
      x: legendX,
      y,
      colorRamp: config.colorRamp,
      belowMinColor: config.belowMinColor,
      aboveMaxColor: config.aboveMaxColor,
      minText,
      maxText,
      gradientRect: {
        x: gradientX,
        y: barY,
        width: barWidth,
        height: MINIMALIST_HEIGHT,
      },
      belowMinRect: hasBelowMin ? capRect(legendX, barY, MINIMALIST_HEIGHT) : undefined,
      aboveMaxRect: hasAboveMax ? capRect(aboveMaxX, barY, MINIMALIST_HEIGHT) : undefined,
    }
  }

  // Full Mode
  // Fixed vertical layout:
  //   Title -> TITLE_GAP -> Gradient bar -> LABEL_GAP -> Value labels

  const { SIZE: legendFontSize } = LEGEND_FONT
  const showTitle = titleOnly || availableHeight >= GRADIENT_LEGEND_MINIMALIST_THRESHOLD
  const titleLineHeight = Math.ceil(legendFontSize * 1.25)
  // Wrap the title to the legend's width (≤2 lines); height grows with the
  // line count, and the matrix/heatmap layouts already reserve room for 2.
  const titleLines = showTitle
    ? wrapTextToWidth(title, availableWidth, legendFontSize, LEGEND_FONT.FAMILY, MAX_LEGEND_TITLE_LINES)
    : []
  const titleHeight = titleLines.length * titleLineHeight

  const TITLE_GAP = GRADIENT_LEGEND_TITLE_GAP
  const LABEL_GAP = GRADIENT_LEGEND_LABEL_GAP
  const BAR_HEIGHT = GRADIENT_LEGEND_BAR_HEIGHT

  // Total height the legend block occupies, derived from font size.
  const requiredHeight = titleOnly
    ? titleHeight
    : titleHeight + (titleLines.length ? TITLE_GAP : 0) + BAR_HEIGHT + LABEL_GAP + legendFontSize

  // Center vertically
  const startY = y + Math.max(0, (availableHeight - requiredHeight) / 2)

  const titleY = startY
  const gradientY = titleLines.length ? titleY + titleHeight + TITLE_GAP : startY
  const valuesY = gradientY + BAR_HEIGHT + LABEL_GAP

  // Title
  const titleObj = titleLines.length
    ? {
        lines: titleLines,
        x: x + (availableWidth >> 1),
        y: titleY,
      }
    : undefined

  // Label text configuration
  const labelsObj =
    hasLabels && !titleOnly
      ? {
          min: {
            text: minText,
            x: gradientX,
            y: valuesY,
          },
          max: {
            text: maxText,
            x: gradientX + barWidth,
            y: valuesY,
          },
        }
      : undefined

  return {
    isMinimalist: false,
    titleOnly,
    totalHeight: requiredHeight,
    width: totalBarWidth,
    x: legendX,
    y: startY,
    colorRamp: config.colorRamp,
    belowMinColor: config.belowMinColor,
    aboveMaxColor: config.aboveMaxColor,
    minText,
    maxText,
    title: titleObj,
    gradientRect: {
      x: gradientX,
      y: gradientY,
      width: barWidth,
      height: BAR_HEIGHT,
    },
    belowMinRect: hasBelowMin ? capRect(legendX, gradientY, BAR_HEIGHT) : undefined,
    aboveMaxRect: hasAboveMax ? capRect(aboveMaxX, gradientY, BAR_HEIGHT) : undefined,
    labels: labelsObj,
  }
}

/** The hover note for an out-of-bounds cap under (x, y): which values take its colour. */
export function gradientCapHit(
  geometry: GradientLegendGeometry | null,
  x: number,
  y: number
): { content: TooltipRow[]; anchorX: number; anchorY: number; cursor: string } | null {
  if (!geometry) return null
  const inside = (r: LegendRect | undefined): r is LegendRect =>
    !!r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height
  const below = inside(geometry.belowMinRect)
  const rect = below ? geometry.belowMinRect! : geometry.aboveMaxRect
  if (!below && !inside(rect)) return null
  return {
    content: below
      ? [{ key: 'Below min', value: `Values below ${geometry.minText}` }]
      : [{ key: 'Above max', value: `Values above ${geometry.maxText}` }],
    // Below-right of the cap, as tooltips sit off their mark.
    anchorX: rect!.x + rect!.width,
    anchorY: rect!.y + rect!.height,
    cursor: 'help',
  }
}

// ============================================================================
// DRAWING
// ============================================================================

/** The bar or an out-of-bounds end cap: a fill with the crisp legend border. */
/** Corner radius (px) of the colorbar's outer ends, the same soft shape as the matrix field's corners. */
const BAR_RADIUS = 3

/**
 * A filled bar segment with rounded OUTER corners only (`round` picks the
 * ends), so the bar and its out-of-range caps join flat and read as one
 * rounded piece. A hairline in the lightest border grey keeps a near-white end
 * of the ramp visible on white without drawing a box around the colours.
 */
function fillCapRect(
  ctx: CanvasRenderingContext2D,
  rect: LegendRect,
  fill: string | CanvasGradient,
  round: { left: boolean; right: boolean } = { left: true, right: true }
): void {
  const x = rect.x | 0
  const y = rect.y | 0
  const w = rect.width | 0
  const h = rect.height | 0
  const r = Math.min(BAR_RADIUS, h / 2, w / 2)
  const radii = [round.left ? r : 0, round.right ? r : 0, round.right ? r : 0, round.left ? r : 0]
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radii)
  ctx.fill()
  ctx.strokeStyle = UI_COLORS.BORDER_DEFAULT
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, radii.map(v => Math.max(0, v - 0.5)))
  ctx.stroke()
}

/** A bordered left-to-right bar of a ramp: a smooth ramp as a gradient, a
 *  stepped one as flat bands with hard edges (one colour: it to black). */
export function drawGradientBar(
  ctx: CanvasRenderingContext2D,
  rect: LegendRect,
  ramp: ColorRamp,
  round: { left: boolean; right: boolean } = { left: true, right: true }
): void {
  const x = rect.x | 0
  const gradient = ctx.createLinearGradient(x, 0, x + (rect.width | 0), 0)
  if (ramp.colors.length >= 2) {
    for (const [offset, color] of rampGradientStops(ramp)) gradient.addColorStop(offset, color)
  } else {
    gradient.addColorStop(0, ramp.colors[0] || COLOR_FALLBACKS.WHITE)
    gradient.addColorStop(1, COLOR_FALLBACKS.BLACK)
  }
  fillCapRect(ctx, rect, gradient, round)
}

/**
 * Draw the gradient legend based on computed geometry.
 */
export function drawGradientLegend(
  ctx: CanvasRenderingContext2D,
  geometry: GradientLegendGeometry
): void {
  const { title, gradientRect, belowMinRect, aboveMaxRect, labels, colorRamp } = geometry
  const { FAMILY: fontFamily, COLOR: fontColor } = LEGEND_FONT

  // 1. Draw Title (1–2 wrapped lines, stacked from title.y)
  if (title && title.lines.length > 0) {
    const titleFontSize = geometry.isMinimalist ? 10 : 12
    ctx.font = `${titleFontSize}px ${fontFamily}`
    ctx.fillStyle = fontColor
    ctx.textAlign = 'center'
    ctx.textBaseline = geometry.isMinimalist ? 'bottom' : 'top'
    const lineHeight = Math.ceil(titleFontSize * 1.25)
    for (let i = 0; i < title.lines.length; i++) {
      ctx.fillText(title.lines[i], title.x, title.y + i * lineHeight)
    }
  }

  if (geometry.titleOnly) return

  // 2. Draw Gradient Bar (the 2/3-stop palettes, or a sampled ramp of any length)
  // A cap takes over the rounded end on its side.
  const hasBelow = !!(belowMinRect && geometry.belowMinColor)
  const hasAbove = !!(aboveMaxRect && geometry.aboveMaxColor)
  drawGradientBar(ctx, gradientRect, colorRamp, { left: !hasBelow, right: !hasAbove })

  // 2b. Out-of-bounds end caps
  if (hasBelow) fillCapRect(ctx, belowMinRect!, geometry.belowMinColor!, { left: true, right: false })
  if (hasAbove) fillCapRect(ctx, aboveMaxRect!, geometry.aboveMaxColor!, { left: false, right: true })

  // 3. Draw Layout Labels (Min/Max)
  if (labels) {
    ctx.font = `${LEGEND_FONT.SIZE}px ${fontFamily}`
    ctx.fillStyle = fontColor
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'

    if (labels.min) {
      ctx.fillText(labels.min.text, labels.min.x, labels.min.y)
    }
    if (labels.max) {
      ctx.fillText(labels.max.text, labels.max.x, labels.max.y)
    }
    // Only the two ends, and no tick marks: each label centres on its end, and
    // a rounded end curves away from the bar's bottom edge, so a tick there
    // would hang in the air.
  }
}

