import { colorToRgb, rgbToHex } from './conversions'

/**
 * Mixes a generic hex color with white by a given amount (0-1).
 * Used for "de-highlighting" by desaturating/lightening rather than opacity.
 * @param hex The color hex code (e.g. #ff0000 or #f00)
 * @param amount The amount to mix with white (0 = original color, 1 = white)
 */
export function desaturateToWhite(hex: string, amount: number): string {
  const { r, g, b } = colorToRgb(hex)
  return rgbToHex(
    r + (255 - r) * amount,
    g + (255 - g) * amount,
    b + (255 - b) * amount
  )
}

/** The one off-highlight fade: Scarf segments, legend items, AOI stream and beeswarm slots all dim by this. */
export const dimmedColor = (color: string): string => desaturateToWhite(color, 0.85)
