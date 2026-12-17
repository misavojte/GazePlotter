import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { LeftOut } from '$lib/data/engine/timeRange'
import type { ParticipantScope } from '$lib/data/types'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'

export type MetricCorrelationView = 'heatmap' | 'splom'

export type CorrelationMethod = 'pearson' | 'spearman'

export type MetricCorrelationSettings = Pick<ParticipantScope, 'participantSelectionId'> & TimelineRangeSettings & {
  stimulusId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  view: MetricCorrelationView
  correlationMethod: CorrelationMethod
  /**
   * List of MetricInstance ids (workspace-level library references). Each
   * selected metric must project to a scalar — AOI binding lives inside the
   * projection of the instance, not on the plot.
   *
   * Only participant-level correlation is supported on purpose: across-AOI
   * and participant×AOI modes are statistically unsound (ecological fallacy,
   * pseudo-replication) and are deliberately not shipped.
   */
  metricInstanceIds: string[]
}

export interface MetricDescriptor {
  id: string
  label: string
  unit: string
}

export interface MetricVector {
  metricId: string
  values: ArrayLike<number>
}

export interface CorrelationCell {
  rowMetricId: string
  colMetricId: string
  r: number | null
  n: number
}

export interface MetricCorrelationResult extends TimelineRangeSettings {
  metrics: MetricDescriptor[]
  /** Parallel to metrics[]; all vectors are aligned on the participant axis. */
  vectors: MetricVector[]
  /** Row-major N×N cells (N = metrics.length). */
  cells: CorrelationCell[]
  correlationMethod: CorrelationMethod
  /** Number of participants in the selection (base N before NaN filtering). */
  sampleSize: number
  /** Participant ids parallel to vectors' rows — the PLOT CURSOR's key. */
  participantIds: readonly number[]
  /** Sub-stimulus analysis window, disclosed on the colorbar (0 = unbounded). */
  /** Participants with no time window here (an event their trial lacks), left out. */
  leftOut?: LeftOut
  /** True when fewer than 2 enabled metric instances exist / resolve. */
  noMetric?: boolean
  /** A picked metric needs one AOI per fixation and the shown AOIs share some on the stimulus. */
  refusal?: PlotPlaceholderContent
}
