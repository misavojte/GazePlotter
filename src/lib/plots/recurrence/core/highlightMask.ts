import { buildLineMask } from '$lib/metrics/core/rqa'
import type { RecurrenceHighlight, RecurrenceMasking } from '../types'

/**
 * Build a full NxN highlight mask from a recurrence matrix. Plot-only: composes
 * the line masks of `$lib/metrics/core/rqa` according to the plot's
 * highlight / masking enums. Returns null when highlight is 'none'.
 */
export function buildHighlightMask(
  matrix: Uint8Array,
  N: number,
  highlight: RecurrenceHighlight,
  masking: RecurrenceMasking,
  minLineLength: number,
): Uint8Array | null {
  if (highlight === 'none') return null

  const showLower = masking !== 'diagonalLower'
  const mask = new Uint8Array(N * N)

  const lines = (direction: 'diagonal' | 'horizontal' | 'vertical') => buildLineMask(matrix, N, minLineLength, direction)
  // The lower triangle is drawn mirrored, so its horizontal lines are the matrix's vertical ones.
  const lowerSrc = lines(highlight)
  const upperSrc = highlight === 'diagonal' ? lowerSrc : lines(highlight === 'horizontal' ? 'vertical' : 'horizontal')

  if (showLower) {
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        if (lowerSrc[i * N + j]) mask[i * N + j] = 1
      }
    }
  }

  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (upperSrc[i * N + j]) mask[j * N + i] = 1
    }
  }

  return mask
}
