import { resolveScale } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { definePlotView, plotView, type PlotView } from '$lib/plots/definePlot'
import { matrixSceneKit, type MatrixInput } from '$lib/plots/shared/matrix/sceneKit'
import { toFixedMinus, unitFraction } from '$lib/shared/format'
import {
  buildMetricLabel,
  formatInstanceLabel,
  resolvePickedInstance,
  sampleQualifier,
} from '$lib/plots/shared'
import { rangeQualifierOf } from '$lib/plots/shared/timeRange'
import {
  NO_PARTICIPANTS_MESSAGE,
  type PlotPlaceholderContent,
} from '$lib/plots/shared/placeholderContent'
import { memoByRef } from '$lib/shared/memo'
import { scangraphSceneKit } from './sceneKit'
import { reorderSimilarity, similarityOrder } from './order'
import {
  similarityDataFor,
  buildScangraphData,
  cliquesOfMinSize,
  resolvedThreshold,
  scangraphCliques,
} from './transformer'
import type { ScanpathSimilarityData, ScanpathSimilaritySettings } from '../types'
import { highlightRef } from '$lib/data/highlightRef'

/** The scangraph's input; the graph is built at the resolved threshold (Auto included), which the kit styles links by. */
export function scangraphInput(
  settings: ScanpathSimilaritySettings,
  similarityData: ScanpathSimilarityData,
  refusal: PlotPlaceholderContent | null
) {
  const threshold = resolvedThreshold(similarityData, settings)
  // Same min-members floor as the picker, so a selection the pane reads as
  // 'none' never silently keeps highlighting.
  const cliqueKey = settings.selectedClique ?? 'none'
  const clique =
    cliqueKey === 'none'
      ? undefined
      : (
          cliquesOfMinSize(scangraphCliques(similarityData, threshold), settings.minCliqueSize ?? 2) ?? []
        ).find(c => c.key === cliqueKey)
  return {
    settings,
    /** The resolved p (Auto included): links clear it, their width encodes the excess. */
    threshold,
    data: buildScangraphData(similarityData, threshold),
    /** Why no metric draws (no instance, or shown AOIs sharing fixations); null when one does. */
    refusal,
    /** The selected clique's nodes (indices): members and their intra-clique edges pop, everything else dims. */
    cliqueMembers: clique?.nodeIndices ?? [],
    /** Participant id per node index: the PLOT CURSOR's participant channel and what a node click toggles. */
    participantIds: similarityData.participantIds,
  }
}

export type ScangraphInput = ReturnType<typeof scangraphInput>

export type ScanpathSimilarityView = PlotView<ScangraphInput> | PlotView<MatrixInput>

/** The clustering order, once per cached matrix: an edit that keeps the matrix (colours, a rename) does not recluster. */
const orderOf = memoByRef((matrix: ArrayLike<number>) => similarityOrder(matrix, Math.round(Math.sqrt(matrix.length))))

function dressScanpathSimilarityView(
  engine: DataEngine,
  similarityData: ScanpathSimilarityData,
  settings: ScanpathSimilaritySettings
): ScanpathSimilarityView {
  const refusal = similarityData.refusal ?? null
  const hasData = similarityData.size > 0 || refusal !== null
  if (settings.view === 'scangraph') {
    return plotView(scangraphSceneKit, scangraphInput(settings, similarityData, refusal), { hasData })
  }

  const resolvedInstance = resolvePickedInstance(engine, settings.metricInstanceIds)
  const ordered =
    settings.orderBy === 'similarity'
      ? reorderSimilarity(similarityData, orderOf(similarityData.matrix))
      : similarityData
  const { matrix, labels } = ordered
  // Bare quantity (no qualifiers) for the per-cell tooltip key.
  const valueLabel = formatInstanceLabel(resolvedInstance, 'Similarity')
  return plotView(
    matrixSceneKit,
    {
      matrix,
      labels,
      // Both axes are participants, so the PLOT CURSOR marks a row AND a column.
      rowParticipantIds: ordered.participantIds,
      colParticipantIds: ordered.participantIds,
      // Names toggle the participant's highlight and the tint dims the others, as nodes do in the graph.
      labelIds: ordered.participantIds.map(id => highlightRef('participant', id)),
      xAxisTitle: 'Participant',
      yAxisTitle: 'Participant',
      colorRamp: resolveScale(settings.colorScale, 'ylorrd'),
      colorValueRange: settings.stimuliColorValueRanges?.[settings.stimulusId] ?? [0, 0],
      // Every pair metric here is a [0, 1] score: auto spans the whole score,
      // so 0.47 never borrows the colour of "identical". A typed max still wins.
      boundedMax: 1,
      belowMinColor: settings.belowMinColor,
      aboveMaxColor: settings.aboveMaxColor,
      showBelowMinLabels: settings.showBelowMinLabels,
      showAboveMaxLabels: settings.showAboveMaxLabels,
      formatCellValue: (v: number) => unitFraction(v, 2),
      // Self-similarity is 1 by definition: no information, and it would take
      // the darkest colour away from the pairs that differ.
      maskDiagonal: true,
      // Similarity is a dimensionless [0,1] score — no unit, exactly like the
      // (dimensionless) correlation coefficient. The 0/1 bounds are shown by the
      // colorbar's end ticks; we don't fabricate a "%" or a "0–1" pseudo-unit.
      legendTitle: buildMetricLabel(resolvedInstance, {
        fallback: 'Similarity',
        projection: 'full',
        extra: [sampleQualifier([{ used: labels.length, leftOut: similarityData.leftOut?.count ?? 0 }]), rangeQualifierOf(settings)],
      }),
      placeholder: refusal ?? (labels.length === 0 ? NO_PARTICIPANTS_MESSAGE : null),
      fitSteps: [
        'Reduce the number of participants in Plot Settings > Participants',
      ],
      getCellTooltip: (row: number, col: number) => {
        const v = matrix[row * labels.length + col]
        return [
          { key: 'Row', value: labels[row] },
          { key: 'Column', value: labels[col] },
          // NaN = no data to compare (both scanpaths empty, or no located fixation), not a score.
          { key: valueLabel, value: Number.isFinite(v) ? toFixedMinus(v, 3) : 'No data to compare' },
        ]
      },
    },
    { hasData }
  )
}

/** The matrix or scangraph figure, by `settings.view`. */
export function deriveScanpathSimilarityView(
  engine: DataEngine,
  settings: ScanpathSimilaritySettings
): ScanpathSimilarityView {
  return dressScanpathSimilarityView(engine, similarityDataFor(engine, settings), settings)
}

export const scanpathSimilarityViewConfig = definePlotView<
  ScanpathSimilaritySettings,
  ScanpathSimilarityData,
  ScanpathSimilarityView
>({
  displayKeys: [
    'view',
    'orderBy',
    'threshold',
    'edgePercent',
    'minCliqueSize',
    'selectedClique',
    'colorScale',
    'stimuliColorValueRanges',
    'belowMinColor',
    'aboveMaxColor',
    'showBelowMinLabels',
    'showAboveMaxLabels',
  ],
  compute: (engine, settings) => similarityDataFor(engine, settings),
  dress: (engine, similarityData, settings) => dressScanpathSimilarityView(engine, similarityData, settings),
})
