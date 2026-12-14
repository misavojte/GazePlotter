import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { ColorScale } from '$lib/color/scale'
import type { LeftOut } from '$lib/data/engine/timeRange'
import type { OutOfBoundsSettings } from '$lib/plots/shared/outOfBounds'
import type { ParticipantScope } from '$lib/data/types'
import type { PlotPlaceholderContent } from '$lib/plots/shared/drawCanvasPlaceholder'
import type { HighlightRef } from '$lib/data/highlightRef'

export type ScanpathSimilarityView = 'matrix' | 'scangraph'

/** Participants: a selection only. Those with no recording on the stimulus
 *  are always left out (no scanpath to compare), so no empty-participant toggle. */
export type ScanpathSimilaritySettings = Pick<ParticipantScope, 'participantSelectionId'> & OutOfBoundsSettings & TimelineRangeSettings & {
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
  /** Manually highlighted participants (scangraph), as participant refs so the
   *  emphasis follows the participant across group/stimulus changes; ones not
   *  in the current graph silently don't draw. */
  highlights?: HighlightRef[]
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
  /** Why no metric draws: the instance is missing, or shown AOIs share fixations on the stimulus. */
  refusal?: PlotPlaceholderContent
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
