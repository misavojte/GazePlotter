import { placedRegion, type Fit, type ScreenPx } from '$lib/data/media/placement'
import type { Rect } from '$lib/data/media/mediaAlignment'

/** The screen a mark draws where its size is not known. */
export const ANY_SCREEN: ScreenPx = { width: 1920, height: 1080 }

/**
 * Where a placement rule puts a picture of `width` by `height` px, true to
 * size, in shares of the screen and cut at its edges; null where it has no
 * place. Without a known screen the picture keeps its own proportions and
 * half the screen's height at its own size, so the rules still look apart;
 * the custom rule draws its rectangle, else a picture shifted off the corner.
 */
export function pictureShare(fit: Fit, rect: Rect | null, width: number, height: number, screen: ScreenPx | null): Rect | null {
  const on = screen ?? ANY_SCREEN
  const h = screen ? height : on.height * 0.5
  const w = screen ? width : (width / height) * h
  const placed = fit === 'custom' ? (rect ?? { x: on.width * 0.18, y: on.height * 0.12, width: on.width * 0.5, height: on.height * 0.6 }) : placedRegion(fit, null, w, h, on)
  if (!placed) return null
  const share = (v: number, side: number) => Math.min(Math.max(v / side, 0), 1)
  const x = share(placed.x, on.width)
  const y = share(placed.y, on.height)
  return { x, y, width: share(placed.x + placed.width, on.width) - x, height: share(placed.y + placed.height, on.height) - y }
}
