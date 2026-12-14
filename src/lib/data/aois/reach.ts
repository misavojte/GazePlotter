import type { CellView } from '../engine/cellView'
import type { Evidence } from '../evidence/types'
import type { EngineMetadata } from '../types'
import type { MediaTable } from '../media/table'
import { HitIndex } from '../hits/hitIndex'
import { MISSING, OUTSIDE, RowHits, type ItemSlots } from '../hits/rowHits'
import { changedParts } from './tracks'
import type { AoiPlan } from './plan'

/**
 * Which fixations a plan (see `plan.ts`) moves, before it is committed. It
 * reads the hit index the metrics read, and a second index built on the
 * decisions after the plan, so a preview never disagrees with the result. A
 * fixation is in an AOI when its hit interval there is not empty (the union
 * per unit).
 */

/** The derived core a reach is measured on. */
export interface HitState {
  cells: CellView
  evidence: Evidence
  hits: HitIndex
  media: MediaTable
}

/** Where one fixation counts: the AOIs it is in (none: No AOI), off the medium, or not judged (left out). */
export type Hit = readonly string[] | 'outside' | 'skip'

/** A resolved fixation as a Hit, naming its AOIs from `names` (the AOI names in slot order). */
export function hitOf(r: RowHits, names: readonly string[]): Hit {
  if (r.label === MISSING) return 'skip'
  if (r.count === 0 && r.label === OUTSIDE) return 'outside'
  const out: string[] = []
  for (let j = 0; j < r.count; j++) {
    const name = names[r.slots[j]]
    if (name !== undefined && !out.includes(name)) out.push(name)
  }
  return out
}

/** The hit index on the decisions after `plan`. */
export function indexAfter(state: HitState, plan: AoiPlan): HitIndex {
  return new HitIndex(state.cells, state.evidence, plan.after.aois, state.media)
}

/**
 * Per AOI slot before the plan, its slot after it (an AOI keeps its id
 * through a rename); -1 when it is gone, or joined into another AOI.
 */
function slotsAfter(before: EngineMetadata, plan: AoiPlan): Int32Array {
  const after = plan.after.aois.parts.slotOf
  return Int32Array.from(before.aois.parts.order, id => (id < after.length ? after[id] : -1))
}

/**
 * The stimuli on which some fixation can count differently after the plan:
 * a part present there counts in another AOI (followed through renames), or
 * in an AOI that goes, or an outline that counts (before or after) changed
 * on a medium its cells read.
 */
export function scopeOf(state: HitState, before: EngineMetadata, plan: AoiPlan, after: HitIndex): number[] {
  const moved = slotsAfter(before, plan)
  const out: number[] = []
  for (let s = 0; s < state.cells.stimuliCount; s++) {
    if (state.cells.stimulusOf(s) !== s) continue
    const a = state.hits.remap(s)
    const b = after.remap(s)
    const parts = new Set([...state.hits.partsOn(s), ...after.partsOn(s)])
    const counted = (part: number) => runOf(a, part) > 0 || runOf(b, part) > 0
    const outlines = !state.hits.sameBlocks(after, s) && Array.from(state.hits.mediaOn(s)).some(m => changedParts(before.aois.tracks, plan.after.aois.tracks, m).some(counted))
    if (outlines || a.judgesPoints !== b.judgesPoints || [...parts].some(part => !sameAfterMove(a, b, moved, part))) out.push(s)
  }
  return out
}

const runOf = (m: ItemSlots, item: number) => (item + 1 < m.start.length ? m.start[item + 1] - m.start[item] : 0)

/** Whether `item` counts in the same AOIs after the plan as before, followed through `moved`. */
function sameAfterMove(a: ItemSlots, b: ItemSlots, moved: Int32Array, item: number): boolean {
  const n = runOf(a, item)
  if (runOf(b, item) !== n) return false
  for (let j = 0; j < n; j++) {
    const to = moved[a.slots[a.start[item] + j]]
    if (to < 0 || to !== b.slots[b.start[item] + j]) return false
  }
  return true
}

/** Calls `visit` for every fixation on `stimuli` with where it counts before and after the plan. */
export function eachFixation(
  state: HitState,
  after: HitIndex,
  stimuli: readonly number[],
  visit: (stimulus: number, row: number, before: RowHits, after: RowHits) => void
): void {
  const { cells, hits } = state
  const before = new RowHits()
  const now = new RowHits()
  for (const s of stimuli) {
    const reuse = hits.sameBlocks(after, s)
    const remapBefore = hits.remap(s)
    const remapAfter = after.remap(s)
    for (const p of cells.participantItems) {
      const { startIndex, endIndex } = cells.fixationRange(s, p)
      if (endIndex <= startIndex) continue
      const blockBefore = hits.block(s, p)
      const blockAfter = reuse ? blockBefore : after.block(s, p)
      const r0 = cells.rowStart(s, p)
      for (let k = startIndex; k < endIndex; k++) {
        const row = cells.fixationIndex[k]
        const t0 = cells.startMs[row]
        const t1 = cells.endMs[row]
        before.resolve(blockBefore, row - r0, remapBefore, t0, t1, t0, t1)
        now.resolve(blockAfter, row - r0, remapAfter, t0, t1, t0, t1)
        visit(s, row, before, now)
      }
    }
  }
}

export interface AoiReach {
  /** The stimuli on which some fixation can count differently. */
  stimuli: number[]
  /**
   * Per AOI with a change, named as after the plan (as before, for an AOI
   * that goes or is joined into another): the fixations it gains and loses,
   * as evidence rows, ascending. A rename alone moves nothing; a join is
   * the gains of the AOI that stays and the losses of those joined into it.
   */
  aois: Map<string, { gained: Uint32Array; lost: Uint32Array }>
}

/** Which fixations each AOI gains and loses under `plan`. */
export function reachOf(state: HitState, before: EngineMetadata, plan: AoiPlan): AoiReach {
  const after = indexAfter(state, plan)
  const stimuli = scopeOf(state, before, plan, after)
  const moved = slotsAfter(before, plan)
  const namesAfter = plan.after.aois.list.map(e => e.name)
  const gained: number[][] = namesAfter.map(() => [])
  const lostAfter: number[][] = namesAfter.map(() => [])
  const lostGone = new Map<number, number[]>()
  eachFixation(state, after, stimuli, (_s, row, was, now) => {
    for (let j = 0; j < now.count; j++) {
      const slot = now.slots[j]
      let had = false
      for (let i = 0; i < was.count && !had; i++) had = moved[was.slots[i]] === slot
      if (!had) gained[slot].push(row)
    }
    for (let i = 0; i < was.count; i++) {
      const to = moved[was.slots[i]]
      if (to < 0) {
        const list = lostGone.get(was.slots[i]) ?? []
        list.push(row)
        lostGone.set(was.slots[i], list)
        continue
      }
      let has = false
      for (let j = 0; j < now.count && !has; j++) has = now.slots[j] === to
      if (!has) lostAfter[to].push(row)
    }
  })
  const rows = (list: readonly number[]) => Uint32Array.from(list).sort()
  const aois = new Map<string, { gained: Uint32Array; lost: Uint32Array }>()
  namesAfter.forEach((name, slot) => {
    if (gained[slot].length > 0 || lostAfter[slot].length > 0) aois.set(name, { gained: rows(gained[slot]), lost: rows(lostAfter[slot]) })
  })
  for (const [slot, list] of lostGone) aois.set(before.aois.parts.itemName[before.aois.parts.order[slot]], { gained: new Uint32Array(0), lost: rows(list) })
  return { stimuli, aois }
}
