/**
 * What the picture canvases paint (design system 3.21), as named constants
 * in one module: the stage and OutlineThumb read the same values. Canvas
 * colours cannot read CSS tokens cheaply per frame, so they live here and
 * mirror DesignTokens (ink, darkgrey, stage, success).
 */

/** Ink (--c-black) and Muted (--c-darkgrey), for marks on the picture. */
export const INK = '#1e293b'
export const MUTED = '#64748b'
/** --c-stage: a picture not yet decoded, and the no-picture frame. */
export const STAGE = '#e9eef4'
/** A video frame before its first picture is decoded. */
export const VIDEO_BLANK = '#26303d'
export const WHITE = '#ffffff'
/** The hairline round the picture (--c-border), so a white picture keeps its edge on the canvas. */
export const PICTURE_EDGE = 'rgba(30, 41, 59, 0.1)'

/** The task wash over the picture in every task, Rename included. */
export const TASK_WASH = 'rgba(255, 255, 255, 0.45)'
/** The thumbnail wash and outline fill. */
export const THUMB_WASH = 'rgba(255, 255, 255, 0.35)'
export const THUMB_FILL_ALPHA = 0.25

/** The focus outline: 2 px in the AOI colour, filled at 13 %. */
export const FOCUS_STROKE = 2
export const FOCUS_FILL_ALPHA = 0.13
/** Other outlines: 1.5 px, no fill; alpha on the list, and when one AOI, bucket or selection is in focus. */
export const OTHER_STROKE = 1.5
export const OTHER_ALPHA_LIST = 0.85
export const OTHER_ALPHA_FOCUS = 0.35
/** The one dash: a focus outline that is not counted. Other outlines are never dashed. */
export const NOT_COUNTED_DASH: readonly number[] = [6, 4]
/** A focus outline hidden at the playhead: fine dots, never the dash (which means not counted). */
export const HIDDEN_DOTS: readonly number[] = [1.5, 3.5]
/** Polygon edges that cross another (--c-error): the overlap of the loops counts as outside. */
export const CROSSED = '#dc2626'

/** Every stroke is painted over a white halo, its own width plus this, at this alpha; dots get a 1 px white edge. */
const HALO_WIDTH = 2
const HALO_ALPHA = 0.9

/** Handles: an 8 px square with a 1.5 px ink border, ink-filled on a keyframe and white between keyframes; the polygon's first point is 12 px. */
export const HANDLE = 8
export const HANDLE_FIRST = 12
export const HANDLE_BORDER = 1.5

/** Rings (task Check): radius 9, 2 px; ink starts counting for the focus AOI, darkgrey stops. Never red. */
export const RING_RADIUS = 9
export const RING_STROKE = 2
export const RING_STARTS = INK
export const RING_STOPS = MUTED

/** A moving outline's motion path: a 1 px ink line through its keyframes' centres, dots of radius 4 (holds: squares). */
export const PATH_STROKE = 1
export const PATH_DOT = 4

/** Fixation dots: 4 px radius. */
export const DOT_RADIUS = 4

/** The commit pulse on the picture: stroke 2 to 12 px at alpha 0.45. */
export const PULSE_FROM = 2
export const PULSE_TO = 12
export const PULSE_ALPHA = 0.45

/**
 * A dot's alpha: 0.9 for dots that belong to the focus, 0.2 for the rest;
 * with no focus on the list, 0.8 for all.
 */
export function dotAlpha(focus: boolean | null): number {
  if (focus === null) return 0.8
  return focus ? 0.9 : 0.2
}

/** A stroke with its white halo underneath (the path must be current on the context). */
export function haloStroke(ctx: CanvasRenderingContext2D, color: string, width: number, dash: readonly number[] = []): void {
  ctx.save()
  ctx.setLineDash([])
  ctx.globalAlpha *= HALO_ALPHA
  ctx.strokeStyle = WHITE
  ctx.lineWidth = width + HALO_WIDTH
  ctx.stroke()
  ctx.restore()
  ctx.setLineDash([...dash])
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
  ctx.setLineDash([])
}

/** A hex colour at an alpha, for fills. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (!m) return `rgba(30, 41, 59, ${alpha})`
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`
}
