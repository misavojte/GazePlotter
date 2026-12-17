import { resolveScale, scaleKey } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { formatCompact } from '$lib/plots/shared/labels'
import { typographicMinus } from '$lib/shared/format'
import { resolvePickedInstance } from '$lib/plots/shared/metricResolver'
import { definePlotView, plotView, type PlotView } from '$lib/plots/definePlot'
import { matrixSceneKit, type MatrixInput } from '$lib/plots/shared/matrix/sceneKit'
import { getTransitionMatrixData } from './transformer'
import { timeRangeOf } from '$lib/plots/shared/timeRange'
import { getLegendTitle, TRANSITION_MATRIX_DEFAULTS } from '../const'
import type { TransitionMatrixData, TransitionMatrixPlotSettings } from '../types'

/** `meta` carries what the screen recipe's color sync keys on; export ignores it. */
export type TransitionMatrixView = PlotView<
  MatrixInput,
  { ownDataMax: number; syncGroupKey: string; colorScaleKey: string; isDefaultColorRange: boolean }
>

/**
 * What a transition matrix draws, screen and export. `input.colorValueRange` is
 * the unsynced per-stimulus range; the screen recipe may swap in a synced one.
 */
function computeTransitionMatrix(engine: DataEngine, settings: TransitionMatrixPlotSettings): TransitionMatrixData {
  return getTransitionMatrixData(
    engine,
    settings.stimulusId,
    settings,
    settings.metricInstanceIds[0] ?? null,
    timeRangeOf(settings),
    settings.hideNoAoi ?? false,
    settings.aoiSelectionId
  )
}

function dressTransitionMatrixView(
  engine: DataEngine,
  transitionData: TransitionMatrixData,
  settings: TransitionMatrixPlotSettings
): TransitionMatrixView {
  const { matrix, labels, labelIds } = transitionData

  const resolvedInstance = resolvePickedInstance(engine, settings.metricInstanceIds)
  const currentStimulusColorRange: [number, number] =
    settings.stimuliColorValueRanges?.[settings.stimulusId] ?? [0, 0]
  let ownDataMax = 0
  for (let i = 0; i < matrix.length; i++) if (matrix[i] > ownDataMax) ownDataMax = matrix[i]
  ownDataMax = Math.ceil(ownDataMax)

  return plotView(
    matrixSceneKit,
    {
      matrix,
      labels,
      labelIds,
      xAxisTitle: TRANSITION_MATRIX_DEFAULTS.xLabel,
      yAxisTitle: TRANSITION_MATRIX_DEFAULTS.yLabel,
      colorRamp: resolveScale(settings.colorScale, 'ylorrd'),
      colorValueRange: currentStimulusColorRange,
      belowMinColor: settings.belowMinColor,
      aboveMaxColor: settings.aboveMaxColor,
      showBelowMinLabels: settings.showBelowMinLabels,
      showAboveMaxLabels: settings.showAboveMaxLabels,
      formatCellValue: formatCompact,
      hideZeroValues: true,
      legendTitle: getLegendTitle(resolvedInstance, transitionData.hidEntries, settings, transitionData.sample),
      placeholder:
        transitionData.refusal ??
        (labels.length === 0
          ? {
              message: 'No AOIs for this stimulus and AOI selection.',
              steps: ['Pick another Stimulus or a selection in Areas of Interest'],
            }
          : null),
      fitSteps: ['Join some AOIs in Prepare'],
      getCellTooltip: (row, col) => {
        const value = matrix[row * labels.length + col] ?? Number.NaN
        // Six significant digits: no float noise, and a tiny probability never reads 0.
        const shown = typographicMinus(Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6))))
        return [
          { key: 'From', value: labels[row] },
          { key: 'To', value: labels[col] },
          { key: 'Value', value: Number.isFinite(value) ? shown : 'Undefined, not zero' },
        ]
      },
    },
    {
      meta: {
        ownDataMax,
        syncGroupKey: String(resolvedInstance?.id ?? 'none'),
        colorScaleKey: scaleKey(settings.colorScale),
        isDefaultColorRange:
          currentStimulusColorRange[0] === 0 && currentStimulusColorRange[1] === 0,
      },
    }
  )
}

export function deriveTransitionMatrixView(
  engine: DataEngine,
  settings: TransitionMatrixPlotSettings
): TransitionMatrixView {
  return dressTransitionMatrixView(engine, computeTransitionMatrix(engine, settings), settings)
}

export const transitionMatrixViewConfig = definePlotView<
  TransitionMatrixPlotSettings,
  TransitionMatrixData,
  TransitionMatrixView
>({
  displayKeys: [
    'colorScale',
    'stimuliColorValueRanges',
    'belowMinColor',
    'aboveMaxColor',
    'showBelowMinLabels',
    'showAboveMaxLabels',
  ],
  compute: computeTransitionMatrix,
  dress: dressTransitionMatrixView,
})
