import type { ScreenValues } from '$lib/data/media/screenChange'
import { cm } from './format'

/** Typed values that look wrong, by where they are typed: said beside them, never refused. */
export function implausible({ widthPx, heightPx, widthMm, heightMm, distanceMm }: ScreenValues): { size: string[]; distance: string[] } {
  const size: string[] = []
  const distance: string[] = []
  if (widthPx > 0 && widthMm > 0) {
    const perCm = (widthPx / widthMm) * 10
    if (perCm < 4 || perCm > 200) size.push(`${Math.round(perCm)} px per cm is unusual for a screen.`)
    if (heightPx > 0 && heightMm > 0 && Math.abs(heightPx / heightMm / (widthPx / widthMm) - 1) > 0.1) size.push('The size in cm has other proportions than the one in px.')
  }
  if (distanceMm > 0 && (distanceMm < 200 || distanceMm > 5000)) distance.push(`${cm(distanceMm)} cm is an unusual distance.`)
  return { size, distance }
}
