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
  applyCategorySelection,
  fixationLayerVisible,
} from '$lib/data/engine'
import { UI_COLORS } from '$lib/color'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { groupByDisplayedName } from '$lib/data/engine/utils/grouping'
import {
  FIXATION_CATEGORY_ID,
  type ExtendedInterpretedDataType,
} from '$lib/data/types'
import { SEGMENT_STRIDE, SegmentField } from '$lib/data/binary/schema'
import {
  eventLockedDomain,
  timelineDomain,
  type TimelineDomain,
} from '$lib/plots/shared/timelineUtils'
import { OVERLAY_EVENT_STRIDE, SCARF_IDENTIFIERS } from '../const'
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
  ScarfRectStyle,
  ScarfEventStyle,
} from '../types'
import type { LegendGroup } from '$lib/plots/shared/legendRendering'
import { memoByRef } from '$lib/plots/shared/kit'
import { hasEventBound, type LockedRows } from '$lib/plots/shared/timeRange'

interface ResolvedSlices {
  slotBase: Int32Array
  sliceStart: Uint32Array
  sliceStyles: Int16Array
  occStart: Uint32Array
  occSlot: Uint32Array
}

/** Resolved-slice caches per AoiGroupReader (see buildResolvedSlices): a new
 *  dataset replaces the group reader, so its caches drop with it. */
const resolvedSliceCacheOf = memoByRef((_groupReader: object) => new Map<number, ResolvedSlices>())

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
 * 'relative' first): its start/end keys, the guarded bounds, the stimulus limits.
 */
export function scarfRange(settings: ScarfPlotSettings, stimulusId = settings.stimulusId) {
  const ordinal = settings.timeline === 'ordinal'
  const startKey = ordinal ? 'ordinalStart' : 'timelineStart'
  const endKey = ordinal ? 'ordinalEnd' : 'timelineEnd'
  const guard = (v: number | undefined) => (typeof v === 'number' && !isNaN(v) ? v : 0)
  const limits = ordinal ? settings.ordinalStimuliLimits : settings.absoluteStimuliLimits
  return {
    ordinal,
    startKey,
    endKey,
    start: guard(settings[startKey]),
    end: guard(settings[endKey]),
    limits: limits?.[stimulusId],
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
    const end = locked.windows[i].timeEnd
    return end > 0 ? end : getParticipantEndTime(engine, stimulusId, pid)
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
  if (locked) {
    // Time from each row's anchor: from the start (an offset from the event, or
    // ms) to the furthest row end. Stimulus limits are recording time: not here.
    const minValue = settings.timelineStart ?? 0
    const ends = lockedRowEnds(engine, stimulusId, locked)
    let maxValue = minValue + 1
    for (let i = 0; i < ends.length; i++) maxValue = Math.max(maxValue, ends[i] - locked.anchors[i])
    return { minValue, maxValue }
  }
  const { ordinal, start, end, limits } = scarfRange(settings, stimulusId)
  const dataMax = () => scarfDataMax(engine, stimulusId, participantIds, ordinal)

  // 1. Global start/end settings first; a set end is trusted even if it clips data.
  if (start > 0 || end > 0) {
    return { minValue: start, maxValue: Math.max(start + 1, end > 0 ? end : dataMax()) }
  }

  // 2. Stimulus-specific limits; a 0 max means 'auto' (data-driven, e.g. after reset).
  if (Array.isArray(limits) && limits.length === 2 && limits[1] > 0) {
    return { minValue: Math.max(0, limits[0]), maxValue: limits[1] }
  }

  // 3. Fallback to data-driven range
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
  } else if (locked) {
    return eventLockedDomain(minValue, maxValue)
  } else if (settings.timeline === 'ordinal') {
    return timelineDomain(minValue, maxValue)
  } else {
    return timelineDomain(minValue, maxValue)
  }
}

/** One style item per entity, identified as `prefix + id`. */
const styleItems = (
  prefix: string,
  items: readonly ExtendedInterpretedDataType[]
): ScarfStyleItem[] =>
  items.map(i => ({ identifier: `${prefix}${i.id}`, name: i.displayedName, color: i.color }))

/**
 * Creates styling information for scarf plot segments.
 * Data-only: no sizing properties (heights computed in presentation layer).
 */
function createStylingAndLegend(
  aoiData: readonly ExtendedInterpretedDataType[],
  noAoiTreatment: { displayedName: string; color: string },
  eventChannelData: readonly ExtendedInterpretedDataType[] = [],
  // Pre-grouped non-fixation categories (grouped ONCE by the caller and reused for
  // the style-index map), so this O(n^2) grouping + filter runs a single time.
  groupedCategories: readonly ExtendedInterpretedDataType[] = [],
  hideNoAoi = false
): ScarfStyling {
  const aoi = styleItems(SCARF_IDENTIFIERS.AOI, aoiData)
  if (!hideNoAoi) {
    aoi.push({
      identifier: `${SCARF_IDENTIFIERS.AOI}${SCARF_IDENTIFIERS.NOT_DEFINED}`,
      name: noAoiTreatment.displayedName,
      color: noAoiTreatment.color,
    })
  }
  return {
    aoi,
    category: styleItems(SCARF_IDENTIFIERS.CATEGORY, groupedCategories),
    event: styleItems(SCARF_IDENTIFIERS.EVENT, eventChannelData),
  }
}

/**
 * Creates group-aware legend data from styling information.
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
    addGroup('Event channels', styling.event, 'event')
  }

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
  noAoiTreatment: { displayedName: string; color: string },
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
  const groupedEventChannels = groupByDisplayedName(visibleEventChannels)
  const showEventStripMarkers =
    showEventOverlay && groupedEventChannels.length > 0
  const categoryData = getAllCategories(engine)
  // Group the non-fixation categories ONCE — shared by the styling below and the
  // category→style-index map further down (was grouped twice + filtered twice).
  // The per-plot eye-movement-type SELECTION is the ONLY narrowing (global
  // category visibility is retired); the map below is built from the KEPT groups
  // only, so narrowed-away members resolve to -1 and the paint loop skips them.
  const { kept: groupedCategories } = applyCategorySelection(
    engine,
    groupByDisplayedName(categoryData.filter(c => c.id !== FIXATION_CATEGORY_ID)),
    settings.categorySelectionId
  )
  // Fixation-layer gate: the SELECTION covers the fixation baseline too, so a
  // row without id 0 hides it. All-or-nothing and cold-path: the gate empties
  // the resolved slices and the no-AOI sentinel below, which paint, hover,
  // and highlight already honor.
  const fixationsVisible = fixationLayerVisible(
    engine,
    settings.categorySelectionId
  )

  // Hoisted settings read (deep $state proxy); shapes both the legend (the
  // No-AOI entry is omitted) and the gaze source's noAoiStyleIdx sentinel.
  const hideNoAoi = settings.hideNoAoi ?? false

  const stylingAndLegend = createStylingAndLegend(
    aoiData,
    noAoiTreatment,
    showEventStripMarkers ? groupedEventChannels : [],
    groupedCategories,
    hideNoAoi
  )

  // --- Gaze segments + optional event overlay ---
  const reader = engine.getReader()
  if (!reader) throw new Error('Data engine reader not initialized')
  const aoiGroupReader = engine.getAoiGroupReader()
  if (!aoiGroupReader) throw new Error('AOI reader not initialized')

  type SegmentReader = typeof reader
  type GroupReader = typeof aoiGroupReader

  /**
   * Frame-invariant AOI resolution, hoisted out of the render loop: resolved
   * VISIBLE style slices per segment, in CSR form over the exact iteration
   * order the renderer walks (participants in `participantIds` order, segments
   * in range order; a segment's slot is `slotBase[pIndex] + localId`).
   * Values are byte-identical to the inline resolution this replaces — the
   * builder runs the same `getSegmentAoisUniqueDirect` + `aoiOrderMap` walk
   * the render loops used to run per frame; it is the SINGLE definition of the
   * resolution policy (composite, highlight rings, and hover hit-test all read
   * its output).
   *
   * Alongside the slices it builds their TRANSPOSE for the ring painter: per
   * (style, participant) the contributing segment slots in time order —
   * bucket b = styleIdx * pIds.length + pIndex spans
   * occSlot[occStart[b] .. occStart[b+1]). A fixation contributes one
   * occurrence per visible slice, a no-visible-AOI fixation one occurrence
   * under `noAoiIdx`, a kept non-fixation one under its category style. The
   * ring pass thus iterates ONLY the highlighted style's occurrences instead
   * of every segment.
   */
  function buildResolvedSlices(
    segReader: SegmentReader,
    groupReader: GroupReader,
    pIds: number[],
    sId: number,
    orderMap: Int16Array,
    catMap: Int16Array,
    noAoiIdx: number,
    styleCount: number,
    fixVisible: boolean
  ): ResolvedSlices {
    const segBuf = segReader.segmentBufferRaw
    const slotBase = new Int32Array(pIds.length)
    let totalSegs = 0
    for (let p = 0; p < pIds.length; p++) {
      slotBase[p] = totalSegs
      const { startIndex, endIndex } = segReader.getSegmentRange(sId, pIds[p])
      totalSegs += endIndex - startIndex
    }
    const sliceStart = new Uint32Array(totalSegs + 1)
    let sliceStyles = new Int16Array(totalSegs + 16)
    const overlap = new Uint16Array(Math.max(64, orderMap.length))
    let n = 0
    let slot = 0
    for (let p = 0; p < pIds.length; p++) {
      const { startIndex, endIndex } = segReader.getSegmentRange(sId, pIds[p])
      for (let i = startIndex; i < endIndex; i++) {
        sliceStart[slot++] = n
        const categoryId = segBuf[i * SEGMENT_STRIDE + SegmentField.CATEGORY_ID] | 0
        // Gated fixations resolve to zero slices; with noAoiIdx also -1 they
        // vanish from paint, hover, and the occ transpose alike.
        if (categoryId !== FIXATION_CATEGORY_ID || !fixVisible) continue
        const count = groupReader.getSegmentAoisUniqueDirect(i, sId, overlap)
        for (let idx = 0; idx < count; idx++) {
          const styleIdx = orderMap[overlap[idx]]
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
    const styleOfSlot = (s: number, categoryId: number): number => {
      if (categoryId !== FIXATION_CATEGORY_ID) {
        return categoryId >= 0 && categoryId < catMap.length ? catMap[categoryId] : -1
      }
      return sliceStart[s + 1] - sliceStart[s] === 0 ? noAoiIdx : -2 // -2 = slices
    }
    let occCursor = new Uint32Array(0)
    let occSlotFill = new Uint32Array(0)
    for (let pass = 0; pass < 2; pass++) {
      slot = 0
      for (let p = 0; p < P; p++) {
        const { startIndex, endIndex } = segReader.getSegmentRange(sId, pIds[p])
        for (let i = startIndex; i < endIndex; i++, slot++) {
          const categoryId = segBuf[i * SEGMENT_STRIDE + SegmentField.CATEGORY_ID] | 0
          const sIdx = styleOfSlot(slot, categoryId)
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

  // stylingAndLegend.category[i] is built 1:1 (same order) from groupedCategories[i],
  // so map each group's member category ids straight to `aoiStyleCount + i` — no
  // per-item parseInt of the identifier and no O(categories^2) `.find`.
  const categoryStyleIdxMap = new Int16Array(categoryData.length).fill(-1)
  for (let i = 0; i < groupedCategories.length; i++) {
    const memberIds = groupedCategories[i].memberIds
    for (let m = 0; m < memberIds.length; m++) {
      const memberId = memberIds[m]
      if (memberId >= 0 && memberId < categoryStyleIdxMap.length) {
        categoryStyleIdxMap[memberId] = aoiStyleCount + i
      }
    }
  }

  const eventStripBaseStyleIdx =
    aoiStyleCount + stylingAndLegend.category.length

  const stimulusAoiCount = engine.metadata?.aois.data[stimulusId]?.length ?? 0
  const maxAoiIdInMeta = Math.max(...aoiData.map(a => a.id), 0)
  const aoiBufferSize = Math.max(stimulusAoiCount, maxAoiIdInMeta + 1)
  const aoiOrderMap = new Int16Array(aoiBufferSize).fill(-1)
  for (let i = 0; i < aoiData.length; i++) aoiOrderMap[aoiData[i].id] = i

  // -1 turns the No-AOI fallback off: under hideNoAoi the style itself is
  // omitted (category styles occupy index aoiData.length); under a gated
  // fixation layer the styles stay (indices must not shift) but no fixation
  // paints. Shared verbatim by the slice builder and gazeSource.noAoiStyleIdx.
  const sliceNoAoiStyleIdx =
    hideNoAoi || !fixationsVisible ? -1 : aoiData.length
  const sliceStyleCount =
    aoiStyleCount +
    stylingAndLegend.category.length +
    stylingAndLegend.event.length

  // FNV-1a signature over everything the slice resolution + its transpose
  // depend on. Dataset identity rides on the WeakMap key (a new dataset builds
  // a new group reader); zoom/time-range changes deliberately do NOT enter the
  // signature.
  let sliceSig = 0x811c9dc5
  const mix = (v: number) => {
    sliceSig = Math.imul(sliceSig ^ v, 0x01000193)
  }
  mix(stimulusId)
  mix(aoiGroupReader.version)
  mix(sliceNoAoiStyleIdx + 2)
  mix(sliceStyleCount)
  // hideNoAoi=true and a gated fixation layer share sliceNoAoiStyleIdx=-1 but
  // build DIFFERENT slices (tagged fixations resolve under the former only).
  mix(fixationsVisible ? 1 : 0)
  for (let i = 0; i < aoiOrderMap.length; i++) mix(aoiOrderMap[i] + 2)
  for (let i = 0; i < categoryStyleIdxMap.length; i++) mix(categoryStyleIdxMap[i] + 2)
  for (let i = 0; i < participantIds.length; i++) mix(participantIds[i] + 1)

  const perReader = resolvedSliceCacheOf(aoiGroupReader)
  let resolvedSlices = perReader.get(sliceSig)
  if (!resolvedSlices) {
    resolvedSlices = buildResolvedSlices(
      reader, aoiGroupReader, participantIds, stimulusId, aoiOrderMap,
      categoryStyleIdxMap, sliceNoAoiStyleIdx, sliceStyleCount, fixationsVisible
    )
    // Small cap: several plots with distinct selections/groups on one dataset
    // each keep their entry; beyond that the oldest goes.
    if (perReader.size >= 8) {
      perReader.delete(perReader.keys().next().value as number)
    }
    perReader.set(sliceSig, resolvedSlices)
  }

  const totalStyleCount =
    aoiStyleCount +
    stylingAndLegend.category.length +
    stylingAndLegend.event.length
  // Event overlay buckets only (small — one strip per merged event). There are no
  // gaze rect buckets: the renderer composites the gaze rects straight from the
  // binary segment store via `gazeSource` (see below).
  const eventBuckets = Array.from(
    { length: totalStyleCount },
    () => new Float32GrowBuffer(512)
  )

  const isOrdinal = settings.timeline === 'ordinal'
  const isRelative = settings.timeline === 'relative'
  // Hoist every reactive `settings` read OUT of the per-segment loop: `settings`
  // is a deep $state proxy (item.settings), so each property read is a proxy
  // `get` — one settings read per segment cost ~190 ms on a large set.
  const relTimelineStart = settings.timelineStart
  const relTimelineEnd = settings.timelineEnd
  const participants: ScarfParticipant[] = new Array(participantIds.length)
  // Snapshot the participant-label table once (a single proxy traversal) instead
  // of calling getParticipant() — which re-reads `engine.metadata.participants.data`
  // through the deep $state proxy — for every row inside the loop below.
  const participantData = engine.metadata?.participants.data
  // Per-participant-row projection (raw start/end → normalized x). Consumed by the
  // fused gaze render (via gazeSource) and the event overlay below.
  const projClipMin = new Float32Array(participantIds.length)
  const projClipMax = new Float32Array(participantIds.length)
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
        clipMin = locked.windows[pIndex].timeStart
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

    // Consumed by the fused gaze render (via gazeSource) and the event overlay below.
    projClipMin[pIndex] = clipMin
    projClipMax[pIndex] = clipMax
    projScale[pIndex] = scale

    if (showEventStripMarkers) {
      // Merge this participant's events across ALL visible channels, pack them
      // into shared lanes (greedy, type-order tiebreak), then push each as a
      // strip into its channel bucket so the renderer can colour it by type.
      const merged: OverlayEvent[] = []
      const mStyleIdx: number[] = []
      const mX: number[] = []
      const mW: number[] = []
      const mPoint: number[] = []

      for (let chIdx = 0; chIdx < groupedEventChannels.length; chIdx++) {
        const group = groupedEventChannels[chIdx]
        const styleIdx = eventStripBaseStyleIdx + chIdx
        const chEvents: { start: number; end: number; isPoint: boolean }[] = []
        for (let mIdx = 0; mIdx < group.memberIds.length; mIdx++) {
          const buf = getEventBuffer(engine, stimulusId, group.memberIds[mIdx], pid)
          if (!buf || buf.length < 2) continue
          for (let i = 0; i + 1 < buf.length; i += 2) {
            const start = buf[i]
            const duration = buf[i + 1]
            if (duration === 0) {
              if (start < clipMin || start >= clipMax) continue
              chEvents.push({ start, end: start, isPoint: true })
            } else {
              const end = start + duration
              if (end <= clipMin || start >= clipMax) continue
              chEvents.push({ start: Math.max(clipMin, start), end: Math.min(clipMax, end), isPoint: false })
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
            mStyleIdx.push(styleIdx)
            mX.push((ev.start - clipMin) * scale)
            mW.push(w)
            mPoint.push(ev.isPoint ? 1 : 0)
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

    const prow = participantData?.[pid]
    participants[pIndex] = {
      id: pid,
      label: (prow?.[1] ?? prow?.[0]) ?? '',
      width: 0,
    }
  }

  const visualEventBuckets = eventBuckets.map(b => b.finalize())

  // Fused gaze source: everything the renderer/hover/highlight need to composite
  // the gaze rects straight from the binary store — refs + the already-computed
  // style maps + the per-participant projection arrays.
  const gazeSource: ScarfGazeSource = {
    reader,
    participantIds,
    stimulusId,
    isOrdinal,
    projClipMin,
    projClipMax,
    projScale,
    categoryStyleIdxMap,
    // The slice builder's sentinel verbatim — paint and slices must agree.
    noAoiStyleIdx: sliceNoAoiStyleIdx,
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
    visualEventBuckets,
    gazeSource,
    isOverlay: showEventStripMarkers,
    eventZoneConcurrency: observedMaxConcurrency,
    ...(locked?.leftOut ? { leftOut: locked.leftOut } : {}),
  }
}

/**
 * Maps raw legend data to LegendGroup array.
 */
export function mapDataToLegendGroups(
  groups: ScarfLegendGroup[]
): LegendGroup[] {
  return groups.map(group => ({
    title: group.title,
    items: group.items.map(({ identifier, name, color, styleType }) => ({
      identifier,
      name,
      color,
      type: styleType,
    })),
  }))
}

/**
 * Computes the highlight mask based on used highlights. Null when none of them
 * is drawn here (an AOI outside the plot's selection): nothing dims then.
 */
export function calculateHighlightMask(
  usedHighlights: readonly string[],
  identifierSystem: { idToIndex: Map<string, number>; totalIdentifiers: number }
): Uint8Array | null {
  if (!usedHighlights || usedHighlights.length === 0) return null
  const total = identifierSystem.totalIdentifiers
  if (!total) return null

  const mask = new Uint8Array(total)
  const { idToIndex } = identifierSystem
  let any = false
  for (let i = 0; i < usedHighlights.length; i++) {
    const idx = idToIndex.get(usedHighlights[i])
    if (idx != null) mask[idx] = 1
    any ||= idx != null
  }
  return any ? mask : null
}

/**
 * Creates dense style arrays for rectangles and events for O(1) access during render.
 */
export function createStyleArrays(
  identifierSystem: { indexToId: Map<number, string> },
  rectStyleMap: Map<string, ScarfRectStyle>,
  eventStyleMap: Map<string, ScarfEventStyle>,
  rectBucketCount: number,
  eventBucketCount: number
) {
  const { indexToId } = identifierSystem
  const rectFallback = { normal: { fill: UI_COLORS.FALLBACK_MARK } }
  const eventFallback = { normal: { stroke: UI_COLORS.FALLBACK_MARK, strokeWidth: 1 } }

  const rectStyles = new Array(rectBucketCount)
  for (let i = 0; i < rectBucketCount; i++) {
    const id = indexToId.get(i)
    rectStyles[i] =
      id !== undefined ? (rectStyleMap.get(id) ?? rectFallback) : rectFallback
  }

  const eventStyles = new Array(eventBucketCount)
  for (let i = 0; i < eventBucketCount; i++) {
    const id = indexToId.get(i)
    eventStyles[i] =
      id !== undefined
        ? (eventStyleMap.get(id) ?? eventFallback)
        : eventFallback
  }

  return { rectStyles, eventStyles }
}
