import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ModalState } from '$lib/modals/modalState.svelte'
import { exportMetricDataModal, exportSegmentedDataModal } from '$lib/modals/definitions'
import { participantItemOf, stimulusItemOf } from '$lib/data/engine/selectors/entitySelectors'
import { usesEvents } from '$lib/data/engine/timeRange'
import { timeRangeOf, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { eventColumns, type ColumnSettings } from '$lib/plots/shared/columns'
import { maskOf } from '$lib/data/capabilities'

type PlotScope = TimelineRangeSettings &
  Pick<ColumnSettings, 'columns'> & {
    metricInstanceIds?: string[]
    stimulusId?: number
    participantSelectionId?: number
    participantId?: number
    aoiSelectionId?: number
    hideNoAoi?: boolean
  }

export type PlotDataExport = {
  label: string
  /** The file it leads to, in a few words ("Metric CSV, preset to this plot"). */
  summary: string
  title: string
  open: () => void
}

/**
 * The data behind one plot (still editable before downloading): a metric plot
 * opens the metric CSV preset to its metrics, stimulus, participants, time range
 * and AOI selection (a plot whose columns are events has no range of its own); a gaze plot opens the segment CSV preset to its stimulus and
 * participants. Null when the plot has neither.
 */
export function plotDataExport(
  settings: unknown,
  engine: DataEngine,
  modalState: ModalState
): PlotDataExport | null {
  const scope = settings as PlotScope
  // Exports preset the selection only: the empty-participant filter is per stimulus.
  const { participantSelectionId } = scope
  // The plot holds rows; the export ticks the items they count for.
  const stimulusId = scope.stimulusId === undefined ? undefined : stimulusItemOf(engine, scope.stimulusId)
  if (scope.metricInstanceIds?.length) {
    const range = eventColumns(scope) ? undefined : timeRangeOf(scope)
    const ranged = !!range && (usesEvents(range) || !!range.start || !!range.end)
    return {
      label: 'Download data',
      summary: 'Metric CSV, preset to this plot',
      title: `Metric CSV, preset to this plot's ${[
        'metrics',
        scope.stimulusId !== undefined && 'stimulus',
        'participants',
        ranged && 'time range',
        scope.aoiSelectionId && 'AOI selection',
        scope.hideNoAoi && 'AOIs only',
      ]
        .filter(Boolean)
        .join(', ')}`,
      open: () =>
        modalState.open(exportMetricDataModal, {
          metricInstanceIds: scope.metricInstanceIds,
          stimulusId,
          participantSelectionId,
          range,
          aoiSelectionId: scope.aoiSelectionId,
          hideNoAoi: scope.hideNoAoi,
        }),
    }
  }
  if (scope.stimulusId !== undefined && engine.capable(maskOf(['eyeMovements']))) {
    return {
      label: 'Download segments',
      summary: 'Segment CSV, preset to this plot',
      title: `Segment CSV, preset to this plot's ${[
        'stimulus',
        'participants',
        scope.aoiSelectionId && 'AOI selection',
      ]
        .filter(Boolean)
        .join(', ')} (whole recordings)`,
      open: () =>
        modalState.open(exportSegmentedDataModal, {
          stimulusId,
          participantSelectionId,
          participantId: scope.participantId === undefined ? undefined : participantItemOf(engine, scope.participantId),
          aoiSelectionId: scope.aoiSelectionId,
        }),
    }
  }
  return null
}
