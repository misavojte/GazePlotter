import { defineMetric } from '../../core/defineMetric'
import { integerParam } from '../../core/params'
import { inSequence, noAoiParam } from '../../core/noAoi'
import { rqaScalarInBlocks, type RqaMeasure } from '../../core/rqa'

/**
 * Shared scaffold for the AOI-sequence RQA scalars (REC/DET/LAM). All three
 * accumulate the same `{ seq: number[] }` (each fixation's slot: an AOI, or
 * No AOI or Outside where `no_aoi` keeps it, each a state that recurs only
 * with itself) and differ only in the measure,
 * the min-line param, and the no-recurrence value. The `rqa-aoi` category
 * makes the plots refuse them on overlapping shown AOIs, so the label is the
 * fixation's one AOI, or a split's longest piece.
 *
 * The only FIXATION-windowed metrics: `windowSize`/`stepSize` are fixation
 * counts, not ms, and the inner leaf must be `identity-scalar`.
 *
 * Over a window of several spans (every occurrence of an interval) the
 * sequence keeps where each span begins (`blocks`, fixation indices): a pair
 * of fixations in two spans recurs in nothing and no line crosses a span's
 * edge, in the whole sequence and in every window of fixations alike.
 */
interface RqaAcc {
  seq: number[]
  /** Index in `seq` where each span's fixations begin, the first 0. */
  blocks: number[]
  /** The span of the last fixation. */
  span: number
}

export function defineRqaMetric(spec: {
  id: string
  label: string
  description: string
  searchTags: string[]
  /** Which RQA scalar this metric reports. */
  measure: RqaMeasure
  /** Min-line-length param id (DET `l_min`, LAM `v_min`). Omitted for REC —
   *  pair counting needs no line length; 2 is passed through untouched. */
  minLineParam?: 'l_min' | 'v_min'
  /** Reported when `R === 0`. REC pins 0 (zero recurrences IS a 0% rate);
   *  line-based measures keep rqaScalar's NaN default. */
  onNoRecurrence?: number
}): void {
  const { measure, minLineParam, onNoRecurrence } = spec
  // Skip by default: a shared no-AOI state that recurs with itself inflates REC and DET.
  const params = [
    ...(minLineParam ? [integerParam(minLineParam, 'Min line', 2, { min: 2, max: 20 })] : []),
    noAoiParam('skip'),
  ]
  const minLine = (p: Record<string, unknown>): number =>
    minLineParam ? (p[minLineParam] as number) : 2

  defineMetric({
    id: spec.id,
    label: spec.label,
    description: spec.description,
    emptyWhen:
      'The sequence has fewer than 2 fixations (fixations in an AOI count, fixations in no AOI unless ' +
      'no_aoi takes them out; within the time range, or the window of fixations)' +
      (onNoRecurrence === undefined ? ', or no AOI recurs in it at all (REC is then 0).' : '.'),
    unit: '%',
    category: 'rqa-aoi',
    // Recurrence compares one AOI symbol per fixation.
    needs: ['partition'],
    rawShape: 'scalar',
    windowUnit: 'fixations',
    measurementClass: 'intensive',
    searchTags: spec.searchTags,
    params,
    accumulation: 'stateful',
    init: (): RqaAcc => ({ seq: [], blocks: [0], span: 0 }),
    onFixation: (acc, { label, frame }, { slots: info, params: p }) => {
      if (frame.span !== acc.span) {
        acc.span = frame.span
        if (acc.seq.length > acc.blocks[acc.blocks.length - 1]) acc.blocks.push(acc.seq.length)
      }
      if (inSequence(p.no_aoi, label, info.noAoiSlot)) acc.seq.push(label)
    },
    finalize: (acc, _slots, ctx) =>
      [rqaScalarInBlocks(acc.seq, acc.blocks, 0, acc.seq.length, minLine(ctx.params), measure, onNoRecurrence)],
    windowedFinalize: (acc, from, to, ctx) =>
      rqaScalarInBlocks(acc.seq, acc.blocks, from, to, minLine(ctx.params), measure, onNoRecurrence),
  })
}
