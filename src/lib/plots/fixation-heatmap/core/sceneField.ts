/**
 * The value grid the engine colours: one Float32 per cell, interpolated
 * bilinearly between cell centres and only then turned into a colour by the
 * ramp (scene.ts, GRID_SMOOTH).
 *
 * The map is exactly 0 wherever no fixation lies within R, so it gives no
 * position for the edge of "someone looked here" between a covered cell and
 * an empty one. The map's second grid places that edge (reach: 1 - (d / R)^2
 * to the nearest fixation, signed). The engine's grid carries one value, so
 * the two are folded into one: a covered cell keeps its value, an empty
 * cell takes its reach scaled into value units by its covered neighbours'
 * value over reach. Along a line from a covered cell A to an empty cell B the
 * folded field then crosses 0 where reach does, (reach A) / (reach A - reach
 * B) of the way, and the ramp's below entry (clear heat, full mask) takes
 * everything past the edge. Inside the covered ground the field is the map.
 */
import { clamp } from '$lib/shared/math'
import { OUTSIDE_REACH } from '$lib/metrics/core/fixationDensity'
import { FIXATION_HEATMAP_LAYOUT as L } from '../const'

/** Alpha share at scale position t of a continuous ramp: a smoothstep fade-in over the bottom `fadeTop`. */
export function fadeIn(t: number): number {
  const x = clamp(t / L.fadeTop, 0, 1)
  return x * x * (3 - 2 * x)
}

/**
 * The folded field of a map into a new array (a new array per map, so a
 * backend that keys uploads by array never shows a stale frame).
 */
export function foldedField(values: Float32Array, reach: Float32Array, cols: number, rows: number): Float32Array {
  const out = new Float32Array(cols * rows)
  for (let j = 0; j < rows; j++) {
    const j0 = j > 0 ? j - 1 : 0
    const j1 = j + 1 < rows ? j + 1 : rows - 1
    for (let i = 0; i < cols; i++) {
      const c = j * cols + i
      const v = values[c]
      if (v > 0) {
        out[c] = v
        continue
      }
      const i0 = i > 0 ? i - 1 : 0
      const i1 = i + 1 < cols ? i + 1 : cols - 1
      let ratio = 0
      let n = 0
      for (let y = j0; y <= j1; y++) {
        for (let x = i0; x <= i1; x++) {
          const k = y * cols + x
          if (values[k] > 0 && reach[k] > 0) {
            ratio += values[k] / reach[k]
            n++
          }
        }
      }
      // Without a covered neighbour every square around the cell is empty: any value below 0 is clear.
      const r = reach[c] < 0 ? reach[c] : 0
      out[c] = n > 0 ? (r * ratio) / n : OUTSIDE_REACH
    }
  }
  return out
}
