import type { AoiNarrowing } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import type { MediaTable } from '$lib/data/media/table'
import { NONE } from '$lib/data/parts/table'
import type { CellView } from '$lib/data/engine/cellView'
import type { HitIndex } from '$lib/data/hits/hitIndex'
import { UNIT_OUTSIDE } from '$lib/data/hits/cellBlock'
import { videoWindowUs } from '$lib/data/hits/outlineTracks'
import { mapItemSlots, MISSING, RowHits, type ItemSlots } from '$lib/data/hits/rowHits'
import { OUTSIDE_TREATMENT, type ColouredItemView, type EngineMetadata } from '$lib/data/types'
import { PART_DRAWN } from '$lib/data/aois/table'
import { pairRange } from '$lib/data/aois/tracks'
import { shownSpans, UNTIL_END_US } from '$lib/data/aois/outlines'
import { US_PER_MS } from '$lib/data/evidence/store'
import { maskSlots, type AoiSlotInfo, type FixationEvent, type MetricNeed, type MetricRecipe, type OutputShape, type VisibleSpans } from './dsl'
import type { MetricInstance } from '../instances'
import { instanceNeeds } from '../filters'
import { memoKeyed } from '$lib/shared/memo'

/**
 * The scan-side superset of `AoiSlotInfo` (dsl.ts): the layout PLUS what a
 * scan needs to read hits as slots. Results and recipe contexts carry the
 * plain one; scans carry this.
 */
export interface ResolvedAoiSlots {
  cells: CellView
  hits: HitIndex
  stimulusId: number
  totalSlots: number
  noAoiSlot: number
  outsideSlot: number
  anyFixationSlot: number
  /** The non-AOI slots that hold values (`AoiSlotInfo.entries`). */
  entries: readonly number[]
  aoiLookup: Map<number, number>
  /**
   * Hit item → plot slots (none: counts in no AOI, or out of selection):
   * the stimulus's remap composed with this plot's narrowing.
   */
  itemToSlot: ItemSlots
  /** The media the stimulus's cells read, and the hit index's media table. */
  media: MediaTable
  /** Per participant item, its plot slots without a value ({@link absentSlots}), found on first ask. */
  absent: Map<number, Int32Array>
}

/**
 * Memoized on the frozen array `getAois` returns: that reference is stable per
 * (cell view, stimulusId, epoch, aoiSelectionId), the inputs slots derive
 * from, so the array identity is the invalidation token. The hit version
 * ({@link HitIndex.versionOf}) rides in the check: a counting switch that
 * leaves names alone still rebuilds the table, and so does a recount landing,
 * which moves the Outside gate (`entries`, `absent`).
 *
 * Out-of-selection AOIs map to -1 → No AOI in the scan: the compute-honest
 * reduced alphabet, at zero scan cost.
 */
const _slotsCache = new WeakMap<readonly ColouredItemView[], { slots: ResolvedAoiSlots; version: number }>()

export function buildAoiSlots(engine: DataEngine, stimulusId: number, aoiSelectionId?: AoiNarrowing): ResolvedAoiSlots | null {
  const cells = engine.cells
  const hits = engine.hits
  const meta = engine.metadata
  if (!cells || !hits || !meta) return null
  const aoiList = getAois(engine, stimulusId, aoiSelectionId)
  const version = hits.versionOf(stimulusId)
  const hit = _slotsCache.get(aoiList)
  if (hit && hit.slots.cells === cells && hit.slots.hits === hits && hit.version === version) return hit.slots

  const aoiCount = aoiList.length
  const aoiLookup = new Map<number, number>()
  for (let i = 0; i < aoiCount; i++) aoiLookup.set(aoiList[i].id, i)

  // AOI slot (each listed AOI's id) → plot slot, then part → AOI slot through the remap.
  const toPlot = new Int32Array(meta.aois.parts.order.length).fill(-1)
  aoiList.forEach((aoi, i) => {
    if (aoi.id >= 0 && aoi.id < toPlot.length) toPlot[aoi.id] = i
  })
  const itemToSlot = mapItemSlots(hits.remap(stimulusId), toPlot)

  const slots: ResolvedAoiSlots = {
    cells,
    hits,
    stimulusId,
    totalSlots: aoiCount + 3,
    noAoiSlot: aoiCount,
    outsideSlot: aoiCount + 1,
    anyFixationSlot: aoiCount + 2,
    // Outside holds values where some cell can tell it (`HitIndex.outsideKnown`).
    entries: hits.outsideKnown(stimulusId) ? [aoiCount, aoiCount + 1] : [aoiCount],
    aoiLookup,
    itemToSlot,
    media: meta.media,
    absent: new Map(),
  }
  _slotsCache.set(aoiList, { slots, version })
  return slots
}

/** A non-AOI entry of a result as plots draw it: No AOI (the AOI layer's id -1) or Outside the stimulus (-2). */
export interface NonAoiEntry {
  slot: number
  id: -1 | -2
  name: string
  color: string
}

/** The result's non-AOI entries in order, none under `hide` ("AOIs only"). */
export function nonAoiEntries(meta: Pick<EngineMetadata, 'noAoiTreatment'>, slots: AoiSlotInfo, hide: boolean): NonAoiEntry[] {
  if (hide) return []
  return slots.entries.map(slot => {
    const outside = slot === slots.outsideSlot
    const { displayedName, color } = outside ? OUTSIDE_TREATMENT : meta.noAoiTreatment
    return { slot, id: outside ? -2 : -1, name: displayedName, color }
  })
}

const NO_SLOTS = new Int32Array(0)

/**
 * Presence per cell: the plot slots with no value on one participant's cell,
 * ascending. An AOI the stimulus shows whose parts are all absent from the
 * medium the cell reads (an AOI that counts outlines drawn only on another
 * participant's screen) has no value there, never 0; Outside has none on a
 * cell that cannot tell it (`HitIndex.outsideKnown`), so it is absent, not 0,
 * also where no cell of the stimulus can (a matrix mean then reads the 1.11
 * cells). Where nobody knows where the picture lay (`HitIndex.placeUnknown`),
 * neither has an AOI that counts outlines, nor No AOI. Empty on a cell that
 * tells Outside, of a stimulus whose cells all read one medium.
 */
export function absentSlots(resolved: ResolvedAoiSlots, participantId: number): Int32Array {
  const { cells, hits, stimulusId, itemToSlot, noAoiSlot, outsideSlot } = resolved
  const p = cells.participantOf(participantId)
  const known = resolved.absent.get(p)
  if (known) return known
  const m = cells.mediumOf(stimulusId, p)
  const media = hits.mediaOn(stimulusId)
  const gone = new Set<number>()
  if (media.length > 1 || (media.length === 1 && media[0] !== m)) {
    const present = new Uint8Array(resolved.totalSlots)
    for (const part of hits.cellPartsOn(stimulusId, p)) for (let j = itemToSlot.start[part] ?? 0; j < (itemToSlot.start[part + 1] ?? 0); j++) present[itemToSlot.slots[j]] = 1
    for (let slot = 0; slot < noAoiSlot; slot++) if (!present[slot]) gone.add(slot)
  }
  if (isUnjudged(resolved, p)) {
    for (const part of hits.cellPartsOn(stimulusId, p)) {
      if (hits.aois.parts.partKind[part] !== PART_DRAWN) continue
      for (let j = itemToSlot.start[part] ?? 0; j < (itemToSlot.start[part + 1] ?? 0); j++) gone.add(itemToSlot.slots[j])
    }
    gone.add(noAoiSlot)
  }
  if (!hits.outsideKnown(stimulusId, p)) gone.add(outsideSlot)
  const out = gone.size > 0 ? Int32Array.from(gone).sort() : NO_SLOTS
  resolved.absent.set(p, out)
  return out
}

/** Whether a raw result of `shape` is by AOI slot: an AOI vector (one value per slot) or an AOI pair matrix (a row and a column per slot). */
export const isBySlot = (shape: OutputShape): boolean => shape === 'aoi-vector' || shape === 'aoi-pair-matrix'

/** Whether outlines count among the AOIs and nobody knows where the cell's picture lay: no fixation of it can be told its AOI. */
export const isUnjudged = (resolved: ResolvedAoiSlots, participantId: number): boolean => resolved.itemToSlot.judgesPoints && resolved.hits.placeUnknown(resolved.stimulusId, participantId)

/**
 * Takes what one participant's cell cannot tell out of a raw result of
 * `recipe`: the slots without a value ({@link absentSlots}, {@link maskSlots}),
 * and where no fixation can be told its AOI, what the recipe makes of all of
 * them together (`MetricRecipe.restsOnAois`).
 */
export function maskAbsent(recipe: Pick<MetricRecipe<never, never>, 'rawShape' | 'restsOnAois'>, values: number[], resolved: ResolvedAoiSlots, participantId: number): void {
  const { rawShape } = recipe
  if (isBySlot(rawShape)) maskSlots(rawShape, values, absentSlots(resolved, participantId))
  if (!recipe.restsOnAois || !isUnjudged(resolved, participantId)) return
  if (rawShape === 'scalar') values.fill(Number.NaN)
  else values[resolved.anyFixationSlot] = Number.NaN
}

/** Answers kept per hit index: enough for every stimulus and AOI selection a workspace shows. */
const HITS_MEMO_SIZE = 64

/**
 * The numeric key of an answer on the hits: the stimulus's hit version
 * ({@link HitIndex.versionOf}), so an answer goes stale with its hits, then
 * `head`, then the shown AOI ids in slot order.
 */
function hitsKey(resolved: ResolvedAoiSlots, head: readonly number[]): Float64Array {
  const key = new Float64Array(1 + head.length + resolved.aoiLookup.size)
  key[0] = resolved.hits.versionOf(resolved.stimulusId)
  key.set(head, 1)
  let k = 1 + head.length
  for (const id of resolved.aoiLookup.keys()) key[k++] = id
  return key
}

/**
 * Overlap answers by hit index, then by (stimulus, shown AOI ids in slot
 * order): what the answer reads, so a colour or name edit, which renews the
 * AOI list and its slots, never reruns the pass. Kept while the stimulus's
 * hits and remap stand.
 */
const overlapsOnHits = memoKeyed<HitIndex, Uint32Array>(HITS_MEMO_SIZE)

/**
 * The shown AOIs that share fixations on the stimulus, as (slotA, slotB,
 * fixations) triples with slotA < slotB, most fixations first: empty when
 * the shown set is a partition there. Every fixation of every participant
 * counts, over the whole recording, under the plot's own slot map; the
 * participant filter and the time range never enter. Two slots share a
 * fixation when their hit intervals intersect with positive length
 * ({@link RowHits.pairs}). Computed on first ask, then kept until the
 * stimulus's hits or remap change.
 */
export function aoiOverlaps(resolved: ResolvedAoiSlots): Uint32Array {
  const { cells, hits, stimulusId, itemToSlot, noAoiSlot } = resolved
  return overlapsOnHits(hits, hitsKey(resolved, [stimulusId]), () => {
    const rh = new RowHits()
    const counts = new Map<number, number>()
    // A pair needs two slots on a row: two hit entries, or one item that
    // counts in two AOIs. Without such an item, a row with fewer than two
    // entries (most fixations) is passed over unread.
    let fans = false
    for (let item = 0; item + 1 < itemToSlot.start.length && !fans; item++) fans = itemToSlot.start[item + 1] - itemToSlot.start[item] > 1
    const fewest = fans ? 1 : 2
    for (const p of cells.participantItems) {
      const block = hits.block(stimulusId, p)
      if (!block) continue
      const r0 = cells.rowStart(stimulusId, p)
      const { startIndex, endIndex } = cells.fixationRange(stimulusId, p)
      for (let f = startIndex; f < endIndex; f++) {
        const row = cells.fixationIndex[f]
        if (block.rowOffsets[row - r0 + 1] - block.rowOffsets[row - r0] < fewest) continue
        const a = cells.startMs[row]
        const b = cells.endMs[row]
        rh.resolve(block, row - r0, itemToSlot, a, b, a, b)
        const pairs = rh.pairs
        for (let k = 0; k < pairs.length; k += 2) {
          const pair = pairs[k] * noAoiSlot + pairs[k + 1]
          counts.set(pair, (counts.get(pair) ?? 0) + 1)
        }
      }
    }
    const pairs = [...counts.keys()].sort((x, y) => (counts.get(y) ?? 0) - (counts.get(x) ?? 0) || x - y)
    const overlaps = new Uint32Array(pairs.length * 3)
    pairs.forEach((pair, i) => {
      overlaps[i * 3] = Math.floor(pair / noAoiSlot)
      overlaps[i * 3 + 1] = pair % noAoiSlot
      overlaps[i * 3 + 2] = counts.get(pair) ?? 0
    })
    return overlaps
  })
}

/** When the shown AOIs are visible on one medium of a stimulus, and which ones nobody can say. */
export interface AoiVisibility {
  /** By AOI slot, in cell time; an unknown slot has none. */
  spans: VisibleSpans
  /** The AOI slots whose visibility is unknown, ascending. */
  unknown: Uint32Array
}

/** Visibility answers by hit index, keyed like {@link overlapsOnHits} and by medium. */
const visibilityOnHits = memoKeyed<HitIndex, AoiVisibility>(HITS_MEMO_SIZE)

/**
 * When each shown AOI is visible to a cell that reads `medium` (NONE: a
 * cell without one): the union over its counting parts there of when each is
 * visible, never saved. On a still medium (no clock) every AOI is visible
 * for the whole trial. On a video, a drawn part is visible outside the
 * hidden spans of its outlines on that medium (an outline is present before
 * its first key: only hidden spans hide it), on the cell clock, while the
 * video shows ({@link videoWindowUs}, the window hits are counted in). An
 * outline shows its own AOI whatever that AOI counts (a vendor AOI file's
 * outlines give the shown time of an AOI counted by the export's marks); a
 * part counted from a file says nothing about when it shows, so an AOI with
 * only such parts on the medium has unknown visibility. The same
 * remap as the hits, under the plot's narrowing, so categories that keep an
 * AOI see its parts. Kept until the stimulus's hits or remap change, like
 * {@link aoiOverlaps}: an outline, hidden span or clock edit rebuilds the hits.
 */
export function aoiVisibility(resolved: ResolvedAoiSlots, medium: number): AoiVisibility {
  const { hits, stimulusId, itemToSlot, aoiLookup } = resolved
  const shown = resolved.media.shown(medium, NONE, null)
  // The video's end reads its file's length, which a measurement may fill in without a recount.
  const key = hitsKey(resolved, [stimulusId, medium, shown ? 1 : 0, shown?.lengthUs ?? Number.NaN])
  return visibilityOnHits(hits, key, () => {
    const n = aoiLookup.size
    const raw: number[][] = Array.from({ length: n }, () => [])
    const unknown = new Set<number>()
    if (!shown?.timed) {
      for (const spans of raw) spans.push(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)
    } else {
      const { tracks, parts } = hits.aois
      const [from, end] = videoWindowUs(shown).map(us => us / US_PER_MS)
      const scope = resolved.cells.stimulusOf(stimulusId)
      const slotsOf = (part: number): number[] => {
        const out: number[] = []
        for (let j = itemToSlot.start[part] ?? 0; j < (itemToSlot.start[part + 1] ?? 0); j++) out.push(itemToSlot.slots[j])
        return out
      }
      const onMedium = hits.partsOnMedium(stimulusId, medium)
      // Each AOI's shown time from its outlines here, whatever it counts: a vendor AOI file's outlines tell when an AOI counted by the export's marks shows.
      const shownOf = new Map<number, number[]>()
      for (const part of onMedium) {
        if (parts.partKind[part] !== PART_DRAWN) continue
        const aoi = parts.itemOf(scope, part)
        const into = shownOf.get(aoi) ?? []
        const [r0, r1] = pairRange(tracks, medium, part)
        for (let r = r0; r < r1; r++) {
          const spans = shownSpans(tracks[r].outline.hidden)
          for (let k = 0; k < spans.length; k += 2) {
            const a = Math.max(from, spans[k] / US_PER_MS)
            const b = Math.min(end, spans[k + 1] >= UNTIL_END_US ? Number.POSITIVE_INFINITY : spans[k + 1] / US_PER_MS)
            if (b > a) into.push(a, b)
          }
        }
        shownOf.set(aoi, into)
        // An outline shows where it counts, and on its own AOI's row.
        const own = aoiLookup.get(aoi)
        for (const slot of own === undefined ? slotsOf(part) : [...slotsOf(part), own]) raw[slot]?.push(...into)
      }
      // A file's mark says nothing about when it shows: it takes its own AOI's outlines here, and without them its slots are unknown.
      for (const part of onMedium) {
        if (parts.partKind[part] === PART_DRAWN) continue
        const shownHere = shownOf.get(parts.itemOf(scope, part))
        for (const slot of slotsOf(part)) {
          if (shownHere) raw[slot]?.push(...shownHere)
          else unknown.add(slot)
        }
      }
    }
    const out: number[] = []
    const offsets = new Uint32Array(n + 1)
    for (let a = 0; a < n; a++) {
      if (!unknown.has(a)) unionInto(raw[a], out)
      offsets[a + 1] = out.length
    }
    const visibility: AoiVisibility = { spans: { ms: Float64Array.from(out), offsets }, unknown: Uint32Array.from(unknown).sort() }
    return visibility
  })
}

/** The AOI slots whose visibility nobody can say on some medium the stimulus's cells read, ascending: the stimulus's gate is the union over its cells. */
function unknownVisibility(resolved: ResolvedAoiSlots): Uint32Array {
  const media = resolved.hits.mediaOn(resolved.stimulusId)
  if (media.length === 1) return aoiVisibility(resolved, media[0]).unknown
  const out = new Set<number>()
  for (const m of media) for (const slot of aoiVisibility(resolved, m).unknown) out.add(slot)
  return Uint32Array.from(out).sort()
}

/**
 * The AOI slots whose shown time says something on these participants'
 * videos: hidden for part of the video window on at least one. One shown
 * throughout says nothing, and one whose shown time nobody knows (counted
 * from a file, no outline) has none. The Scarf's Shown rows and the time
 * range anchors "<AOI> shown" list these.
 */
export function partlyShownSlots(resolved: ResolvedAoiSlots, participantIds: readonly number[]): number[] {
  const { cells, stimulusId, media } = resolved
  const seen = new Set<number>()
  const partial = new Set<number>()
  for (const pid of participantIds) {
    const medium = cells.mediumOf(stimulusId, pid)
    if (seen.has(medium)) continue
    seen.add(medium)
    const shown = media.shown(medium, NONE, null)
    if (!shown?.timed) continue
    const { spans, unknown } = aoiVisibility(resolved, medium)
    const { ms, offsets } = spans
    const [from, end] = videoWindowUs(shown).map(us => us / US_PER_MS)
    for (let a = 0; a + 1 < offsets.length; a++) {
      if (unknown.includes(a)) continue
      const throughout = offsets[a + 1] - offsets[a] === 2 && ms[offsets[a]] <= from && ms[offsets[a] + 1] >= end
      if (!throughout) partial.add(a)
    }
  }
  return [...partial].sort((x, y) => x - y)
}

/**
 * The spans the AOI of that name (trimmed, as every name reference) is shown
 * on one participant's screen, by onset, in ms on the cell clock: the
 * occurrences a time range "<AOI> shown" counts. A span open at either end
 * is cut to the recording, [0, its last record]. On a picture an AOI is shown
 * the whole trial; where its shown time is unknown, or it has no outline on
 * this participant's video, it has none.
 */
export function shownOccurrences(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  name: string
): { onset: number; end: number }[] {
  const resolved = buildAoiSlots(engine, stimulusId)
  if (!resolved) return []
  const wanted = name.trim()
  const { spans, unknown } = aoiVisibility(resolved, resolved.cells.mediumOf(stimulusId, participantId))
  const { ms, offsets } = spans
  const recordingEnd = resolved.cells.endTime(stimulusId, participantId)
  const found: { onset: number; end: number }[] = []
  getAois(engine, stimulusId).forEach((aoi, a) => {
    if (aoi.name.trim() !== wanted || unknown.includes(a)) return
    for (let k = offsets[a]; k < offsets[a + 1]; k += 2) {
      const onset = Math.max(0, ms[k])
      const end = Math.min(recordingEnd, ms[k + 1])
      if (end > onset) found.push({ onset, end })
    }
  })
  return found.sort((x, y) => x.onset - y.onset)
}

/** [start, end) pairs, in any order and overlapping, appended to `out` as their union: ascending, disjoint, touching spans joined. */
function unionInto(pairs: number[], out: number[]): void {
  const order = Array.from({ length: pairs.length / 2 }, (_, i) => i).sort((x, y) => pairs[x * 2] - pairs[y * 2])
  let from = Number.NaN
  let to = Number.NaN
  for (const i of order) {
    const a = pairs[i * 2]
    const b = pairs[i * 2 + 1]
    if (a <= to) {
      to = Math.max(to, b)
      continue
    }
    if (to > from) out.push(from, to)
    from = a
    to = b
  }
  if (to > from) out.push(from, to)
}

/**
 * One participant's visible spans, on the medium its cell reads, cut to one
 * scan's window: each of its `spans` (pairs, ascending, disjoint) and [0,
 * `recordingEnd`], the participant's last record. Null unless the instance
 * needs known visibility and every shown AOI's is known on the stimulus: what
 * a scan hands its recipe as `InitCtx.visible`.
 */
export function scopeVisibility(
  resolved: ResolvedAoiSlots,
  inst: MetricInstance,
  participantId: number,
  spans: ArrayLike<number>,
  recordingEnd: number
): VisibleSpans | null {
  if (!instanceNeeds(inst).includes('known-visibility')) return null
  // A refused stimulus (`unmetNeed`) has no visibility to read: every AOI slot is then empty, never 0.
  if (unknownVisibility(resolved).length > 0) return null
  const { spans: visible } = aoiVisibility(resolved, resolved.cells.mediumOf(resolved.stimulusId, participantId))
  const { ms, offsets } = visible
  const out: number[] = []
  const cut = new Uint32Array(offsets.length)
  for (let a = 0; a + 1 < offsets.length; a++) {
    // Visible spans and window spans both ascend, so the pieces do too.
    for (let k = offsets[a]; k < offsets[a + 1]; k += 2) {
      for (let w = 0; w < spans.length; w += 2) {
        const s = Math.max(ms[k], spans[w], 0)
        const e = Math.min(ms[k + 1], spans[w + 1], recordingEnd)
        if (e > s) out.push(s, e)
      }
    }
    cut[a + 1] = out.length
  }
  return { ms: Float64Array.from(out), offsets: cut }
}

/**
 * Why a metric has no answer on a stimulus: its first need the shown AOIs
 * do not meet. `partition`: the (slotA, slotB, fixations) triples of
 * {@link aoiOverlaps}; `known-visibility`: the AOI slots nobody can say
 * are visible when.
 */
export type Refusal = { need: 'partition'; overlaps: Uint32Array } | { need: 'known-visibility'; unknown: Uint32Array }

/** Whether the shown AOIs meet one need on the stimulus; the refusal when not. Also asked by exports with no metric instance (ScanGraph). */
export function checkNeed(slots: ResolvedAoiSlots, need: MetricNeed): Refusal | null {
  if (need === 'partition') {
    const overlaps = aoiOverlaps(slots)
    return overlaps.length > 0 ? { need, overlaps } : null
  }
  const unknown = unknownVisibility(slots)
  return unknown.length > 0 ? { need, unknown } : null
}

/**
 * THE per-stimulus gate: the first need of `inst` ({@link instanceNeeds})
 * the AOIs shown under the narrowing do not meet on the stimulus, or null.
 * Every participant and the whole recording count; the participant filter
 * and the time range never enter. For the consumers that resolve a metric
 * once and then compute it per stimulus (exports, plots that span stimuli).
 */
export function unmetNeed(engine: DataEngine, inst: MetricInstance, stimulusId: number, aoiSelectionId?: AoiNarrowing): Refusal | null {
  const needs = instanceNeeds(inst)
  if (needs.length === 0) return null
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  if (!slots) return null
  for (const need of needs) {
    const refusal = checkNeed(slots, need)
    if (refusal) return refusal
  }
  return null
}

/** Whether the AOIs a narrowing shows on the stimulus meet `need` (and show any AOI). */
export function meetsNeed(engine: DataEngine, stimulusId: number, aoiSelectionId: AoiNarrowing, need: MetricNeed): boolean {
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  return !!slots && slots.aoiLookup.size > 0 && checkNeed(slots, need) === null
}

/**
 * The refusal in words. `names` are the AOI names by slot. With `stimulus`
 * the first sentence opens with it (the import report); without, the place
 * is the stimulus of the plot or export.
 */
export function refusalMessage(refusal: Refusal, names: readonly string[], stimulus: string | null): string {
  if (refusal.need === 'partition') return overlapMessage(refusal.overlaps, names, stimulus)
  const listed = Array.from(refusal.unknown.subarray(0, NAMED), slot => names[slot] ?? '')
  const rest = refusal.unknown.length - listed.length
  const who = rest > 0 ? `${listed.join(', ')} and ${rest === 1 ? '1 more AOI' : `${rest} more AOIs`}` : listed.length > 1 ? `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]}` : listed[0]
  const one = refusal.unknown.length === 1
  const where = stimulus === null ? 'on this stimulus' : `on ${stimulus}`
  return `When ${who} ${one ? 'is' : 'are'} visible ${where} is not known: ${one ? 'it counts marks from a file and has' : 'they count marks from a file and have'} no outline here. Only outlines, drawn or from an AOI file, say when an AOI is visible.`
}

/** The refusal's cause in a few words, for a note that lists where a metric was left out. */
export function refusalCause(refusal: Refusal): string {
  return refusal.need === 'partition' ? 'AOIs share fixations' : 'AOI visibility is not known'
}

/** AOIs named in a visibility refusal; the rest are counted. */
const NAMED = 3

/**
 * The overlap in words, short at any count: the pair sharing the most
 * fixations, then how many more pairs share any. `names` are the AOI names
 * by slot; the AOI page lists every pair. With `stimulus` the sentence opens
 * with it (the import report); without, it names no place (a plot or an
 * export of one stimulus).
 */
export function overlapMessage(overlaps: Uint32Array, names: readonly string[], stimulus: string | null): string {
  const n = overlaps[2]
  const pair = `${names[overlaps[0]] ?? ''} and ${names[overlaps[1]] ?? ''} share ${n === 1 ? '1 fixation' : `${n} fixations`}`
  const first = stimulus === null ? pair : `On ${stimulus}, ${pair}`
  const rest = overlaps.length / 3 - 1
  return rest === 0 ? `${first}.` : `${first}, as ${rest === 1 ? 'does 1 more pair' : `do ${rest} more pairs`}.`
}

/**
 * Reads hits of one participant's cell into a {@link FixationEvent}: the one
 * place a scan turns a row into slots, hit times, the rest and the label.
 * The rest of an Outside unit (its time in no AOI) is presented as a hit of
 * the outside slot, so every recipe counts it beside the AOIs and No AOI;
 * the label maps No AOI to the No AOI slot and Outside to the outside slot.
 */
export class CellHitReader {
  private readonly rowHits = new RowHits()
  private readonly block
  private readonly r0: number
  /** Outlines count here and nobody knows where their picture lay: no fixation has a label. */
  private readonly unjudged: boolean
  private readonly slots: number[]
  private readonly hitMs: number[]

  constructor(
    private readonly resolved: ResolvedAoiSlots,
    stimulusId: number,
    participantId: number,
    slots: number[],
    hitMs: number[]
  ) {
    this.block = resolved.hits.block(stimulusId, participantId)
    this.r0 = resolved.cells.rowStart(stimulusId, participantId)
    this.unjudged = isUnjudged(resolved, participantId)
    this.slots = slots
    this.hitMs = hitMs
  }

  /**
   * Fills `fix` for evidence row `row`, clipped to [lo, hi). Returns false
   * for a missing unit (no point where an outline must judge it), which
   * leaves numerator and denominator. Where no unit of the cell can be judged
   * (`HitIndex.placeUnknown`) each still counts as a fixation, with the
   * label MISSING, which is in no sequence (`inSequence`); the AOIs it cannot
   * tell are taken out by {@link absentSlots}.
   */
  read(fix: FixationEvent, row: number, lo: number, hi: number): boolean {
    const { cells } = this.resolved
    const rh = this.rowHits
    rh.resolve(this.block, row - this.r0, this.resolved.itemToSlot, lo, hi, cells.startMs[row], cells.endMs[row])
    const slots = this.slots
    const hitMs = this.hitMs
    slots.length = 0
    hitMs.length = 0
    if (rh.label === MISSING && !this.unjudged) return false
    for (let k = 0; k < rh.count; k++) {
      slots.push(rh.slots[k])
      hitMs.push(rh.ms[k])
    }
    if (rh.state === UNIT_OUTSIDE) {
      // A unit wholly in its AOIs has no rest: it is not in Outside then.
      if (rh.count === 0 || rh.restMs > 0) {
        slots.push(this.resolved.outsideSlot)
        hitMs.push(rh.restMs)
      }
      fix.restMs = 0
    } else {
      fix.restMs = rh.restMs
    }
    // NO_AOI (-1) to the No AOI slot, OUTSIDE (-2) to the outside slot after it.
    fix.label = this.unjudged ? MISSING : rh.label >= 0 ? rh.label : this.resolved.noAoiSlot - 1 - rh.label
    return true
  }

  /**
   * Whether the last read depends on its clip beyond the clip's length: a
   * moving outline's hit interval. Without one, a read of the whole unit
   * stands for any clip of it: {@link rescale} gives the clip's values.
   */
  get clips(): boolean {
    return this.rowHits.partial
  }

  /**
   * Turns a read of the whole unit into the read of a clip `span` ms long,
   * for a row that does not {@link clips}: each hit and the rest are the span
   * or nothing. `rested` is whether the whole read had a rest.
   */
  rescale(fix: FixationEvent, span: number, rested: boolean): void {
    const hitMs = this.hitMs
    for (let h = 0; h < hitMs.length; h++) hitMs[h] = span
    fix.restMs = rested ? span : 0
  }
}
