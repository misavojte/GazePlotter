/**
 * Refuses a file this importer will not read: not the expected format,
 * damaged, or a variant never seen in a real file. The message names what was
 * found; nothing is guessed past it.
 */
export function refuse(message: string): never {
  throw new Error(message)
}

/** `value` as a Number, refused beyond 2^53 where a Number loses whole units. */
export const safeNumber = (value: bigint, what: string): number =>
  value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER) ? refuse(`${what} ${value} is beyond the range read exactly`) : Number(value)
