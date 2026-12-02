import { describe, expect, it } from 'vitest'
import { UI_COLORS } from '$lib/color'
import { mixOklab } from '$lib/color/oklab'
import {
  CORRELATION_NEGATIVE_COLOR,
  CORRELATION_POSITIVE_COLOR,
} from '$lib/plots/metric-correlation/const'
import { SPLOM_COLOR_RAMP } from '$lib/plots/metric-correlation/core/splom'

describe('SPLOM cell colour scale', () => {
  it('is a neutral surface at r = 0, tinted 12% towards the shared negative (blue) and positive (red) colours', () => {
    expect(SPLOM_COLOR_RAMP.colors).toEqual([
      mixOklab(UI_COLORS.SURFACE_SUBTLE, CORRELATION_NEGATIVE_COLOR, 0.12),
      UI_COLORS.SURFACE_SUBTLE,
      mixOklab(UI_COLORS.SURFACE_SUBTLE, CORRELATION_POSITIVE_COLOR, 0.12),
    ])
  })
})
