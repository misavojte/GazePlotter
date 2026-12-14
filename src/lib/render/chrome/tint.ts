// Tints: what a kit's tint does to the palette when the driver's state changes. A highlight dims
// every entry whose item is not highlighted toward white, the one off-highlight fade of the app
// (dimmedColor, color/interpolation.ts), so nothing is rebuilt and no geometry moves. The warning
// tint of the whole sheet is the placeholder's (placeholder.ts, emitSheetTint): it follows the
// decision, so it is a fade and not a palette change.
import { PALETTE_STRIDE } from '../scene'
import type { LegendSpec } from './legend'

/** How far toward white a dimmed colour goes (dimmedColor: desaturateToWhite(color, 0.85)). */
export const DIM = 0.85

/** Mixes palette entry `index` toward white by `amount`, alpha kept. */
export function dimEntry(palette: Float32Array, index: number, amount: number = DIM): void {
  const o = index * PALETTE_STRIDE
  for (let k = 0; k < 3; k++) palette[o + k] += (1 - palette[o + k]) * amount
}

export function contains(set: ArrayLike<number>, value: number): boolean {
  for (let i = 0; i < set.length; i++) if (set[i] === value) return true
  return false
}

/**
 * Dims entries first .. first + refs.length - 1 whose ref is not in `highlighted`. Nothing changes
 * while nothing is highlighted.
 */
export function dimExcept(palette: Float32Array, first: number, refs: ArrayLike<number>, highlighted: ArrayLike<number>): void {
  if (highlighted.length === 0) return
  for (let i = 0; i < refs.length; i++) if (!contains(highlighted, refs[i])) dimEntry(palette, first + i)
}

/**
 * The highlights this plot draws: those `drawn` accepts. A highlight of something the plot does not
 * draw dims nothing, so a kit dims only while this is not empty (dimExcept, dimLegend).
 */
export function drawnHighlights(highlighted: readonly number[], drawn: (ref: number) => boolean): number[] {
  return highlighted.filter(drawn)
}

/**
 * Dims the swatches, labels and outlines of the legend items not highlighted. `base` is
 * emitChromeColors' (or chromeInks') `legend`. Names dim the same way: dimExcept(palette,
 * inks.names[k], refs, highlighted).
 */
export function dimLegend(palette: Float32Array, spec: LegendSpec, base: number, highlighted: ArrayLike<number>): void {
  for (let k = 0; k < 3; k++) dimExcept(palette, base + k * spec.refs.length, spec.refs, highlighted)
}
