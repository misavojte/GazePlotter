import type { Rect } from './mediaAlignment'

/**
 * How the experiment showed a picture or video on its screen, as a rule,
 * never as a rectangle fitted to the gaze: the rectangle follows from the
 * rule and each recording's screen size when it is read, so recordings on
 * screens of other sizes each get their own, and a corrected screen size
 * moves every picture with it.
 *
 * - `corner`: its own pixels at the screen's top left, the gaze coordinates
 *   an outline was drawn in (a picture with no rule chosen is drawn so, and
 *   shown as not set);
 * - `centre`: its own pixels, centred;
 * - `fit`: as large as fits, proportions kept, centred;
 * - `stretch`: stretched over the whole screen;
 * - `custom`: a rectangle typed in the screen's pixels, kept as typed;
 * - `unknown`: it moved, as while scrolling, or nobody knows: the picture
 *   has no place among the gaze, so it is not drawn under it, nothing is
 *   Outside it, and hits of outlines drawn on it are missing, not zero.
 *
 * A rule that needs the screen's size has no place on a screen of unknown
 * size: never another rule's in its stead.
 */
export type Fit = 'corner' | 'centre' | 'fit' | 'stretch' | 'custom' | 'unknown'

/** Every rule, by its code in the table's column: `corner` is 0. */
export const FITS: readonly Fit[] = ['corner', 'centre', 'fit', 'stretch', 'custom', 'unknown']

/** A rule, with the custom rule's rectangle in the screen's pixels (null under the others). */
export interface Placement {
  fit: Fit
  rect: Rect | null
}

/** A screen's size in its gaze pixels. */
export interface ScreenPx {
  width: number
  height: number
}

/** Whether the rule needs the screen's size. */
export const needsScreen = (fit: Fit): boolean => fit === 'centre' || fit === 'fit' || fit === 'stretch'

/**
 * Where a picture of `width` by `height` px sits on `screen` under the rule,
 * in the screen's pixels; `rect` is the custom rule's. Null where neither the
 * picture's size nor a custom rectangle is known, where the rule needs a
 * screen of unknown size, and under `unknown`.
 */
export function placedRegion(fit: Fit, rect: Rect | null, width: number, height: number, screen: ScreenPx | null): Rect | null {
  if (fit === 'unknown') return null
  if (fit === 'custom') return rect
  if (!(width > 0 && height > 0)) return null
  if (fit === 'corner') return { x: 0, y: 0, width, height }
  if (!screen) return null
  if (fit === 'stretch') return { x: 0, y: 0, width: screen.width, height: screen.height }
  const k = fit === 'fit' ? Math.min(screen.width / width, screen.height / height) : 1
  const w = width * k
  const h = height * k
  return { x: (screen.width - w) / 2, y: (screen.height - h) / 2, width: w, height: h }
}

/** The rule a stored or picked value names; the corner, GazePlotter's own frame, for anything else. */
export const fitOf = (value: string): Fit => FITS.find(f => f === value) ?? 'corner'
