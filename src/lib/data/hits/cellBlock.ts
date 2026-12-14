import { computeHits } from './kernel'
import { Float64Builder, Uint32Builder } from './builders'
import type { FixationUnits, FrameTable, HitBlock, HitInput, MediumExtent, Track } from './types'

/**
 * The hit index block of one (medium, recording, unit kind): which items
 * each unit hits, as time intervals. Units are the rows of one cell of the
 * cell view (`segments` unit kind), local row 0 being the cell's first row.
 * An item is a part id: a given span's label through its import's
 * label-to-part table, an outline through its track's part. So a block
 * never depends on the AOI order, names or counting sources: the remap
 * takes items to AOI slots.
 *
 * Derived, never saved, never in undo.
 */
export interface CellBlock {
  /** Row index: the entries of row r are [rowOffsets[r], rowOffsets[r + 1]). */
  rowOffsets: Uint32Array
  entryItem: Uint32Array
  /** Hit interval of an entry in ms on the cell clock; NaN in both for a whole-unit hit. */
  entryT0: Float64Array
  entryT1: Float64Array
  /** Per row state (`UNIT_ON_MEDIUM`, `UNIT_OUTSIDE`, `UNIT_MISSING`), or null when every row is on the medium. */
  state: Uint8Array | null
}

/** Unit state: on the medium, or no medium is attached. */
export const UNIT_ON_MEDIUM = 0
/** A valid point off the medium extent. Such a unit hits no outline part. */
export const UNIT_OUTSIDE = 1
/** No position (NaN x or y) on a stimulus with outlines. */
export const UNIT_MISSING = 2

/** One given source's spans over the cell, in ms on the cell clock, sorted by start. */
export interface GivenSpans {
  startMs: Float64Array
  endMs: Float64Array
  label: Uint32Array
  /** The part of each label of the source's import; NONE (0xFFFFFFFF) when it has none. */
  labelPart: Uint32Array
}

/** Every outline on the cell's stimulus, as kernel views, whatever its AOI counts. */
export interface OutlineInput {
  parts: readonly Track[]
  /** The item (part id) of each track. */
  items: Uint32Array
  extent: MediumExtent
  /** Frames of a video medium on the cell clock (µs); null for a picture. */
  frames: FrameTable | null
}

export interface CellBlockInput {
  /** The cell's rows: start and end in ms on the cell clock, time-ordered; gaze points or null. */
  startMs: Float64Array
  endMs: Float64Array
  x: Float32Array | null
  y: Float32Array | null
  given: readonly GivenSpans[]
  outline: OutlineInput | null
  /**
   * The medium's extent when a picture or video is attached: a valid point
   * off it is Outside. Null when none is attached (no Outside).
   */
  extent: MediumExtent | null
  /**
   * When the video is on screen, ms on the cell clock ([start, end), the end
   * open where the length is unknown): a fixation wholly outside it is
   * Outside. Null for a picture, or when no medium is attached.
   */
  shownMs: [number, number] | null
  /** Gaze point to medium pixel. */
  toMediumX: (x: number) => number
  toMediumY: (y: number) => number
}

const NO_PART = 0xffffffff

/** Whether unit [u0, u1) meets the shown window [w0, w1); a zero-length unit meets it where it lies inside. */
const overlapsShown = ([w0, w1]: [number, number], u0: number, u1: number) => u0 < w1 && (u1 > w0 || (u0 === u1 && u0 >= w0))

/** Whether interval [a0, a1) covers unit [u0, u1) whole; a zero-length unit is covered by an equal or enclosing span. */
const covers = (a0: number, a1: number, u0: number, u1: number) => a0 <= u0 && (a1 >= u1) && (a1 > u0 || a0 === u0)

/**
 * The kernel's input for the cell's outlines, on medium pixels and the
 * cell clock in µs (keys, hidden spans and frames are on it too); null when the cell has no rows or its stimulus no outlines. Its
 * units are the input's own arrays, so a runner may transfer them.
 */
export function outlineHitInput(input: CellBlockInput): HitInput | null {
  const { startMs, endMs, outline } = input
  const n = startMs.length
  if (!outline || outline.parts.length === 0 || n === 0) return null
  const t0 = new Float64Array(n)
  const t1 = new Float64Array(n)
  const xs = new Float32Array(n)
  const ys = new Float32Array(n)
  for (let r = 0; r < n; r++) {
    t0[r] = startMs[r] * 1000
    t1[r] = Math.max(t0[r], endMs[r] * 1000)
    xs[r] = input.x ? input.toMediumX(input.x[r]) : Number.NaN
    ys[r] = input.y ? input.toMediumY(input.y[r]) : Number.NaN
  }
  const units: FixationUnits = { kind: 'fixation', t0, t1, x: xs, y: ys }
  return outline.frames
    ? { mode: 'frameGrid', units, parts: outline.parts, extent: outline.extent, frames: outline.frames }
    : { mode: 'static', units, parts: outline.parts, extent: outline.extent }
}

/** Builds one cell's block on this thread, the kernel included. */
export function buildCellBlockInline(input: CellBlockInput): CellBlock {
  const kernelInput = outlineHitInput(input)
  return buildCellBlock(input, kernelInput && computeHits(kernelInput))
}

/**
 * Builds one cell's block. Given spans are swept against the units: a span
 * covering a unit whole is a whole-unit hit, one overlapping it in part is a
 * partial entry clipped to the unit. `kernel` is the kernel's block for
 * `outlineHitInput(input)`, null when that is null.
 * States: Outside where the unit lies wholly outside the time its video is
 * on screen, or its point is valid and off the extent; missing where
 * the point is absent on a stimulus with outlines (the reader takes it as on
 * unless an outline counts there: `ItemSlots.judgesPoints`); on otherwise.
 */
export function buildCellBlock(input: CellBlockInput, kernel: HitBlock | null): CellBlock {
  const { startMs, endMs } = input
  const n = startMs.length
  const whole = new Uint32Builder()
  const pRow = new Uint32Builder()
  const pItem = new Uint32Builder()
  const pT0 = new Float64Builder()
  const pT1 = new Float64Builder()

  // Given spans: an active-set sweep over the rows (time-ordered by start).
  const live: number[] = []
  for (const source of input.given) {
    const m = source.startMs.length
    let next = 0
    live.length = 0
    for (let r = 0; r < n; r++) {
      const u0 = startMs[r]
      const u1 = endMs[r]
      while (next < m && source.startMs[next] <= u1) live.push(next++)
      // Drop the spans that ended before this unit, in place.
      let kept = 0
      for (let j = 0; j < live.length; j++) if (source.endMs[live[j]] >= u0) live[kept++] = live[j]
      live.length = kept
      for (let j = 0; j < kept; j++) {
        const k = live[j]
        const a0 = source.startMs[k]
        const a1 = source.endMs[k]
        const label = source.label[k]
        const item = label < source.labelPart.length ? source.labelPart[label] : NO_PART
        if (item === NO_PART) continue
        if (covers(a0, a1, u0, u1)) whole.push3(r, r + 1, item)
        else {
          const t0 = a0 > u0 ? a0 : u0
          const t1 = a1 < u1 ? a1 : u1
          if (t1 > t0) {
            pRow.push(r)
            pItem.push(item)
            pT0.push(t0)
            pT1.push(t1)
          }
        }
      }
    }
  }

  // Outline parts from the kernel, back on cell items and the cell clock.
  const outline = input.outline
  const hasOutlines = outline !== null && outline.parts.length > 0
  if (outline && kernel) {
    const items = outline.items
    for (let i = 0; i + 2 < kernel.runs.length; i += 3) whole.push3(kernel.runs[i], kernel.runs[i + 1], items[kernel.runs[i + 2]])
    for (let i = 0; i < kernel.partialRow.length; i++) {
      pRow.push(kernel.partialRow[i])
      pItem.push(items[kernel.partialItem[i]])
      pT0.push(kernel.partialT0[i] / 1000)
      pT1.push(kernel.partialT1[i] / 1000)
    }
  }

  // Per-row states: one rule, whatever counts.
  let state: Uint8Array | null = null
  const { x, y, extent, shownMs } = input
  for (let r = 0; r < n; r++) {
    const gx = x ? x[r] : Number.NaN
    const gy = y ? y[r] : Number.NaN
    let code = UNIT_ON_MEDIUM
    if (shownMs && !overlapsShown(shownMs, startMs[r], endMs[r])) {
      code = UNIT_OUTSIDE
    } else if (Number.isNaN(gx) || Number.isNaN(gy)) {
      if (hasOutlines) code = UNIT_MISSING
    } else if (extent) {
      const mx = input.toMediumX(gx)
      const my = input.toMediumY(gy)
      if (!(mx >= 0 && mx < extent.width && my >= 0 && my < extent.height)) code = UNIT_OUTSIDE
    }
    if (code === UNIT_ON_MEDIUM) continue
    state ??= new Uint8Array(n)
    state[r] = code
  }

  return indexBlock(n, whole.finish(), pRow.finish(), pItem.finish(), pT0.finish(), pT1.finish(), state)
}

/** Builds the row index: per row, its whole-unit hits, then its partial hits. */
function indexBlock(
  rows: number,
  rawRuns: Uint32Array,
  partialRow: Uint32Array,
  partialItem: Uint32Array,
  partialT0: Float64Array,
  partialT1: Float64Array,
  state: Uint8Array | null
): CellBlock {
  const rowOffsets = new Uint32Array(rows + 1)
  for (let i = 0; i + 2 < rawRuns.length; i += 3) for (let r = rawRuns[i]; r < rawRuns[i + 1]; r++) rowOffsets[r + 1]++
  for (let i = 0; i < partialRow.length; i++) rowOffsets[partialRow[i] + 1]++
  for (let r = 0; r < rows; r++) rowOffsets[r + 1] += rowOffsets[r]
  const total = rowOffsets[rows]
  const entryItem = new Uint32Array(total)
  const entryT0 = new Float64Array(total)
  const entryT1 = new Float64Array(total)
  const fill = rowOffsets.slice(0, rows)
  for (let i = 0; i + 2 < rawRuns.length; i += 3) {
    for (let r = rawRuns[i]; r < rawRuns[i + 1]; r++) {
      const at = fill[r]++
      entryItem[at] = rawRuns[i + 2]
      entryT0[at] = Number.NaN
      entryT1[at] = Number.NaN
    }
  }
  for (let i = 0; i < partialRow.length; i++) {
    const at = fill[partialRow[i]]++
    entryItem[at] = partialItem[i]
    entryT0[at] = partialT0[i]
    entryT1[at] = partialT1[i]
  }
  return { rowOffsets, entryItem, entryT0, entryT1, state }
}
