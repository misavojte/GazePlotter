import type { ColumnDescriptor, ColumnType } from './types'

/**
 * The binary layouts of evidence entries: each names its columns, their
 * element type and unit. An entry is its columns one after another, each
 * starting on an 8-byte boundary; the descriptor records every offset, so a
 * reader never assumes one. Layout `samples` holds each column as its own
 * encoded stream instead (`evidence/samples.ts`). A column a layout lists as optional may be
 * absent. A column a file has and its layout does not list is kept and
 * written back (see `PassthroughColumn`).
 */
export interface ColumnSpec {
  type: ColumnType
  unit: string
  optional?: true
}

export const LAYOUTS = {
  segments: {
    version: 1,
    columns: {
      startUs: { type: 'f64', unit: 'us' },
      endUs: { type: 'f64', unit: 'us' },
      category: { type: 'u32', unit: 'id' },
      x: { type: 'f32', unit: 'px', optional: true },
      y: { type: 'f32', unit: 'px', optional: true },
    },
  },
  'given-spans': {
    version: 1,
    columns: {
      startUs: { type: 'f64', unit: 'us' },
      endUs: { type: 'f64', unit: 'us' },
      label: { type: 'u32', unit: 'id' },
    },
  },
  samples: {
    version: 1,
    columns: {
      timeUs: { type: 'f64', unit: 'us' },
      lx: { type: 'f32', unit: 'px', optional: true },
      ly: { type: 'f32', unit: 'px', optional: true },
      rx: { type: 'f32', unit: 'px', optional: true },
      ry: { type: 'f32', unit: 'px', optional: true },
      lox: { type: 'f32', unit: 'mm', optional: true },
      loy: { type: 'f32', unit: 'mm', optional: true },
      loz: { type: 'f32', unit: 'mm', optional: true },
      rox: { type: 'f32', unit: 'mm', optional: true },
      roy: { type: 'f32', unit: 'mm', optional: true },
      roz: { type: 'f32', unit: 'mm', optional: true },
      lp: { type: 'f32', unit: 'mm', optional: true },
      rp: { type: 'f32', unit: 'mm', optional: true },
    },
  },
} as const satisfies Record<string, { version: number; columns: Record<string, ColumnSpec> }>

export type LayoutName = keyof typeof LAYOUTS

export const isLayoutName = (name: string): name is LayoutName => Object.hasOwn(LAYOUTS, name)

/** The folder each layout's entries are written under. */
export const LAYOUT_FOLDER: Record<LayoutName, string> = {
  segments: 'evidence/segments',
  'given-spans': 'evidence/given',
  samples: 'evidence/samples',
}

export type TypedColumn = Float64Array | Float32Array | Uint32Array | Uint8Array

export const BYTES_PER: Record<ColumnType, number> = { f64: 8, f32: 4, u32: 4, u8: 1 }

/** A column's values as the typed array its type names, over `bytes` (copied when unaligned). */
export function viewColumn(type: ColumnType, bytes: ArrayBuffer, offset: number, rows: number): TypedColumn {
  const size = BYTES_PER[type]
  if (offset + rows * size > bytes.byteLength) throw new Error('Invalid workspace file: an evidence column is truncated')
  const aligned = offset % size === 0
  const buffer = aligned ? bytes : bytes.slice(offset, offset + rows * size)
  const at = aligned ? offset : 0
  switch (type) {
    case 'f64':
      return new Float64Array(buffer, at, rows)
    case 'f32':
      return new Float32Array(buffer, at, rows)
    case 'u32':
      return new Uint32Array(buffer, at, rows)
    case 'u8':
      return new Uint8Array(buffer, at, rows)
  }
}

/** Whether `column` holds values of `type`. */
export function columnHasType(column: TypedColumn, type: ColumnType): boolean {
  switch (type) {
    case 'f64':
      return column instanceof Float64Array
    case 'f32':
      return column instanceof Float32Array
    case 'u32':
      return column instanceof Uint32Array
    case 'u8':
      return column instanceof Uint8Array
  }
}

/** Raw bytes of a column, as a Blob can take them. */
function bytesOf(view: TypedColumn): Uint8Array<ArrayBuffer> {
  const { buffer } = view
  if (buffer instanceof ArrayBuffer) return new Uint8Array(buffer, view.byteOffset, view.byteLength)
  const copy = new Uint8Array(view.byteLength)
  copy.set(new Uint8Array(buffer, view.byteOffset, view.byteLength))
  return copy
}

/**
 * Columns one after another, each starting on an 8-byte boundary: the bytes
 * of a binary entry and its column descriptors. A column is a typed array, or
 * the bytes of one kept verbatim.
 */
export function packColumns(columns: readonly { name: string; type: ColumnType; unit: string; values: TypedColumn | Blob }[]): { columns: ColumnDescriptor[]; bytes: Blob } {
  assertLittleEndian()
  const parts: BlobPart[] = []
  const described: ColumnDescriptor[] = []
  let offset = 0
  for (const { name, type, unit, values } of columns) {
    const rest = offset % 8
    if (rest !== 0) {
      parts.push(new Uint8Array(8 - rest))
      offset += 8 - rest
    }
    described.push({ name, type, unit, offset })
    if (values instanceof Blob) {
      parts.push(values)
      offset += values.size
    } else {
      parts.push(bytesOf(values))
      offset += values.byteLength
    }
  }
  return { columns: described, bytes: new Blob(parts) }
}

export function assertLittleEndian(): void {
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    throw new Error('Workspace files need a little-endian platform.')
  }
}
