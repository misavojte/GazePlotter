import { describe, it, expect } from 'vitest'
import { formatAmount } from '../src/lib/plots/shared/labels'

describe('shared label formatters', () => {
  it('formats amounts in plain digits, never grouping thousands', () => {
    expect(formatAmount(12345.6)).toBe('12346')
    expect(formatAmount(1380)).toBe('1380')
    expect(formatAmount(-2500)).toBe('-2500')
    expect(formatAmount(8.32)).toBe('8.3')
    expect(formatAmount(0.0123)).toBe('0.012')
  })
})
