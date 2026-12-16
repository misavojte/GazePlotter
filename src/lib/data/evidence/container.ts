import type { ZipWriteEntry } from '$lib/data/zip/blobZip'
import {
  BYTES_PER,
  LAYOUTS,
  packColumns,
  assertLittleEndian,
  LAYOUT_FOLDER,
  columnHasType,
  isLayoutName,
  viewColumn,
  type LayoutName,
  type TypedColumn,
} from './layouts'
import type {
  ColumnDescriptor,
  EntryDescriptor,
  Evidence,
  GazeFrame,
  GivenSource,
  ImportRecord,
  PassthroughColumn,
  PassthroughEntry,
  Recording,
  UnitSet,
} from './types'
import { emptyEvidence, ownerKey } from './store'
import { sampleHeader, sampleRecordOf } from './samples'
import { field } from '$lib/data/fields'

/**
 * The evidence part of `workspace.json`: the records as JSON and a
 * descriptor for every binary entry. Binary entries are found only through
 * `entries`, never by building a path.
 */
export interface EvidenceJson {
  recordings: Recording[]
  unitSets: UnitSet[]
  importRecords: ImportRecord[]
  givenSources: GivenSource[]
  entries: EntryDescriptor[]
}

/** One entry: named columns of its layout, plus kept unknown columns. */
function packEntry(
  path: string,
  layout: LayoutName,
  owner: Record<string, number>,
  rows: number,
  columns: [name: string, values: TypedColumn][],
  header: EntryDescriptor['header'],
  kept: readonly PassthroughColumn[]
): { descriptor: EntryDescriptor; entry: ZipWriteEntry } {
  const specs: Record<string, { type: ColumnDescriptor['type']; unit: string }> = LAYOUTS[layout].columns
  const packed = packColumns([
    ...columns.map(([name, values]) => {
      const spec = specs[name]
      if (!spec || !columnHasType(values, spec.type) || values.length !== rows) {
        throw new Error(`Evidence column ${layout}.${name} does not match its layout`)
      }
      return { name, ...spec, values }
    }),
    ...kept.map(column => ({ ...column.column, values: column.bytes })),
  ])
  const descriptor: EntryDescriptor = {
    path,
    owner,
    layout,
    version: LAYOUTS[layout].version,
    rows,
    columns: packed.columns,
    ...(header ? { header } : {}),
    ...(kept.length > 0 ? { unknownColumns: kept.map(c => c.column.name) } : {}),
  }
  return { descriptor, entry: { name: path, content: packed.bytes, compress: true } }
}

/**
 * The evidence as `workspace.json` fields and zip entries. Paths are
 * assigned here, in order, and mean nothing beyond the descriptor that
 * names them.
 */
export function evidenceEntries(evidence: Evidence): { json: EvidenceJson; entries: ZipWriteEntry[] } {
  const keptColumns = evidence.passthroughColumns
  assertLittleEndian()
  const descriptors: EntryDescriptor[] = []
  const entries: ZipWriteEntry[] = []
  const counters = new Map<LayoutName, number>()
  const pathOf = (layout: LayoutName) => {
    const n = counters.get(layout) ?? 0
    counters.set(layout, n + 1)
    return `${LAYOUT_FOLDER[layout]}/${n}`
  }
  const add = (layout: LayoutName, owner: Record<string, number>, rows: number, columns: [string, TypedColumn][], header?: EntryDescriptor['header']) => {
    const key = ownerKey(owner)
    const kept = keptColumns.filter(c => c.layout === layout && c.owner === key)
    const packed = packEntry(pathOf(layout), layout, owner, rows, columns, header, kept)
    descriptors.push(packed.descriptor)
    entries.push(packed.entry)
  }

  const seg = evidence.segments
  for (const recording of evidence.recordings) {
    const r0 = seg.rowStart[recording.id]
    const r1 = seg.rowStart[recording.id + 1]
    if (r1 <= r0) continue
    const columns: [string, TypedColumn][] = [
      ['startUs', seg.startUs.subarray(r0, r1)],
      ['endUs', seg.endUs.subarray(r0, r1)],
      ['category', seg.category.subarray(r0, r1)],
    ]
    if (seg.x && seg.y) columns.push(['x', seg.x.subarray(r0, r1)], ['y', seg.y.subarray(r0, r1)])
    const runs: number[] = []
    for (let i = 0; i + 2 < seg.unitSetRuns.length; i += 3) {
      const a = Math.max(seg.unitSetRuns[i], r0)
      const b = Math.min(seg.unitSetRuns[i + 1], r1)
      if (b > a) runs.push(a - r0, b - r0, seg.unitSetRuns[i + 2])
    }
    add('segments', { recording: recording.id }, r1 - r0, columns, { unitSetRuns: runs })
  }

  const given = evidence.given
  evidence.givenSources.forEach((source, index) => {
    const r0 = given.rowStart[index]
    const r1 = given.rowStart[index + 1]
    if (r1 <= r0) return
    add('given-spans', { source: source.id }, r1 - r0, [
      ['startUs', given.startUs.subarray(r0, r1)],
      ['endUs', given.endUs.subarray(r0, r1)],
      ['label', given.label.subarray(r0, r1)],
    ])
  })

  // Samples are written as encoded at import, unread: a stored entry (each
  // column is deflated on its own already, and a stored entry opens as a
  // slice of the file), columns of a newer build included.
  const sampleSpecs: Record<string, unknown> = LAYOUTS.samples.columns
  for (const record of evidence.samples) {
    const path = pathOf('samples')
    const unknown = record.columns.filter(c => !Object.hasOwn(sampleSpecs, c.name)).map(c => c.name)
    descriptors.push({
      path,
      owner: { recording: record.recording },
      layout: 'samples',
      version: LAYOUTS.samples.version,
      rows: record.rows,
      columns: record.columns,
      header: sampleHeader(record),
      ...(unknown.length > 0 ? { unknownColumns: unknown } : {}),
    })
    entries.push({ name: path, content: record.bytes, compress: false })
  }

  for (const kept of evidence.passthrough) {
    descriptors.push(kept.descriptor)
    entries.push({ name: kept.descriptor.path, content: kept.bytes, compress: true })
  }

  return {
    json: {
      recordings: evidence.recordings,
      unitSets: evidence.unitSets,
      importRecords: evidence.importRecords,
      givenSources: evidence.givenSources,
      entries: descriptors,
    },
    entries,
  }
}

/** Reads an entry's bytes, or its bytes as a Blob slice of the file (kept verbatim). */
export interface EntryReader {
  bytes(path: string): Promise<ArrayBuffer | null>
  blob(path: string): Promise<Blob | null>
}

/** What reading the evidence found that this build does not know: one line for the import report. */
export interface EvidenceReport {
  keptEntries: number
  keptColumns: number
}

export function evidenceReportLine(report: EvidenceReport): string | null {
  if (report.keptEntries === 0 && report.keptColumns === 0) return null
  const parts: string[] = []
  if (report.keptEntries > 0) parts.push(`${report.keptEntries} ${report.keptEntries === 1 ? 'entry' : 'entries'}`)
  if (report.keptColumns > 0) parts.push(`${report.keptColumns} ${report.keptColumns === 1 ? 'column' : 'columns'}`)
  return `This file has ${parts.join(' and ')} from a newer GazePlotter: kept as they are, left out of every number, and saved back.`
}

/** A column of an entry as its declared type, or null when absent. */
function column(bytes: ArrayBuffer, descriptor: EntryDescriptor, name: string): TypedColumn | null {
  const col = descriptor.columns.find(c => c.name === name)
  return col ? viewColumn(col.type, bytes, col.offset, descriptor.rows) : null
}

function f64(bytes: ArrayBuffer, d: EntryDescriptor, name: string): Float64Array {
  const c = column(bytes, d, name)
  if (c instanceof Float64Array) return c
  throw new Error(`Invalid workspace file: ${d.path} has no ${name} column`)
}
function f32(bytes: ArrayBuffer, d: EntryDescriptor, name: string): Float32Array | null {
  const c = column(bytes, d, name)
  return c instanceof Float32Array ? c : null
}
function u32(bytes: ArrayBuffer, d: EntryDescriptor, name: string): Uint32Array | null {
  const c = column(bytes, d, name)
  return c instanceof Uint32Array ? c : null
}

/** A recording's gaze frame as written; a file whose recordings say none does not tell where its gaze came from. */
const readFrame = (frame: unknown): GazeFrame => (frame === 'screen' || frame === 'picture' ? frame : 'unknown')

/** Rebuilds the evidence from `workspace.json` and the file's entries. */
export async function readEvidence(
  json: EvidenceJson,
  read: EntryReader
): Promise<{ evidence: Evidence; report: EvidenceReport }> {
  assertLittleEndian()
  const evidence = emptyEvidence()
  evidence.recordings = json.recordings.map(r => ({ ...r, frame: readFrame(r.frame) }))
  evidence.unitSets = json.unitSets
  evidence.importRecords = json.importRecords
  evidence.givenSources = json.givenSources
  const keptColumns = evidence.passthroughColumns
  const report: EvidenceReport = { keptEntries: 0, keptColumns: 0 }

  const known: { layout: LayoutName; d: EntryDescriptor }[] = []
  for (const d of json.entries) {
    if (!isLayoutName(d.layout) || d.version > LAYOUTS[d.layout].version) {
      const bytes = await read.blob(d.path)
      if (bytes) evidence.passthrough.push({ descriptor: d, bytes })
      report.keptEntries++
      continue
    }
    known.push({ layout: d.layout, d })
    const specs: Record<string, unknown> = LAYOUTS[d.layout].columns
    for (const col of d.columns) {
      if (Object.hasOwn(specs, col.name)) continue
      report.keptColumns++
      // A samples record keeps its whole entry, unknown columns included.
      if (d.layout === 'samples') continue
      const whole = await read.blob(d.path)
      if (!whole) continue
      keptColumns.push({
        layout: d.layout,
        owner: ownerKey(d.owner),
        column: { name: col.name, type: col.type, unit: col.unit, offset: 0 },
        bytes: whole.slice(col.offset, col.offset + d.rows * BYTES_PER[col.type]),
      })
    }
  }

  // Segments: sized from the descriptors, then filled per recording.
  const R = evidence.recordings.length
  const segRows = new Uint32Array(R)
  const segOf = new Map<number, EntryDescriptor>()
  let anyXY = false
  for (const { layout, d } of known) {
    if (layout !== 'segments') continue
    const r = d.owner.recording
    if (!(r >= 0 && r < R)) throw new Error('Invalid workspace file: a segment entry names no recording')
    segRows[r] = d.rows
    segOf.set(r, d)
    if (d.columns.some(c => c.name === 'x')) anyXY = true
  }
  const rowStart = new Uint32Array(R + 1)
  for (let r = 0; r < R; r++) rowStart[r + 1] = rowStart[r] + segRows[r]
  const total = rowStart[R]
  const seg = {
    rowStart,
    startUs: new Float64Array(total),
    endUs: new Float64Array(total),
    category: new Uint32Array(total),
    unitSetRuns: new Uint32Array(0),
    x: anyXY ? new Float32Array(total).fill(Number.NaN) : null,
    y: anyXY ? new Float32Array(total).fill(Number.NaN) : null,
  }
  const runs: number[] = []
  for (let r = 0; r < R; r++) {
    const d = segOf.get(r)
    if (!d) continue
    const bytes = await read.bytes(d.path)
    if (!bytes) throw new Error(`Invalid workspace file: the ${d.path} entry is missing`)
    const at = rowStart[r]
    seg.startUs.set(f64(bytes, d, 'startUs'), at)
    seg.endUs.set(f64(bytes, d, 'endUs'), at)
    const category = u32(bytes, d, 'category')
    if (!category) throw new Error(`Invalid workspace file: ${d.path} has no category column`)
    seg.category.set(category, at)
    const x = f32(bytes, d, 'x')
    const y = f32(bytes, d, 'y')
    if (seg.x && seg.y && x && y) {
      seg.x.set(x, at)
      seg.y.set(y, at)
    }
    const local = d.header?.unitSetRuns
    if (Array.isArray(local)) for (let i = 0; i + 2 < local.length; i += 3) runs.push(local[i] + at, local[i + 1] + at, local[i + 2])
  }
  seg.unitSetRuns = Uint32Array.from(runs)
  evidence.segments = seg

  // Given spans: per source, in header order.
  const S = evidence.givenSources.length
  const sourceIndex = new Map(evidence.givenSources.map((s, i) => [s.id, i]))
  const givenOf = new Map<number, EntryDescriptor>()
  const givenRows = new Uint32Array(S)
  for (const { layout, d } of known) {
    if (layout !== 'given-spans') continue
    const i = sourceIndex.get(d.owner.source)
    if (i === undefined) throw new Error('Invalid workspace file: a given-span entry names no source')
    givenRows[i] = d.rows
    givenOf.set(i, d)
  }
  const gStart = new Uint32Array(S + 1)
  for (let i = 0; i < S; i++) gStart[i + 1] = gStart[i] + givenRows[i]
  const given = {
    rowStart: gStart,
    startUs: new Float64Array(gStart[S]),
    endUs: new Float64Array(gStart[S]),
    label: new Uint32Array(gStart[S]),
  }
  for (let i = 0; i < S; i++) {
    const d = givenOf.get(i)
    if (!d) continue
    const bytes = await read.bytes(d.path)
    if (!bytes) throw new Error(`Invalid workspace file: the ${d.path} entry is missing`)
    given.startUs.set(f64(bytes, d, 'startUs'), gStart[i])
    given.endUs.set(f64(bytes, d, 'endUs'), gStart[i])
    const label = u32(bytes, d, 'label')
    if (!label) throw new Error(`Invalid workspace file: ${d.path} has no label column`)
    given.label.set(label, gStart[i])
  }
  evidence.given = given

  // Samples stay in the file: the record holds the entry as a Blob, unread.
  for (const { layout, d } of known) {
    if (layout !== 'samples') continue
    const bytes = await read.blob(d.path)
    if (!bytes) throw new Error(`Invalid workspace file: the ${d.path} entry is missing`)
    evidence.samples.push(sampleRecordOf(d, bytes))
  }

  return { evidence, report }
}

/** Whether a value read from a file is an {@link EvidenceJson} worth reading (the validator checks the records). */
export function isEvidenceJson(value: unknown): value is EvidenceJson {
  if (typeof value !== 'object' || value === null) return false
  return ['recordings', 'unitSets', 'importRecords', 'givenSources', 'entries'].every(key =>
    Array.isArray(Reflect.get(value, key))
  )
}

export type { PassthroughColumn, PassthroughEntry }

/** Whether a value names a binary entry: a path, a layout, a row count and columns with offsets. */
export function isEntryDescriptor(value: unknown): value is EntryDescriptor {
  const columns = field(value, 'columns')
  return (
    typeof field(value, 'path') === 'string' &&
    typeof field(value, 'layout') === 'string' &&
    typeof field(value, 'rows') === 'number' &&
    Array.isArray(columns) &&
    columns.every(c => typeof field(c, 'name') === 'string' && typeof field(c, 'offset') === 'number')
  )
}
