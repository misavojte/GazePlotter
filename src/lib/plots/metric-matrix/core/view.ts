import { resolveScale } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'
import { definePlotView, plotView, type PlotView } from '$lib/plots/definePlot'
import { formatCompact } from '$lib/plots/shared/labels'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/placeholderContent'
import { resolvePickedInstance } from '$lib/plots/shared/metricResolver'
import { matrixSceneKit, type MatrixInput } from '$lib/plots/shared/matrix/sceneKit'
import { getMetricMatrixData } from './transformer'
import { getMetricMatrixLegendTitle, METRIC_MATRIX_DEFAULTS } from '../const'
import type { CellState, MetricMatrixData, MetricMatrixPlotSettings } from '../types'
import type { MetricNeed } from '$lib/metrics/core/dsl'
import { eventColumns } from '$lib/plots/shared/columns'

/** Tooltip status text per NA bucket (the exact, honest reason). */
const STATE_LABEL: Record<Exclude<CellState, null>, string> = {
  absent: 'No recording',
  'no-fixations': 'Recorded, no fixations on this stimulus',
  'no-events': 'No events imported for this recording',
  'no-window': 'No time range in this recording',
  'aoi-not-present': 'AOI not defined on this stimulus',
  'not-computable': 'Present with fixations, value not computable',
  refused: 'Not computed on this stimulus',
}

/** Tooltip status of a `refused` cell, by the column's unmet need. */
const REFUSED_LABEL: Record<MetricNeed, string> = {
  partition: 'Not computed: this metric needs one AOI per fixation',
  'known-visibility': 'Not computed: this metric needs to know when each AOI is visible',
}

/**
 * Single source of truth for what a metric matrix draws: a matrix kit
 * input. Rows = participants, columns = stimuli or events. Every NA bucket stores NaN, so
 * the matrix kit leaves it without ink and suppresses the cell
 * value; the tooltip (`STATE_LABEL`) still discloses the exact NA reason.
 */
function dressMetricMatrixView(
  engine: DataEngine,
  data: MetricMatrixData,
  settings: MetricMatrixPlotSettings
): PlotView<MatrixInput> {
  const events = eventColumns(settings)
  const colKey = events ? 'Event' : 'Stimulus'
  const rowLabels = data.rows.map(r => r.label)
  const colLabels = data.cols.map(c => c.label)

  const placeholder = data.noMetric
    ? METRIC_MISSING_MESSAGE
    : data.empty === 'no-cols'
      ? events
        ? { message: 'No lasting events on this stimulus.', steps: ['Pick another stimulus or event selection in Stimuli'] }
        : { message: 'No stimuli available.', steps: ['Pick another selection in Stimuli'] }
      : data.empty === 'no-rows'
        ? {
            message: 'No participants in this selection.',
            steps: ['Pick another selection in Participants'],
          }
        : data.empty === 'all-na'
          ? {
              // Every column refused: say why rather than "no usable data".
              message: (data.cols.every(c => c.refusal) && data.cols[0]?.refusal?.why) || 'No usable data for this metric.',
              steps: ['Pick another metric in Plot Settings > Metric'],
            }
          : null

  const instance = resolvePickedInstance(engine, settings.metricInstanceIds)
  const colorValueRange: [number, number] = settings.scaleRange ?? [0, 0]
  const colorRamp = resolveScale(settings.colorScale, 'ylorrd')

  return plotView(matrixSceneKit, {
    matrix: data.values,
    rowLabels,
    colLabels,
    rowParticipantIds: data.rows.map(r => r.id),
    xAxisTitle: colKey,
    yAxisTitle: METRIC_MATRIX_DEFAULTS.yAxisTitle,
    colorRamp,
    colorValueRange,
    belowMinColor: settings.belowMinColor,
    aboveMaxColor: settings.aboveMaxColor,
    showBelowMinLabels: settings.showBelowMinLabels,
    showAboveMaxLabels: settings.showAboveMaxLabels,
    legendTitle: placeholder ? null : getMetricMatrixLegendTitle(instance, data.samples),
    cells: 'fit',
    placeholder,
    fitSteps: [
      events ? 'Reduce the number of participants or events shown' : 'Reduce the number of participants or stimuli shown',
      'Or extend the plot',
    ],
    formatCellValue: formatCompact,
    getCellTooltip: (row: number, col: number) => buildTooltip(data, row, col, colKey),
  })
}

export function deriveMetricMatrixView(
  engine: DataEngine,
  settings: MetricMatrixPlotSettings
): PlotView<MatrixInput> {
  return dressMetricMatrixView(engine, getMetricMatrixData(engine, settings), settings)
}

export const metricMatrixViewConfig = definePlotView<
  MetricMatrixPlotSettings,
  MetricMatrixData,
  PlotView<MatrixInput>
>({
  displayKeys: [
    'colorScale',
    'scaleRange',
    'belowMinColor',
    'aboveMaxColor',
    'showBelowMinLabels',
    'showAboveMaxLabels',
  ],
  compute: (engine, settings) => getMetricMatrixData(engine, settings),
  dress: (engine, data, settings) => dressMetricMatrixView(engine, data, settings),
})

function buildTooltip(
  data: MetricMatrixData,
  row: number,
  col: number,
  colKey: string
): TooltipRow[] {
  const i = row * data.cols.length + col
  const st = data.state[i]
  const refusal = data.cols[col]?.refusal
  const rows = [
    { key: 'Participant', value: data.rows[row]?.label ?? '' },
    { key: colKey, value: data.cols[col]?.label ?? '' },
    st === null
      ? { key: 'Value', value: formatCompact(data.values[i], data.unit) }
      : { key: 'Status', value: refusal && st === 'refused' ? REFUSED_LABEL[refusal.need] : STATE_LABEL[st] },
    ...(st === 'refused' ? [{ key: 'Why', value: refusal?.why ?? '' }] : []),
    ...(st === 'no-window' ? [{ key: 'Why', value: data.why.get(i) ?? '' }] : []),
  ]
  // Sample size behind the value: how many fixations the metric collapsed. The
  // trust signal a single number hides (a mean over 1 fixation vs 500). Shown
  // whenever there is a recording (`-1` marks an absent one).
  const n = data.fixations[i]
  if (n >= 0) rows.push({ key: 'Fixations', value: String(n) })
  return rows
}
