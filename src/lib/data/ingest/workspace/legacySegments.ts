import { defaultUnitSets, emptyEvidence, EvidenceBuilder, evidenceFromNested, US_PER_MS } from '$lib/data/evidence/store'
import type { Evidence } from '$lib/data/evidence/types'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { gazeToMediumX, gazeToMediumY } from '$lib/data/media/stimulusMedia'
import { SHARED, hasExtent, transformOf, type MediaTable } from '$lib/data/media/table'
import { countText, listNames } from '$lib/shared/format'
import { field } from '$lib/data/fields'

/**
 * Segments as workspaces before the evidence store held them, read only by
 * the migration chain: the nested lists of `workspace.json` files, and the
 * `segments/*` entries of version 6 `.gazeplotter` files (Float32 rows of
 * five fields with a pool of AOI labels). Both become evidence: one `cell`
 * recording per (stimulus, participant), the labels given spans over their
 * unit.
 */

/** The marker a version 6 `.gazeplotter` file keeps in place of its segments. */
export interface StoredSegmentsMarker {
  stored: 'entries'
  maxParticipants: number
  stimuliCount: number
  hasSpatialData: boolean
}

export function isStoredSegments(value: unknown): value is StoredSegmentsMarker {
  return field(value, 'stored') === 'entries'
}

/** The version 6 entries, read as they were written. */
export interface LegacySegmentBuffers {
  legacy: 'v6-entries'
  segmentBuffer: Float32Array
  indexTable: Uint32Array
  aoiPool: Uint16Array
  spatialBuffer: Float32Array | null
  maxParticipants: number
  stimuliCount: number
}

export function isLegacySegmentBuffers(value: unknown): value is LegacySegmentBuffers {
  return field(value, 'legacy') === 'v6-entries'
}

const V6_STRIDE = 5
const V6_START = 0
const V6_END = 1
const V6_CATEGORY = 2
const V6_AOI_COUNT = 3
const V6_AOI_POINTER = 4

/** Reads the `segments/*` entries of a version 6 file (`read` returns an entry's bytes). */
export async function readLegacySegmentEntries(
  marker: StoredSegmentsMarker,
  read: (name: string) => Promise<ArrayBuffer | null>
): Promise<LegacySegmentBuffers> {
  const view = async <T>(name: string, bytes: number, make: (b: ArrayBuffer) => T): Promise<T | null> => {
    const buffer = await read(`segments/${name}`)
    if (!buffer) return null
    if (buffer.byteLength % bytes !== 0) throw new Error(`Invalid workspace file: the segments/${name} entry is truncated`)
    return make(buffer)
  }
  const segmentBuffer = await view('segmentBuffer', 4, b => new Float32Array(b))
  const indexTable = await view('indexTable', 4, b => new Uint32Array(b))
  const aoiPool = await view('aoiPool', 2, b => new Uint16Array(b))
  const spatialBuffer = await view('spatialBuffer', 4, b => new Float32Array(b))
  if (!segmentBuffer || !indexTable || !aoiPool) throw new Error('Invalid workspace file: segment entries are missing')
  return {
    legacy: 'v6-entries',
    segmentBuffer,
    indexTable,
    aoiPool,
    spatialBuffer: marker.hasSpatialData ? spatialBuffer : null,
    maxParticipants: marker.maxParticipants,
    stimuliCount: marker.stimuliCount,
  }
}

/** Evidence from version 6 buffers, cell by cell; rows of a cell sorted by start. */
export function evidenceFromLegacyBuffers(buffers: LegacySegmentBuffers): Evidence {
  const { segmentBuffer: seg, indexTable, aoiPool, spatialBuffer, maxParticipants: P, stimuliCount: S } = buffers
  const rows = Math.floor(seg.length / V6_STRIDE)
  if (indexTable.length < S * P * 2) throw new Error('Invalid workspace file: the segment index is shorter than its stimuli and participants')
  const builder = new EvidenceBuilder(rows, aoiPool.length, spatialBuffer !== null, 0, 'workspace', null)
  let order = new Uint32Array(0)
  for (let s = 0; s < S; s++) {
    for (let p = 0; p < P; p++) {
      const cell = (s * P + p) * 2
      const r0 = indexTable[cell]
      const r1 = indexTable[cell + 1]
      if (r1 <= r0) continue
      if (r1 > rows) throw new Error('Invalid workspace file: the segment index points past the segments')
      const n = r1 - r0
      if (order.length < n) order = new Uint32Array(n)
      const local = order.subarray(0, n)
      for (let k = 0; k < n; k++) local[k] = r0 + k
      local.sort((a, b) => seg[a * V6_STRIDE + V6_START] - seg[b * V6_STRIDE + V6_START] || a - b)
      for (let k = 0; k < n; k++) {
        const i = local[k]
        const base = i * V6_STRIDE
        const at = builder.rows++
        const startUs = seg[base + V6_START] * US_PER_MS
        const endUs = seg[base + V6_END] * US_PER_MS
        builder.startUs[at] = startUs
        builder.endUs[at] = endUs
        builder.category[at] = seg[base + V6_CATEGORY]
        if (builder.x && builder.y && spatialBuffer) {
          builder.x[at] = spatialBuffer[i * 2]
          builder.y[at] = spatialBuffer[i * 2 + 1]
        }
        const count = seg[base + V6_AOI_COUNT]
        const pointer = seg[base + V6_AOI_POINTER]
        for (let a = 0; a < count; a++) {
          const g = builder.givenRows++
          builder.givenStartUs[g] = startUs
          builder.givenEndUs[g] = endUs
          builder.givenLabel[g] = aoiPool[pointer + a]
        }
      }
      // A version 6 study does not say which format its gaze came from.
      builder.endRecording(s, p, '', 'unknown')
    }
  }
  return { ...emptyEvidence(), ...builder.finish(), unitSets: defaultUnitSets('workspace') }
}

/**
 * Evidence from the nested lists of a `workspace.json`: rows that are not
 * `[start, end, category, ...labels]` numbers are dropped, as the validator
 * did before.
 */
export function evidenceFromNestedJson(segments: unknown, spatial: unknown): Evidence {
  const lists = (v: unknown) => v === null || v === undefined || Array.isArray(v)
  if (!Array.isArray(segments) || !segments.every(s => lists(s) && (Array.isArray(s) ? s.every(lists) : true))) {
    throw new Error('Invalid workspace file: segments is not a list of segment lists per stimulus and participant')
  }
  const isRow = (row: unknown): row is number[] =>
    Array.isArray(row) && row.length >= 3 && typeof row[0] === 'number' && typeof row[1] === 'number' && typeof row[2] === 'number'
  const points = Array.isArray(spatial) ? spatial : null
  const nested: number[][][][] = []
  const xy: (number[] | null)[][][] = []
  for (let s = 0; s < segments.length; s++) {
    const byParticipant: unknown = segments[s]
    const lists: number[][][] = []
    const pointLists: (number[] | null)[][] = []
    if (Array.isArray(byParticipant)) {
      for (let p = 0; p < byParticipant.length; p++) {
        const list: unknown = byParticipant[p]
        const rawPoints: unknown = points?.[s]?.[p]
        const kept: number[][] = []
        const keptPoints: (number[] | null)[] = []
        if (Array.isArray(list)) {
          list.forEach((row: unknown, i: number) => {
            if (!isRow(row)) return
            kept.push(row)
            const point: unknown = Array.isArray(rawPoints) ? rawPoints[i] : null
            keptPoints.push(Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number' ? [point[0], point[1]] : null)
          })
        }
        lists.push(kept)
        pointLists.push(keptPoints)
      }
    }
    nested.push(lists)
    xy.push(pointLists)
  }
  return evidenceFromNested(nested, points ? xy : null)
}

/**
 * What reads differently in a version 6 study once it is version 7, for the
 * open report, count changes first:
 * - on a stimulus with a picture or video, a fixation whose point is off it
 *   and that no AOI of the file holds was No AOI and is Outside now;
 * - a video's AOIs have no record of when they were on screen (version 6
 *   kept none), so that time is unknown.
 * Run on the migrated evidence before the twin rule renumbers stimuli, so a
 * section's stimulus is its row in `stimulusNames`.
 */
export function reportSinceV6(
  evidence: Evidence,
  media: MediaTable,
  stimulusNames: readonly string[],
  noAoiName: string
): string[] {
  // Version 6 had one shared medium per stimulus row, placed by a rectangle (a custom rule: no screen needed).
  const shownOf = stimulusNames.map((_, s) => media.shown(media.mediumAt(s, SHARED), media.mappingAt(s, SHARED), null))
  const { rowStart, startUs, endUs, category, x, y } = evidence.segments
  const outside = new Uint32Array(stimulusNames.length)
  if (x && y) {
    // Rows a given span of the file holds: those were an AOI's in version 6 and stay so.
    const held = new Uint8Array(startUs.length)
    evidence.givenSources.forEach((source, k) => {
      const r0 = rowStart[source.recording] ?? 0
      const r1 = rowStart[source.recording + 1] ?? r0
      for (let g = evidence.given.rowStart[k]; g < evidence.given.rowStart[k + 1]; g++) {
        const gs = evidence.given.startUs[g]
        const ge = evidence.given.endUs[g]
        let lo = r0
        let hi = r1
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (startUs[mid] < gs) lo = mid + 1
          else hi = mid
        }
        for (let row = lo; row < r1 && startUs[row] < ge; row++) if (endUs[row] <= ge) held[row] = 1
      }
    })
    evidence.recordings.forEach((recording, r) => {
      for (let row = rowStart[r]; row < rowStart[r + 1]; row++) {
        if (held[row] || category[row] !== FIXATION_CATEGORY_ID) continue
        const gx = x[row]
        const gy = y[row]
        if (Number.isNaN(gx) || Number.isNaN(gy)) continue
        const at = startUs[row]
        const s = recording.sections.length === 1 ? recording.sections[0].stimulus : (recording.sections.find(c => at >= c.startUs && at < c.endUs)?.stimulus ?? -1)
        const g = shownOf[s] ?? null
        if (!hasExtent(g)) continue
        const t = transformOf(g)
        const mx = gazeToMediumX(t, gx)
        const my = gazeToMediumY(t, gy)
        if (!(mx >= 0 && mx < g.width && my >= 0 && my < g.height)) outside[s]++
      }
    })
  }
  const lines: string[] = []
  const moved: string[] = []
  let total = 0
  outside.forEach((n, s) => {
    if (n === 0) return
    total += n
    moved.push(`${stimulusNames[s]} (${n})`)
  })
  if (total > 0) lines.push(`Counts changed: ${countText(total, 'fixation')} off the picture or video now ${total === 1 ? 'counts' : 'count'} as Outside the stimulus, no longer ${noAoiName}: ${listNames(moved, 10)}.`)

  // Videos with AOIs: the stimuli an import declared a vendor string on.
  const withAois = new Set<number>()
  for (const record of evidence.importRecords) {
    const pairs = record.declared ?? []
    for (let i = 1; i < pairs.length; i += 2) withAois.add(pairs[i])
  }
  const videos = stimulusNames.filter((_, s) => shownOf[s]?.timed === true && withAois.has(s))
  if (videos.length > 0)
    lines.push(`Not known: when the AOIs on the ${videos.length === 1 ? 'video' : 'videos'} ${listNames(videos, 10)} were on screen. The file has no record of it.`)
  return lines
}
