import type { EventPoint, LeftOut } from '$lib/data/engine/timeWindow'
import type { ParticipantScope } from '$lib/data/types'

export type MetricCorrelationView = 'heatmap' | 'splom'

export type CorrelationMethod = 'pearson' | 'spearman'

export type MetricCorrelationSettings = ParticipantScope & {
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
  timelineStart?: number
  timelineEnd?: number
  /** Event anchoring the bounds (see `TimelineRangeSettings`). */
  timelineStartEvent?: string
  timelineEndEvent?: string
}

export interface MetricDescriptor {
  id: string
  label: string
  unit: string
}

export interface MetricVector {
  metricId: string
  values: number[]
}

export interface CorrelationPoint {
  /** Raw (x, y) pair for SPLOM scatter cells. */
  x: number
  y: number
}

export interface CorrelationCell {
  rowMetricId: string
  colMetricId: string
  r: number | null
  n: number
  /** Paired samples for SPLOM rendering. Only populated when needed. */
  points?: CorrelationPoint[]
}

export interface MetricCorrelationResult {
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
  timelineStart?: number
  timelineEnd?: number
  timelineStartEvent?: string
  timelineEndEvent?: string
  timelineStartOccurrence?: number
  timelineEndOccurrence?: number
  timelineStartPoint?: EventPoint
  timelineEndPoint?: EventPoint
  /** Participants with no time window here (an event their trial lacks), left out. */
  leftOut?: LeftOut
  /** True when fewer than 2 enabled metric instances exist / resolve. */
  noMetric?: boolean
}
