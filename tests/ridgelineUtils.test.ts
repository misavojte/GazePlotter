import { describe, it, expect } from 'vitest'
import {
  calculateIdealStripHeight,
  computeMTop,
} from '$lib/plots/aoi-stream/core/ridgeline'
import {
  RIDGELINE_CONTENT_FILL,
  RIDGELINE_MIN_M_TOP,
  RIDGELINE_SCALE,
} from '$lib/plots/aoi-stream/const'

// ─── Tests ───────────────────────────────────────────────────────────────────
// Expected values are HAND-DERIVED numbers (derivation in each comment), never
// a transcription of the production formula: a transcription moves in lockstep
// with the code and can only catch a one-sided edit.

describe('Ridgeline geometry invariants', () => {

  describe('computeMTop', () => {
    it('a full-height peak reserves exactly the content fill', () => {
      expect(computeMTop(1, 1)).toBeCloseTo(RIDGELINE_CONTENT_FILL, 6)
    })

    it('a half-height peak reserves half the content fill', () => {
      // (0.5 / 1) * 0.9
      expect(computeMTop(0.5, 1)).toBeCloseTo(0.45, 6)
    })

    it('doubling the scale max halves mTop when the top peak is unchanged', () => {
      // (1 / 2) * 0.9
      expect(computeMTop(1, 2)).toBeCloseTo(0.45, 6)
    })

    it('a zero peak keeps the floor', () => {
      expect(computeMTop(0, 1)).toBe(RIDGELINE_MIN_M_TOP)
    })

    it('a non-positive scale max (no data) keeps the floor', () => {
      expect(computeMTop(1, 0)).toBe(RIDGELINE_MIN_M_TOP)
    })
  })

  describe('calculateIdealStripHeight', () => {
    // Hand-derived from h = plotHeight * scale / (rows - 1 + mTop * scale) with
    // scale = 2.5 and plotHeight = 100.
    it.each([
      // one row, mTop 0.9 -> 250 / 2.25 (exceeds plotHeight: only the top
      // strip's own data bounds it)
      { rows: 1, mTop: 0.9, expected: 250 / 2.25 },
      // two rows, mTop 0.2 (the floor) -> 250 / 1.5
      { rows: 2, mTop: 0.2, expected: 250 / 1.5 },
      // two rows, mTop 0.9 -> 250 / 3.25
      { rows: 2, mTop: 0.9, expected: 250 / 3.25 },
    ])('pins the ideal height [rows=$rows, mTop=$mTop]', ({ rows, mTop, expected }) => {
      expect(calculateIdealStripHeight(rows, 100, RIDGELINE_SCALE, mTop)).toBeCloseTo(expected, 4)
    })

    it('returns plotHeight when no rows (degenerate fallback)', () => {
      expect(calculateIdealStripHeight(0, 100, RIDGELINE_SCALE, 0.9)).toBe(100)
    })
  })

})
