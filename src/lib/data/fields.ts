/**
 * Reading values that arrive untyped: a saved workspace, an AOI file, a
 * message from a worker. Each reader checks what it needs field by field.
 */

/** An object, not null; an array counts, its indexes being its fields. */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** A JSON object's fields; null for an array or anything that is no object. */
export const fieldsOf = (value: unknown): Record<string, unknown> | null => (isRecord(value) && !Array.isArray(value) ? value : null)

/** One field of a value; undefined when the value is no object. */
export const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined)

/** Structural equality of plain data (objects, arrays, primitives); NaN equals NaN. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return Number.isNaN(a) && Number.isNaN(b)
  if (!isRecord(a) || !isRecord(b) || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
}
