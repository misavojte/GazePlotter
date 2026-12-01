/**
 * Human-readable formatting: numbers, byte sizes, durations.
 */

/**
 * Formats a number to a specific number of decimal places
 * Uses a rounding behavior that rounds 0.5 and above up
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
  return Math.round(value * factor) / factor
}

// Divided by 1024 but labelled KB/MB/GB on purpose: it matches Windows Explorer, which users compare against.
const SIZE_UNITS = ['Bytes', 'KB', 'MB', 'GB']

/** The unit a size reads best in. */
function sizeUnit(bytes: number): { divisor: number; label: string } {
  const power = bytes >= 1 ? Math.floor(Math.log(bytes) / Math.log(1024)) : 0
  const i = Math.min(power, SIZE_UNITS.length - 1)
  return { divisor: 1024 ** i, label: SIZE_UNITS[i] }
}

/**
 * Formats file size in bytes to human-readable format
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes'
  if (bytes === 1) return '1 Byte'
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
 * width: "1.2 MB", or against a total in the total's unit: "1.2 of 4.1 MB".
 */
export function formatSizeProgress(loaded: number, total: number | null): string {
  const { divisor, label } = sizeUnit(total ?? loaded)
  const digits = divisor === 1 ? 0 : 1
  const part = (bytes: number) => (bytes / divisor).toFixed(digits)
  return total === null
    ? `${part(loaded)} ${label}`
    : `${part(loaded)} of ${part(total)} ${label}`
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
