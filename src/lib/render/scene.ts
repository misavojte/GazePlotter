// The scene: what a plot is, as data. A kit writes one through SceneBuilder; the screen, the
// export, Node and a worker read the same bytes. Every position in it is
//
//   plot origin + box origin + unit * box size + offset * content scale
//
// where a box is a rectangle the kit places every frame (see kit.ts and placement.ts), `unit` is
// a position inside the box (0 to 1, or a data value on a scale), and `offset` is in content
// pixels. A frame of zoom, resize, pan or playback changes the placement only, never the scene.
//
// Contract file: types, constants and layouts. Implemented by
//   build/builder.ts   createSceneBuilder: CreateSceneBuilder
//   build/codec.ts     encodeScene: EncodeScene, openScene: OpenScene, openStill: OpenStill,
//                      validateScene: ValidateScene
import type { Typesetter } from './font'
import type { PlotPlacement } from './placement'

// ---------------------------------------------------------------------------------------------
// Container. Little-endian throughout.
//
//   0   u32  SCENE_MAGIC
//   4   u32  SCENE_VERSION
//   8   u32  byte length of the whole scene
//   12  u32  section count
//   16  u32  flags: 0. No flag is defined; a version 1 reader refuses a scene with any flag set,
//            so a later flag can mark something an older reader must not ignore.
//   20  u32  font: Font.id of the tables the glyph indices refer to (font.ts). A reader refuses a
//            scene whose font is not the one it was given.
//   24  section table: per section  u32 kind, u32 byte offset, u32 byte length, u32 record count
//
// Offsets count from the start of the scene and are multiples of SECTION_ALIGN, so every section
// is viewed in place as one typed array. Sections come in ascending kind, each kind at most once;
// a missing section is empty. A reader skips kinds it does not know.
//
// What a file is. A scene is what a kit emitted for one decision; it is not a picture by itself,
// because where its boxes are, which labels are shown and the palette after a highlight come from
// the kit's place, fades and tint at a size. So there are two artifacts:
//
//   A still     a scene with the placement of one size in the STILL sections (encodeScene with a
//               placement). The bytes and the font tables are enough to draw it: render, the
//               CLI, a page that shows a fixed picture. It cannot be resized.
//   A live plot the kit's name and its input, given to a surface (the embedding API). A new size
//               may change the decision and so the scene (decide, emit), which needs the input
//               and the kit, so a resizable embed carries the kit's code and never a scene file.
//
// Between a kit and the renderers on one side (a worker, the surface, the export) a scene travels
// as a Scene or as these bytes without a placement.
// ---------------------------------------------------------------------------------------------

/** 'GPSC' read as a little-endian u32. */
export const SCENE_MAGIC = 0x43535047
export const SCENE_VERSION = 1
export const SCENE_HEADER_BYTES = 24
export const SECTION_ENTRY_BYTES = 16
export const SECTION_ALIGN = 8

/** Section kinds. The comment gives the element type and the elements per record. */
export const SECTION = {
  /** Uint8 x BOX_STRIDE. */
  BOXES: 1,
  /** Float64 x SCALE_STRIDE. */
  SCALES: 2,
  /** Float32 x PALETTE_STRIDE. */
  PALETTE: 3,
  /** Float32 x RAMP_STRIDE. */
  RAMPS: 4,
  /** Float32 x MARK_F_STRIDE. Parallel to MARK_I and MARK_ID. */
  MARK_F: 5,
  /** Uint32 x MARK_I_STRIDE. */
  MARK_I: 6,
  /** Uint32 x 1: the stable id of each mark, 0 for none. Never read by a GPU. */
  MARK_ID: 7,
  /** Uint32 x FIELD_STRIDE. */
  FIELDS: 8,
  /** Uint32 x BLOCK_STRIDE: the table of data blocks. */
  BLOCKS: 9,
  /** Bytes: the payload of every block, each at a multiple of SECTION_ALIGN. Record count 0. */
  BLOCK_DATA: 10,
  /** Uint32 x IMAGE_STRIDE. */
  IMAGES: 11,
  /** Uint32 x RUN_STRIDE. */
  RUNS: 12,
  /** Uint8: UTF-8 of every text run, back to back. Record count is the byte count. */
  STRINGS: 13,
  /** Uint32 x SEMANTIC_STRIDE. */
  SEMANTIC: 14,
  /** Float64 x 1, parallel to SEMANTIC. */
  SEMANTIC_VALUES: 15,
  /** Float32 x HIT_F_STRIDE. Parallel to HIT_I. */
  HIT_F: 16,
  /** Uint32 x HIT_I_STRIDE. */
  HIT_I: 17,
  /** A still only. Float64 x STILL_F64_STRIDE: the frame, then origin and length per scale. Record count 1. */
  STILL_F64: 18,
  /** A still only. Float32: boxes, place channels, fades, palette, ramp domains (STILL_F32). Record count 1. */
  STILL_F32: 19,
  /** A still only. Uint32 x STILL_IMAGE_STRIDE per image slot of the scene: width, height, byte offset into STILL_PIXELS, or NONE32 for an empty slot. */
  STILL_IMAGES: 20,
  /** A still only. Bytes: RGBA with straight alpha, rows from the top, each image at a multiple of SECTION_ALIGN. Record count 0. */
  STILL_PIXELS: 21,
} as const

/**
 * The placement of a still. STILL_F64 holds x, y, width, height, contentScale, opacity, time and
 * trail (Infinity allowed), then view: 2 per scale of the scene. STILL_F32 holds, back to back,
 * BOX_LIMIT * BOX_STRIDE boxes, PLACE_CHANNELS channels, FADE_CHANNELS * FADE_STRIDE fades
 * (placement.ts), the palette (as long as the scene's) and 2 ramp domains per ramp of the scene.
 */
export const STILL_FRAME = 8
export const STILL_IMAGE_STRIDE = 3

/** "No box", "no channel", "no scale" in a byte. */
export const NONE8 = 255
/** "No run", "no id" in a u32 slot that holds an index. */
export const NONE32 = 0xffffffff

// ---------------------------------------------------------------------------------------------
// Boxes, scales, channels
// ---------------------------------------------------------------------------------------------

/**
 * Boxes per plot; a scene always holds all of them. Box 0 is the whole plot: place writes it as
 * 0, 0, width, height. A box is declared when it is box 0, has a role other than NONE, or has a
 * scale.
 */
export const BOX_LIMIT = 16
/** Per box: x scale, y scale (scale index or NONE8), role (ROLE), flags (0). */
export const BOX_STRIDE = 4

/**
 * A scale maps data to the unit interval of a box axis. Per scale: base, ticksPerUnit, origin,
 * length (all Float64).
 *
 *   tick(v) = round((v - base) * ticksPerUnit)        an unsigned 32-bit integer, stored
 *   unit(v) = (v - origin) / length                   origin and length are the window shown
 *
 * The placement carries the window (placement.view, from the scene's scales). On a scaled axis a
 * mark stores ticks, and the window origin is
 * subtracted as integers before anything becomes a float (placement.ts, axisUnit). A length may be
 * negative (a value axis that grows upward).
 */
export const SCALE_LIMIT = 8
export const SCALE_STRIDE = 4
export const SCALE_BASE = 0
export const SCALE_TICKS_PER_UNIT = 1
export const SCALE_ORIGIN = 2
export const SCALE_LENGTH = 3

/** Playback time in the scene: unsigned ticks, 16 a millisecond (74 hours in a u32). */
export const TIME_TICKS_PER_MS = 16

/**
 * Channels are per-plot numbers a mark reads at draw time. Channels 0 to PLACE_CHANNELS - 1 are
 * written by place every frame (an opacity, an angle or a size factor that is a stateless function
 * of the size). The next FADE_CHANNELS are opacities the surface eases toward the targets of the
 * last decision. A kit keeps the meaning of a channel stable between emits, so a fade survives a
 * new scene.
 *
 * Fades fill the byte a mark names its channel in (NONE8 aside), so a kit can give one label or
 * one node a channel of its own (a graph's names, a ladder of numbers) beside the chrome's. A fade
 * per mark was rejected: it would need ease state per mark in the surface and the placement, a
 * second mechanism for the same thing.
 */
export const PLACE_CHANNELS = 16
export const FADE_CHANNELS = 239
export const CHANNEL_COUNT = PLACE_CHANNELS + FADE_CHANNELS

/** What a box, a semantic entry or a hit region is. */
export const ROLE = {
  NONE: 0,
  PLOT: 1,
  TITLE: 2,
  DATA: 3,
  AXIS_X: 4,
  AXIS_Y: 5,
  AXIS_TITLE: 6,
  TICK: 7,
  TICK_LABEL: 8,
  LEGEND: 9,
  LEGEND_ENTRY: 10,
  ANNOTATION: 11,
  CONTROL: 12,
} as const

// ---------------------------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------------------------

/** Per palette entry: r, g, b, a. Encoded sRGB in 0 to 1, straight alpha. */
export const PALETTE_STRIDE = 4
/** A mark names its colour in 16 bits. */
export const PALETTE_LIMIT = 65536

/**
 * A ramp turns a field value into a colour. Per ramp (Float32, indices are whole numbers):
 * first palette index, stop count (2 or more, evenly spaced), palette index below the domain,
 * above it, for a missing value (NaN), flags, domain lo, domain hi.
 *
 *   t = (v - lo) / (hi - lo)
 *   NaN: the missing entry.  t < 0: the below entry.  t > 1: the above entry.
 *   interpolated: s = t * (count - 1), i = min(floor(s), count - 2),
 *                 colour = mix(palette[first + i], palette[first + i + 1], s - i), per component
 *                 in encoded sRGB with straight alpha, premultiplied afterwards
 *   RAMP_STEPPED: colour = palette[first + min(floor(t * count), count - 1)]
 *
 * RAMP_CLAMP as the below or above entry means the nearest end stop; as the missing entry it means
 * nothing is drawn. When hi equals lo, a value equal to lo takes the first stop and every other
 * value is below or above. lo and hi are defaults; the placement carries the live domain (the
 * colour scale is a parameter). A ramp may have any number of stops (256 for a smooth scale).
 *
 * RAMP_SHARED, on a ramp of an overlay scene: its domain is the live domain of the main scene's
 * ramp with the same index (overlayPlacement), so a colour scale set on the plot reaches a map
 * drawn in the overlay (a playback frame) as well.
 */
export const RAMP_LIMIT = 32
export const RAMP_STRIDE = 8
export const RAMP_FIRST = 0
export const RAMP_COUNT = 1
export const RAMP_BELOW = 2
export const RAMP_ABOVE = 3
export const RAMP_MISSING = 4
export const RAMP_FLAGS = 5
export const RAMP_LO = 6
export const RAMP_HI = 7
export const RAMP_STEPPED = 1
export const RAMP_SHARED = 2
export const RAMP_CLAMP = -1

// ---------------------------------------------------------------------------------------------
// Marks. One record is MARK_F_STRIDE floats and MARK_I_STRIDE words; paint order is record order.
// ---------------------------------------------------------------------------------------------

export const MARK_F_STRIDE = 12
/** Unit position of the first and second point (ignored on a scaled axis). */
export const U0X = 0
export const U0Y = 1
export const U1X = 2
export const U1Y = 3
/** Offsets of the first and second point in content pixels. */
export const O0X = 4
export const O0Y = 5
export const O1X = 6
export const O1Y = 7
/** Four parameters, by kind (see MARK). */
export const P0 = 8
export const P1 = 9
export const P2 = 10
export const P3 = 11

export const MARK_I_STRIDE = 8
/** kind | box << 8 | clip box << 16 | flags << 24. Clip box NONE8 for no clip. */
export const HEAD = 0
/**
 * palette index | fade channel << 16 | turn channel << 24. A channel is NONE8 for none. A FIELD or
 * IMAGE mark takes its colours from the field or the image: its palette index is 0 and not read.
 */
export const STYLE = 1
/** Playback start and end in ticks of TIME_TICKS_PER_MS, read when MARK_TIMED is set. */
export const T0 = 2
export const T1 = 3
/** Ticks of the first and second point on a scaled x axis; for a span row, the time it shows. */
export const X0 = 4
export const X1 = 5
/** Ticks of the first and second point on a scaled y axis. */
export const Y0 = 6
export const Y1 = 7

/**
 * Mark kinds. "Rect" below means the rectangle between the first and the second point. Lengths in
 * the parameters are content pixels. Coverage of each kind: coverage.ts.
 *
 * RECT      P0 corner radius, P1 stroke width (0 fills, above 0 draws the outline inside the edge).
 * DISC      centre at the first point. P0 radius, P1 stroke width (0 fills), P2 the radius at the
 *           start of a MARK_GROW disc. A DISC with a turn channel takes it as a size factor:
 *           radius, start radius and stroke are multiplied by the channel's value, so a dot can
 *           follow its box continuously (a place channel).
 * LINE      from the first to the second point. P0 width, P1 dash, P2 gap (P1 = 0 solid).
 * TRIANGLE  isosceles, inside the rect. P0 direction of the apex: 0 right, 1 down, 2 left, 3 up.
 * SHADOW    the rect blurred by a Gaussian. P0 sigma.
 * GLYPH     one glyph of a text run, anchored at the first point. O1X pen offset along the
 *           baseline, O1Y alignment shift along the baseline, multiplied by channel (turn + 1)
 *           when the mark has a turn channel. P0 glyph index (face * glyphCount + glyph),
 *           P1 em size. The turn channel holds the angle in radians, clockwise on screen.
 *           The run's line box, the extent a soft clip measures (coverage.ts): along the baseline
 *           from P2 to P3 plus the alignment shift O1Y * channel (turn + 1), across it from U1X to
 *           U1Y (the face's ascent and descent times P1, y down), all in content pixels. The
 *           second point of a GLYPH is not a point.
 * FIELD     a tiling evaluated per pixel inside the rect. P0 field index; P1 the row of a span
 *           field, or the first layer of a band field and P2 its layer count. For a span row X0
 *           and X1 hold the tick interval the rect shows, on a scaled x axis and on an unscaled
 *           one alike.
 * IMAGE     an image supplied with the placement, stretched over the rect. P0 image slot,
 *           P1 desaturation (0 the image's colours, 1 grey), P2 dim (0 none, 1 the mark's palette
 *           colour alone). Per pixel, on the filtered premultiplied colour (r, g, b, a):
 *             grey = 0.2126 r + 0.7152 g + 0.0722 b                (encoded sRGB, as SVG's saturate)
 *             rgb  = mix(rgb, (grey, grey, grey), P1)
 *             rgb  = mix(rgb, palette.rgb * a, P2)
 *           so a grayscale or washed-out background is part of the scene: stills, exports and
 *           video frames show it alike. The palette entry's alpha is not read.
 */
export const MARK = {
  RECT: 0,
  DISC: 1,
  LINE: 2,
  TRIANGLE: 3,
  SHADOW: 4,
  GLYPH: 5,
  FIELD: 6,
  IMAGE: 7,
} as const

/** Visible from T0, full until T1, then fading over the placement's trail (placement.ts, timedAlpha). Shown whole while parked. */
export const MARK_TIMED = 1
/**
 * With MARK_TIMED on a DISC: the radius runs from P2 at T0 to P0 at T1 as
 * P2 + (P0 - P2) * sqrt(progress) (placement.ts, timedProgress). With P2 = r0 and P0 the final
 * radius of a dwell D on the scale r(d) = r0 + k sqrt(d), the radius at every moment is r of the
 * time elapsed: a fixation in progress has the size of a finished one of that dwell.
 */
export const MARK_GROW = 2
/** The clip box fades instead of cutting, on all four edges (coverage.ts, softClipCoverage). */
export const MARK_SOFT_CLIP = 4
/** LINE: round caps (a capsule) instead of butt ends. */
export const MARK_ROUND_CAPS = 8
/**
 * The first point's x (MARK_NOW_X0) or the second point's x (MARK_NOW_X1) is the playback time on
 * the box's x scale, whose data unit is the millisecond, plus the stored tick read as a signed
 * 32-bit offset in ticks of that scale. A playhead, a scrubber's thumb, a trail's fill follow the
 * time with no new scene. Not drawn while parked. The box needs an x scale.
 */
export const MARK_NOW_X0 = 16
export const MARK_NOW_X1 = 32
/**
 * GLYPH without a turn channel, with a clip box: the run's anchor moves by the least that keeps
 * its line box inside the clip box on each axis while the anchor lies inside it; past an edge the
 * run keeps the move it has there and leaves with its anchor (coverage.ts, keepInside). A tick
 * label near either end of its axis then stands whole, starting at the first edge or ending at the
 * last, and fades only once its tick leaves the box.
 */
export const MARK_KEEP_INSIDE = 64

export function packHead(kind: number, box: number, clip: number, flags: number): number {
  return (kind | (box << 8) | (clip << 16) | (flags << 24)) >>> 0
}
export function packStyle(palette: number, fade: number, turn: number): number {
  return (palette | (fade << 16) | (turn << 24)) >>> 0
}
export function headKind(head: number): number {
  return head & 255
}
export function headBox(head: number): number {
  return (head >>> 8) & 255
}
export function headClip(head: number): number {
  return (head >>> 16) & 255
}
export function headFlags(head: number): number {
  return head >>> 24
}
export function stylePalette(style: number): number {
  return style & 0xffff
}
export function styleFade(style: number): number {
  return (style >>> 16) & 255
}
export function styleTurn(style: number): number {
  return style >>> 24
}

// ---------------------------------------------------------------------------------------------
// Fields and blocks. A field is a tiling drawn per pixel from data, never as abutting rects.
// ---------------------------------------------------------------------------------------------

/** Per block: type, byte offset from the scene start (multiple of SECTION_ALIGN), element count, 0. */
export const BLOCK_STRIDE = 4
export const BLOCK_U32 = 1
export const BLOCK_F32 = 2
export type SceneBlock = Uint32Array | Float32Array

/** Fields per scene. */
export const FIELD_LIMIT = 32
export const FIELD_STRIDE = 16
export const FIELD_KIND = 0
export const FIELD_FLAGS = 1

/**
 * GRID: cols x rows cells over the mark's rect, row-major from the top left, values Float32
 * coloured through a ramp. Words: FIELD_GRID, flags, values block, cols, rows, ramp, pyramid
 * block (GRID_POOL), then zeros. The coverage of each mode is in coverage.ts.
 *
 * GRID_SMOOTH  values interpolated between cell centres (a density raster).
 * none         hard cells, colours weighted by exact area (a matrix of measured values).
 * GRID_POOL    hard cells where an isolated cell never vanishes: past one cell per pixel a pixel
 *              shows the largest value under it, so a categorical or boolean lattice (recurrence)
 *              keeps every marked cell visible at any density. NaN is the smallest value. The
 *              pyramid (F32) holds levels 1 to L back to back, level k being ceil(cols / 2^k) by
 *              ceil(rows / 2^k) cells, each the largest of its 2 x 2 children at level k - 1 (NaN
 *              only when all are), down to one cell. The builder makes it (gridPyramid); the
 *              values of a pooled grid must not change after the emit.
 */
export const FIELD_GRID = 1
export const GRID_VALUES = 2
export const GRID_COLS = 3
export const GRID_ROWS = 4
export const GRID_RAMP = 5
export const GRID_PYRAMID = 6
export const GRID_SMOOTH = 1
export const GRID_POOL = 2

/**
 * SPANS: rows of time segments (scarf rows, timeline heatmap rows). Words: FIELD_SPANS, flags,
 * starts block, meta block, cumulative block, rows block, looks block (or values block), look
 * count, slot count, cumulative step, palette base (or ramp), row count, style bits, slot lists
 * block, then zeros.
 *
 * starts (U32)   start tick of every segment. Within a row ascending, and segments do not overlap.
 * meta (U32)     duration in ticks << style bits | style. A segment longer than 2^(32 - style
 *                bits) - 1 ticks is stored as consecutive segments of the same style, which draws
 *                the same. Style bits are the field's own (the fewest that hold its look count),
 *                so the number of looks has no limit of its own.
 * rows (U32)     per row SPAN_ROW_STRIDE words: first segment, segment count, first word of its
 *                cumulative entries, first index into the slot lists, the row's slot count.
 * slot lists (U32) per row, the slots its segments use, ascending. A row's local slot i is
 *                slot lists[first + i].
 *
 * Slot fields (no SPANS_VALUES). A look is what one segment looks like: one part for a plain
 * segment, several stacked parts for a fixation inside several AOIs, a thin part for a saccade.
 * looks (F32)    look count x 2 floats (first part, part count), then the parts, 4 floats each:
 *                slot, y0, y1 (fractions of the row height, top to bottom), weight. Part p starts
 *                at float look count * 2 + p * SPAN_PART_STRIDE. A slot is a colour of the
 *                field, palette[palette base + slot]; their number has no limit of its own.
 *                weight is the part's share of the segment's time, a whole number of
 *                1 / SPAN_WEIGHT_STEPS; the weights of one look sum to SPAN_WEIGHT_STEPS exactly,
 *                because a segment's time is all accounted for when shares are stacked: a thin
 *                saccade counts its whole time in its own colour, as a fixation does, and only
 *                time without a segment is empty. SPAN_WEIGHT_STEPS is divisible by every count
 *                from 1 to 16, so equal shares of up to 16 parts are exact.
 * cumulative (U32) per row, an entry before every (cumulative step)-th segment and one after the
 *                last; an entry is 2 words per local slot of the row: the sum of duration * weight
 *                of the segment parts before it, as a 64-bit integer, low word first. Every
 *                difference of two entries is exact.
 *
 * Value fields (SPANS_VALUES): a row is a track of values (a timeline heatmap row), coloured
 * through a ramp after the time-weighted mean, never stacked. Style bits, look count and slot
 * count are 0; meta is the duration alone.
 * values (F32)   the value of every stored segment; NaN is missing.
 * cumulative (F32) per row, entries as above, SPAN_VALUE_ENTRY floats each: the sum of value *
 *                duration over the finite segments before it, that finite duration, the whole
 *                duration, each as a pair hi, lo of float32 (hi = fround(x), lo = fround(x - hi)),
 *                so a difference of two entries keeps about 48 bits.
 *
 * With these the dwell share of every slot, and the mean of every track, inside a pixel's time
 * span is exact at every density: edge segments one by one, whole blocks from two table entries
 * (coverage.ts, span fields). The cumulative step is 1 to SPAN_CUM_STEP.
 */
export const FIELD_SPANS = 2
export const SPANS_STARTS = 2
export const SPANS_META = 3
export const SPANS_CUM = 4
export const SPANS_ROWS = 5
export const SPANS_STYLES = 6
export const SPANS_STYLE_COUNT = 7
export const SPANS_SLOT_COUNT = 8
export const SPANS_CUM_STEP = 9
export const SPANS_PALETTE_BASE = 10
export const SPANS_ROW_COUNT = 11
export const SPANS_STYLE_BITS = 12
export const SPANS_SLOT_LISTS = 13
/** Field flag: a value field. Its ramp is in the SPANS_PALETTE_BASE word and its values in SPANS_STYLES. */
export const SPANS_VALUES = 1
/** Style bits a field may use; a stored segment keeps at least 8 bits of duration. */
export const SPAN_STYLE_BITS_LIMIT = 24
/** LCM of 1 to 16. */
export const SPAN_WEIGHT_STEPS = 720720
export const SPAN_CUM_STEP = 8
export const SPAN_ROW_STRIDE = 5
export const SPAN_PART_STRIDE = 4
export const SPAN_VALUE_ENTRY = 6

/**
 * The weight of part `part` of `count` parts that share a segment's time equally: whole numbers
 * that sum to SPAN_WEIGHT_STEPS exactly, all equal for counts that divide it (1 to 16).
 */
export function spanWeight(part: number, count: number): number {
  return Math.floor((part + 1) * SPAN_WEIGHT_STEPS / count) - Math.floor(part * SPAN_WEIGHT_STEPS / count)
}

/** The fewest style bits that hold a look count. */
export function spanStyleBits(styleCount: number): number {
  let bits = 0
  while ((1 << bits) < styleCount) bits++
  return bits
}

/** The arrays of a slot span field, as the kit hands them to the builder (kept by reference). */
export interface SpanField {
  starts: Uint32Array
  meta: Uint32Array
  cum: Uint32Array
  rows: Uint32Array
  slotLists: Uint32Array
  styles: Float32Array
  styleCount: number
  slotCount: number
  styleBits: number
  cumStep: number
}

/** The arrays of a value span field (SPANS_VALUES). */
export interface ValueSpanField {
  starts: Uint32Array
  meta: Uint32Array
  cum: Float32Array
  rows: Uint32Array
  values: Float32Array
  cumStep: number
}

/**
 * BANDS: filled areas between polylines over one shared x array (stacked streams, ridgelines).
 * Words: FIELD_BANDS, flags, xs block, ys block, point count, line count, palette base, then
 * zeros. Coordinates are fractions of the mark's rect, like a grid's cells.
 *
 * xs (F32)       point count x positions, ascending, 0 at the rect's left, 1 at its right.
 * ys (F32)       line count x point count: line l's y at point i is ys[l * point count + i], 0 at
 *                the rect's top, 1 at its bottom. Straight between points.
 * Layer k lies between lines k and k + 1 and has the colour palette[palette base + k]. A mark
 * draws layers P1 to P1 + P2 - 1 in one evaluation, so layers that share a line add up exactly
 * along it: no seam, no cover. Coverage: coverage.ts, bandPiece.
 */
export const FIELD_BANDS = 3
export const BANDS_XS = 2
export const BANDS_YS = 3
export const BANDS_POINTS = 4
export const BANDS_LINES = 5
export const BANDS_PALETTE_BASE = 6

/** Image slots per scene. */
export const IMAGE_LIMIT = 4
/** Per image slot: natural width and height in pixels. The pixels come with the placement. */
export const IMAGE_STRIDE = 2

// ---------------------------------------------------------------------------------------------
// Text runs, semantics, hit regions
// ---------------------------------------------------------------------------------------------

/**
 * A text run is a string and the GLYPH marks that draw it. Per run: first mark, glyph count,
 * byte offset into STRINGS, byte length, id, face. Glyph marks of a run are consecutive; a
 * character without ink (a space) has no mark.
 */
export const RUN_STRIDE = 6
export const RUN_FIRST_MARK = 0
export const RUN_GLYPHS = 1
export const RUN_STRING = 2
export const RUN_BYTES = 3
export const RUN_ID = 4
export const RUN_FACE = 5

/**
 * The semantic table says what ranges of marks are: an axis, a tick with its value, a legend
 * entry. Per entry: role (ROLE), id, first mark, mark count, text run or NONE32, box (of its first
 * mark; NONE32 without marks). The parallel
 * Float64 holds the entry's data value (a tick's value) or NaN. Read by the SVG serializer (groups
 * and labels), by tests that follow an edge, and by whoever describes a plot without drawing it.
 */
export const SEMANTIC_STRIDE = 6
export const SEM_ROLE = 0
export const SEM_ID = 1
export const SEM_FIRST_MARK = 2
export const SEM_MARKS = 3
export const SEM_RUN = 4
export const SEM_BOX = 5

/**
 * The hit index: rectangles outside the data that answer a pointer without the kit (a legend
 * entry, a control). Floats: unit rect then offset rect, as a RECT mark on unscaled axes. Words:
 * id, box, role. Later regions lie on top. Data is hit through the kit's `hit`.
 */
export const HIT_F_STRIDE = 8
export const HIT_I_STRIDE = 3
export const HIT_ID = 0
export const HIT_BOX = 1
export const HIT_ROLE = 2

// ---------------------------------------------------------------------------------------------
// The opened scene
// ---------------------------------------------------------------------------------------------

/**
 * A scene in memory: one typed array per section. From the builder the arrays are its own and the
 * blocks are the kit's arrays by reference; from openScene they are views into the bytes. Nobody
 * writes to a scene after it is finished.
 */
export interface Scene {
  /** Font.id of the tables the builder shaped with; header word 20 in the bytes. */
  readonly font: number
  readonly boxes: Uint8Array
  readonly scales: Float64Array
  readonly palette: Float32Array
  readonly ramps: Float32Array
  readonly markF: Float32Array
  readonly markI: Uint32Array
  readonly markId: Uint32Array
  readonly markCount: number
  readonly fields: Uint32Array
  /** A backend keeps its copy of a block as long as it sees the same array, so a re-emit that passes the same arrays uploads nothing. */
  readonly blocks: readonly SceneBlock[]
  readonly images: Uint32Array
  readonly runs: Uint32Array
  readonly strings: Uint8Array
  readonly semantic: Uint32Array
  readonly semanticValues: Float64Array
  readonly hitF: Float32Array
  readonly hitI: Uint32Array
}

/** Copies a scene into the container above; with a placement, a still (the STILL sections). */
export type EncodeScene = (scene: Scene, still?: PlotPlacement) => Uint8Array<ArrayBuffer>
/**
 * Views the bytes as a scene without copying (copies only when `bytes` is not 8-byte aligned in
 * its buffer). Throws on a wrong magic or version, a flag set, a section or block outside the
 * bytes. It does not check the records: that is validateScene, which a reader of bytes from
 * outside runs before drawing (render does).
 */
export type OpenScene = (bytes: Uint8Array) => Scene
/** The placement of a still, read from the bytes of an opened scene. Throws when the bytes hold no placement or one that does not fit the scene. */
export type OpenStill = (bytes: Uint8Array, scene: Scene) => PlotPlacement
/** Every broken invariant of a scene in words: an index out of range, a span row out of order, a glyph outside its run. Empty when sound. */
export type ValidateScene = (scene: Scene) => string[]

// ---------------------------------------------------------------------------------------------
// The builder a kit writes into
// ---------------------------------------------------------------------------------------------

/**
 * Positions are given as (box, x, y, ox, oy): x and y are unit positions inside the box, or data
 * values where the box has a scale on that axis (the builder turns those into ticks); ox and oy
 * are content pixels. Colours are palette indices. Every mark method returns the mark's index.
 *
 * Declarations (box, scale, color, ramp, block, grid, spans, valueSpans, bands, image) may come in
 * any order before the first mark that uses them. The setters fade, clip, id, during and now apply
 * to every mark that follows until changed; `plain` resets all of them.
 */
export interface SceneBuilder {
  /** The font tables, for widths the kit needs while it emits. */
  readonly text: Typesetter
  /**
   * Code points that label() met and the font has no glyph for, ascending, each once. Such a
   * character draws nothing and keeps the missing glyph's advance, so measure and draw agree;
   * checkKit reports every one (rule emit-glyphs).
   */
  readonly missing: readonly number[]

  /** Declares a box. Boxes the kit never declares have role NONE and no scales. */
  box(index: number, role: number, xScale?: number, yScale?: number): void
  /** Declares a scale and its default window. */
  scale(index: number, base: number, ticksPerUnit: number, origin: number, length: number): void
  /** Adds one colour (encoded sRGB, straight alpha) and returns its palette index. */
  color(r: number, g: number, b: number, a: number): number
  /** Adds consecutive colours (4 floats each) and returns the index of the first. */
  colors(rgba: Float32Array): number
  /**
   * Adds a ramp over `count` consecutive palette entries from `first`; returns its index. `below`,
   * `above` and `missing` default to RAMP_CLAMP. `shared` sets RAMP_SHARED (overlay scenes).
   */
  ramp(first: number, count: number, lo: number, hi: number, below?: number, above?: number, missing?: number, stepped?: boolean, shared?: boolean): number
  /** Registers a data block by reference; the same array gives the same index. */
  block(data: SceneBlock): number
  /** A grid field over a Float32 block of cols * rows values; `mode` is 0, GRID_SMOOTH or GRID_POOL. Returns the field index. */
  grid(values: Float32Array, cols: number, rows: number, ramp: number, mode?: number): number
  /** A slot span field whose slot colours are the palette entries from `paletteBase`; returns the field index. */
  spans(field: SpanField, paletteBase: number): number
  /** A value span field coloured through `ramp`; returns the field index. */
  valueSpans(field: ValueSpanField, ramp: number): number
  /** A band field: `lines` polylines over the points of `xs`, layer colours from `paletteBase`. Returns the field index. */
  bands(xs: Float32Array, ys: Float32Array, lines: number, paletteBase: number): number
  /** Declares an image slot of a natural size; returns the slot. */
  image(width: number, height: number): number

  /** Following marks multiply their alpha by this channel (0 to CHANNEL_COUNT - 1), or NONE8. */
  fade(channel: number): void
  /**
   * Following marks are clipped to this box, or NONE8. `soft` sets MARK_SOFT_CLIP; `inside` sets
   * MARK_KEEP_INSIDE on the labels among them that have no turn channel.
   */
  clip(box: number, soft?: boolean, inside?: boolean): void
  /** Following marks carry this stable id (0 for none). */
  id(id: number): void
  /** Following marks are timed: playback start and end in milliseconds. `grow` sets MARK_GROW. */
  during(startMs: number, endMs: number, grow?: boolean): void
  /**
   * Following marks follow the playback time (MARK_NOW_X0, MARK_NOW_X1): the x given for that
   * point is then an offset from the time in milliseconds. false, false ends it.
   */
  now(first: boolean, second: boolean): void
  /** No fade, no clip, no id, not timed, not following the time. */
  plain(): void

  rect(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, color: number, radius?: number, stroke?: number): number
  /** `startRadius` is the radius at the start of a growing disc (during with grow); `size` a channel that scales the disc, or NONE8. */
  disc(box: number, x: number, y: number, ox: number, oy: number, radius: number, color: number, stroke?: number, startRadius?: number, size?: number): number
  line(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, width: number, color: number, dash?: number, gap?: number, roundCaps?: boolean): number
  triangle(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, direction: number, color: number): number
  shadow(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, sigma: number, color: number): number
  /**
   * A text run anchored at a point, normalised to NFC, one glyph per code point. `align` 0 starts
   * at the anchor, 0.5 centres on it, 1 ends at it. `oy` places the baseline. With a turn channel
   * the run turns about the anchor by the channel's angle and its alignment shift is multiplied by
   * the next channel. Returns the width in content pixels. A character the font lacks draws
   * nothing and is listed in `missing`.
   */
  label(text: string, face: number, size: number, box: number, x: number, y: number, ox: number, oy: number, color: number, align?: number, turn?: number): number
  /** A grid field stretched over a rect. */
  gridMark(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, field: number): number
  /**
   * One row of a span field (slot or value) over a rect, showing the time from `from` to `to`
   * (data values of the box's x scale when it has one, else of the scale named by `scale`). On a
   * scaled x axis x0 and x1 are ignored: the rect spans the same interval.
   */
  spanRow(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, field: number, row: number, from: number, to: number, scale?: number): number
  /** Layers `first` to `first + count - 1` of a band field over a rect. */
  bandMark(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, field: number, first: number, count: number): number
  /** An image slot stretched over a rect; `desaturate` and `dim` (0 to 1) as IMAGE in MARK, dimmed toward palette entry `dimColor`. */
  picture(box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number, slot: number, desaturate?: number, dim?: number, dimColor?: number): number

  /** Opens a semantic entry: the marks until the matching `end` belong to it. Entries may nest. */
  begin(role: number, id?: number, value?: number): void
  end(): void
  /** Adds a hit region (unscaled axes only). */
  region(role: number, id: number, box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number): void

  /** The finished scene. The builder is spent afterwards. */
  finish(): Scene
}

export type CreateSceneBuilder = (text: Typesetter) => SceneBuilder
