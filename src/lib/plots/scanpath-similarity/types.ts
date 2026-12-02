import type { ColorScale } from '$lib/color/scale'
import type { LeftOut } from '$lib/data/engine/timeWindow'
import type { OutOfBoundsSettings } from '$lib/plots/shared/outOfBounds'
import type { ParticipantScope } from '$lib/data/types'

export type ScanpathSimilarityView = 'matrix' | 'scangraph'

export type ScanpathSimilaritySettings = ParticipantScope & OutOfBoundsSettings & {
  stimulusId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  /**
   * Slug(s) of the participant-pair-matrix MetricInstance(s) this plot renders.
   * Stored as an array for uniformity with multi-select plots; the contract
   * is single-select so length is 0 (none) or 1 (selected). The similarity
   * method and any preprocessing flags (e.g., collapsed AOIs) live on the
   * metric, not the plot.
   */
  metricInstanceIds: string[]
  timelineStart?: number
  timelineEnd?: number
  /** Event anchoring the bounds (see `TimelineRangeSettings`). */
  timelineStartEvent?: string
  timelineEndEvent?: string
  timelineStartOccurrence?: number
  timelineEndOccurrence?: number
  timelineStartPoint?: 'onset' | 'end'
  timelineEndPoint?: 'onset' | 'end'
  view: ScanpathSimilarityView
  /** Matrix row and column order: the participant list, or similar participants
   *  side by side (see similarityOrder). Unset = participant order. */
  orderBy?: 'participant' | 'similarity'
  /** Threshold parameter p for scangraph adjacency (0-1) — the single source
   *  the graph is built from. 0 = Auto: p follows `edgePercent` (see
   *  resolvedThreshold). */
  threshold: number
  /** Edge-share input (%): under Auto it sets p directly; otherwise a pane
   *  edit here is converted into the matching `threshold` by onCommand. The
   *  DISPLAYED value is always derived from the current graph, never read
   *  from this key. The paper's advised graph is 5. */
  edgePercent: number
  colorScale: ColorScale
  /** Per-stimulus color value ranges [min, max] */
  stimuliColorValueRanges: [number, number][]
  /** Manually highlighted participants (scangraph), by participant ID so the
   *  emphasis follows the participant across group/stimulus changes; ids not
   *  in the current graph silently don't draw. */
  highlightedParticipants?: number[]
  /** Smallest clique the picker offers (and the view highlights); 2 = all. */
  minCliqueSize: number
  /** Highlighted clique: content key of member participant ids ('none' = off).
   *  See ScangraphClique.key. */
  selectedClique?: string
}

export interface ScanpathSimilarityData {
  /** Participant labels (rows and columns) */
  labels: string[]
  /** Participant IDs matching labels */
  participantIds: readonly number[]
  /** Flat row-major normalized similarity matrix (0-1, where 1 = identical).
   *  Read-only: usually the metric engine's shared cached result. */
  matrix: ArrayLike<number>
  /** Size of the square matrix */
  size: number
  /** True when the plot's `metricInstanceIds[0]` points to a missing instance. */
  noMetric?: boolean
  /** Participants with no time window here (an event their trial lacks), left out. */
  leftOut?: LeftOut
}

export interface ScangraphData {
  nodes: ScangraphNode[]
  links: ScangraphLink[]
}

export interface ScangraphNode {
  id: number
  label: string
  group: number
}

export interface ScangraphLink {
  source: number
  target: number
  value: number
}
