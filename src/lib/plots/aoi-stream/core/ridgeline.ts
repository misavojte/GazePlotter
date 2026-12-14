import { RIDGELINE_CONTENT_FILL, RIDGELINE_MIN_M_TOP } from '../const'

/**
 * The top strip's data fraction (`mTop`): the top ridge's peak as a share of
 * the scale max, times the content fill. Floored at {@link RIDGELINE_MIN_M_TOP}
 * so an empty or sparse plot keeps a visible strip. Plain numbers, so a synced
 * group, which shares both, gets the same `mTop` in every plot.
 */
export function computeMTop(topPeak: number, scaleMax: number): number {
  if (!Number.isFinite(scaleMax) || scaleMax <= 0) return RIDGELINE_MIN_M_TOP
  return Math.max((topPeak / scaleMax) * RIDGELINE_CONTENT_FILL, RIDGELINE_MIN_M_TOP)
}

/**
 * The strip height that fits `rows` ridges into `plotAreaHeight` with no
 * spare room: the rows below the top one advance by `h / scale` each, and the
 * top ridge reaches `mTop × h` above its baseline.
 *
 *   H = (rows - 1) × h / scale + mTop × h  =>  h = H × scale / (rows - 1 + mTop × scale)
 */
export function calculateIdealStripHeight(
  rows: number,
  plotAreaHeight: number,
  scale: number,
  mTop: number
): number {
  if (rows <= 0) return plotAreaHeight
  return (plotAreaHeight * scale) / (rows - 1 + mTop * scale)
}
