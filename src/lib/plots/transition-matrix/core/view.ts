import { resolveScale } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { formatCompact } from '$lib/plots/shared/labels'
import { typographicMinus } from '$lib/shared/format'
import { resolvePickedInstance } from '$lib/plots/shared/metricResolver'
import { plotView, type PlotView } from '$lib/plots/definePlot'
import { matrixKit, type MatrixInput } from '$lib/plots/shared/matrixKit'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/drawCanvasPlaceholder'
import { getTransitionMatrixData } from './transformer'
import { timeRangeOf } from '$lib/plots/shared/timeRange'
import { getLegendTitle, TRANSITION_MATRIX_DEFAULTS } from '../const'
import type { TransitionMatrixPlotSettings } from '../types'

/** `meta` carries what the screen recipe's color sync keys on; export ignores it. */
export type TransitionMatrixView = PlotView<
  MatrixInput,
  { ownDataMax: number; syncGroupKey: string; colorScaleKey: string; isDefaultColorRange: boolean }
>

/**
 * What a transition matrix draws, screen and export. `input.colorValueRange` is
 * the unsynced per-stimulus range; the screen recipe may swap in a synced one.
 */
export function deriveTransitionMatrixView(
  engine: DataEngine,
  settings: TransitionMatrixPlotSettings
): TransitionMatrixView {
  const transitionData = getTransitionMatrixData(
    engine,
    settings.stimulusId,
    settings,
    settings.metricInstanceIds[0] ?? null,
    timeRangeOf(settings),
    settings.hideNoAoi ?? false,
    settings.aoiSelectionId
  )
  const { matrix, aoiLabels, aoiList } = transitionData
  const noMetric = transitionData.noMetric ?? false

  const resolvedInstance = resolvePickedInstance(engine, settings.metricInstanceIds)
  const effectiveColorScale = resolveScale(settings.colorScale, 'blues')
  const currentStimulusColorRange: [number, number] =
    settings.stimuliColorValueRanges?.[settings.stimulusId] ?? [0, 0]
  let ownDataMax = 0
  for (let i = 0; i < matrix.length; i++) if (matrix[i] > ownDataMax) ownDataMax = matrix[i]
  ownDataMax = Math.ceil(ownDataMax)

  return plotView(
    matrixKit,
    {
      matrix,
      labels: aoiLabels,
      // No AOI, when shown, is the last label.
      labelIds: [...aoiList.map(a => String(a.id)), '-1'].slice(0, aoiLabels.length),
      xAxisTitle: TRANSITION_MATRIX_DEFAULTS.xLabel,
      yAxisTitle: TRANSITION_MATRIX_DEFAULTS.yLabel,
      colorScale: effectiveColorScale,
      colorValueRange: currentStimulusColorRange,
      autoMaxDecimals: 0,
      belowMinColor: settings.belowMinColor,
      aboveMaxColor: settings.aboveMaxColor,
      // Non-finite marks an undefined cell (e.g. transitionProbability with no
      // outgoing transitions) — render out-of-bounds, distinct from a real zero.
      nonFiniteColor: settings.belowMinColor,
      showBelowMinLabels: settings.showBelowMinLabels,
      showAboveMaxLabels: settings.showAboveMaxLabels,
      hasLastRowSentinel: true,
      formatCellValue: formatCompact,
      hideZeroValues: true,
      legendTitle: getLegendTitle(
        resolvedInstance,
        settings.hideNoAoi ?? false,
        settings
      ),
      placeholder: noMetric
        ? METRIC_MISSING_MESSAGE
        : aoiLabels.length === 0
          ? {
              message: 'No AOIs for this stimulus and AOI selection.',
              steps: ['Pick another Stimulus or a selection in Areas of Interest'],
            }
          : null,
      fitSteps: ['Merge some AOIs in Plot Settings > Areas of Interest'],
      tooltipWidth: 150,
      getCellTooltip: (row, col) => {
        const value = matrix[row * aoiLabels.length + col] ?? 0
        // Six significant digits: no float noise, and a tiny probability never reads 0.
        const shown = typographicMinus(Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6))))
        return [
          { key: 'From', value: aoiLabels[row] },
          { key: 'To', value: aoiLabels[col] },
          { key: 'Value', value: Number.isFinite(value) ? shown : 'Undefined, not zero' },
        ]
      },
    },
    {
      meta: {
        ownDataMax,
        syncGroupKey: String(resolvedInstance?.id ?? 'none'),
        colorScaleKey: effectiveColorScale.join('|'),
        isDefaultColorRange:
          currentStimulusColorRange[0] === 0 && currentStimulusColorRange[1] === 0,
      },
    }
  )
}
