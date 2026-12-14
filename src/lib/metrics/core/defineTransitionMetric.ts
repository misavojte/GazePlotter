/**
 * Factory for transition-based aoi-pair-matrix metrics. The five recipes share
 * everything but their per-transition contribution and their `finalize`, so
 * only those are supplied per call site.
 */
import type { ParamDef, ParamOption } from './params'
import type { MeasurementClass, GroupReduction } from './measurement'
import { defineMetric } from './defineMetric'
import { enumParam } from './params'
import { inSequence, noAoiParam } from './noAoi'
import {
  initTransitionAcc,
  processFixation,
  type TransitionAcc,
} from './transitionScan'

/** How transitions are counted, for every transition metric and transition similarity. */
export const TRANSITION_MODE_OPTIONS: readonly ParamOption<'fixation' | 'visit'>[] = [
  { value: 'fixation', label: 'Fixation pairs', help: 'Every pair of consecutive fixations is a transition, also a pair in one AOI.' },
  { value: 'visit', label: 'Visit changes', help: 'Consecutive fixations in one AOI are one visit; a transition is a change of visit.' },
]

/** Built-in `mode` param shared by every transition metric. */
const modeParam = enumParam('mode', 'Count mode', 'fixation' as 'fixation' | 'visit', TRANSITION_MODE_OPTIONS)

/**
 * Built-in for every transition metric, Keep by default: looking away from
 * the material is part of where the gaze went. In visit mode A, x, A with x
 * taken out is one visit. An entry taken out has no row or column (NaN), not
 * zeros.
 */
const noAoi = noAoiParam('keep')

export interface DefineTransitionMetricSpec<P> {
  id: string
  label: string
  description: string
  emptyWhen?: string
  /** Per-recipe unit (`count`, `ms`, `%`, …). */
  unit: string
  /** `extensive` for counts/summed dwell, `intensive` for
   *  averages/probabilities/shares. */
  measurementClass: MeasurementClass
  /** `'sum'` for the `extensive` recipes. */
  defaultReduction?: GroupReduction
  searchTags: readonly string[]
  /** Recipe-specific knobs after the built-in `mode`, like
   *  `transitionProbability`'s `step`. */
  extraParams?: readonly ParamDef<any>[]
  /** For a recipe needing a companion matrix — `transitionDwellMean` keeps
   *  both count and dwell sum. */
  withAux?: boolean
  /** Called from `processFixation` per detected transition. `prevDuration` is
   *  the preceding fixation/visit duration in ms. */
  onTransition: (acc: TransitionAcc, cellIdx: number, prevDuration: number) => void
  /** Reduce to the flat row-major output array (size² entries). */
  finalize: (acc: TransitionAcc, params: P) => number[]
}

export function defineTransitionMetric<P>(
  spec: DefineTransitionMetricSpec<P>,
): void {
  const params = [modeParam, ...(spec.extraParams ?? []), noAoi] as const
  defineMetric({
    id: spec.id,
    label: spec.label,
    description: spec.description,
    emptyWhen: spec.emptyWhen,
    unit: spec.unit,
    category: 'transition',
    // A transition is a step between two fixations' single AOIs.
    needs: ['partition'],
    rawShape: 'aoi-pair-matrix',
    windowUnit: 'ms',
    // A transition needs BOTH its fixations, so a window emits it only when it sees
    // the pair: at most once per window of a partition, and NOT AT ALL when the two
    // straddle a boundary. Counts therefore undercount slightly over a partition;
    // 'own' would not help, since ownership is defined per fixation, not per pair.
    windowMembership: 'all',
    measurementClass: spec.measurementClass,
    defaultReduction: spec.defaultReduction,
    searchTags: spec.searchTags,
    params,
    // Transition accumulators carry the previous fixation's label: stateful.
    accumulation: 'stateful',
    init: ({ slots }) => initTransitionAcc(slots, spec.withAux ?? false),
    onFixation: (acc, fix, { slots, params: p }) => {
      if (!inSequence(p.no_aoi, fix.label, slots.noAoiSlot)) return
      processFixation(acc, fix, p.mode, (cellIdx, prevDuration) => spec.onTransition(acc, cellIdx, prevDuration))
    },
    keptEntries: ({ no_aoi }, layout) => layout.entries.filter(slot => inSequence(no_aoi, slot, layout.noAoiSlot)),
    finalize: (acc, _slots, { params: p }) => spec.finalize(acc, p as unknown as P),
  })
}
