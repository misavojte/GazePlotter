import { UNIT_MISSING, UNIT_ON_MEDIUM, UNIT_OUTSIDE, type CellBlock } from './cellBlock'

/** `RowHits.label` of a unit in no AOI while on the medium. */
export const NO_AOI = -1
/** `RowHits.label` of a unit off the picture or video (or before or after the video) whose rest outweighs its AOIs. */
export const OUTSIDE = -2
/** `RowHits.label` of a unit with no gaze point where an outline must judge it: in no measure, no sequence and no plot. */
export const MISSING = -3

/**
 * Item (part id) to AOI slots on a stimulus: item i counts in
 * slots[start[i] .. start[i + 1]). No -1 entries. `judgesPoints`: an outline
 * counts on the stimulus, so a fixation without a gaze point cannot be
 * judged there (it reads as not mapped, else as on the medium).
 */
export interface ItemSlots {
  readonly start: Uint32Array
  readonly slots: Int32Array
  readonly judgesPoints: boolean
}

/**
 * Item slots from one primary slot per item (-1: none) and, per primary
 * slot, the extra slots that also count it (the AOIs that keep it). Each
 * item lists its primary slot first, then those, in catalog order.
 */
export function itemSlotsOf(primary: Int32Array, keptIn: readonly (readonly number[])[] | null, judgesPoints = false): ItemSlots {
  const n = primary.length
  const start = new Uint32Array(n + 1)
  for (let i = 0; i < n; i++) {
    const p = primary[i]
    start[i + 1] = start[i] + (p < 0 ? 0 : 1 + (keptIn?.[p]?.length ?? 0))
  }
  const slots = new Int32Array(start[n])
  for (let i = 0; i < n; i++) {
    const p = primary[i]
    if (p < 0) continue
    let at = start[i]
    slots[at++] = p
    for (const c of keptIn?.[p] ?? []) slots[at++] = c
  }
  return { start, slots, judgesPoints }
}

/** Item slots through a slot table (catalog slot to new slot, -1 drops). */
export function mapItemSlots(m: ItemSlots, to: Int32Array): ItemSlots {
  const n = m.start.length - 1
  const start = new Uint32Array(n + 1)
  for (let i = 0; i < n; i++) {
    let k = 0
    for (let j = m.start[i]; j < m.start[i + 1]; j++) if (m.slots[j] < to.length && to[m.slots[j]] >= 0) k++
    start[i + 1] = start[i] + k
  }
  const slots = new Int32Array(start[n])
  let at = 0
  for (let j = 0; j < m.slots.length; j++) {
    const s = m.slots[j]
    if (s < to.length && to[s] >= 0) slots[at++] = to[s]
  }
  return { start, slots, judgesPoints: m.judgesPoints }
}

/** Whether `item` counts in `slot`. */
export function countsIn(m: ItemSlots, item: number, slot: number): boolean {
  if (item < 0 || item + 1 >= m.start.length) return false
  for (let j = m.start[item]; j < m.start[item + 1]; j++) if (m.slots[j] === slot) return true
  return false
}

/**
 * Reads one unit of a block under a slot map: the union per unit of the
 * unit's hit intervals, per slot. Hits are clipped to [lo, hi) (a window,
 * or the unit itself when unbounded). A whole-unit hit covers [lo, hi).
 *
 * After `resolve`:
 * - `slots[0 .. count)`: the slots the unit hits inside [lo, hi), ascending
 *   by first appearance, each once; `ms[k]` is slot k's hit time there.
 * - `restMs`: the unit's time in [lo, hi) in no slot, in every state (a
 *   unit with no hit has the whole span).
 * - `state`: on, Outside or missing: the reason byte. Only `RowHits` and
 *   `CellHitReader` read it; every other consumer reads `label`.
 * - `pairs`: flat (slotA, slotB) pairs, slotA < slotB, of slots whose hit
 *   intervals intersect with positive length: overlap. A whole hit is
 *   [lo, hi). Each slot's intervals are merged first, so two marks of one
 *   slot are never a pair, and a pass from one slot to the next on abutting
 *   intervals (a split) is not one either. Empty: the unit is a partition.
 * - `label`: the state held longest, read only on a partition. The slot
 *   with the longest hit time, ties to the slot whose first interval starts
 *   earlier. When `restMs` is strictly longer, or there is no hit, the rest's
 *   code: {@link OUTSIDE} for an Outside unit, else {@link NO_AOI}; with no
 *   hit, {@link MISSING} for a missing unit.
 *
 * One instance is reused across millions of units; nothing is allocated per
 * unit once its scratch has grown.
 */
export class RowHits {
  readonly slots: number[] = []
  readonly ms: number[] = []
  count = 0
  restMs = 0
  state = UNIT_ON_MEDIUM
  label = NO_AOI
  /**
   * Whether the last row had a partial hit (a moving outline's interval). Without
   * one, its hits do not depend on the clip beyond its length: each slot's ms
   * and the rest are the clipped span or 0, its slots and label stay.
   */
  partial = false
  readonly pairs: number[] = []
  // Parallel to `slots`: the start of the slot's first hit interval.
  private readonly first: number[] = []
  // Scratch intervals: slot, start, end.
  private iSlot = new Int32Array(16)
  private iA = new Float64Array(16)
  private iB = new Float64Array(16)

  /** Resolves `row` of `block` (or a row without a block: none). */
  resolve(block: CellBlock | null, row: number, itemSlots: ItemSlots, lo: number, hi: number, unitStart: number, unitEnd: number): void {
    const span = hi > lo ? hi - lo : 0
    this.count = 0
    this.label = NO_AOI
    this.slots.length = 0
    this.ms.length = 0
    this.first.length = 0
    this.pairs.length = 0
    const state = block?.state ? block.state[row] : UNIT_ON_MEDIUM
    this.state = state === UNIT_MISSING && !itemSlots.judgesPoints ? UNIT_ON_MEDIUM : state
    this.partial = false
    if (!block) {
      this.restMs = span
      return
    }
    const { start, slots } = itemSlots
    const items = start.length - 1
    const e0 = block.rowOffsets[row]
    const e1 = block.rowOffsets[row + 1]
    let partial = false
    for (let e = e0; e < e1; e++) {
      const item = block.entryItem[e]
      if (item >= items) continue
      const j1 = start[item + 1]
      if (start[item] === j1) continue
      if (Number.isNaN(block.entryT0[e])) {
        for (let j = start[item]; j < j1; j++) this.addWhole(slots[j], span, lo)
      } else {
        partial = true
      }
    }
    this.partial = partial
    const whole = this.count
    const merged = partial ? this.addPartials(block, e0, e1, itemSlots, lo, hi, unitStart, unitEnd) : 0
    this.findPairs(merged, whole, lo, hi)
    const rest = this.state === UNIT_OUTSIDE ? OUTSIDE : NO_AOI
    if (this.count > 0) {
      // A whole hit fills [lo, hi): nothing is left over then.
      let covered = 0
      if (!partial) covered = span
      else covered = this.coveredMs(block, e0, e1, itemSlots, lo, hi)
      this.restMs = Math.max(0, span - covered)
      let best = 0
      for (let k = 1; k < this.count; k++) {
        if (this.ms[k] > this.ms[best] || (this.ms[k] === this.ms[best] && this.first[k] < this.first[best])) best = k
      }
      this.label = this.restMs > this.ms[best] ? rest : this.slots[best]
    } else {
      this.restMs = span
      this.label = this.state === UNIT_MISSING ? MISSING : rest
    }
  }

  private addWhole(slot: number, span: number, lo: number): void {
    for (let k = 0; k < this.count; k++) {
      if (this.slots[k] === slot) {
        this.ms[k] = span
        return
      }
    }
    this.slots.push(slot)
    this.ms.push(span)
    this.first.push(lo)
    this.count++
  }

  /**
   * Partial intervals per slot, merged where they overlap, for slots with no
   * whole hit. Leaves the merged intervals of those slots at the front of the
   * scratch and returns how many there are.
   */
  private addPartials(block: CellBlock, e0: number, e1: number, itemSlots: ItemSlots, lo: number, hi: number, unitStart: number, unitEnd: number): number {
    const { start, slots } = itemSlots
    const items = start.length - 1
    let m = 0
    for (let e = e0; e < e1; e++) {
      if (Number.isNaN(block.entryT0[e])) continue
      const item = block.entryItem[e]
      if (item >= items) continue
      const a = Math.max(block.entryT0[e], lo, unitStart)
      const b = Math.min(block.entryT1[e], hi, unitEnd)
      if (!(b > a)) continue
      // One interval per slot the item counts in; the merge below takes their union per slot.
      for (let j = start[item]; j < start[item + 1]; j++) {
        const slot = slots[j]
        if (m === this.iSlot.length) this.grow()
        // Insertion by (slot, start): a unit holds a handful of entries.
        let at = m++
        while (at > 0 && (this.iSlot[at - 1] > slot || (this.iSlot[at - 1] === slot && this.iA[at - 1] > a))) {
          this.iSlot[at] = this.iSlot[at - 1]
          this.iA[at] = this.iA[at - 1]
          this.iB[at] = this.iB[at - 1]
          at--
        }
        this.iSlot[at] = slot
        this.iA[at] = a
        this.iB[at] = b
      }
    }
    // Merged intervals are written back from index 0: `w` never passes the read index `k`.
    let w = 0
    for (let k = 0; k < m; ) {
      const slot = this.iSlot[k]
      let known = false
      for (let j = 0; j < this.count; j++) if (this.slots[j] === slot) known = true
      const first = this.iA[k]
      let start = first
      let end = this.iB[k]
      let total = 0
      for (k++; k < m && this.iSlot[k] === slot; k++) {
        if (this.iA[k] <= end) end = Math.max(end, this.iB[k])
        else {
          total += end - start
          if (!known) w = this.keep(w, slot, start, end)
          start = this.iA[k]
          end = this.iB[k]
        }
      }
      total += end - start
      if (!known) {
        w = this.keep(w, slot, start, end)
        this.slots.push(slot)
        this.ms.push(total)
        this.first.push(first)
        this.count++
      }
    }
    return w
  }

  private keep(w: number, slot: number, a: number, b: number): number {
    this.iSlot[w] = slot
    this.iA[w] = a
    this.iB[w] = b
    return w + 1
  }

  /**
   * Fills `pairs` from the `merged` partial intervals at the front of the
   * scratch plus the first `whole` slots as [lo, hi): a strict comparison
   * of the stored times, so abutting intervals never pair.
   */
  private findPairs(merged: number, whole: number, lo: number, hi: number): void {
    let n = merged
    for (let k = 0; k < whole; k++) {
      if (n === this.iSlot.length) this.grow()
      n = this.keep(n, this.slots[k], lo, hi)
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.iSlot[i]
        const b = this.iSlot[j]
        if (a === b || !(Math.min(this.iB[i], this.iB[j]) > Math.max(this.iA[i], this.iA[j]))) continue
        const x = a < b ? a : b
        const y = a < b ? b : a
        let known = false
        for (let p = 0; p < this.pairs.length; p += 2) if (this.pairs[p] === x && this.pairs[p + 1] === y) known = true
        if (!known) this.pairs.push(x, y)
      }
    }
  }

  /** The union of every counted hit in [lo, hi), over all slots. */
  private coveredMs(block: CellBlock, e0: number, e1: number, itemSlots: ItemSlots, lo: number, hi: number): number {
    const start = itemSlots.start
    const items = start.length - 1
    let m = 0
    for (let e = e0; e < e1; e++) {
      const item = block.entryItem[e]
      if (item >= items || start[item] === start[item + 1]) continue
      if (Number.isNaN(block.entryT0[e])) return hi > lo ? hi - lo : 0
      const a = Math.max(block.entryT0[e], lo)
      const b = Math.min(block.entryT1[e], hi)
      if (!(b > a)) continue
      if (m === this.iA.length) this.grow()
      let at = m++
      while (at > 0 && this.iA[at - 1] > a) {
        this.iA[at] = this.iA[at - 1]
        this.iB[at] = this.iB[at - 1]
        at--
      }
      this.iA[at] = a
      this.iB[at] = b
    }
    let covered = 0
    for (let k = 0; k < m; ) {
      const start = this.iA[k]
      let end = this.iB[k]
      for (k++; k < m && this.iA[k] <= end; k++) end = Math.max(end, this.iB[k])
      covered += end - start
    }
    return covered
  }

  private grow(): void {
    const n = this.iSlot.length * 2
    const slot = new Int32Array(n)
    slot.set(this.iSlot)
    const a = new Float64Array(n)
    a.set(this.iA)
    const b = new Float64Array(n)
    b.set(this.iB)
    this.iSlot = slot
    this.iA = a
    this.iB = b
  }
}
