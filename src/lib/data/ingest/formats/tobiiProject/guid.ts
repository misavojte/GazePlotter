import { refuse } from '../lib/refuse'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** A GUID as written in text, lower-cased; refused when it is not one. */
export function guidText(text: string, what: string): string {
  const id = text.trim().toLowerCase()
  return GUID.test(id) ? id : refuse(`${what} is not a GUID`)
}

/** A .NET GUID from its 16 bytes as .NET stores them (the first three groups little-endian), lower-cased text. */
export function guidFromBytes(b: Uint8Array, at = 0): string {
  const hex = (i: number) => b[at + i].toString(16).padStart(2, '0')
  const run = (order: number[]) => order.map(hex).join('')
  return `${run([3, 2, 1, 0])}-${run([5, 4])}-${run([7, 6])}-${run([8, 9])}-${run([10, 11, 12, 13, 14, 15])}`
}

/** The 16 bytes .NET stores for a GUID given as text. */
export function guidBytes(id: string): Uint8Array {
  const h = id.replace(/-/g, '')
  const byte = (i: number) => parseInt(h.slice(2 * i, 2 * i + 2), 16)
  return Uint8Array.from([3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15].map(byte))
}
