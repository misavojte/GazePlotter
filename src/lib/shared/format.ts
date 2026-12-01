/**
 * Human-readable formatting: numbers, byte sizes, durations.
 */

import { roundHalfAway } from './math'

/**
 * Formats a number to a specific number of decimal places
 * Ties round away from zero (-10.5 gives -11, like 10.5 gives 11)
 *
 * @param value The number to format
 * @param decimalPlaces Number of decimal places (default: 1)
 * @returns Formatted number
 */
export function formatDecimal(
  value: number,
  decimalPlaces: number = 1
): number {
  const factor = Math.pow(10, decimalPlaces)
  return roundHalfAway(value * factor) / factor
}

/** A plotted number's sign as the typographic minus (U+2212), which matches the plus sign's width and sits at the digits' mid-height. */
export const typographicMinus = (text: string): string => text.replace(/^-/, '−')

/** `value` at a fixed number of decimals, with the typographic minus (display only; exports keep ASCII); a value that rounds to zero carries no sign. */
export const toFixedMinus = (value: number, decimals: number): string =>
  typographicMinus(value.toFixed(decimals).replace(/^-(?=0(\.0+)?$)/, ''))

const SIZE_UNITS = ['Bytes', 'KiB', 'MiB', 'GiB']

/** The unit a size reads best in. */
function sizeUnit(bytes: number): { divisor: number; label: string } {
  const power = bytes >= 1 ? Math.floor(Math.log(bytes) / Math.log(1024)) : 0
  const i = Math.min(power, SIZE_UNITS.length - 1)
  return { divisor: 1024 ** i, label: bytes === 1 ? 'Byte' : SIZE_UNITS[i] }
}

/**
 * Formats file size in bytes to human-readable format
 */
export function formatFileSize(bytes: number): string {
  const { divisor, label } = sizeUnit(bytes)
  // parseFloat trims trailing zeros (1.00 -> 1)
  return parseFloat((bytes / divisor).toFixed(2)) + ' ' + label
}

/** Total bytes of several files; a plain sum, so it stays exact above 2^32. */
export function sumFileSizes(sizes: readonly number[]): number {
  return sizes.reduce((sum, size) => sum + size, 0)
}

/**
 * A size still counting up, with one fixed decimal so its digits keep their
 * width: "1.2 MiB", or against a total in the total's unit: "1.2 of 4.1 MiB".
 */
export function formatSizeProgress(loaded: number, total: number | null): string {
  const { divisor, label } = sizeUnit(total ?? loaded)
  const digits = divisor === 1 ? 0 : 1
  const part = (bytes: number) => (bytes / divisor).toFixed(digits)
  return total === null
    ? `${part(loaded)} ${label}`
    : `${part(loaded)} of ${part(total)} ${label}`
}

/** Tenths under a minute (trials are often 3 to 10 s), m:ss beyond. */
export function formatPlaybackTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0.0 s'
  // from 59 950 ms toFixed(1) would print "60.0 s", so the clock form starts there
  if (ms < 59_950) return `${(ms / 1000).toFixed(1)} s`
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * Formats duration in milliseconds to human-readable format
 */
export function formatDuration(ms: number): string {
  const wholeMs = Math.round(ms)
  if (wholeMs < 1000) return `${wholeMs} ms`
  // 59 995 ms would print "60.00 seconds", so the minute form starts there
  if (wholeMs < 59_995) return `${(wholeMs / 1000).toFixed(2)} seconds`
  const totalSeconds = Math.round(wholeMs / 1000)
  return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`
}

/** An issue's position in a modal: "at 1.23 s". */
export function formatSecondsAt(seconds: number): string {
  return `at ${seconds.toFixed(2)} s`
}
