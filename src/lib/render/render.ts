// Rendering without a screen: the software painter (PNG) and the SVG serializer. Both read the
// same scene and placement as the WebGL backend and follow coverage.ts, in Node and in a browser,
// with no canvas, no document and no dependency.
//
// Contract file. Implemented by
//   paint/painter.ts   paint: Paint, toRgba8: ToRgba8
//   paint/png.ts       encodePng: EncodePng
//   paint/svg.ts       toSvg: ToSvg
//   kit/render.ts      render: Render
import type { Font } from './font'
import type { PlotPlacement } from './placement'
import type { Scene } from './scene'

export interface RenderOptions {
  format: 'png' | 'svg'
  /** Size of the picture in content pixels. */
  width: number
  height: number
  /**
   * Device pixels per content pixel. A PNG has ceil(width * scale) by ceil(height * scale) pixels.
   * An SVG has width and height as its size and 0 0 width * scale height * scale as its viewBox.
   * The still's placement is in device pixels of that target (plotStill makes one with the same
   * scale).
   */
  scale: number
  /** The tables the scene was made with: render refuses a scene whose font (scene.ts, header) is another. */
  font: Font
  /** Painted first: r, g, b, a in encoded sRGB, straight alpha. Default transparent. */
  background?: readonly [number, number, number, number]
  /** The overlay scene's bytes, drawn over the main scene with the still's placement. */
  overlay?: Uint8Array
  /** Fade clock in milliseconds. Default: every fade at its target. */
  clock?: number
}

/**
 * The bytes of a still (scene.ts: a scene with its placement) to a PNG file or to the UTF-8 bytes
 * of an SVG document. The bytes come from outside, so render checks them first: the font identity,
 * then validateScene, and throws the first fault in words; it never draws a scene it has not
 * validated.
 *
 * Determinism. The painter and the serializer use + - * /, sqrt, abs, min, max, floor and round
 * only: the error function of a shadow and the turn of a glyph are built from them (coverage.ts),
 * never from Math.exp, Math.sin or Math.cos, which ECMAScript leaves to the engine. So the same
 * still gives the same pixels on every engine. The bytes of a PNG may differ, because the
 * platform's deflate may. A placement made on a board at a zoom below 1 carries a content scale
 * from contentScaleAt (Math.pow), so a board frame is reproduced by its still, not by its zoom.
 */
export type Render = (still: Uint8Array, options: RenderOptions) => Promise<Uint8Array<ArrayBuffer>>

/** The painter's target: premultiplied RGBA in encoded sRGB, 4 floats per pixel, rows from the top. */
export interface Raster {
  width: number
  height: number
  data: Float32Array
}

/**
 * Paints a scene over what the raster holds, mark by mark, by the coverage formulas. `clock`
 * undefined means every fade at its target. An image slot without pixels in the placement draws
 * nothing.
 */
export type Paint = (scene: Scene, placement: PlotPlacement, font: Font, target: Raster, clock?: number) => void

/** Quantises a raster to 8-bit RGBA with straight alpha (coverage.ts, compositing). */
export type ToRgba8 = (raster: Raster) => Uint8Array<ArrayBuffer>

/**
 * 8-bit RGBA to a PNG: IHDR (colour type 6, no interlace), sRGB (intent 0), IDAT, IEND; filter 0
 * on every row. The zlib stream comes from CompressionStream('deflate'), which Node 18 and later
 * and every current browser have as a global; chunk CRCs are computed here.
 */
export type EncodePng = (rgba: Uint8Array, width: number, height: number) => Promise<Uint8Array<ArrayBuffer>>

export interface SvgOptions {
  width: number
  height: number
  scale: number
  background?: readonly [number, number, number, number]
  overlay?: Scene
  clock?: number
}

/** Above this many cells a hard grid is embedded as a painted image instead of one rect per cell. */
export const SVG_GRID_CELL_LIMIT = 4096
/** Above this many segments inside its interval a span row is embedded as a painted image instead of rects. */
export const SVG_SPAN_SEGMENT_LIMIT = 20000

/**
 * A scene to an SVG document. Coordinates are the placement's device pixels, written with at most
 * four decimals (the scale and turn terms of a glyph's matrix with ten, since they multiply font
 * units).
 *
 *   RECT      <rect>, with rx for a radius; a stroke as fill none and a stroke inside the edge
 *   DISC      <circle>            LINE  <line> with stroke-width, stroke-dasharray, stroke-linecap
 *   TRIANGLE  <polygon>           SHADOW  <rect> through an feGaussianBlur filter
 *   GLYPH     <use> of a <path> in <defs>, one per glyph used, built from the font's curves; the
 *             glyphs of a run sit in a <g aria-label="the run's text">. Text is outlines, so the
 *             picture is the same wherever it is opened and needs no font.
 *   FIELD     hard grid: a <rect> per cell up to SVG_GRID_CELL_LIMIT. Span row: a <rect> per
 *             segment part up to SVG_SPAN_SEGMENT_LIMIT. Past the limits, and for smooth grids:
 *             an <image> of the field painted by the painter at the output scale.
 *   IMAGE     <image> with the pixels as a PNG data URI (btoa is a global in Node and browsers).
 *
 * A clip box is a <clipPath>; a soft clip is a <mask> with a linear gradient. Every semantic entry
 * is a <g data-role data-id> around its marks (data-role is the ROLE name in lower case with a
 * hyphen, as tick-label), a tick also has data-value. Timed marks and fades
 * are written as they are at the placement's time and the given clock; marks with alpha 0 are left
 * out. Asynchronous because embedded images are PNG-encoded.
 */
export type ToSvg = (scene: Scene, placement: PlotPlacement, font: Font, options: SvgOptions) => Promise<string>
