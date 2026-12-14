// What the scarf's scene reads from its data, once per data object: the span field of the gaze
// rows, every colour parsed into RGBA floats, the event colours, the names and the legend as the
// shared chrome takes them, and the extent of the rows in data units. Everything the transformer hands over as objects (style
// items, legend groups, participants) is read into typed arrays here, once, memoised by the data.
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { packSpans } from '$lib/render/kit/spans'
import { spanWeight, type SpanField } from '$lib/render/scene'
import { timeTicks } from '$lib/render/chrome/axes'
import { BOX } from '$lib/render/chrome/frame'
import { SWATCH, type LegendSpec } from '$lib/render/chrome/legend'
import type { NamesSpec } from '$lib/render/chrome/names'
import { chromeInks, cssPalette, FACE, type ChromeInks } from '$lib/render/chrome/tokens'
import { SCARF_LAYOUT } from '../const'
import type { ScarfData, ScarfStyleItem } from '../types'
import { listedLegendGroups } from './transformer'

/** The thin band of a non-fixation inside the bar: centred, or on the seam when an event band hangs below. */
const THIN = SCARF_LAYOUT.HEIGHT_NON_FIXATION_DEFAULT / SCARF_LAYOUT.HEIGHT_BAR_DEFAULT
const SHAPE = { fixation: SWATCH.BLOCK, nonFixation: SWATCH.THIN, event: SWATCH.STRIP } as const

export interface ScarfPrepared {
  /** Rows (participants). */
  readonly n: number
  /** The participant names, one per row, left of the rows. */
  readonly names: NamesSpec
  readonly styleItems: readonly ScarfStyleItem[]
  /** Style indices of each highlight ref a style carries. */
  readonly stylesOfRef: ReadonlyMap<number, readonly number[]>
  /** First event style: the AOI and eye-movement styles come before it. */
  readonly eventBase: number
  /** The gaze rows, null without a drawable segment. */
  readonly field: SpanField | null
  /** RGBA and highlight ref per slot of the field (the styles its rows use, in style order). */
  readonly slotColors: Float32Array
  readonly slotRefs: Int32Array
  /** Segments the field holds, and the parts they draw (one per AOI slice, one per non-fixation). */
  readonly segments: number
  readonly parts: number
  /** The scale the field and the axis share: base, resolution, and the rows' extent in data units. */
  readonly base: number
  readonly ticksPerUnit: number
  readonly lo: number
  readonly hi: number
  /**
   * Every row shows one piece, the axis's own window, at the axis's scale: the rows are drawn on
   * the time axis itself, so a pan or zoom of the axis moves them. Otherwise (a relative timeline,
   * rows cut to their own event windows) each row is laid out in unit space as the transformer
   * projected it.
   */
  readonly shared: boolean
  /** The event band: drawn at all, and its lanes. */
  readonly overlay: boolean
  readonly lanes: number
  /** Event styles that hold strips, their RGBA and refs. */
  readonly eventStyles: Int32Array
  readonly eventColors: Float32Array
  readonly eventRefs: Int32Array
  /** RGBA of every style, for the highlight rings. */
  readonly styleColors: Float32Array
  readonly legend: LegendSpec
  /** The palette: the chrome's inks with the names' and the legend's, then the slots, then the events. */
  readonly inks: ChromeInks
  readonly paletteSlots: number
  readonly paletteEvents: number
}

const prepared = new WeakMap<ScarfData, ScarfPrepared>()

function legendOf(data: ScarfData): LegendSpec {
  const groups = listedLegendGroups(data)
  const labels: string[] = []
  const titles: string[] = []
  const starts: number[] = []
  let count = 0
  for (const g of groups) count += g.items.length
  const css: string[] = []
  const refs = new Int32Array(count)
  const shapes = new Uint8Array(count)
  for (const g of groups) {
    starts.push(labels.length)
    titles.push(g.title)
    for (const item of g.items) {
      const i = labels.length
      labels.push(item.name)
      css.push(item.color)
      refs[i] = item.identifier
      shapes[i] = SHAPE[item.styleType]
    }
  }
  return { labels, colors: cssPalette(css), refs, shapes, groups: Uint32Array.from(starts), titles }
}

/** One row of every row is shown in one piece over the axis's window at its scale. */
function isShared(data: ScarfData): boolean {
  const gs = data.gazeSource
  const { minValue, maxValue } = data.timeline
  const span = maxValue - minValue
  if (!(span > 0)) return false
  for (let p = 0; p < gs.participantIds.length; p++) {
    const k = gs.projOffsets[p] * 3
    if (gs.projOffsets[p + 1] - gs.projOffsets[p] !== 1) return false
    if (gs.projPieces[k] !== minValue || gs.projPieces[k + 1] !== maxValue || gs.projPieces[k + 2] !== 0) return false
    if (Math.abs(gs.projScale[p] * span - 1) > 1e-6) return false
  }
  return true
}

function grownTo<T extends Float64Array | Uint16Array>(from: T, to: T): T {
  to.set(from)
  return to
}

/** A binary max-heap of segment indices. */
function heapPush(heap: number[], v: number): void {
  let i = heap.push(v) - 1
  while (i > 0) {
    const up = (i - 1) >> 1
    if (heap[up] >= heap[i]) break
    ;[heap[up], heap[i]] = [heap[i], heap[up]]
    i = up
  }
}
function heapPop(heap: number[]): void {
  const last = heap.pop()
  if (last === undefined || heap.length === 0) return
  heap[0] = last
  let i = 0
  for (;;) {
    const l = 2 * i + 1
    const r = l + 1
    let top = i
    if (l < heap.length && heap[l] > heap[top]) top = l
    if (r < heap.length && heap[r] > heap[top]) top = r
    if (top === i) return
    ;[heap[top], heap[i]] = [heap[i], heap[top]]
    i = top
  }
}

/**
 * A row's segments made disjoint as they are painted, in the recording's order: where two overlap
 * (a blink exported inside its saccade, two sessions of one participant joined) the later one
 * covers the earlier, which shows again after it. A segment that ends before it starts is left
 * out. The pieces come in time order; neighbouring pieces of one segment are one piece.
 */
export function paintedPieces(start: ArrayLike<number>, end: ArrayLike<number>, look: ArrayLike<number>): { start: number[]; end: number[]; look: number[] } {
  const byStart: number[] = []
  const edges: number[] = []
  for (let i = 0; i < start.length; i++) {
    if (!(end[i] > start[i])) continue
    byStart.push(i)
    edges.push(start[i], end[i])
  }
  byStart.sort((a, b) => start[a] - start[b] || a - b)
  edges.sort((a, b) => a - b)
  const out = { start: [] as number[], end: [] as number[], look: [] as number[] }
  const active: number[] = []
  let next = 0
  let shown = -1
  for (let e = 0; e < edges.length - 1; e++) {
    const t0 = edges[e]
    const t1 = edges[e + 1]
    if (t1 === t0) continue
    while (next < byStart.length && start[byStart[next]] <= t0) heapPush(active, byStart[next++])
    while (active.length > 0 && end[active[0]] <= t0) heapPop(active)
    if (active.length === 0) {
      shown = -1
      continue
    }
    const top = active[0]
    if (top === shown && out.end[out.end.length - 1] === t0) out.end[out.end.length - 1] = t1
    else {
      out.start.push(t0)
      out.end.push(t1)
      out.look.push(look[top])
    }
    shown = top
  }
  return out
}

export function prepareScarf(data: ScarfData): ScarfPrepared {
  const known = prepared.get(data)
  if (known) return known
  const gs = data.gazeSource
  const { reader, participantIds, stimulusId, isOrdinal, projOffsets, projPieces, categoryStyleIdxMap } = gs
  const { resolvedSlotBase, resolvedSliceStart, resolvedSliceStyles } = gs
  const styling = data.stylingAndLegend
  const styleItems = [...styling.aoi, ...styling.category, ...styling.event, ...styling.shown]
  const eventBase = styling.aoi.length + styling.category.length
  const overlay = data.isOverlay
  const lanes = overlay ? Math.max(0, Math.floor(data.eventZoneConcurrency ?? 0)) : 0
  const thinY0 = overlay ? 1 - THIN : (1 - THIN) / 2
  const thinY1 = thinY0 + THIN

  // Distinct looks: the thin band of one style, or a fixation's slices stacked top to bottom
  // (slice 0 on top, as the app's composite stacks them).
  const lookIndex = new Map<string, number>()
  const looks: number[][] = []
  const thin: boolean[] = []
  const lookOf = (key: string, slots: number[], isThin: boolean): number => {
    const found = lookIndex.get(key)
    if (found !== undefined) return found
    lookIndex.set(key, looks.length)
    looks.push(slots)
    thin.push(isThin)
    return looks.length - 1
  }

  const n = participantIds.length
  let total = 0
  for (let p = 0; p < n; p++) {
    const { startIndex, endIndex } = reader.range(stimulusId, participantIds[p])
    total += Math.max(endIndex - startIndex, 0)
  }
  const styleLimit = styleItems.length
  const thinLook = new Int32Array(styleLimit).fill(-1)
  const fullLook = new Int32Array(styleLimit).fill(-1)
  const rowStart = new Uint32Array(n + 1)
  let starts = new Float64Array(total)
  let ends = new Float64Array(total)
  let styles = new Uint16Array(total)
  let kept = 0
  let parts = 0
  let lo = data.timeline.minValue
  let hi = data.timeline.maxValue
  for (let p = 0; p < n; p++) {
    rowStart[p] = kept
    let reach = -Infinity
    let disjoint = true
    const { startIndex, endIndex } = reader.range(stimulusId, participantIds[p])
    for (let i = startIndex; i < endIndex; i++) {
      const local = i - startIndex
      const category = reader.category[i]
      let look = -1
      let count = 0
      if (category !== FIXATION_CATEGORY_ID) {
        const style = category < categoryStyleIdxMap.length ? categoryStyleIdxMap[category] : -1
        if (style >= 0 && style < styleLimit) {
          look = thinLook[style] >= 0 ? thinLook[style] : lookOf(`t${style}`, [style], true)
          thinLook[style] = look
          count = 1
        }
      } else {
        const slot = resolvedSlotBase[p] + local
        const s0 = resolvedSliceStart[slot]
        const s1 = resolvedSliceStart[slot + 1]
        count = s1 - s0
        if (count === 1 && fullLook[resolvedSliceStyles[s0]] >= 0) {
          look = fullLook[resolvedSliceStyles[s0]]
        } else if (count > 0) {
          const slices = Array.from(resolvedSliceStyles.subarray(s0, s1))
          look = lookOf(`f${slices.join(',')}`, slices, false)
          if (count === 1) fullLook[slices[0]] = look
        }
      }
      if (look < 0) continue
      const start = isOrdinal ? local : reader.startMs[i]
      const end = isOrdinal ? local + 1 : reader.endMs[i]
      starts[kept] = start
      ends[kept] = end
      styles[kept] = look
      kept++
      parts += count
      if (start < lo) lo = start
      if (end > hi) hi = end
      if (start < reach || end < start) disjoint = false
      reach = Math.max(reach, end)
    }
    if (!disjoint) {
      const row = paintedPieces(starts.subarray(rowStart[p], kept), ends.subarray(rowStart[p], kept), styles.subarray(rowStart[p], kept))
      const at = rowStart[p]
      if (at + row.start.length > starts.length) {
        const grown = Math.max(starts.length * 2, at + row.start.length)
        starts = grownTo(starts, new Float64Array(grown))
        ends = grownTo(ends, new Float64Array(grown))
        styles = grownTo(styles, new Uint16Array(grown))
      }
      starts.set(row.start, at)
      ends.set(row.end, at)
      styles.set(row.look, at)
      kept = at + row.start.length
    }
    for (let k = projOffsets[p] * 3; k < projOffsets[p + 1] * 3; k += 3) {
      lo = Math.min(lo, projPieces[k])
      hi = Math.max(hi, projPieces[k + 1])
    }
  }
  rowStart[n] = kept

  // Slots are the styles the rows use, numbered from 0 in style order. The parts of a look share
  // its segment's time equally, a thin non-fixation band all of it: dense pixels blend dwell.
  const used = Array.from(new Set(looks.flat())).sort((x, y) => x - y)
  const slotOf = new Map<number, number>()
  used.forEach((style, k) => slotOf.set(style, k))
  const partCount = looks.reduce((m, l) => m + l.length, 0)
  const table = new Float32Array(looks.length * 2 + partCount * 4)
  let part = 0
  looks.forEach((slots, s) => {
    table[s * 2] = part
    table[s * 2 + 1] = slots.length
    slots.forEach((style, j) => {
      const y0 = thin[s] ? thinY0 : j / slots.length
      const y1 = thin[s] ? thinY1 : (j + 1) / slots.length
      const at = looks.length * 2 + part * 4
      table[at] = slotOf.get(style) ?? 0
      table[at + 1] = y0
      table[at + 2] = y1
      table[at + 3] = spanWeight(j, slots.length)
      part++
    })
  })

  const slotCount = used.length
  const slotColors = cssPalette(used.map(style => styleItems[style].color))
  const slotRefs = Int32Array.from(used, style => styleItems[style].identifier)
  const styleColors = cssPalette(styleItems.map(item => item.color))
  const stylesOfRef = new Map<number, number[]>()
  styleItems.forEach((item, s) => stylesOfRef.set(item.identifier, [...(stylesOfRef.get(item.identifier) ?? []), s]))

  // The scale's base sits at or below everything it holds: the rows, the axis's window and 0.
  const base = Math.min(lo, data.timeline.minValue, 0)
  const ticksPerUnit = timeTicks(Math.max(hi, data.timeline.maxValue) - base)
  const field = n > 0 && kept > 0
    ? packSpans({
      rowStart, start: starts.subarray(0, kept), end: ends.subarray(0, kept), style: styles.subarray(0, kept),
      styles: table, styleCount: looks.length, slotCount, base, ticksPerUnit,
    })
    : null

  // Event and visibility strips: one colour per style that holds strips.
  const buckets = data.visualEventBuckets
  const eventList: number[] = []
  for (let s = 0; s < Math.min(buckets.length, styleItems.length); s++) if (buckets[s].length > 0) eventList.push(s)
  const eventStyles = Int32Array.from(eventList)
  const eventColors = cssPalette(eventList.map(s => styleItems[s].color))
  const eventRefs = Int32Array.from(eventList, s => styleItems[s].identifier)

  const byId = new Map<number, string>()
  for (const participant of data.participants) byId.set(participant.id, participant.label)
  const names: NamesSpec = { side: 'left', labels: participantIds.map(id => byId.get(id) ?? String(id)), centers: null, box: BOX.DATA, title: '', face: FACE.REGULAR }
  const legend = legendOf(data)
  const inks = chromeInks({ names: [names], legend })
  const paletteSlots = inks.next
  const paletteEvents = paletteSlots + (field === null ? 0 : slotCount)
  const result: ScarfPrepared = {
    n, names, styleItems, stylesOfRef, eventBase, field, slotColors, slotRefs, segments: kept, parts,
    base, ticksPerUnit, lo, hi, shared: isShared(data), overlay, lanes,
    eventStyles, eventColors, eventRefs, styleColors, legend,
    inks, paletteSlots, paletteEvents,
  }
  prepared.set(data, result)
  return result
}
