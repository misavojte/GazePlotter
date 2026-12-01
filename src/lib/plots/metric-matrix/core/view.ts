import { resolveScale } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'
import { plotView, type PlotView } from '$lib/plots/definePlot'
import { formatCompact } from '$lib/plots/shared/labels'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/drawCanvasPlaceholder'
import { resolvePickedInstance } from '$lib/plots/shared/metricResolver'
import { matrixKit, type MatrixInput } from '$lib/plots/shared/matrixKit'
import { INACTIVE_COLOR } from '$lib/color/palettes'
import { getMetricMatrixData } from './transformer'
import { getMetricMatrixLegendTitle, METRIC_MATRIX_DEFAULTS } from '../const'
import type { CellState, MetricMatrixData, MetricMatrixPlotSettings } from '../types'

/** Tooltip status text per NA bucket (the exact, honest reason). */
const STATE_LABEL: Record<Exclude<CellState, null>, string> = {
  absent: 'No recording',
  'no-fixations': 'Recording present, no fixations (capture failure)',
  'aoi-not-present': 'AOI not defined on this stimulus',
  'not-computable': 'Present with fixations, value not computable',
}

/**
 * Single source of truth for "what a metric matrix draws" — a `matrixKit`
 * input. Rows = participants, columns = stimuli. Every NA bucket stores NaN, so
 * the matrix kit paints it via `nonFiniteColor` and suppresses the cell
 * value; the tooltip (`STATE_LABEL`) still discloses the exact NA reason.
 */
export function deriveMetricMatrixView(
  engine: DataEngine,
  settings: MetricMatrixPlotSettings
): PlotView<MatrixInput> {
  const data = getMetricMatrixData(engine, settings)
  const rowLabels = data.rows.map(r => r.label)
  const colLabels = data.cols.map(c => c.label)

  const placeholder = data.noMetric
    ? METRIC_MISSING_MESSAGE
    : data.empty === 'no-cols'
      ? { message: 'No stimuli available.', steps: ['Pick another selection in Stimuli'] }
      : data.empty === 'no-rows'
        ? {
            message: 'No participants in this selection.',
            steps: ['Pick another selection in Participants'],
          }
        : data.empty === 'all-na'
          ? {
              message: 'No usable data for this metric.',
              steps: ['Pick another metric in Plot Settings > Metric'],
            }
          : null

  const instance = resolvePickedInstance(engine, settings.metricInstanceIds)

  // [min, max]; max 0 = auto (the figure derives the finite data max itself).
  const colorValueRange: [number, number] = settings.scaleRange ?? [0, 0]
  const colorScale = resolveScale(settings.colorScale, 'blues')

  return plotView(matrixKit, {
    matrix: data.values,
    rowLabels,
    colLabels,
    // Rows are participants (columns are stimuli), so only rows join the PLOT
    // CURSOR's participant channel.
    rowParticipantIds: data.rows.map(r => r.id),
    xAxisTitle: METRIC_MATRIX_DEFAULTS.xAxisTitle,
    yAxisTitle: METRIC_MATRIX_DEFAULTS.yAxisTitle,
    colorScale,
    colorValueRange,
    // NA buckets (state !== null) store NaN — never the scale minimum: a
    // missing recording must not read as a low value.
    nonFiniteColor: INACTIVE_COLOR,
    belowMinColor: settings.belowMinColor,
    aboveMaxColor: settings.aboveMaxColor,
    showBelowMinLabels: settings.showBelowMinLabels,
    showAboveMaxLabels: settings.showAboveMaxLabels,
    legendTitle: placeholder ? null : getMetricMatrixLegendTitle(instance),
    // The grid width varies with the stimulus count; pin the gradient legend
    // to one fixed length centered under the figure (no dynamic shortening).
    legendFixedWidth: true,
    // Participants × stimuli are two kinds of thing: columns widen into the
    // free width so the stimulus names can read horizontally.
    cells: 'fit',
    placeholder,
    fitSteps: [
      'Reduce the number of participants or stimuli shown',
      'Or extend the plot',
    ],
    tooltipWidth: 240,
    formatCellValue: formatCompact,
    getCellTooltip: (row: number, col: number) => buildTooltip(data, row, col),
  })
}

function buildTooltip(
  data: MetricMatrixData,
  row: number,
  col: number
): TooltipRow[] {
  const i = row * data.cols.length + col
  const st = data.state[i]
  const rows = [
    { key: 'Participant', value: data.rows[row]?.label ?? '' },
    { key: 'Stimulus', value: data.cols[col]?.label ?? '' },
    st === null
      ? { key: 'Value', value: formatCompact(data.values[i], data.unit) }
      : { key: 'Status', value: STATE_LABEL[st] },
  ]
  // Sample size behind the value: how many fixations the metric collapsed. The
  // trust signal a single number hides (a mean over 1 fixation vs 500). Shown
  // whenever there is a recording (`-1` marks an absent one).
  const n = data.fixations[i]
  if (n >= 0) rows.push({ key: 'Fixations', value: String(n) })
  return rows
}
