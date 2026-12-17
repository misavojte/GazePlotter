import type { LeftOut } from '$lib/data/engine/timeRange'
import type { Scope } from '$lib/metrics'
import type { TimelineDomain } from '$lib/plots/shared/timelineUtils'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import type { HighlightRef } from '$lib/data/highlightRef'
import type { Sample } from '$lib/plots/shared/labels'

/**
 * The figure's data contract: ONE DISTRIBUTION PER CATEGORY SLOT, drawn as a
 * beeswarm plus an overlay statistic, degenerating to a single proportional bar
 * when the metric is a rate with no distribution to swarm.
 *
 * Deliberately category-agnostic — a slot is an AOI on the AOI Comparison and
 * an eye-movement type on the Eye-movement Comparison. Nothing here names
 * either entity, and nothing names the mark: the marks are the renderers'
 * concern (`drawSwarmPoints`, `drawStatisticalOverlay`, `drawProportionalBars`).
 */

// --- Which statistic the overlay draws on top of the swarm ---

export type StatisticalOverlayType =
  | 'none'
  | 'meanCi95'
  | 'meanSd'
  | 'boxplot'

// --- Per-slot statistics bundle ---

export interface SummaryStatistics {
  mean: number
  median: number
  q1: number
  q3: number
  sd: number
  /** Half-width of the 95 % confidence interval of the mean: the
   *  participant-clustered SE × Student's t with (participants − 1) degrees of
   *  freedom. `NaN` with fewer than two participants. */
  ci95: number
  /** Participants the values came from (`count` when each gave one value). */
  participants: number
  whiskerLow: number // max(min, Q1 - 1.5*IQR)
  whiskerHigh: number // min(max, Q3 + 1.5*IQR)
  count: number
}

// --- What a plot contributes: its category axis ---

/** One category slot: where to read it from the metric, and how to draw it. */
export interface DistributionSlot {
  /** Index into the metric's vector — the slot its result is indexed by. */
  slot: number
  /** The highlight ref of this slot's entity; unset, its label toggles no highlight. */
  id?: HighlightRef
  label: string
  color: string
}

/**
 * The ONLY per-plot input to a distribution: the category axis in drawn order
 * (already narrowed by the plot's SELECTION) and the participant scopes to
 * query (already carrying the stimulus, the sub-stimulus time range and any AOI
 * SELECTION). A slot is an AOI on the AOI Comparison and an eye-movement type
 * on the Eye-movement Comparison; everything downstream — metric resolution,
 * pooling, statistics, ordering, scale — is `collectDistribution`'s job and is
 * identical for both.
 */
export interface DistributionAxis {
  slots: readonly DistributionSlot[]
  scopes: readonly Scope[]
  /** Display names, parallel to `scopes` — the dot-hover attribution. */
  participantNames: readonly string[]
  /**
   * Set where a slot is a column (a stimulus, or an event of one), not an
   * entry of one stimulus's vector: the scopes of slot `i` (its participants
   * with a window there), their names, and whom its range left out.
   * Each scope then gives one scalar, one dot. `slot` is unread.
   */
  slotScopes?: readonly Pick<DistributionAxis, 'scopes' | 'participantNames' | 'leftOut'>[]
  /** Participants of the selection left out for having no time window here
   *  (an event range whose event their trial lacks), with the first reason. */
  leftOut?: LeftOut
}

/** One category slot: its distribution, its summary, and its chrome. */
export interface CategoryDistribution {
  value: number
  /** Highlight ref; unset, the slot's label does not toggle a highlight. */
  id?: HighlightRef
  label: string
  color: string
  stats: SummaryStatistics | null
  /** Every dot's value, in participant order. */
  individualValues: Float64Array | null
  /** Who each dot came from: an index into `ownerNames`. */
  individualOwners: Uint32Array | null
  /** The participants the owners index, shared by the slots that pool the same ones (a name is looked up when shown, never stored per dot). */
  ownerNames: readonly string[]
}

export interface DistributionResult {
  data: CategoryDistribution[]
  timeline: TimelineDomain
  /**
   * Raw maximum across individual values (and whiskers for the boxplot
   * overlay), before nice-rounding is applied to the timeline. Exposed so
   * cross-plot sync can compare apples to apples between plots.
   */
  dataMax: number
  /**
   * Why no metric draws: the instance is missing or fails the contract, or it
   * needs one AOI per fixation and the shown AOIs share some on the stimulus.
   */
  refusal?: PlotPlaceholderContent
  /** True when the slots exist but no participant in the selection is on the stimulus. */
  noParticipants?: boolean
  /** See `DistributionAxis.leftOut`. */
  leftOut?: LeftOut
  /** The participants behind the drawn slots: one sample, or one per drawn column (the value axis's N). */
  samples?: readonly Sample[]
  /**
   * True when the metric aggregates as a `proportion` (e.g. `fixated`): the
   * figure renders a plain proportional bar, not a beeswarm. The value is
   * already scaled to percent.
   */
  proportion?: boolean
}

/**
 * What every distribution view carries on `PlotView.meta` for the value-axis
 * sync (`./plot`), so a plot opts in with one line in its definition and nothing
 * in its derivation; plots that do not opt in carry it unread.
 */
export interface DistributionViewMeta {
  /** Metric instance id used as the sync key, or null when nothing is picked. */
  syncKey: string | null
  /** Unsynced data maximum — what a sibling plot's axis is compared against. */
  dataMax: number
}
