import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { CellView } from '$lib/data/engine/cellView'
import { getAllCategories } from '$lib/data/engine'
import type { PartTable } from '$lib/data/parts/table'
import type { ColouredItemView } from '$lib/data/types'
import type { MetricRecipe, ScanSource } from './dsl'

/**
 * THE canonical eye-movement-type axis: the eye-movement type items, in the
 * library's order. The ORDER CONTRACT between category-vector recipes, whose
 * finalize vector is indexed by it, the `pick-category` projection, which
 * resolves names against it, and every consumer labeling per-type values. A
 * segment's category is a part; it counts for `categories.partItem[part]`.
 */
export function categoryGroups(engine: DataEngine): ColouredItemView[] {
  return getAllCategories(engine)
}

/** The axis's display names, in `categoryGroups` order. */
export function categoryGroupNames(engine: DataEngine): string[] {
  return categoryGroups(engine).map(g => g.name)
}

/**
 * `idx[k]` for `k ∈ [start, end)` yields segment indices; `catSlots[k]`, when
 * non-null, is that segment's type slot on the canonical axis. Always typed
 * arrays, so the hot loops stay monomorphic regardless of source.
 */
export interface ScanIndexRange {
  idx: Uint32Array
  start: number
  end: number
  /** Per-`k` type slots — non-null exactly for `scanSource: 'categories'`. */
  catSlots: Int16Array | null
  /** `categoryGroups(engine).length` for category scans, else 0. */
  categorySlotCount: number
}

/**
 * Default (`scanSource` unset): the cell view's prebuilt fixation index: zero
 * extra work, no type axis.
 *
 * `'categories'`: EVERY segment in range, each carrying its type slot. Segment
 * order, and so time order, is preserved, keeping downstream early-breaks and
 * window sweeps valid. Runs on cache misses only.
 */
export function resolveScanIndex(
  recipe: MetricRecipe<any, any>,
  engine: DataEngine,
  cells: CellView,
  stimulusId: number,
  participantId: number,
): ScanIndexRange {
  if (recipe.scanSource !== 'categories') {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantId)
    return {
      idx: cells.fixationIndex,
      start: startIndex,
      end: endIndex,
      catSlots: null,
      categorySlotCount: 0,
    }
  }

  const table = engine.metadata?.categories
  // Category part → slot of its item on the canonical axis.
  const slotOfId = new Int16Array(table?.partIds ?? 0).fill(-1)
  if (table) for (let p = 0; p < slotOfId.length; p++) if (table.isPart(p)) slotOfId[p] = table.slotOf[table.partItem[p]] ?? -1
  const slotCount = table?.order.length ?? 0

  const { startIndex, endIndex } = cells.range(stimulusId, participantId)
  const category = cells.category
  const count = endIndex - startIndex
  const idx = new Uint32Array(count)
  const catSlots = new Int16Array(count)
  for (let k = 0; k < count; k++) {
    const i = startIndex + k
    idx[k] = i
    const cat = category[i]
    catSlots[k] = cat >= 0 && cat < slotOfId.length ? slotOfId[cat] : -1
  }
  return { idx, start: 0, end: count, catSlots, categorySlotCount: slotCount }
}

/**
 * These results depend on the category table (a MERGE fold or rename changes
 * the type axis), state the hit-keyed bucket cannot see, unlike AOI edits,
 * which ride the slot signatures. Empty for every other recipe, so category
 * edits never evict fixation-metric entries. Built once per table: a
 * PartTable is immutable (every edit makes a new one), so its identity is the
 * token's version and the cache can intern the one string.
 */
export function categoryCacheToken(engine: DataEngine, scanSource: ScanSource | undefined): string {
  if (scanSource !== 'categories') return ''
  const table = engine.metadata?.categories
  if (!table) return 'c||'
  let token = _categoryTokens.get(table)
  if (token === undefined) {
    // '\x1f' separators (the slotSignatures convention): displayed names are
    // free text, so a typable delimiter could make two tables collide.
    const items = Array.from(table.order, id => `${id}\x1f${table.itemName[id] ?? ''}`).join('\x1f')
    // Membership moves the axis too: each part's item.
    token = `c${items}|${table.partItem.join(',')}|`
    _categoryTokens.set(table, token)
  }
  return token
}
const _categoryTokens = new WeakMap<PartTable, string>()
