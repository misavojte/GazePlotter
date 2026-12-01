import { describe, it, expect } from 'vitest'
import { formatAmount, formatCompact } from '../src/lib/plots/shared/labels'

describe('shared label formatters', () => {
  it('formats amounts in plain digits, never grouping thousands', () => {
    expect(formatAmount(12345.6)).toBe('12346')
    expect(formatAmount(1380)).toBe('1380')
    expect(formatAmount(-2500)).toBe('-2500')
    expect(formatAmount(8.32)).toBe('8.3')
    expect(formatAmount(0.0123)).toBe('0.012')
  })

  it('formatCompact keeps integers bare and otherwise follows the amount rule', () => {
    expect(formatCompact(5)).toBe('5')
    expect(formatCompact(5, 'ms')).toBe('5 ms')
    expect(formatCompact(8.32)).toBe('8.3')
    expect(formatCompact(0.04)).toBe('0.040')
    expect(formatCompact(1234.56)).toBe('1235')
  })
})
