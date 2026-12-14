import type { AoiNarrowing } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { buildAoiSlots, CellHitReader, maskAbsent, scopeVisibility } from './aoiSlots'
import { getRecipe } from './defineMetric'
import { fillWindowFrame, segmentInRange } from './dsl'
import { coveredLength } from '$lib/data/engine/timeRange'
import { cacheGetRaw, cacheSetRaw, makeScanCursor, runSingleWindow, scanCtx } from './runtime'
import type { InitCtx, MetricRecipe, OutputShape } from './dsl'
import type { MetricInstance } from '../instances'

/**
 * Iterate a participant's fixations once, span by span of the window, and fan
 * the results out to every instance, keyed by instance id. Windowed instances
 * are skipped; their per-window scan needs `runProjected()`.
 */
export function scanBatch(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  instances: readonly MetricInstance[],
  /** The window, `[start, end)` pairs (see `RecordingRange`). */
  spans: Float64Array,
  /** Same reduced slot layout + raw cache key as the single-participant path,
   *  so batch==single holds under a selection. */
  aoiSelectionId?: AoiNarrowing,
): Map<string, number[]> {
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  if (!slots) return new Map()
  // One scan, one extent, shared by every instance's ctx.
  const rStart = slots.cells.startTime(stimulusId, participantId)
  const rEnd = slots.cells.endTime(stimulusId, participantId)
  const scopeDurationMs = coveredLength(spans, rEnd)

  type ActiveInstance = {
    inst: MetricInstance
    onFixation: NonNullable<MetricRecipe<any, any>['onFixation']>
    /** Declared membership; a span is one window. See MetricRecipe.windowMembership. */
    ownWindowOnly: boolean
    /** See MetricRecipe.firstSpanOnly. */
    firstSpanOnly: boolean
    finalize: NonNullable<MetricRecipe<any, any>['finalize']>
    rawShape: OutputShape
    acc: any
    ctx: InitCtx<Record<string, unknown>>
  }

  const results = new Map<string, number[]>()
  const active: ActiveInstance[] = []
  for (const inst of instances) {
    if (inst.projection.kind === 'windowed') continue
    const recipe = getRecipe(inst.baseId)
    if (!recipe) continue
    // Category-vector recipes iterate every segment and event-vector ones the
    // occurrence stream, not the fixation index, so they can't join this pass.
    // Each computes via the single path against the same raw cache, so
    // batch==single holds by construction.
    if (recipe.scanSource === 'categories' || recipe.scanSource === 'events') {
      results.set(
        inst.id,
        runSingleWindow(recipe, inst, { engine, stimulusId, participantId, spans, aoiSelectionId }),
      )
      continue
    }
    // Group-shape recipes expose no trio; they own their evaluation.
    const { init, onFixation, finalize } = recipe
    if (!init || !onFixation || !finalize) continue
    // Same cache as runSingleWindow — only the misses join the scan.
    const cached = cacheGetRaw(engine, inst, stimulusId, participantId, spans, aoiSelectionId)
    if (cached) {
      results.set(inst.id, cached)
      continue
    }
    // axisSlotCount 0: axis-scanning recipes were delegated above, so nothing
    // here indexes a per-type or per-channel vector. The summary statistic,
    // though, is NOT constant across the batch — the aoi-vector duration
    // metrics summarize samples too, and a `pick-aoi · median` instance must
    // collapse by median here exactly as on the single path, or it poisons
    // the statistic-keyed raw cache.
    const ctx = scanCtx(recipe, inst, slots, scopeDurationMs, 0, scopeVisibility(slots, inst, participantId, spans, rEnd))
    active.push({
      inst, onFixation, finalize, rawShape: recipe.rawShape, acc: init(ctx), ctx,
      ownWindowOnly: recipe.windowMembership === 'own',
      firstSpanOnly: recipe.firstSpanOnly === true,
    })
  }
  if (active.length === 0) return results

  const { cells } = slots
  const { startIndex: fStart, endIndex: fEnd } = cells.fixationRange(stimulusId, participantId)
  const fixIdx = cells.fixationIndex
  const startMs = cells.startMs
  const endMs = cells.endMs
  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { frame, fixEvent } = makeScanCursor(hitSlots, hitMs)
  const reader = new CellHitReader(slots, stimulusId, participantId, hitSlots, hitMs)
  let index = 0
  // Fixations ascend by start: a span's scan starts at the first fixation not
  // ended before it, and the spans ascend, so the cursor never moves back.
  let from = fStart
  for (let w = 0; w < spans.length; w += 2) {
    const spanStart = spans[w]
    const spanEnd = spans[w + 1]
    const span = w / 2
    while (from < fEnd && endMs[fixIdx[from]] < spanStart) from++
    for (let k = from; k < fEnd; k++) {
      const i = fixIdx[k]
      const start = startMs[i]
      const end = endMs[i]
      if (start > spanEnd) break
      if (!segmentInRange(start, end, spanStart, spanEnd, rStart, rEnd)) continue

      const duration = end - start
      const midInScope = fillWindowFrame(frame, start, end, spanStart, spanEnd, span)
      // KEEP IN SYNC with scanAccumulator: hits as the union per unit, clipped
      // to the frame; a missing unit leaves numerator and denominator.
      if (!reader.read(fixEvent, i, frame.start, frame.end)) continue
      fixEvent.start = start
      fixEvent.duration = duration
      fixEvent.index = index
      for (const a of active) {
        if (a.ownWindowOnly && !midInScope) continue
        if (a.firstSpanOnly && span > 0) continue
        a.onFixation(a.acc, fixEvent, a.ctx)
      }
      index++
    }
  }

  for (const a of active) {
    const raw = a.finalize(a.acc, slots, a.ctx)
    maskAbsent(a.rawShape, raw, slots, participantId)
    cacheSetRaw(engine, a.inst, stimulusId, participantId, spans, raw, aoiSelectionId)
    results.set(a.inst.id, raw)
  }
  return results
}
