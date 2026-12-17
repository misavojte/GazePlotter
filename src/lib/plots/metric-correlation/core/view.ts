import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { definePlotView, plotView, type PlotView } from '$lib/plots/definePlot'
import { smoothRamp } from '$lib/color'
import { sampleQualifier, withQualifiers } from '$lib/plots/shared/labels'
import { toFixedMinus, unitFraction } from '$lib/shared/format'
import { rangeQualifierOf } from '$lib/plots/shared/timeRange'
import { matrixSceneKit, MIN_LEGIBLE_SPLOM_CELL, type MatrixInput } from '$lib/plots/shared/matrix/sceneKit'
import { splomCells } from '$lib/plots/shared/matrix/sceneSplom'
import { METRIC_MISSING_MULTI_MESSAGE } from '$lib/plots/shared/placeholderContent'
import { computeMetricCorrelationVectors, withCorrelationCells, type MetricCorrelationBase } from './transformer'
import { SPLOM_COLOR_RAMP } from './splom'
import {
  CORRELATION_NEGATIVE_COLOR,
  CORRELATION_POSITIVE_COLOR,
  MIN_CORRELATION_SAMPLES,
} from '../const'
import type { MetricCorrelationResult, MetricCorrelationSettings } from '../types'

const HEATMAP_COLOR_RAMP = smoothRamp([CORRELATION_NEGATIVE_COLOR, '#ffffff', CORRELATION_POSITIVE_COLOR])

/**
 * Cells with missing data rest on fewer pairs than the selection's N, so the
 * title also names the smallest pairwise n among shown cells.
 */
function buildLegendTitle(result: MetricCorrelationResult): string {
  const method =
    result.correlationMethod === 'spearman' ? 'Spearman' : 'Pearson'
  const baseN = result.sampleSize
  const size = result.metrics.length
  let minN = baseN
  for (let i = 0; i < result.cells.length; i++) {
    if (Math.floor(i / size) === i % size) continue // skip diagonal
    const c = result.cells[i]
    if (c.r !== null && c.n < minN) minN = c.n
  }
  return withQualifiers(
    `${method} correlation coefficient`,
    sampleQualifier([{ used: baseN, leftOut: result.leftOut?.count ?? 0 }]),
    minN < baseN ? `min pairwise n = ${minN}` : null,
    rangeQualifierOf(result)
  )
}

/**
 * Single source of truth for "what a metric-correlation plot draws" — the
 * heatmap and SPLOM are both matrix kit inputs; `settings.view` picks
 * which. Both screen and export render it.
 */
function dressMetricCorrelationView(
  base: MetricCorrelationBase,
  settings: MetricCorrelationSettings
): PlotView<MatrixInput> {
  const isSplom = settings.view === 'splom'
  const result = withCorrelationCells(base, settings.correlationMethod)
  const labels = result.metrics.map(m => m.label)
  const methodLabel = result.correlationMethod === 'spearman' ? 'ρ' : 'r'

  const shared = {
    labels,
    xAxisTitle: 'Metric',
    yAxisTitle: 'Metric',
    formatCellValue: (r: number) => unitFraction(r, 2),
    placeholder:
      result.refusal ?? (result.noMetric || labels.length < 2 ? METRIC_MISSING_MULTI_MESSAGE : null),
    fitSteps: ['Select fewer metrics in Plot Settings > Metrics'],
    getCellTooltip: (row: number, col: number) => {
      const cell = result.cells[row * labels.length + col]
      return [
        { key: 'Row', value: labels[row] },
        { key: 'Col', value: labels[col] },
        {
          key: methodLabel,
          // r is undefined for two reasons with different remedies.
          value:
            cell.r !== null
              ? toFixedMinus(cell.r, 4)
              : cell.n < MIN_CORRELATION_SAMPLES
                ? `Too few pairs (n < ${MIN_CORRELATION_SAMPLES})`
                : 'Undefined: a metric is constant',
        },
        { key: 'Pairs (n)', value: String(cell.n) },
      ]
    },
  }

  // Flat row-major matrix of r values. NaN marks "undefined" (null r) so the
  // matrix kit's numeric path handles both uniformly (gray fill, '—' text).
  const n = labels.length
  const flatMatrix = new Float64Array(n * n)
  for (let i = 0; i < result.cells.length; i++) {
    const c = result.cells[i]
    flatMatrix[i] = c.r === null ? Number.NaN : c.r
  }

  if (isSplom) {
    // The same field as every matrix (the diagonal a hole), faintly tinted by
    // r; the dots, r values and units are drawn on top of it.
    return plotView(matrixSceneKit, {
      ...shared,
      matrix: flatMatrix,
      colorRamp: SPLOM_COLOR_RAMP,
      colorValueRange: [-1, 1],
      maskDiagonal: true,
      legendTitle: buildLegendTitle(result),
      legendTitleOnly: true,
      minLegibleCellSize: MIN_LEGIBLE_SPLOM_CELL,
      splom: splomCells(result),
    })
  }

  return plotView(matrixSceneKit, {
    ...shared,
    matrix: flatMatrix,
    colorRamp: HEATMAP_COLOR_RAMP,
    colorValueRange: [-1, 1],
    maskDiagonal: true,
    legendTitle: buildLegendTitle(result),
  })
}

export function deriveMetricCorrelationView(
  engine: DataEngine,
  settings: MetricCorrelationSettings
): PlotView<MatrixInput> {
  return dressMetricCorrelationView(computeMetricCorrelationVectors(engine, settings), settings)
}

export const metricCorrelationViewConfig = definePlotView<
  MetricCorrelationSettings,
  MetricCorrelationBase,
  PlotView<MatrixInput>
>({
  displayKeys: ['view', 'correlationMethod'],
  compute: (engine, settings) => computeMetricCorrelationVectors(engine, settings),
  dress: (_engine, base, settings) => dressMetricCorrelationView(base, settings),
})
