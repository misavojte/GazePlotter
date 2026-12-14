// A seeded scarf input for the render tests: six participants, thirty segments each, four AOIs.
import { highlightRef } from '$lib/data/highlightRef'
import type { ScarfGazeSource } from '$lib/plots/scarf/types'
import type { ScarfRowsInput } from '$lib/render/kits/scarfRows'

export const ROWS = 6
export const PER_ROW = 30
export const AOI_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231']
export const SACCADE_STYLE = AOI_COLORS.length
export const FIX = 0
export const SACCADE = 1
export function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Six participants, thirty segments each, four AOIs. Every row holds one long fixation with empty
 * time on both sides, so its two ends are clean edges against the background.
 */
export function buildInput(seed: number): ScarfRowsInput {
  const r = rng(seed)
  const startMs: number[] = []
  const endMs: number[] = []
  const category: number[] = []
  const sliceStart: number[] = [0]
  const sliceStyles: number[] = []
  const ranges: [number, number][] = []
  for (let p = 0; p < ROWS; p++) {
    const first = startMs.length
    let t = r() * 50
    for (let k = 0; k < PER_ROW; k++) {
      const fixation = k % 2 === 0
      let d = fixation ? 150 + r() * 250 : 30 + r() * 30
      const aoi = Math.floor(r() * AOI_COLORS.length)
      if (k === 12) {
        t += 1500 + r() * 100
        d = 2500 + r() * 300
      }
      startMs.push(t)
      endMs.push(t + d)
      category.push(fixation ? FIX : SACCADE)
      if (fixation) sliceStyles.push(k === 12 ? p % AOI_COLORS.length : aoi)
      sliceStart.push(sliceStyles.length)
      t += d
      if (k === 12) t += 1500 + r() * 100
    }
    ranges.push([first, startMs.length])
  }
  const max = Math.max(...endMs)
  const projOffsets = new Uint32Array(ROWS + 1)
  const pieces: number[] = []
  for (let p = 0; p < ROWS; p++) {
    projOffsets[p] = p
    pieces.push(0, max, 0)
  }
  projOffsets[ROWS] = ROWS
  const participantIds = Array.from({ length: ROWS }, (_, p) => 100 + p)
  const gazeSource: ScarfGazeSource = {
    reader: {
      startMs: Float64Array.from(startMs),
      endMs: Float64Array.from(endMs),
      category: Uint32Array.from(category),
      range: (_stimulus, pid) => {
        const [startIndex, endIndex] = ranges[pid - 100]
        return { startIndex, endIndex }
      },
    },
    participantIds,
    stimulusId: 1,
    isOrdinal: false,
    projOffsets,
    projPieces: Float64Array.from(pieces),
    projScale: new Float32Array(ROWS).fill(1 / max),
    categoryStyleIdxMap: Int16Array.of(-1, SACCADE_STYLE),
    resolvedSlotBase: Int32Array.from(ranges.map(([a]) => a)),
    resolvedSliceStart: Uint32Array.from(sliceStart),
    resolvedSliceStyles: Int16Array.from(sliceStyles),
    resolvedOccStart: new Uint32Array(0),
    resolvedOccSlot: new Uint32Array(0),
  }
  const item = (kind: 'aoi' | 'category', id: number, name: string, color: string) => ({ identifier: highlightRef(kind, id), name, color })
  return {
    data: {
      participants: participantIds.map((id, p) => ({ id, label: `Participant ${p + 1}`, width: 1 })),
      timeline: { minValue: 0, maxValue: max },
      gazeSource,
      stylingAndLegend: {
        aoi: AOI_COLORS.map((c, i) => item('aoi', i, `AOI ${i + 1}`, c)),
        category: [item('category', SACCADE, 'Saccade', '#282828')],
        event: [],
        shown: [],
      },
    },
  }
}

