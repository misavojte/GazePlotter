// Highlight rings: where a highlighted gaze segment is too brief to show its colour in the blend,
// a ring points at it without widening it (SCARF_LAYOUT, HIGHLIGHT_*). The verdicts are those of
// the app's renderer (drawHighlightMarkersFromBinary and runHighlightWindow), judged at the plot
// width decide was given: segment centres in content px, a window of HIGHLIGHT_WINDOW_PX, rings
// of a stretch clustered when closer than two radii. The overlay draws them.
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { SCARF_LAYOUT } from '../const'
import type { ScarfGazeSource } from '../types'

/** One ring: a capsule from the centre of its first faint segment to the centre of its last, content px of the data width. */
export interface RingSink {
  (style: number, row: number, fromPx: number, toPx: number): void
}

/**
 * Calls `sink` for every ring of the highlighted gaze styles (`mask[style] === 1`, styles below
 * `styleLimit`) at a data width of `width` content px, with a ring radius `radius`.
 */
export function highlightRings(gs: ScarfGazeSource, mask: Uint8Array, styleLimit: number, width: number, radius: number, sink: RingSink): void {
  const { reader, participantIds, stimulusId, isOrdinal, projOffsets, projPieces, projScale } = gs
  const { resolvedSlotBase, resolvedSliceStart, resolvedOccStart, resolvedOccSlot } = gs
  const P = participantIds.length
  const half = SCARF_LAYOUT.HIGHLIGHT_WINDOW_PX / 2
  const clusterGap = 2 * radius
  let capacity = 0
  let ctr = new Float64Array(0)
  let wt = new Float64Array(0)
  let xStart = new Float64Array(0)
  let xEnd = new Float64Array(0)
  let boundary = new Uint8Array(0)
  let deque = new Int32Array(0)
  for (let style = 0; style < styleLimit; style++) {
    if (mask[style] !== 1) continue
    for (let p = 0; p < P; p++) {
      const b = style * P + p
      if (b + 1 >= resolvedOccStart.length) continue
      const o0 = resolvedOccStart[b]
      const o1 = resolvedOccStart[b + 1]
      if (o0 === o1) continue
      const need = (o1 - o0) * (projOffsets[p + 1] - projOffsets[p])
      if (need > capacity) {
        capacity = need
        ctr = new Float64Array(need)
        wt = new Float64Array(need)
        xStart = new Float64Array(need)
        xEnd = new Float64Array(need)
        boundary = new Uint8Array(need)
        deque = new Int32Array(need)
      }
      const scale = projScale[p]
      const { startIndex } = reader.range(stimulusId, participantIds[p])
      const base = resolvedSlotBase[p]
      let m = 0
      for (let piece = projOffsets[p] * 3; piece < projOffsets[p + 1] * 3; piece += 3) {
        const clipMin = projPieces[piece]
        const clipMax = projPieces[piece + 1]
        const pieceX = projPieces[piece + 2] * width
        for (let k = o0; k < o1; k++) {
          const slot = resolvedOccSlot[k]
          const local = slot - base
          const i = startIndex + local
          let start = isOrdinal ? local : reader.startMs[i]
          let end = isOrdinal ? local + 1 : reader.endMs[i]
          if (end <= clipMin) continue
          if (start >= clipMax) break
          start = Math.max(clipMin, start)
          end = Math.min(clipMax, end)
          // A fixation splits the bar by its slices, a non-fixation fills its own band.
          let share = 1
          if (reader.category[i] === FIXATION_CATEGORY_ID) share = Math.min(1 / (resolvedSliceStart[slot + 1] - resolvedSliceStart[slot]), 1)
          const x0 = pieceX + (start - clipMin) * scale * width
          const w = (end - start) * scale * width
          ctr[m] = x0 + w * 0.5
          xStart[m] = x0
          xEnd[m] = x0 + w
          wt[m] = w * share
          boundary[m] = x0 <= 0.001 || x0 + w >= width - 0.001 ? 1 : 0
          m++
        }
      }
      // The window: a monotonic deque holds the widest weight within half of a centre, winSum the weights.
      let lo = 0
      let hiPtr = 0
      let winSum = 0
      let head = 0
      let tail = 0
      let clusterStart = 0
      let clusterEnd = 0
      let clusterN = 0
      for (let s = 0; s < m; s++) {
        const cs = ctr[s]
        while (hiPtr < m && xStart[hiPtr] <= cs + half) {
          while (tail > head && wt[deque[tail - 1]] <= wt[hiPtr]) tail--
          deque[tail++] = hiPtr
          winSum += wt[hiPtr]
          hiPtr++
        }
        while (lo < hiPtr && xEnd[lo] < cs - half) {
          winSum -= wt[lo]
          lo++
        }
        while (head < tail && deque[head] < lo) head++
        if (boundary[s] === 1) continue
        const own = wt[s]
        const threshold = own >= SCARF_LAYOUT.HIGHLIGHT_SELF_LEGIBLE_LIMIT ? 0 : SCARF_LAYOUT.HIGHLIGHT_SELF_LEGIBLE_LIMIT - own
        const widest = head < tail ? wt[deque[head]] : 0
        if (widest >= SCARF_LAYOUT.HIGHLIGHT_SINGLE_VISIBLE_LIMIT || winSum >= threshold) continue
        if (clusterN > 0 && cs - clusterEnd > clusterGap) {
          sink(style, p, clusterStart, clusterEnd)
          clusterN = 0
        }
        if (clusterN === 0) clusterStart = cs
        clusterEnd = cs
        clusterN++
      }
      if (clusterN > 0) sink(style, p, clusterStart, clusterEnd)
    }
  }
}
