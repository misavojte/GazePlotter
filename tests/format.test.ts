import { describe, it, expect } from 'vitest'
import {
  formatDecimal,
  formatDuration,
  formatFileSize,
  formatPlaybackTime,
  formatSecondsAt,
  formatSizeProgress,
  sumFileSizes,
  toFixedMinus,
  typographicMinus,
} from '$lib/shared/format'

describe('typographicMinus', () => {
  it('replaces only a leading ASCII hyphen', () => {
    expect(typographicMinus('-5 ms')).toBe('−5 ms')
    expect(typographicMinus('5')).toBe('5')
    expect(typographicMinus('1e-7')).toBe('1e-7')
    expect(typographicMinus('-1e-7')).toBe('−1e-7')
  })

  it('toFixedMinus fixes the decimals, then signs', () => {
    expect(toFixedMinus(-0.5, 2)).toBe('−0.50')
    expect(toFixedMinus(0.5, 1)).toBe('0.5')
  })

  it('toFixedMinus drops the sign when the text rounds to zero', () => {
    expect(toFixedMinus(-0.001, 2)).toBe('0.00')
    expect(toFixedMinus(-0.0004, 3)).toBe('0.000')
    expect(toFixedMinus(-0.004, 2)).toBe('0.00')
    expect(toFixedMinus(-0.006, 2)).toBe('−0.01')
    expect(toFixedMinus(-0.005, 2)).toBe('−0.01')
    expect(toFixedMinus(-0, 2)).toBe('0.00')
    expect(toFixedMinus(-0.3, 0)).toBe('0')
    expect(toFixedMinus(-10, 0)).toBe('−10')
  })
})

describe('formatPlaybackTime', () => {
  it.each([
    [0, '0.0 s'],
    [59_940, '59.9 s'],
    [59_949, '59.9 s'],
    [59_950, '0:59'],
    [59_960, '0:59'],
    [60_000, '1:00'],
    [61_000, '1:01'],
    [-5, '0.0 s'],
    [NaN, '0.0 s'],
  ])('%s ms -> %s', (ms, expected) => {
    expect(formatPlaybackTime(ms)).toBe(expected)
  })
})

describe('formatDuration', () => {
  it.each([
    [0, '0 ms'],
    [123.456789, '123 ms'],
    [999.4, '999 ms'],
    [999.6, '1.00 seconds'],
    [1500, '1.50 seconds'],
    [59_994, '59.99 seconds'],
    [59_995, '1m 0s'],
    [59_999, '1m 0s'],
    [60_000, '1m 0s'],
    [119_600, '2m 0s'],
    [3_600_000, '60m 0s'],
  ])('%d ms -> %s', (ms, text) => {
    expect(formatDuration(ms).replaceAll(' ', ' ')).toBe(text)
  })
})

describe('formatDecimal', () => {
  it('should format to specified decimal places', () => {
    expect(formatDecimal(3.14159, 2)).toBe(3.14)
    expect(formatDecimal(3.14159, 3)).toBe(3.142)
    expect(formatDecimal(3.14159, 0)).toBe(3)
  })

  it('should use default decimal places (1)', () => {
    expect(formatDecimal(3.14159)).toBe(3.1)
  })

  it('should round correctly', () => {
    expect(formatDecimal(3.15, 1)).toBe(3.2) // Round up
    expect(formatDecimal(3.14, 1)).toBe(3.1) // Round down
    expect(formatDecimal(3.145, 2)).toBe(3.15) // Round half up
  })

  it('should handle zero and negative numbers', () => {
    expect(formatDecimal(0, 2)).toBe(0)
    expect(formatDecimal(-3.14159, 2)).toBe(-3.14)
    expect(formatDecimal(-3.5, 0)).toBe(-4) // ties round away from zero
  })
})

describe('formatFileSize', () => {
  it('picks the unit and trims trailing zeros', () => {
    expect(formatFileSize(0)).toBe('0 Bytes')
    expect(formatFileSize(1)).toBe('1 Byte')
    expect(formatFileSize(2)).toBe('2 Bytes')
    expect(formatFileSize(512)).toBe('512 Bytes')
    expect(formatFileSize(1024)).toBe('1 KiB')
    expect(formatFileSize(1.5 * 1024 ** 2)).toBe('1.5 MiB')
    expect(formatFileSize(2 * 1024 ** 3)).toBe('2 GiB')
  })

  it('stays in GiB beyond it', () => {
    expect(formatFileSize(2048 * 1024 ** 3)).toBe('2048 GiB')
  })
})

describe('formatSizeProgress', () => {
  it('counts in the total unit with one fixed decimal', () => {
    expect(formatSizeProgress(1.25 * 1024 ** 2, 4.08 * 1024 ** 2)).toBe('1.3 of 4.1 MiB')
    expect(formatSizeProgress(0, 4 * 1024 ** 2)).toBe('0.0 of 4.0 MiB')
    expect(formatSizeProgress(300 * 1024, 4 * 1024 ** 2)).toBe('0.3 of 4.0 MiB')
  })

  it('counts whole bytes when the total is under a kilobyte', () => {
    expect(formatSizeProgress(3, 6)).toBe('3 of 6 Bytes')
    expect(formatSizeProgress(0, 1)).toBe('0 of 1 Byte')
    expect(formatSizeProgress(1, null)).toBe('1 Byte')
  })

  it('uses its own unit without a total', () => {
    expect(formatSizeProgress(1.2 * 1024 ** 2, null)).toBe('1.2 MiB')
    expect(formatSizeProgress(0, null)).toBe('0 Bytes')
  })
})

describe('sumFileSizes', () => {
  it('is 0 for no files', () => {
    expect(sumFileSizes([])).toBe(0)
  })

  it('stays exact above 2^32', () => {
    expect(sumFileSizes([2 ** 32, 2 ** 32 + 5])).toBe(2 ** 33 + 5)
  })
})

describe('formatSecondsAt', () => {
  it.each([
    [0, 'at 0.00 s'],
    [1.2345, 'at 1.23 s'],
    [59.999, 'at 60.00 s'],
    [1.006, 'at 1.01 s'],
    [1.004, 'at 1.00 s'],
  ])('%s s -> %s', (seconds, expected) => {
    expect(formatSecondsAt(seconds)).toBe(expected)
  })
})
