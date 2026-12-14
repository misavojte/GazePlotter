/**
 * The AOI Timeline kit: one AOI metric over time bins, as a streamgraph
 * (default), a zero-based distribution stack, offset ridgelines or a heatmap
 * (one row per AOI). The scene carries the stream coordinates, so the draw,
 * the marks above the axes and the hover all read one geometry.
 */
import { clamp } from '$lib/shared/math'
import { desaturateToWhite } from '$lib/color'
import { resolveScale } from '$lib/color/scale'
import { AXIS_CONFIG, drawRowLabels, truncatedRowLabels } from '$lib/plots/shared/axisUtils'
import {
  alignToPixelCenter,
  clipRect,
  markCrosshairStrip,
  strokeCrosshairGuides,
} from '$lib/plots/shared/canvasUtils'
import {
  AREA_DIVIDER,
  FONT_PRIMARY,
  GRIDLINE_PRIMARY,
  GRIDLINE_SECONDARY,
  PLOT_BORDER_PX,
  PLOT_EDGE_PAD_TOP,
  PLOT_LEGEND_GAP,
} from '$lib/plots/shared/const'
import { timeCursor, type TimeAxis } from '$lib/plots/shared/cursorMarks'
import { cannotFitPlaceholder } from '$lib/plots/shared/drawCanvasPlaceholder'
import type { FrameAxes, FrameHit, GradientLegendSlot } from '$lib/plots/shared/frame'
import { defineKit, memoByRef } from '$lib/plots/shared/kit'
import { formatCompact, binRow } from '$lib/plots/shared/labels'
import {
  LEGEND_CONFIG,
  calculateFlatLegendHeight,
  computeFlatLegendGeometry,
  drawLegend,
  type LegendItem,
  type LegendItemGeometry,
} from '$lib/plots/shared/legendRendering'
import {
  TICK_LENGTH,
  paintRowCells,
} from '$lib/plots/shared/plotArea'
import { centeredTicksFor, timelineTicksFor } from '$lib/plots/shared/ticks'
import { paintJoinTicks } from '$lib/plots/shared/timelineUtils'
import type { AoiStreamPlotResult, AoiStreamPlotSettings } from '../types'
import {
  computeAoiStreamYAxis,
  createRenderBuckets,
  ownScaleMax,
  resolveHeatRange,
  transformStreamDataToCoordinates,
  type AoiStreamScale,
} from './layout'
import { drawCatmullRom } from './path'
import type { AoiStreamInput } from './view'
import { noRangePlaceholder } from '$lib/plots/shared/timeRange'
import { highlightRef, type HighlightRef } from '$lib/data/highlightRef'

type Alignment = NonNullable<AoiStreamPlotSettings['alignment']>

export type AoiStreamHover =
  | { kind: 'legend'; item: LegendItemGeometry }
  | { kind: 'bin'; binIndex: number; x: number }

const MIN_SERIES_ROW_HEIGHT = 8
const MIN_STREAM_HEIGHT = 40

/**
 * The coordinate transform's scratch buffers, one set per result: it rewrites
 * them in place on every scene, so a resize or a highlight change allocates no
 * new set. One result is drawn by one host (export derives its own).
 */
const bucketsOf = memoByRef(createRenderBuckets)

/** The scale the plot draws to: a sync group's where it exceeds the plot's own, else its own. */
function scaleOf(input: AoiStreamInput, alignment: Alignment): AoiStreamScale {
  return {
    max: input.groupMax ?? ownScaleMax(input.data, alignment),
    topPeak: input.groupTopPeak ?? input.data.topPeak,
  }
}

/**
 * The ridgeline scale bar's value: the largest 1, 2 or 5 times a power of ten
 * up to `limit` (the scale max, or less where the frame is short).
 */
function scaleBarValue(limit: number): number {
  if (!(limit > 0)) return 0
  const power = 10 ** Math.floor(Math.log10(limit))
  const step = [5, 2, 1].find(m => m * power <= limit * (1 + 1e-9)) ?? 1
  return Number((step * power).toPrecision(12))
}

/**
 * Left edge per mode: mirrored value ticks + title (stream/distribution), the
 * scale-bar strip + title (ridgeline), or AOI row labels (heatmap; its metric
 * name is in the gradient legend). No axes without bins: the empty result's
 * timeline is fabricated.
 */
function streamAxes(
  data: AoiStreamPlotResult,
  alignment: Alignment,
  scale: AoiStreamScale,
  heatmapAoiLabels: string[]
): FrameAxes | null {
  if (data.binCount <= 0) return null
  // Pixel-independent axis domains; `yDomain` is the one the stream coordinates scale by.
  // The title (e.g. "Elapsed time / ms · 500 ms window / 100 ms step") is the
  // transformer's. Ticks are chosen for the axis's real width (Extended Wilkinson).
  const bottom = { ticksFor: timelineTicksFor(data.timeline), title: data.timeAxisTitle }
  // Row plots (heatmap, ridgeline): only the time axis is a line.
  if (alignment === 'heatmap') return { bottom, left: { reserve: heatmapAoiLabels }, outline: 'bottom' }
  if (alignment === 'ridgeline') {
    // The bar's value is at most this one; a shorter frame only lowers it.
    return { bottom, left: { title: data.yAxisLabel, reserve: ['0', formatCompact(scaleBarValue(scale.max))] }, outline: 'bottom' }
  }
  // The domain stays the stream's own (the layers are scaled to it); within it,
  // Extended Wilkinson picks the values for the axis's real height, like every
  // other value axis.
  const yDomain = computeAoiStreamYAxis(scale.max, alignment)
  const ticksFor =
    alignment === 'stream'
      ? centeredTicksFor(yDomain.axisHalfRange)
      : timelineTicksFor({ minValue: 0, maxValue: yDomain.yAxisMax }, { orientation: 'vertical', invert: true })
  return { bottom, left: { ticksFor, title: data.yAxisLabel }, outline: 'axes' }
}

/** Highlighted series ids; null when none of them is drawn here (nothing dims). */
function highlightMask(
  highlights: readonly HighlightRef[],
  series: readonly { id: number }[]
): Map<number, boolean> | null {
  const mask = new Map<number, boolean>()
  for (const s of series) if (highlights.includes(highlightRef('aoi', s.id))) mask.set(s.id, true)
  return mask.size === 0 ? null : mask
}

export const aoiStreamKit = defineKit<AoiStreamInput, AoiStreamHover, AoiStreamPlotSettings>()({
  label: 'AOI Timeline visualization',

  chrome: (input, size) => {
    const { data, settings } = input
    const alignment = settings.alignment ?? 'stream'
    const scale = scaleOf(input, alignment)
    const plotAreaWidth = Math.max(1, size.width - size.margin * 2)

    const legendItems: LegendItem[] = data.series.map(s => ({
      identifier: highlightRef('aoi', s.id),
      name: s.label,
      color: s.color,
      type: 'fixation' as const,
    }))
    // The heatmap's gradient legend is the harness's `gradientLegend` band.
    const legendHeight =
      alignment === 'heatmap'
        ? 0
        : calculateFlatLegendHeight(legendItems, Math.max(0, plotAreaWidth), LEGEND_CONFIG)

    // Heatmap AOI row labels, capped + pre-truncated (truncatedRowLabels owns the
    // budget rule). Reads the canvas WIDTH, not the frame; the frame depends on
    // the reserved width.
    const heatmapAoiLabels =
      alignment === 'heatmap' ? truncatedRowLabels(data.series.map(s => s.label), size.width) : []

    // Same range resolver as the cells, so the colorbar ends match the gradient.
    const gradientLegend: GradientLegendSlot | null =
      alignment !== 'heatmap'
        ? null
        : {
            colorRamp: resolveScale(settings.colorScale, 'ylorrd'),
            valueRange: input.colorValueRange,
            effectiveMaxValue: resolveHeatRange(input.colorValueRange, scale.max)[1],
            title: data.yAxisLabel,
            belowMinColor: settings.belowMinColor,
            aboveMaxColor: settings.aboveMaxColor,
          }

    // Stream/distribution mirror their value ticks on the right edge.
    const rightPad =
      alignment === 'ridgeline' || alignment === 'heatmap'
        ? PLOT_BORDER_PX
        : PLOT_BORDER_PX + TICK_LENGTH

    return {
      placeholder:
        data.refusal ??
        (data.participants === 0 && data.leftOut ? noRangePlaceholder(data.leftOut.reason) : null),
      axes: streamAxes(data, alignment, scale, heatmapAoiLabels),
      // PLOT_LEGEND_GAP is folded into the legend block; the legend anchors at
      // frame.legendY + PLOT_LEGEND_GAP.
      gutters: {
        pad: { top: PLOT_EDGE_PAD_TOP, right: rightPad },
        legendHeight: legendHeight > 0 ? PLOT_LEGEND_GAP + legendHeight : 0,
      },
      gradientLegend,
      legendItems,
      legendHeight,
      plotAreaWidth,
      heatmapAoiLabels,
      scale,
    }
  },

  scene: (input, { frame, size, chrome }) => {
    const { data, settings } = input
    const alignment = settings.alignment ?? 'stream'
    const highlights = input.highlights ?? []

    const legendGeometry = computeFlatLegendGeometry(
      chrome.legendItems,
      LEGEND_CONFIG,
      size.margin,
      frame.legendY + PLOT_LEGEND_GAP,
      Math.max(0, chrome.plotAreaWidth)
    )

    // The frame arrives floored (resolveFrameLayout floors the rect).
    let coords: ReturnType<typeof transformStreamDataToCoordinates> | null = null
    if (frame.width > 0 && frame.height > 0 && data.binCount > 0) {
      coords = transformStreamDataToCoordinates(
        {
          data,
          alignment,
          floorLeft: frame.x,
          floorTop: frame.y,
          floorWidth: frame.width,
          floorHeight: frame.height,
          floorBottom: frame.bottom,
          scale: chrome.scale,
          highlightMaskById: highlightMask(highlights, data.series),
          ridgelineScale: settings.ridgelineScale,
          colorRamp: resolveScale(settings.colorScale, 'ylorrd'),
          colorValueRange: input.colorValueRange,
          belowMinColor: settings.belowMinColor,
          aboveMaxColor: settings.aboveMaxColor,
        },
        bucketsOf(data)
      )
    }

    // x is absolute ms in all four alignments. Gated on real bins: the empty
    // result carries a fabricated 0–100 ms timeline (`emptyAoiStreamResult`)
    // that this plot never draws. No rows: every series is group-aggregated.
    const timeAxis: TimeAxis = { band: data.binCount > 0 ? frame : null, timeline: data.timeline }

    return {
      data,
      alignment,
      highlights,
      frame,
      timeAxis,
      coords,
      legendGeometry,
      legendHeight: chrome.legendHeight,
      heatmapAoiLabels: chrome.heatmapAoiLabels,
      scale: chrome.scale,
    }
  },

  fit: ({ data, alignment }, { frame }) => {
    const n = data.series.length
    if (n === 0) return null
    const fits =
      alignment === 'ridgeline' || alignment === 'heatmap'
        ? frame.height >= n * MIN_SERIES_ROW_HEIGHT
        : frame.height >= MIN_STREAM_HEIGHT
    if (fits) return null
    return cannotFitPlaceholder(
      'height',
      alignment === 'ridgeline' || alignment === 'heatmap'
        ? ['Join some AOIs in Prepare']
        : []
    )
  },

  draw: (ctx, scene, frame) => {
    const { coords, data, alignment } = scene
    if (coords === null) return
    const { buckets, seriesPaint, seriesRanks } = coords
    const { xPositions, seriesBuckets } = buckets
    const binCount = data.binCount
    const seriesCount = data.series.length
    const renderBinCount = binCount + 2
    // A series' area as a closed path: the top edge out, the bottom edge back.
    const traceArea = (b: (typeof seriesBuckets)[number]) => {
      ctx.beginPath()
      ctx.moveTo(xPositions[0], b.topY[0])
      drawCatmullRom(ctx, xPositions, b.topY, true, renderBinCount)
      drawCatmullRom(ctx, xPositions, b.bottomY, false, renderBinCount)
      ctx.closePath()
    }

    // Heatmap: one row per AOI, one cell per bin (render index i is bin i − 1).
    if (alignment === 'heatmap') {
      return paintRowCells(ctx, frame, seriesCount, [0, binCount], (s, put) => {
        const colors = seriesPaint[s].heatmapBinColors!
        for (let i = 1; i <= binCount; i++) {
          if (colors[i] !== 'transparent') put(i - 1, i, colors[i])
        }
      })
    }

    for (let s = 0; s < seriesCount; s++) {
      const bucket = seriesBuckets[s]
      const paint = seriesPaint[s]

      if (alignment === 'distribution' && seriesRanks) {
        const binWidth = frame.width / binCount
        ctx.fillStyle = paint.color
        ctx.strokeStyle = AREA_DIVIDER.COLOR
        ctx.lineWidth = AREA_DIVIDER.WIDTH

        let runStart = 1
        while (runStart <= binCount) {
          const startRank = seriesRanks[s * renderBinCount + runStart]
          let runEnd = runStart
          while (runEnd < binCount) {
            if (seriesRanks[s * renderBinCount + (runEnd + 1)] !== startRank) break
            runEnd++
          }
          ctx.beginPath()
          for (let j = runStart; j <= runEnd; j++) {
            const x = frame.x + (j - 1) * binWidth
            ctx.lineTo(x, bucket.topY[j])
            ctx.lineTo(x + binWidth, bucket.topY[j])
          }
          for (let j = runEnd; j >= runStart; j--) {
            const x = frame.x + (j - 1) * binWidth
            ctx.lineTo(x + binWidth, bucket.bottomY[j])
            ctx.lineTo(x, bucket.bottomY[j])
          }
          ctx.closePath()
          ctx.fill()
          if (binWidth >= 5) ctx.stroke()
          runStart = runEnd + 1
        }
      } else {
        traceArea(bucket)
        ctx.fillStyle = paint.color
        ctx.fill()
        ctx.strokeStyle = AREA_DIVIDER.COLOR
        ctx.lineWidth = AREA_DIVIDER.WIDTH
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.stroke()
      }

      if (alignment === 'ridgeline' && paint.stripBottom !== undefined) {
        ctx.beginPath()
        ctx.moveTo(alignToPixelCenter(frame.x), paint.stripBottom)
        ctx.lineTo(alignToPixelCenter(frame.x + frame.width), paint.stripBottom)
        ctx.strokeStyle = GRIDLINE_SECONDARY.COLOR
        ctx.lineWidth = GRIDLINE_SECONDARY.WIDTH
        ctx.stroke()
      }
    }

    // Ridgeline relief: where a later ridge covers an earlier one, the earlier
    // shows through in the cover's washed-out colour.
    if (alignment === 'ridgeline') {
      for (let s = 0; s < seriesCount - 1; s++) {
        for (let cover = s + 1; cover < seriesCount; cover++) {
          ctx.save()
          traceArea(seriesBuckets[cover])
          ctx.clip()
          ctx.fillStyle = desaturateToWhite(seriesPaint[cover].color, 0.3)
          traceArea(seriesBuckets[s])
          ctx.fill()
          ctx.restore()
        }
      }
    }
  },

  // Gutter marks the axes don't draw: heatmap row labels, ridgeline scale bar, legend.
  drawAboveAxes: (ctx, scene, frame) => {
    const { coords, data, alignment } = scene
    if (coords === null) return
    if (data.joins) paintJoinTicks(ctx, frame, data.timeline, data.joins)
    ctx.font = `${AXIS_CONFIG.fontSize}px ${AXIS_CONFIG.fontFamily}`
    ctx.fillStyle = AXIS_CONFIG.color

    if (alignment === 'heatmap') {
      ctx.save()
      drawRowLabels(ctx, scene.heatmapAoiLabels, frame.x, frame.y, frame.height / data.series.length)
      ctx.restore()
    }

    if (alignment === 'ridgeline' && coords.ridgeUnitPx > 0) {
      const centerY = frame.y + frame.height / 2
      // A value in the metric's unit at the ridges' own scale, so the bar
      // reads like the ridges and, synced, the same in every plot of the group.
      const scaleMaxValue = scaleBarValue(Math.min(scene.scale.max, frame.height / coords.ridgeUnitPx))
      const scaleHeight = scaleMaxValue * coords.ridgeUnitPx
      const scaleTop = alignToPixelCenter(centerY - scaleHeight / 2)
      const scaleBottom = alignToPixelCenter(centerY + scaleHeight / 2)
      const scaleX = alignToPixelCenter(frame.x - 5)
      const tickXStart = alignToPixelCenter(scaleX - 5)
      ctx.save()
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.font = `${AXIS_CONFIG.fontSize - 2}px ${FONT_PRIMARY.FAMILY}`
      ctx.fillText('0', tickXStart - 3, scaleBottom)
      ctx.fillText(formatCompact(scaleMaxValue), tickXStart - 3, scaleTop)
      ctx.beginPath()
      ctx.strokeStyle = GRIDLINE_PRIMARY.COLOR
      ctx.lineWidth = 1
      ctx.moveTo(scaleX, scaleBottom)
      ctx.lineTo(scaleX, scaleTop)
      ctx.moveTo(scaleX, scaleBottom)
      ctx.lineTo(tickXStart, scaleBottom)
      ctx.moveTo(scaleX, scaleTop)
      ctx.lineTo(tickXStart, scaleTop)
      ctx.stroke()
      ctx.restore()
    }

    if (alignment !== 'heatmap' && scene.legendGeometry.items.length > 0 && scene.legendHeight > 0) {
      drawLegend(ctx, scene.legendGeometry, LEGEND_CONFIG, scene.highlights)
    }
  },

  overlay: {
    key: timeCursor.key,
    draw: (ctx, scene, frame, { hover, cursor }) => {
      const { data } = scene
      // Before the local-hover early return below: the remote mark must survive it.
      timeCursor.draw(ctx, scene, cursor)
      if (hover?.kind !== 'bin') return
      if (frame.width <= 0 || frame.height <= 0 || data.binCount <= 0) return

      ctx.save()
      clipRect(ctx, frame)
      const binWidth = frame.width / data.binCount
      const binX = frame.x + hover.binIndex * binWidth

      // Window highlight stays in the SAME bin-index space as the step so the two
      // stay concentric (time space would slide the band off the step for sliding
      // windows). The window spans windowSize / stepSize bins, centred on the bin.
      const windowBins = data.stepSize > 0 ? data.windowSize / data.stepSize : 1
      const binCenterX = binX + binWidth / 2
      const halfWindowPx = (windowBins * binWidth) / 2
      const xStart = Math.max(frame.x, binCenterX - halfWindowPx)
      const xEnd = Math.min(frame.x + frame.width, binCenterX + halfWindowPx)
      if (xEnd > xStart) markCrosshairStrip(ctx, xStart, frame.y, xEnd - xStart, frame.height, 0.08)
      markCrosshairStrip(ctx, binX, frame.y, binWidth, frame.height, 0.15)

      const x = alignToPixelCenter(hover.x)
      strokeCrosshairGuides(ctx, [x, frame.y, x, frame.bottom])
      ctx.restore()
    },
  },

  hit: ({ data }, mx, my, frame) => {
    // No bins means the blank empty-result shell: no axis was drawn, so there is
    // nothing to report a position in.
    if (data.binCount <= 0) return null
    const binWidth = frame.width / data.binCount
    const binIndex = clamp(Math.floor((mx - frame.x) / binWidth), 0, data.binCount - 1)

    const binStartTime = data.timeline.minValue + binIndex * data.stepSize
    const binEndTime = binStartTime + data.windowSize
    const content: FrameHit['content'] = [
      // One row for the bin: its span, then which of the bins it is.
      { key: 'Bin', value: `${binRow(binStartTime, binEndTime).value} (${binIndex + 1} of ${data.binCount})` },
    ]

    // Show each AOI's value in the metric's native unit, matching the y-axis.
    // (Do NOT synthesise a "%" — `values` are ms/count/% group-aggregated
    // values, not participant shares.)
    const aoiValues: { label: string; value: number }[] = []
    for (const seriesItem of data.series) {
      const value = seriesItem.values[binIndex]
      if (Number.isFinite(value) && value > 0) {
        aoiValues.push({ label: seriesItem.label, value })
      }
    }
    aoiValues.sort((a, b) => b.value - a.value)
    for (const aoi of aoiValues.slice(0, 4)) {
      content.push({ key: aoi.label, value: formatCompact(aoi.value, data.unit) })
    }
    if (aoiValues.length > 4) {
      const remaining = aoiValues.slice(4)
      const otherSum = remaining.reduce((sum, aoi) => sum + aoi.value, 0)
      content.push({ key: `Other ${remaining.length} AOIs`, value: formatCompact(otherSum, data.unit) })
    }

    return {
      content,
      anchorX: mx,
      anchorY: my,
      offset: { x: 15, y: 15 },
      data: { kind: 'bin' as const, binIndex, x: mx },
    }
  },

  // Published through the TIME map (the one the axis ticks and areas use), NOT
  // the bin-index map the hovered-bin bands use; they differ once
  // stepSize !== windowSize. A legend hover clears it, like the local CROSSHAIR.
  hover: (hover, act) => timeCursor.publish(act, hover?.kind === 'bin' ? hover.x : null),

  // The host tracks the hovered legend item, so click needs no coords.
  click: (hover, act) => {
    if (hover?.kind === 'legend') act.toggleHighlight(hover.item.identifier)
  },

  legend: {
    geometry: scene =>
      scene.alignment === 'heatmap' || scene.legendHeight === 0 ? null : scene.legendGeometry,
    config: LEGEND_CONFIG,
    highlights: input => input.highlights ?? [],
    hitData: item => ({ kind: 'legend' as const, item }),
  },
})
