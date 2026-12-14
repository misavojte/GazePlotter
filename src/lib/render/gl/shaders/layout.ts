import { FADE_STRIDE } from '../../placement'
import { FONT_BANDS } from '../../font'
import { BOX_LIMIT, FADE_CHANNELS, FIELD_LIMIT, FIELD_STRIDE, PLACE_CHANNELS, RAMP_LIMIT, SCALE_LIMIT } from '../../scene'

// ---------------------------------------------------------------------------------------------
// Parameter rows. Row r = slot * 2 + layer of two textures, ROW_TEXELS wide.
//
// Float row (RGBA32F):
//   RF_HEAD     x, y, content scale, opacity
//   RF_TIME     fraction of the playback tick, trail in ticks, 1 while parked, 0
//   RF_BOXES    BOX_LIMIT texels: x, y, width, height
//   RF_PLACE    PLACE_CHANNELS values, 4 per texel
//   RF_FADES    FADE_CHANNELS x (from, to, start), 4 per texel
//   RF_SCALES   per scale: fraction of the window origin, window length in ticks, playback time
//               from the window origin in ticks (MARK_NOW), 0
//   RF_RAMPS    per ramp 2 texels: first, count, below, above / missing, flags, lo, hi
// Integer row (RGBA32UI):
//   RI_HEAD     playback whole ticks mod 2^32, palette start in the palette arena, palette count, 0
//   RI_BOXES    per box one word: x scale | y scale << 8, 4 per texel
//   RI_SCALES   per scale: whole ticks of the window origin mod 2^32, 4 per texel
//   RI_FIELDS   per field FIELD_STRIDE words, block indices replaced by arena offsets
// ---------------------------------------------------------------------------------------------

export const RF_HEAD = 0
export const RF_TIME = 1
export const RF_BOXES = 2
export const RF_PLACE = RF_BOXES + BOX_LIMIT
export const RF_FADES = RF_PLACE + PLACE_CHANNELS / 4
export const RF_SCALES = RF_FADES + Math.ceil(FADE_CHANNELS * FADE_STRIDE / 4)
export const RF_RAMPS = RF_SCALES + SCALE_LIMIT
export const RI_HEAD = 0
export const RI_BOXES = 1
export const RI_SCALES = RI_BOXES + BOX_LIMIT / 4
export const RI_FIELDS = RI_SCALES + SCALE_LIMIT / 4
export const ROW_TEXELS = Math.max(RF_RAMPS + RAMP_LIMIT * 2, RI_FIELDS + FIELD_LIMIT * FIELD_STRIDE / 4)

/** Texture units. */
export const UNIT = {
  MARK_F: 0,
  MARK_I: 1,
  MARK_ROW: 2,
  ROW_F: 3,
  ROW_I: 4,
  PALETTE: 5,
  FONT: 6,
  BLOCK_U: 7,
  BLOCK_F: 8,
  IMAGE: 9,
} as const

/**
 * Font texture (RGBA32F, linear): glyph g's ink box at texel g; its bands at G + 4 g + b / 2 (two
 * bands per texel: first, count, first, count); segment s at 5 G + s (xa, ya, xb, yb).
 */
export const FONT_BAND_TEXELS = FONT_BANDS / 2
