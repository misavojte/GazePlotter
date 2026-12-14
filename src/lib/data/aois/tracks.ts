import type { EntryDescriptor, ColumnType } from '../evidence/types'
import type { Track } from '../hits/types'
import { BYTES_PER, packColumns, viewColumn, type TypedColumn } from '../evidence/layouts'
import { OUTLINE_SOURCES, isShapeKind, shapeKindCode, shapeKindOf } from './outlines'

/**
 * Every outline of the study: one row per outline of one part on one medium
 * (a row of the media table, `MediaTable`, by id; written as its position).
 * Rows are sorted by (medium, part), each pair keeping its own order, so a
 * medium's outlines are one range. Outlines are drawn in the medium's space
 * (its width and height) and their keys and hidden spans are µs on the
 * clock of the cells that read it.
 *
 * A row's outline is the hit kernel's `Track`, handed to it as it is. Tables
 * are immutable and share what they do not change: an edit makes new arrays
 * for the one outline it changes and a new row list holding every other row
 * as it was. A loaded table's outlines are views into the file's buffer.
 */
export interface TrackRow {
  readonly medium: number
  readonly part: number
  readonly outline: Track
}

export type TrackTable = readonly TrackRow[]

const byPair = (a: TrackRow, b: TrackRow) => a.medium - b.medium || a.part - b.part

/** Rows in table order: sorted by (medium, part), each pair's in the order given. */
export const sortedRows = (rows: readonly TrackRow[]): TrackTable => [...rows].sort(byPair)

/** The first row at or after (medium, part). */
function lowerBound(t: TrackTable, medium: number, part: number): number {
  let lo = 0
  let hi = t.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (t[mid].medium < medium || (t[mid].medium === medium && t[mid].part < part)) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The row range [from, to) of one medium. */
export const mediumRange = (t: TrackTable, medium: number): [number, number] => [lowerBound(t, medium, 0), lowerBound(t, medium + 1, 0)]

/** The row range [from, to) of one (medium, part). */
export const pairRange = (t: TrackTable, medium: number, part: number): [number, number] => [lowerBound(t, medium, part), lowerBound(t, medium, part + 1)]

/** The outlines of one (medium, part), in order. */
export function pairOutlines(t: TrackTable, medium: number, part: number): Track[] {
  const [from, to] = pairRange(t, medium, part)
  const out: Track[] = []
  for (let i = from; i < to; i++) out.push(t[i].outline)
  return out
}

/**
 * The table with each listed (medium, part) holding exactly the given
 * outlines (none removes them). Every other row stays. The table is sorted by
 * pair, so each changed pair's range is found by binary search and the rows
 * between are copied as they are: no row is compared or keyed, and the result
 * needs no sort.
 */
export function replacePairs(t: TrackTable, changes: readonly { medium: number; part: number; outlines: readonly Track[] }[]): TrackTable {
  if (changes.length === 0) return t
  // Stable: a pair listed twice keeps both lists of outlines, in order.
  const sorted = [...changes].sort((a, b) => a.medium - b.medium || a.part - b.part)
  const out: TrackRow[] = []
  let kept = 0
  for (const { medium, part, outlines } of sorted) {
    const [from, to] = pairRange(t, medium, part)
    for (let i = kept; i < from; i++) out.push(t[i])
    for (const outline of outlines) out.push({ medium, part, outline })
    kept = Math.max(kept, to)
  }
  for (let i = kept; i < t.length; i++) out.push(t[i])
  return out
}

/** The table with row `index` holding `outline`. */
export function replaceRow(t: TrackTable, index: number, outline: Track): TrackTable {
  const out = t.slice()
  out[index] = { ...t[index], outline }
  return out
}

/** Whether a medium's outlines are the same in two tables: the same rows (an outline never changes in place). */
export function sameMedium(a: TrackTable, b: TrackTable, medium: number): boolean {
  if (a === b) return true
  const [a0, a1] = mediumRange(a, medium)
  const [b0, b1] = mediumRange(b, medium)
  if (a1 - a0 !== b1 - b0) return false
  for (let i = 0; i < a1 - a0; i++) {
    const x = a[a0 + i]
    const y = b[b0 + i]
    if (x.part !== y.part || x.outline !== y.outline) return false
  }
  return true
}

/** The parts whose outlines on `medium` differ between two tables. */
export function changedParts(a: TrackTable, b: TrackTable, medium: number): number[] {
  if (a === b) return []
  const parts = new Set<number>()
  for (const t of [a, b]) {
    const [t0, t1] = mediumRange(t, medium)
    for (let i = t0; i < t1; i++) parts.add(t[i].part)
  }
  return [...parts].filter(part => {
    const x = pairOutlines(a, medium, part)
    const y = pairOutlines(b, medium, part)
    return x.length !== y.length || x.some((o, i) => o !== y[i])
  })
}

const NO_SPANS = new Float64Array(0)

/**
 * The kernel's outlines of rows [from, to): the stored outlines themselves.
 * On a still medium (`still`) only the first key counts and the outline is
 * always shown (views, nothing copied).
 */
export function kernelTracks(t: TrackTable, from: number, to: number, still: boolean): Track[] {
  const out: Track[] = []
  for (let i = from; i < to; i++) {
    const o = t[i].outline
    out.push(
      still
        ? { kind: o.kind, keyTimeUs: o.keyTimeUs.subarray(0, 1), keyOffsets: o.keyOffsets.subarray(0, 2), geometry: o.geometry, flags: o.flags.subarray(0, 1), source: o.source.subarray(0, 1), hidden: NO_SPANS }
        : o
    )
  }
  return out
}

// ── The packed form: outlines.bin and the ingest wire ──────────────────────

/**
 * Every outline as one set of columns: the bytes of `aois/tracks/outlines.bin`
 * and what the ingest worker hands over. Per outline: part, medium, shape
 * kind, its first key and first hidden number. Per key: medium time in µs
 * (NaN on the single key of a still outline), its first geometry number,
 * flags (interpolation) and source (an index into the sources the file's
 * header lists, `OUTLINE_SOURCES`). Geometry is Float32 (per key its angle,
 * then the numbers along its axes); hidden spans are Float64 [start, end)
 * pairs.
 */
export interface PackedTracks {
  part: Uint32Array
  medium: Uint32Array
  kind: Uint8Array
  /** outlines + 1 offsets into the key columns. */
  keyStart: Uint32Array
  /** outlines + 1 offsets into `hidden`. */
  hiddenStart: Uint32Array
  timeUs: Float64Array
  /** keys + 1 offsets into `geometry`. */
  geomStart: Uint32Array
  flags: Uint8Array
  source: Uint8Array
  geometry: Float32Array
  hidden: Float64Array
}

/** The rows packed, each with the part `partAt` and the medium `mediumAt` give it (rows either gives a negative one are left out). */
export function packRows(t: TrackTable, partAt: (part: number) => number, mediumAt: (medium: number) => number): PackedTracks {
  const rows = t.filter(row => partAt(row.part) >= 0 && mediumAt(row.medium) >= 0)
  let keys = 0
  let numbers = 0
  let spans = 0
  for (const { outline } of rows) {
    keys += outline.keyTimeUs.length
    numbers += outline.keyOffsets[outline.keyTimeUs.length] - outline.keyOffsets[0]
    spans += outline.hidden.length
  }
  const n = rows.length
  const p: PackedTracks = {
    part: new Uint32Array(n),
    medium: new Uint32Array(n),
    kind: new Uint8Array(n),
    keyStart: new Uint32Array(n + 1),
    hiddenStart: new Uint32Array(n + 1),
    timeUs: new Float64Array(keys),
    geomStart: new Uint32Array(keys + 1),
    flags: new Uint8Array(keys),
    source: new Uint8Array(keys),
    geometry: new Float32Array(numbers),
    hidden: new Float64Array(spans),
  }
  let k = 0
  let g = 0
  let h = 0
  rows.forEach(({ medium, part, outline: o }, i) => {
    p.part[i] = partAt(part)
    p.medium[i] = mediumAt(medium)
    p.kind[i] = shapeKindCode(o.kind)
    p.keyStart[i] = k
    p.hiddenStart[i] = h
    const count = o.keyTimeUs.length
    const g0 = o.keyOffsets[0]
    p.timeUs.set(o.keyTimeUs, k)
    p.flags.set(o.flags, k)
    p.source.set(o.source, k)
    for (let j = 0; j < count; j++) p.geomStart[k + j] = g + o.keyOffsets[j] - g0
    p.geometry.set(o.geometry.subarray(g0, o.keyOffsets[count]), g)
    p.hidden.set(o.hidden, h)
    k += count
    g += o.keyOffsets[count] - g0
    h += o.hidden.length
  })
  p.keyStart[n] = k
  p.hiddenStart[n] = h
  p.geomStart[k] = g
  return p
}

/** The table of packed columns, its outlines views into them (nothing copied). Throws when the offsets cannot be read. */
export function unpackRows(p: PackedTracks): TrackTable {
  const problem = packedProblem(p)
  if (problem) throw new Error(`Invalid workspace file: the outline table ${problem}`)
  const rows: TrackRow[] = []
  for (let i = 0; i < p.part.length; i++) {
    const k0 = p.keyStart[i]
    const k1 = p.keyStart[i + 1]
    rows.push({
      medium: p.medium[i],
      part: p.part[i],
      outline: {
        kind: shapeKindOf(p.kind[i]),
        keyTimeUs: p.timeUs.subarray(k0, k1),
        keyOffsets: p.geomStart.subarray(k0, k1 + 1),
        geometry: p.geometry,
        flags: p.flags.subarray(k0, k1),
        source: p.source.subarray(k0, k1),
        hidden: p.hidden.subarray(p.hiddenStart[i], p.hiddenStart[i + 1]),
      },
    })
  }
  return sortedRows(rows)
}

/** Why packed columns' offsets cannot be read, or null. The outline rules are checked per outline after. */
function packedProblem(p: PackedTracks): string | null {
  const n = p.part.length
  if (p.medium.length !== n || p.kind.length !== n || p.keyStart.length !== n + 1 || p.hiddenStart.length !== n + 1) return 'has columns of different lengths'
  const keys = p.timeUs.length
  if (p.geomStart.length !== keys + 1 || p.flags.length !== keys || p.source.length !== keys) return 'has key columns of different lengths'
  for (let i = 0; i < n; i++) {
    if (p.keyStart[i + 1] <= p.keyStart[i] || p.hiddenStart[i + 1] < p.hiddenStart[i] || !isShapeKind(p.kind[i])) return 'has an outline without keys'
  }
  if (p.keyStart[0] !== 0 || p.keyStart[n] !== keys || p.hiddenStart[0] !== 0 || p.hiddenStart[n] !== p.hidden.length) return 'has offsets out of range'
  for (let k = 0; k < keys; k++) if (p.geomStart[k + 1] < p.geomStart[k]) return 'has geometry offsets out of order'
  if (p.geomStart[0] !== 0 || p.geomStart[keys] !== p.geometry.length) return 'has geometry offsets out of range'
  return null
}

/** The entry's columns, in file order, with the length group each belongs to. */
const COLUMNS: readonly { name: keyof PackedTracks; type: ColumnType; unit: string; length: 'tracks' | 'tracks+1' | 'keys' | 'keys+1' | 'geometry' | 'hidden' }[] = [
  { name: 'part', type: 'u32', unit: 'id', length: 'tracks' },
  { name: 'medium', type: 'u32', unit: 'id', length: 'tracks' },
  { name: 'kind', type: 'u8', unit: '', length: 'tracks' },
  { name: 'keyStart', type: 'u32', unit: 'id', length: 'tracks+1' },
  { name: 'hiddenStart', type: 'u32', unit: 'id', length: 'tracks+1' },
  { name: 'timeUs', type: 'f64', unit: 'us', length: 'keys' },
  { name: 'geomStart', type: 'u32', unit: 'id', length: 'keys+1' },
  { name: 'flags', type: 'u8', unit: '', length: 'keys' },
  { name: 'source', type: 'u8', unit: 'id', length: 'keys' },
  { name: 'geometry', type: 'f32', unit: 'px', length: 'geometry' },
  { name: 'hidden', type: 'f64', unit: 'us', length: 'hidden' },
]

export const TRACKS_PATH = 'aois/tracks/outlines.bin'
const TRACKS_LAYOUT = 'outline-tracks'

function lengths(header: Readonly<Record<string, unknown>>, rows: number): Record<(typeof COLUMNS)[number]['length'], number> {
  const num = (key: string) => {
    const v = header[key]
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : -1
  }
  const keys = num('keys')
  return { tracks: rows, 'tracks+1': rows + 1, keys, 'keys+1': keys + 1, geometry: num('geometry'), hidden: num('hidden') }
}

/** The packed columns as the bytes of `outlines.bin` and their descriptor. */
export function packTracks(p: PackedTracks): { descriptor: EntryDescriptor; bytes: Blob } {
  const { columns, bytes } = packColumns(COLUMNS.map(column => ({ name: column.name, type: column.type, unit: column.unit, values: p[column.name] })))
  const descriptor: EntryDescriptor = {
    path: TRACKS_PATH,
    owner: {},
    layout: TRACKS_LAYOUT,
    version: 1,
    rows: p.part.length,
    columns,
    header: { keys: p.timeUs.length, geometry: p.geometry.length, hidden: p.hidden.length, sources: OUTLINE_SOURCES.length },
  }
  return { descriptor, bytes }
}

/** The packed columns read from `outlines.bin` through its descriptor, as views of `bytes`. Throws on a damaged entry. */
export function unpackTracks(descriptor: EntryDescriptor, bytes: ArrayBuffer): PackedTracks {
  if (descriptor.layout !== TRACKS_LAYOUT) throw new Error('Invalid workspace file: the outlines are not an outline table')
  const sources = descriptor.header?.sources
  if (typeof sources === 'number' && sources > OUTLINE_SOURCES.length) throw new Error('Invalid workspace file: the outlines come from sources this version does not know')
  const size = lengths(descriptor.header ?? {}, descriptor.rows)
  const out = new Map<keyof PackedTracks, TypedColumn>()
  for (const column of COLUMNS) {
    const d = descriptor.columns.find(c => c.name === column.name)
    const length = size[column.length]
    if (!d || d.type !== column.type || length < 0 || d.offset + length * BYTES_PER[column.type] > bytes.byteLength)
      throw new Error('Invalid workspace file: the outline table is damaged')
    out.set(column.name, viewColumn(column.type, bytes, d.offset, length))
  }
  return packedOf(name => out.get(name))
}

/** Packed columns from a reader by name; a missing or mistyped column reads empty (the offsets check refuses it). */
export function packedOf(read: (name: keyof PackedTracks) => unknown): PackedTracks {
  const as = <T>(name: keyof PackedTracks, type: new (n: number) => T): T => {
    const v = read(name)
    return v instanceof type ? v : new type(0)
  }
  return {
    part: as('part', Uint32Array),
    medium: as('medium', Uint32Array),
    kind: as('kind', Uint8Array),
    keyStart: as('keyStart', Uint32Array),
    hiddenStart: as('hiddenStart', Uint32Array),
    timeUs: as('timeUs', Float64Array),
    geomStart: as('geomStart', Uint32Array),
    flags: as('flags', Uint8Array),
    source: as('source', Uint8Array),
    geometry: as('geometry', Float32Array),
    hidden: as('hidden', Float64Array),
  }
}
