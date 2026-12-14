import { estimateTextWidth, SYSTEM_SANS_SERIF_STACK, wrapTextToWidth } from '$lib/shared/textMeasure'

/**
 * Standardized "empty state" copy. Each plot's figure paints this onto its
 * own canvas when the contracted metric resolution failed, so exports include
 * the message instead of rendering blank. Single-select plots use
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
const PLOT_CANNOT_FIT_HEIGHT_MESSAGE = 'The plot cannot fit the current height. Either:'
const PLOT_CANNOT_FIT_WIDTH_MESSAGE = 'The plot cannot fit the current width. Either:'
const PLOT_CANNOT_FIT_SIZE_MESSAGE = 'The plot cannot fit the current size. Either:'

const PLACEHOLDER_FONT_SIZE = 13

export type PlotPlaceholderContent =
  | string
  | { message: string; steps?: string[]; kind?: 'warning' | 'error' }

/** Card palettes per placeholder kind. Bare strings render as 'warning'. */
const PLACEHOLDER_PALETTES = {
  warning: { bg: '#fffbe6', icon: '#faad14', text: '#855800' },
  error: { bg: '#fff2f0', icon: '#f5222d', text: '#a8071a' },
} as const

/**
 * Standard cannot-fit placeholder for `usePlot`'s `fit` guard: the axis picks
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

/** The card's inner padding, its corner radius, and its widest outer width. */
const CARD_PADDING = 20
const CARD_RADIUS = 12
const CARD_MAX_WIDTH = 440
/** Room kept between the card and the plot area's edge. */
const CARD_MARGIN = 8
const ICON_SIZE = 32
const ICON_GAP = 12
const LINE_HEIGHT = 18
const STEPS_GAP = 7

/**
 * Paints a card hugging its content (the triangle icon, the message, then
 * the steps, bulleted when there are two or more), centred in the plot area, onto the figure's canvas so
 * exports carry it. Lines wrap to the card's widest width, at most
 * {@link CARD_MAX_WIDTH} and never past the plot area. Used for all plot
 * empty states, metrics missing, the fit guard and render failure; `kind`
 * picks the palette (default 'warning').
 */
export function drawCanvasPlaceholder(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  message: PlotPlaceholderContent,
): void {
  const palette =
    PLACEHOLDER_PALETTES[
      (typeof message === 'object' ? message.kind : undefined) ?? 'warning'
    ]
  const mainMessage = typeof message === 'object' ? message.message : message
  const actionableSteps = typeof message === 'object' ? (message.steps ?? []) : []

  const maxTextWidth = Math.max(0, Math.min(CARD_MAX_WIDTH, width - CARD_MARGIN * 2) - CARD_PADDING * 2)
  const wrap = (line: string) => {
    const lines = wrapTextToWidth(line, maxTextWidth, PLACEHOLDER_FONT_SIZE, SYSTEM_SANS_SERIF_STACK)
    return lines.length ? lines : ['']
  }
  const mainLines = mainMessage.split('\n').flatMap(wrap)
  // A lone step is a plain line; bullets only mark a list of two or more.
  const bullet = actionableSteps.length > 1 ? '• ' : ''
  const stepLines = actionableSteps.flatMap(step => wrap(`${bullet}${step}`))

  const textWidth = Math.max(
    ...mainLines.map(line => estimateTextWidth(line, PLACEHOLDER_FONT_SIZE, SYSTEM_SANS_SERIF_STACK)),
    ...stepLines.map(line => estimateTextWidth(line, PLACEHOLDER_FONT_SIZE, SYSTEM_SANS_SERIF_STACK))
  )
  const stepsGap = stepLines.length > 0 ? STEPS_GAP : 0
  const contentHeight = ICON_SIZE + ICON_GAP + (mainLines.length + stepLines.length) * LINE_HEIGHT + stepsGap
  const cardWidth = Math.min(Math.ceil(Math.max(ICON_SIZE, textWidth)) + CARD_PADDING * 2, width)
  const cardHeight = Math.min(contentHeight + CARD_PADDING * 2, height)
  const cardX = (width - cardWidth) / 2
  const cardY = (height - cardHeight) / 2
  const centerX = width / 2
  const startY = (height - contentHeight) / 2

  ctx.save()
  // Clear the canvas so everything outside the card stays transparent.
  ctx.clearRect(0, 0, width, height)

  const radius = Math.min(CARD_RADIUS, cardWidth / 2, cardHeight / 2)
  ctx.fillStyle = palette.bg
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(cardX, cardY, cardWidth, cardHeight, radius)
  } else {
    const right = cardX + cardWidth
    const bottom = cardY + cardHeight
    ctx.moveTo(cardX + radius, cardY)
    ctx.arcTo(right, cardY, right, bottom, radius)
    ctx.arcTo(right, bottom, cardX, bottom, radius)
    ctx.arcTo(cardX, bottom, cardX, cardY, radius)
    ctx.arcTo(cardX, cardY, right, cardY, radius)
    ctx.closePath()
  }
  ctx.fill()

  // Warning triangle icon
  const iconCenterY = startY + ICON_SIZE / 2
  ctx.beginPath()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = palette.icon
  ctx.fillStyle = palette.icon
  const triHeight = ICON_SIZE * 0.866
  ctx.moveTo(centerX, iconCenterY - triHeight / 2)
  ctx.lineTo(centerX + ICON_SIZE / 2, iconCenterY + triHeight / 2)
  ctx.lineTo(centerX - ICON_SIZE / 2, iconCenterY + triHeight / 2)
  ctx.closePath()
  ctx.stroke()
  ctx.fill()

  // Exclamation mark inside the triangle
  ctx.fillStyle = '#ffffff'
  ctx.font = `bold 18px ${SYSTEM_SANS_SERIF_STACK}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('!', centerX, iconCenterY + triHeight * 0.12)

  ctx.fillStyle = palette.text
  ctx.font = `${PLACEHOLDER_FONT_SIZE}px ${SYSTEM_SANS_SERIF_STACK}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  let currentY = startY + ICON_SIZE + ICON_GAP
  for (const line of mainLines) {
    ctx.fillText(line, centerX, currentY)
    currentY += LINE_HEIGHT
  }
  currentY += stepsGap
  for (const line of stepLines) {
    ctx.fillText(line, centerX, currentY)
    currentY += LINE_HEIGHT
  }

  ctx.restore()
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
