import { UI_COLORS, smoothRamp } from '$lib/color'
import { mixOklab } from '$lib/color/oklab'
import { CORRELATION_NEGATIVE_COLOR, CORRELATION_POSITIVE_COLOR } from '../const'

/**
 * The SPLOM's cell fills as a colour scale over r in [-1, 1], for the shared
 * matrix field: a neutral surface at 0, tinted 12% towards blue (r = -1) or
 * red (r = 1). A faint tint, so the dots and r values on top stay the data.
 */
export const SPLOM_COLOR_RAMP = smoothRamp([
  mixOklab(UI_COLORS.SURFACE_SUBTLE, CORRELATION_NEGATIVE_COLOR, 0.12),
  UI_COLORS.SURFACE_SUBTLE,
  mixOklab(UI_COLORS.SURFACE_SUBTLE, CORRELATION_POSITIVE_COLOR, 0.12),
])
