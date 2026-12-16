import { coveredLength, spansAt } from '$lib/data/engine/timeRange'
/**
 * ScarfPlot Data Transformation Utilities
 */

import {
  getAois,
  getNumberOfSegments,
  getParticipantEndTime,
  hasEventsForStimulus,
  getSelectedEventChannels,
  getEventBuffer,
  getAllCategories,
  resolveCategorySelectionMemberIds,
  fixationLayerVisible,
} from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import {
  FIXATION_CATEGORY_ID,
  type ColouredItemView,
} from '$lib/data/types'
import type { CellView } from '$lib/data/engine/cellView'
import type { HitIndex } from '$lib/data/hits/hitIndex'
import { RowHits, type ItemSlots } from '$lib/data/hits/rowHits'
import { aoiVisibility, buildAoiSlots, nonAoiEntries, partlyShownSlots, type NonAoiEntry } from '$lib/metrics/core/aoiSlots'
import { NONE } from '$lib/data/parts/table'
import {
  eventLockedDomain,
  timelineDomain,
  type TimelineDomain,
} from '$lib/plots/shared/timelineUtils'
import { OVERLAY_EVENT_STRIDE } from '../const'
import { highlightRef, type HighlightKind, type HighlightRef } from '$lib/data/highlightRef'
import type {
  ScarfData,
  ScarfGazeSource,
  ScarfLegendData,
  ScarfLegendGroup,
  ScarfLegendItem,
  ScarfLegendStyleType,
  ScarfParticipant,
  ScarfPlotSettings,
  ScarfStyleItem,
  ScarfStyling,
} from '../types'
import { memoByRef } from '$lib/plots/shared/memoByRef'
import { hasEventBound, type LockedRows } from '$lib/plots/shared/timeRange'

interface ResolvedSlices {
  slotBase: Int32Array
  sliceStart: Uint32Array
  sliceStyles: Int16Array
  occStart: Uint32Array
  occSlot: Uint32Array
}

/**
 * Whether some row draws style `style` inside one of its pieces, the extents
 * the renderer paints. Occurrences are time-ordered and disjoint: binary search.
 */
function styleDrawn(
  slices: ResolvedSlices,
  reader: CellView,
  stimulusId: number,
  participantIds: readonly number[],
  style: number,
  isOrdinal: boolean,
  projOffsets: Uint32Array,
  projPieces: Float64Array
): boolean {
  const P = participantIds.length
  const { occStart, occSlot, slotBase } = slices
  for (let p = 0; p < P; p++) {
    const b = style * P + p
    const last = occStart[b + 1]
    let lo = occStart[b]
    if (lo === last) continue
    const { startIndex } = reader.range(stimulusId, participantIds[p])
    const local = (k: number) => occSlot[k] - slotBase[p]
    const endOf = (k: number) => (isOrdinal ? local(k) + 1 : reader.endMs[startIndex + local(k)])
    for (let piece = projOffsets[p] * 3; piece < projOffsets[p + 1] * 3; piece += 3) {
      let at = lo
      let hi = last
      while (at < hi) {
        const mid = (at + hi) >>> 1
        if (endOf(mid) <= projPieces[piece]) at = mid + 1
        else hi = mid
      }
      if (at < last && (isOrdinal ? local(at) : reader.startMs[startIndex + local(at)]) < projPieces[piece + 1]) return true
    }
  }
  return false
}

/** Resolved-slice caches per hit index (see buildResolvedSlices): a new
 *  dataset replaces the hit index, so its caches drop with it. */
const resolvedSliceCacheOf = memoByRef((_hits: object) => new Map<number, ResolvedSlices>())

class Float32GrowBuffer {
  private buffer: Float32Array
  private writeIndex: number

  constructor(initialCapacityFloats: number) {
    this.buffer = new Float32Array(initialCapacityFloats)
    this.writeIndex = 0
  }

  private ensureCapacity(additionalFloats: number) {
    const required = this.writeIndex + additionalFloats
    if (required <= this.buffer.length) return

    let newLength = this.buffer.length
    while (newLength < required) {
      newLength = Math.max(1024, newLength * 2)
    }

    const next = new Float32Array(newLength)
    next.set(this.buffer)
    this.buffer = next
  }

  /** Event overlay strip: [xNorm, pIndex, wNorm, laneIndex, isPoint]. */
  pushStrip(
    x: number,
    pIndex: number,
    width: number,
    laneIndex: number,
    isPoint: number
  ) {
    this.ensureCapacity(OVERLAY_EVENT_STRIDE)

    const idx = this.writeIndex
    const b = this.buffer

    b[idx] = x
    b[idx + 1] = pIndex
    b[idx + 2] = width
    b[idx + 3] = laneIndex
    b[idx + 4] = isPoint

    this.writeIndex += OVERLAY_EVENT_STRIDE
  }

  finalize(): Float32Array {
    return this.buffer.subarray(0, this.writeIndex)
  }
}

/**
 * The range settings of the active mode (ordinal, else absolute; callers handle
 * 'relative' first): its start/end keys and the guarded bounds.
 */
export function scarfRange(settings: ScarfPlotSettings) {
  const ordinal = settings.timeline === 'ordinal'
  const startKey = ordinal ? 'ordinalStart' : 'timelineStart'
  const endKey = ordinal ? 'ordinalEnd' : 'timelineEnd'
  const guard = (v: number | undefined) => (typeof v === 'number' && !isNaN(v) ? v : 0)
  return {
    ordinal,
    startKey,
    endKey,
    start: guard(settings[startKey]),
    end: guard(settings[endKey]),
  } as const
}

/**
 * Whether the scarf is drawn over an event range: each row cut to its own
 * window (and, locked on a start event, aligned on it). The ordinal timeline's
 * range is segment indices, which no event bounds.
 */
export const eventLocked = (settings: ScarfPlotSettings): boolean =>
  settings.timeline !== 'ordinal' && hasEventBound(settings)

/** Largest per-participant extent: segment count (ordinal) or end time. */
export function scarfDataMax(
  engine: DataEngine,
  stimulusId: number,
  participantIds: number[],
  ordinal: boolean
): number {
  let max = 0
  for (const pid of participantIds) {
    const v = ordinal
      ? getNumberOfSegments(engine, stimulusId, pid)
      : getParticipantEndTime(engine, stimulusId, pid)
    if (v > max) max = v
  }
  return max
}

/**
 * The end of each row over an event range, in recording ms: the window's end,
 * else the participant's own end.
 */
function lockedRowEnds(engine: DataEngine, stimulusId: number, locked: LockedRows): number[] {
  return locked.participantIds.map((pid, i) => {
    const spans = spansAt(locked.windows, i)
    const end = spans[spans.length - 1]
    return end < Infinity ? end : getParticipantEndTime(engine, stimulusId, pid)
  })
}

/**
 * Calculates the timeline range for the plot based on settings and participant data
 */
function calculateTimelineRange(
  engine: DataEngine,
  participantIds: number[],
  stimulusId: number,
  settings: ScarfPlotSettings,
  locked?: LockedRows
): TimelineDomain {
  if (settings.timeline === 'relative') {
    return { minValue: 0, maxValue: 100 }
  }
  if (locked?.covered) {
    // Covered time: each row's spans end to end, from 0 to the longest row.
    let maxValue = 1
    locked.participantIds.forEach((pid, i) => {
      maxValue = Math.max(maxValue, coveredLength(spansAt(locked.windows, i), getParticipantEndTime(engine, stimulusId, pid)))
    })
    return { minValue: 0, maxValue }
  }
  if (locked) {
    // Time from each row's anchor: from the start (an offset from the event, or
    // ms) to the furthest row end.
    const minValue = settings.timelineStart ?? 0
    const ends = lockedRowEnds(engine, stimulusId, locked)
    let maxValue = minValue + 1
    for (let i = 0; i < ends.length; i++) maxValue = Math.max(maxValue, ends[i] - locked.anchors[i])
    return { minValue, maxValue }
  }
  const { ordinal, start, end } = scarfRange(settings)
  const dataMax = () => scarfDataMax(engine, stimulusId, participantIds, ordinal)

  // 1. Global start/end settings first; a set end is trusted even if it clips data.
  if (start > 0 || end > 0) {
    return { minValue: start, maxValue: Math.max(start + 1, end > 0 ? end : dataMax()) }
  }

  // 2. Otherwise the data's own range.
  const maxValue = dataMax()
  return {
    minValue: 0,
    maxValue: maxValue > 0 ? maxValue : ordinal ? 10 : 1000,
  }
}

/**
 * Creates the axis breaks for the scarf plot
 */
function createScarfPlotAxis(
  engine: DataEngine,
  participantIds: number[],
  stimulusId: number,
  settings: ScarfPlotSettings,
  locked?: LockedRows
): TimelineDomain {
  const { minValue, maxValue } = calculateTimelineRange(
    engine,
    participantIds,
    stimulusId,
    settings,
    locked
  )

  if (settings.timeline === 'relative') {
    return timelineDomain(0, 100)
  } else if (locked && !locked.covered) {
    return eventLockedDomain(minValue, maxValue)
  } else if (settings.timeline === 'ordinal') {
    return timelineDomain(minValue, maxValue)
  } else {
    return timelineDomain(minValue, maxValue)
  }
}

/** One style item per entity, identified by its highlight ref. */
const styleItems = (
  kind: HighlightKind,
  items: readonly ColouredItemView[]
): ScarfStyleItem[] =>
  items.map(i => ({ identifier: highlightRef(kind, i.id), name: i.name, color: i.color }))

/**
 * Creates styling information for scarf plot segments: the AOIs, then the
 * non-AOI entries (No AOI, Outside the stimulus).
 * Data-only: no sizing properties (heights computed in presentation layer).
 */
function createStylingAndLegend(
  aoiData: readonly ColouredItemView[],
  entries: readonly NonAoiEntry[],
  eventChannelData: readonly ColouredItemView[],
  // The shown non-fixation types (also the caller's style-index map order).
  shownCategories: readonly ColouredItemView[],
  // The AOIs with a strip of when they are shown.
  shownAois: readonly ColouredItemView[]
): ScarfStyling {
  return {
    aoi: [...styleItems('aoi', aoiData), ...styleItems('aoi', entries)],
    category: styleItems('category', shownCategories),
    event: styleItems('event', eventChannelData),
    shown: styleItems('aoi', shownAois),
  }
}

/**
 * Every item the legend can list, by group; `ScarfData.listed` says which it
 * lists.
 */
function createScarfLegendData(
  styling: ScarfStyling,
  showEvents: boolean,
  fixationsVisible: boolean
): ScarfLegendData {
  const groups: ScarfLegendGroup[] = []

  const addGroup = (
    title: string,
    items: ScarfStyleItem[],
    styleType: ScarfLegendStyleType
  ) => {
    if (items.length === 0) return
    const legendItems: ScarfLegendItem[] = new Array(items.length)
    for (let i = 0; i < items.length; i++) {
      const { identifier, name, color } = items[i]
      legendItems[i] = { identifier, name, color, styleType }
    }
    groups.push({ title, items: legendItems })
  }

  // A gated fixation layer drops its legend group; the styles themselves stay
  // (style indices must not shift under the category/event entries).
  addGroup('Fixations', fixationsVisible ? styling.aoi : [], 'fixation')
  addGroup('Non-fixations', styling.category, 'nonFixation')

  // Overlaid events render as thin strips hanging under the bar; their swatch says so.
  if (showEvents) {
    addGroup('Events', styling.event, 'event')
  }
  addGroup('Shown', styling.shown, 'event')

  return { groups }
}

/**
 * One event for combined-mode lane packing.
 * `end === start` denotes a point (zero-duration) event.
 */
export interface OverlayEvent {
  start: number
  end: number
  /** event-type display order — tiebreak when starts are equal (lower → lower lane) */
  order: number
}

/**
 * Greedy lane packing for combined-mode events, SHARED across all event types.
 *
 * Sort by (start asc, type-order asc); assign each event the lowest lane whose
 * previous interval has already ended (laneEnd ≤ start), else open a new lane.
 * Lane 0 is closest to the seam. Deterministic for a given event set — the
 * type-order tiebreak makes ties between equal-start events resolve the same
 * way every render, so the column scan is stable.
 *
 * @returns per-event lane indices (in INPUT order) and the lane count used.
 */
export function assignOverlayLanes(events: OverlayEvent[]): {
  lanes: number[]
  laneCount: number
} {
  const n = events.length
  if (n === 0) return { lanes: [], laneCount: 0 }

  const indices = Array.from({ length: n }, (_, i) => i)
  indices.sort((a, b) => {
    const ds = events[a].start - events[b].start
    if (ds !== 0) return ds
    return events[a].order - events[b].order
  })

  const lanes = new Array<number>(n)
  const laneEnds: number[] = []

  for (const i of indices) {
    const { start, end } = events[i]
    let assigned = -1
    for (let lane = 0; lane < laneEnds.length; lane++) {
      if (laneEnds[lane] <= start) {
        assigned = lane
        laneEnds[lane] = end
        break
      }
    }
    if (assigned === -1) {
      assigned = laneEnds.length
      laneEnds.push(end)
    }
    lanes[i] = assigned
  }

  return { lanes, laneCount: laneEnds.length }
}

/**
 * Creates visualizable data for the ScarfPlot. With `locked` (a time range
 * with an event bound; never ordinal), the rows are its participants, each cut
 * to its own window: on the absolute timeline x is the time from the row's
 * anchor (the start event's onset), so every row lines up on the event; on the
 * relative one each row's 0–100 % is its own window.
 */
export function transformDataToScarfPlot(
  engine: DataEngine,
  stimulusId: number,
  participantIds: number[],
  settings: ScarfPlotSettings,
  locked?: LockedRows
): ScarfData {
  if (locked) participantIds = locked.participantIds
  const stimulusHasEvents = hasEventsForStimulus(engine, stimulusId)
  // Events ride as an overlay on the gaze segments. The ordinal view is
  // segment-index-based, so the time-based event overlay is never shown there.
  const showEventOverlay = stimulusHasEvents && settings.timeline !== 'ordinal'

  const aoiData = getAois(engine, stimulusId, settings.aoiSelectionId)
  const timeline = createScarfPlotAxis(
    engine,
    participantIds,
    stimulusId,
    settings,
    locked
  )
  const lockedEnds = locked ? lockedRowEnds(engine, stimulusId, locked) : null
  const { minValue, maxValue } = timeline
  const invVisibleRange = 1 / (maxValue - minValue || 1)

  const visibleEventChannels = stimulusHasEvents
    ? getSelectedEventChannels(engine, stimulusId, settings.eventSelectionId)
    : []
  const showEventStripMarkers =
    showEventOverlay && visibleEventChannels.length > 0
  // The non-fixation types the plot shows, shared by the styling below and the
  // part to style-index map further down. The per-plot eye-movement-type
  // SELECTION is the ONLY narrowing; the map is built from the shown types
  // only, so the parts of a narrowed-away type resolve to -1 and the paint
  // loop skips them.
  const heldCategories = resolveCategorySelectionMemberIds(engine, settings.categorySelectionId)
  const shownCategories = getAllCategories(engine).filter(c => c.id !== FIXATION_CATEGORY_ID && (heldCategories === null || heldCategories.has(c.id)))
  // Fixation-layer gate: the SELECTION covers the fixation baseline too, so a
  // row without id 0 hides it. All-or-nothing and cold-path: the gate empties
  // the resolved slices below, which paint, hover, and highlight already honor.
  const fixationsVisible = fixationLayerVisible(
    engine,
    settings.categorySelectionId
  )

  // --- Gaze segments + optional event overlay ---
  const reader = engine.cells
  if (!reader) throw new Error('Data engine cells not initialized')
  const hitIndex = engine.hits
  if (!hitIndex) throw new Error('Hit index not initialized')
  // The metric slot layout: a plot slot is its AOI's style index, and the
  // label reads No AOI, Outside or Missing as every measure does.
  const layout = buildAoiSlots(engine, stimulusId, settings.aoiSelectionId)
  if (!layout || !engine.metadata) throw new Error('AOI slots not available')
  const entries = nonAoiEntries(engine.metadata, layout, settings.hideNoAoi ?? false)

  // When each AOI is shown, from its outlines on each participant's video
  // (the visibility measures read): a strip row for every AOI hidden for part
  // of some participant's video.
  const shownSlots = settings.timeline === 'ordinal' ? [] : partlyShownSlots(layout, participantIds)

  const stylingAndLegend = createStylingAndLegend(
    aoiData,
    entries,
    showEventStripMarkers ? visibleEventChannels : [],
    shownCategories,
    shownSlots.map(a => aoiData[a])
  )
  const showStrips = showEventStripMarkers || shownSlots.length > 0

  /**
   * Frame-invariant AOI resolution, hoisted out of the render loop: resolved
   * VISIBLE style slices per segment, in CSR form over the exact iteration
   * order the renderer walks (participants in `participantIds` order, segments
   * in range order; a segment's slot is `slotBase[pIndex] + localId`).
   * A fixation's AOIs are those its hit interval is not empty in (the
   * hit index, through the plot's slot table, whose slot is the style index);
   * a fixation in none of them is one slice of its entry by its label (No
   * AOI, Outside the stimulus), a Missing one or one whose entry is hidden
   * none. This is the SINGLE definition of the resolution policy (composite,
   * highlight rings, and hover hit-test all read its output).
   *
   * Alongside the slices it builds their TRANSPOSE for the ring painter: per
   * (style, participant) the contributing segment slots in time order —
   * bucket b = styleIdx * pIds.length + pIndex spans
   * occSlot[occStart[b] .. occStart[b+1]). A fixation contributes one
   * occurrence per visible slice, a kept non-fixation one under its category style. The
   * ring pass thus iterates ONLY the highlighted style's occurrences instead
   * of every segment.
   */
  function buildResolvedSlices(
    segReader: CellView,
    hits: HitIndex,
    pIds: number[],
    sId: number,
    itemToSlot: ItemSlots,
    catMap: Int16Array,
    labelStyle: Int16Array,
    styleCount: number,
    fixVisible: boolean
  ): ResolvedSlices {
    const segCategory = segReader.category
    const rowHits = new RowHits()
    const entryScratch = new Int16Array(1)
    const slotBase = new Int32Array(pIds.length)
    let totalSegs = 0
    for (let p = 0; p < pIds.length; p++) {
      slotBase[p] = totalSegs
      const { startIndex, endIndex } = segReader.range(sId, pIds[p])
      totalSegs += endIndex - startIndex
    }
    const sliceStart = new Uint32Array(totalSegs + 1)
    let sliceStyles = new Int16Array(totalSegs + 16)
    let n = 0
    let slot = 0
    for (let p = 0; p < pIds.length; p++) {
      const { startIndex, endIndex } = segReader.range(sId, pIds[p])
      const block = hits.block(sId, pIds[p])
      for (let i = startIndex; i < endIndex; i++) {
        sliceStart[slot++] = n
        const categoryId = segCategory[i]
        // Gated fixations resolve to zero slices: they vanish from paint,
        // hover, and the occ transpose alike.
        if (categoryId !== FIXATION_CATEGORY_ID || !fixVisible) continue
        const t0 = segReader.startMs[i]
        const t1 = segReader.endMs[i]
        rowHits.resolve(block, i - startIndex, itemToSlot, t0, t1, t0, t1)
        // Plot slots ascending, as the style order expects; a fixation in no
        // shown AOI takes its label's style (`labelStyle`).
        const count = rowHits.count
        if (count > 1) rowHits.slots.sort((a, b) => a - b)
        if (count === 0) entryScratch[0] = labelStyle[-1 - rowHits.label]
        const styles: ArrayLike<number> = count === 0 ? entryScratch : rowHits.slots
        const sliceCount = count === 0 ? 1 : count
        for (let idx = 0; idx < sliceCount; idx++) {
          const styleIdx = styles[idx]
          if (styleIdx < 0) continue
          if (n === sliceStyles.length) {
            const grown = new Int16Array(sliceStyles.length * 2)
            grown.set(sliceStyles)
            sliceStyles = grown
          }
          sliceStyles[n++] = styleIdx
        }
      }
    }
    sliceStart[totalSegs] = n

    // Transpose pass over the slices just built (no re-resolution): count
    // occurrences per (style, participant) bucket, prefix-sum, then fill.
    const P = pIds.length
    const buckets = styleCount * P
    const occStart = new Uint32Array(buckets + 1)
    const styleOfSlot = (categoryId: number): number => {
      if (categoryId !== FIXATION_CATEGORY_ID) {
        return categoryId >= 0 && categoryId < catMap.length ? catMap[categoryId] : -1
      }
      return -2 // -2 = slices
    }
    let occCursor = new Uint32Array(0)
    let occSlotFill = new Uint32Array(0)
    for (let pass = 0; pass < 2; pass++) {
      slot = 0
      for (let p = 0; p < P; p++) {
        const { startIndex, endIndex } = segReader.range(sId, pIds[p])
        for (let i = startIndex; i < endIndex; i++, slot++) {
          const categoryId = segCategory[i]
          const sIdx = styleOfSlot(categoryId)
          if (sIdx === -1) continue
          if (sIdx !== -2) {
            const b = sIdx * P + p
            if (pass === 0) occStart[b + 1]++
            else occSlotFill[occCursor[b]++] = slot
          } else {
            for (let k = sliceStart[slot]; k < sliceStart[slot + 1]; k++) {
              const b = sliceStyles[k] * P + p
              if (pass === 0) occStart[b + 1]++
              else occSlotFill[occCursor[b]++] = slot
            }
          }
        }
      }
      if (pass === 0) {
        for (let b = 1; b <= buckets; b++) occStart[b] += occStart[b - 1]
        occCursor = occStart.slice(0, buckets)
        occSlotFill = new Uint32Array(occStart[buckets])
      }
    }
    return { slotBase, sliceStart, sliceStyles, occStart, occSlot: occSlotFill }
  }


  // Style mapping: pre-calculate indices for the hot loop.
  const aoiStyleCount = stylingAndLegend.aoi.length

  // stylingAndLegend.category[i] is built 1:1 (same order) from shownCategories[i],
  // so each category part (a segment's category) maps to its type's
  // `aoiStyleCount + i`.
  const categoryTable = engine.metadata?.categories
  const shownIndex = new Map(shownCategories.map((c, i) => [c.id, i] as const))
  const categoryStyleIdxMap = new Int16Array(categoryTable?.partIds ?? 0).fill(-1)
  if (categoryTable) {
    const partItem = categoryTable.partItem
    for (let part = 0; part < categoryStyleIdxMap.length; part++) {
      const i = shownIndex.get(partItem[part])
      if (i !== undefined) categoryStyleIdxMap[part] = aoiStyleCount + i
    }
  }

  const eventStripBaseStyleIdx =
    aoiStyleCount + stylingAndLegend.category.length

  // Style index per label of a fixation in no shown AOI, at `-1 - label`:
  // No AOI, Outside the stimulus, Missing (never drawn). -1 where the entry
  // is hidden ("AOIs only") or not on this stimulus.
  const labelStyle = new Int16Array(3).fill(-1)
  entries.forEach((e, k) => (labelStyle[e.slot - layout.noAoiSlot] = aoiData.length + k))
  const sliceStyleCount =
    aoiStyleCount +
    stylingAndLegend.category.length +
    stylingAndLegend.event.length +
    stylingAndLegend.shown.length

  // FNV-1a signature over everything the slice resolution + its transpose
  // depend on. Dataset identity rides on the WeakMap key (a new dataset builds
  // a new hit index); zoom/time-range changes deliberately do NOT enter the
  // signature.
  let sliceSig = 0x811c9dc5
  const mix = (v: number) => {
    sliceSig = Math.imul(sliceSig ^ v, 0x01000193)
  }
  mix(stimulusId)
  mix(hitIndex.versionOf(stimulusId))
  for (let i = 0; i < labelStyle.length; i++) mix(labelStyle[i] + 2)
  mix(sliceStyleCount)
  mix(fixationsVisible ? 1 : 0)
  for (let i = 0; i < aoiData.length; i++) mix(aoiData[i].id + 2)
  for (let i = 0; i < categoryStyleIdxMap.length; i++) mix(categoryStyleIdxMap[i] + 2)
  for (let i = 0; i < participantIds.length; i++) mix(participantIds[i] + 1)

  const perReader = resolvedSliceCacheOf(hitIndex)
  let resolvedSlices = perReader.get(sliceSig)
  if (!resolvedSlices) {
    resolvedSlices = buildResolvedSlices(
      reader, hitIndex, participantIds, stimulusId, layout.itemToSlot,
      categoryStyleIdxMap, labelStyle, sliceStyleCount, fixationsVisible
    )
    // Small cap: several plots with distinct selections/groups on one dataset
    // each keep their entry; beyond that the oldest goes.
    if (perReader.size >= 8) {
      perReader.delete(perReader.keys().next().value as number)
    }
    perReader.set(sliceSig, resolvedSlices)
  }

  const shownBaseStyleIdx = eventStripBaseStyleIdx + stylingAndLegend.event.length
  const totalStyleCount = shownBaseStyleIdx + stylingAndLegend.shown.length
  // Event overlay buckets only (small — one strip per merged event). There are no
  // gaze rect buckets: the renderer composites the gaze rects straight from the
  // binary segment store via `gazeSource` (see below).
  const eventBuckets = Array.from(
    { length: totalStyleCount },
    () => new Float32GrowBuffer(512)
  )
  // Styles with a strip inside the window: only those are listed.
  const stripInWindow = new Uint8Array(totalStyleCount)

  const isOrdinal = settings.timeline === 'ordinal'
  const isRelative = settings.timeline === 'relative'
  // Hoist every reactive `settings` read OUT of the per-segment loop: `settings`
  // is a deep $state proxy (item.settings), so each property read is a proxy
  // `get` — one settings read per segment cost ~190 ms on a large set.
  const relTimelineStart = settings.timelineStart
  const relTimelineEnd = settings.timelineEnd
  const participants: ScarfParticipant[] = new Array(participantIds.length)
  // The participant table read once (a single proxy read) instead of calling
  // getParticipant() for every row inside the loop below.
  const participantTable = engine.metadata?.participants
  // Per-participant-row projection (raw start/end → normalized x). Consumed by the
  // fused gaze render (via gazeSource) and the event overlay below.
  const projOffsets = new Uint32Array(participantIds.length + 1)
  const pieces: number[] = []
  const projScale = new Float32Array(participantIds.length)
  // Observed (not theoretical) max simultaneous events across all participants.
  // Sizes the event band uniformly so the AOI seam is at a constant y.
  let observedMaxConcurrency = 0

  for (let pIndex = 0; pIndex < participantIds.length; pIndex++) {
    const pid = participantIds[pIndex]
    const sessionDuration = getParticipantEndTime(engine, stimulusId, pid)

    let clipMin = minValue
    let clipMax = maxValue
    let scale = invVisibleRange

    if (locked && lockedEnds) {
      // The row's own window; absolute x is measured from its anchor.
      clipMax = lockedEnds[pIndex]
      if (isRelative) {
        clipMin = Math.max(0, spansAt(locked.windows, pIndex)[0])
        if (clipMax <= clipMin) clipMax = clipMin + 1
        scale = 1 / (clipMax - clipMin)
      } else {
        clipMin = locked.anchors[pIndex] + minValue
      }
    } else if (isRelative) {
      const tStart = relTimelineStart
      const tEnd = relTimelineEnd
      clipMin = typeof tStart === 'number' && !isNaN(tStart) ? tStart : 0
      clipMax = typeof tEnd === 'number' && !isNaN(tEnd) ? tEnd : 0

      if (clipMin === 0 && clipMax === 0) {
        clipMax = sessionDuration
      } else {
        if (clipMax === 0) clipMax = sessionDuration
        if (clipMax <= clipMin) clipMax = Math.max(sessionDuration, clipMin + 1)
      }
      scale = 1 / (clipMax - clipMin)
    }

    // The row's pieces: its one clip window, or over every occurrence its spans
    // laid end to end (covered time), each at the x its covered start reaches.
    const firstPiece = pieces.length
    if (locked?.covered) {
      const spans = spansAt(locked.windows, pIndex)
      if (isRelative) scale = 1 / (coveredLength(spans, sessionDuration) || 1)
      let covered = 0
      for (let i = 0; i < spans.length; i += 2) {
        const a = Math.max(0, spans[i])
        const b = spans[i + 1] < Infinity ? spans[i + 1] : sessionDuration
        if (b <= a) continue
        pieces.push(a, b, covered * scale)
        covered += b - a
      }
    } else pieces.push(clipMin, clipMax, 0)
    // Consumed by the fused gaze render (via gazeSource) and the event overlay below.
    projOffsets[pIndex + 1] = pieces.length / 3
    projScale[pIndex] = scale

    if (showStrips) {
      // Merge this participant's events across ALL visible channels, pack them
      // into shared lanes (greedy, type-order tiebreak), then push each as a
      // strip into its channel bucket so the renderer can colour it by type.
      const merged: OverlayEvent[] = []
      const mStyleIdx: number[] = []
      const mX: number[] = []
      const mW: number[] = []
      const mPoint: number[] = []

      const medium = reader.mediumOf(stimulusId, pid)
      const vis = shownSlots.length > 0 && layout.media.shown(medium, NONE, null)?.timed ? aoiVisibility(layout, medium) : null
      for (let piece = firstPiece; piece < pieces.length; piece += 3) {
        const pieceMin = pieces[piece]
        const pieceMax = pieces[piece + 1]
        const x0 = pieces[piece + 2]
        for (let chIdx = 0; showEventStripMarkers && chIdx < visibleEventChannels.length; chIdx++) {
          const channel = visibleEventChannels[chIdx]
          const styleIdx = eventStripBaseStyleIdx + chIdx
          const chEvents: { start: number; end: number; isPoint: boolean }[] = []
          // A channel item's occurrences on the row, gathered over its parts.
          const buf = getEventBuffer(engine, stimulusId, channel.id, pid)
          if (buf && buf.length >= 2) {
            for (let i = 0; i + 1 < buf.length; i += 2) {
              const start = buf[i]
              const duration = buf[i + 1]
              if (duration === 0) {
                if (start < pieceMin || start >= pieceMax) continue
                chEvents.push({ start, end: start, isPoint: true })
              } else {
                const end = start + duration
                if (end <= pieceMin || start >= pieceMax) continue
                chEvents.push({ start: Math.max(pieceMin, start), end: Math.min(pieceMax, end), isPoint: false })
              }
            }
          }

          if (chEvents.length > 0) {
            chEvents.sort((a, b) => a.start - b.start)
            const mergedCh: typeof chEvents = []
            let curr = chEvents[0]
            for (let k = 1; k < chEvents.length; k++) {
              const next = chEvents[k]
              if (next.start <= curr.end) {
                curr.end = Math.max(curr.end, next.end)
                if (!next.isPoint) curr.isPoint = false
              } else {
                mergedCh.push(curr)
                curr = next
              }
            }
            mergedCh.push(curr)

            for (const ev of mergedCh) {
              // The row's own scale, as the gaze bars: on an event-locked axis the
              // row's clip span is not the axis span.
              const w = ev.isPoint ? 0 : (ev.end - ev.start) * scale
              if (!ev.isPoint && w <= 0) continue
              merged.push({ start: ev.start, end: ev.end, order: chIdx })
              stripInWindow[styleIdx] = 1
              mStyleIdx.push(styleIdx)
              mX.push(x0 + (ev.start - pieceMin) * scale)
              mW.push(w)
              mPoint.push(ev.isPoint ? 1 : 0)
            }
          }
        }

        // When each AOI with a row is shown on this participant's video, packed in the same lanes as the events.
        for (let k = 0; vis && k < shownSlots.length; k++) {
          const a = shownSlots[k]
          const { ms, offsets } = vis.spans
          for (let i = offsets[a]; i < offsets[a + 1]; i += 2) {
            const start = Math.max(pieceMin, ms[i])
            const end = Math.min(pieceMax, ms[i + 1])
            if (end <= start) continue
            merged.push({ start, end, order: visibleEventChannels.length + k })
            stripInWindow[shownBaseStyleIdx + k] = 1
            mStyleIdx.push(shownBaseStyleIdx + k)
            mX.push(x0 + (start - pieceMin) * scale)
            mW.push((end - start) * scale)
            mPoint.push(0)
          }
        }
      }

      if (merged.length > 0) {
        const { lanes, laneCount } = assignOverlayLanes(merged)
        if (laneCount > observedMaxConcurrency) observedMaxConcurrency = laneCount
        for (let i = 0; i < merged.length; i++) {
          eventBuckets[mStyleIdx[i]].pushStrip(
            mX[i],
            pIndex,
            mW[i],
            lanes[i],
            mPoint[i]
          )
        }
      }
    }

    participants[pIndex] = {
      id: pid,
      label: participantTable ? (participantTable.itemName[participantTable.partItem[pid] ?? pid] ?? '') : '',
      width: 0,
    }
  }

  const visualEventBuckets = eventBuckets.map(b => b.finalize())
  const projPieces = Float64Array.from(pieces)

  // `ScarfData.listed`. Style indices stay whole; only the list shrinks.
  const styleItemsInOrder = [...stylingAndLegend.aoi, ...stylingAndLegend.category, ...stylingAndLegend.event, ...stylingAndLegend.shown]
  const listed = new Set<HighlightRef>()
  if (fixationsVisible) for (let style = 0; style < aoiData.length; style++) listed.add(styleItemsInOrder[style].identifier)
  for (let style = aoiData.length; style < eventStripBaseStyleIdx; style++) {
    if (styleDrawn(resolvedSlices, reader, stimulusId, participantIds, style, isOrdinal, projOffsets, projPieces)) {
      listed.add(styleItemsInOrder[style].identifier)
    }
  }
  for (let style = eventStripBaseStyleIdx; style < totalStyleCount; style++) {
    if (stripInWindow[style] === 1) listed.add(styleItemsInOrder[style].identifier)
  }

  // Fused gaze source: everything the renderer/hover/highlight need to composite
  // the gaze rects straight from the binary store — refs + the already-computed
  // style maps + the per-participant projection arrays.
  const gazeSource: ScarfGazeSource = {
    reader,
    participantIds,
    stimulusId,
    isOrdinal,
    projOffsets,
    projPieces,
    projScale,
    categoryStyleIdxMap,
    resolvedSlotBase: resolvedSlices.slotBase,
    resolvedSliceStart: resolvedSlices.sliceStart,
    resolvedSliceStyles: resolvedSlices.sliceStyles,
    resolvedOccStart: resolvedSlices.occStart,
    resolvedOccSlot: resolvedSlices.occSlot,
  }

  return {
    id: stimulusId,
    stimulusId,
    participants,
    timeline,
    stylingAndLegend,
    legendData: createScarfLegendData(
      stylingAndLegend,
      showEventStripMarkers,
      fixationsVisible
    ),
    listed,
    visualEventBuckets,
    gazeSource,
    isOverlay: showStrips,
    eventZoneConcurrency: observedMaxConcurrency,
    ...(locked?.leftOut ? { leftOut: locked.leftOut } : {}),
  }
}

/**
 * The legend's groups: the items of `legendData` the plot lists (`listed`),
 * a group with none of them left out.
 */
export function listedLegendGroups(data: Pick<ScarfData, 'legendData' | 'listed'>): ScarfLegendGroup[] {
  return data.legendData.groups.flatMap(group => {
    const items = group.items.filter(i => data.listed.has(i.identifier))
    return items.length === 0 ? [] : [{ title: group.title, items }]
  })
}

/**
 * Which styles are highlighted, by style index (the order of `items`). Null
 * when none of the highlights is drawn here (an AOI outside the plot's
 * selection): nothing dims then.
 */
export function calculateHighlightMask(
  highlights: readonly HighlightRef[],
  items: readonly ScarfStyleItem[]
): Uint8Array | null {
  if (highlights.length === 0) return null
  const mask = new Uint8Array(items.length)
  let any = false
  for (let i = 0; i < items.length; i++) {
    if (!highlights.includes(items[i].identifier)) continue
    mask[i] = 1
    any = true
  }
  return any ? mask : null
}
