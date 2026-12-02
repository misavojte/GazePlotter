/**
 * Axis ticks by the Extended Wilkinson algorithm (Talbot, Lin & Hanrahan,
 * "An Extension of Wilkinson's Algorithm for Positioning Tick Labels on Axes",
 * InfoVis 2010).
 *
 * A fixed rule ("a 1, 2, 2.5 or 5 step for about six ticks") cannot know how
 * long the axis is or how wide its labels are, so it crowds a narrow plot and
 * leaves a wide one sparse. This one SEARCHES the candidate labelings (a nice
 * step q x 10^z, a skip j, a count k, a start) and keeps the one with the best
 * weighted score of four things a designer weighs by eye:
 *   - simplicity: rounder steps (1 and 5 before 2.5 and 3), zero included;
 *   - coverage:   the labels span the data, neither short nor far past it;
 *   - density:    about as many labels as the axis length asks for;
 *   - legibility: here a hard rule, measured in pixels: no two labels may
 *                 come closer than a minimum gap.
 * Upper bounds on each part prune the search, so it stays cheap.
 */

/**
 * Nice step mantissas, most preferred first. Talbot et al. also allow 4 and 3;
 * they are left out here, because steps of 3000 ms or 300 px read as odd next
 * to the 1-2-2.5-5 steps every other axis of the app uses, and two plots of
 * one stimulus must not count their shared time axis differently.
 */
const Q = [1, 5, 2, 2.5]

/** Weights of simplicity, coverage, density, legibility (Talbot et al.). */
const W = [0.25, 0.2, 0.5, 0.05]

const EPS = 1e-10

export interface ExtendedTicksOptions {
  /** Length of the axis in px. */
  lengthPx: number
  /** Label extent ALONG the axis, in px: its width on a horizontal axis, its height on a vertical one. */
  labelExtent: (text: string) => number
  /** Formats a tick value as its label, given the step between ticks (so all share one precision). */
  format: (value: number, step: number) => string
  /** Px of air the axis wants per label, the density target (default 80). */
  pxPerLabel?: number
  /** Min px between two neighbouring labels (default 12). */
  minGap?: number
  /** Floor on the target label count, however short the axis (default 3): a
   *  value axis needs a few reference values, never just its two ends. There is
   *  no ceiling: a wider axis gets more labels, at the same density. */
  minLabels?: number
  /** Keep every label inside [dmin, dmax] (the axis does not extend past the data). Default true. */
  onlyInside?: boolean
  /** Whole-number steps only (an index axis: fixation 1, 2, 3). Default false. */
  integer?: boolean
}

export interface ExtendedTicks {
  values: number[]
  labels: string[]
}

function simplicity(qi: number, j: number, lmin: number, lmax: number, lstep: number): number {
  const n = Q.length
  const rem = ((lmin % lstep) + lstep) % lstep
  const hasZero = (rem < EPS || lstep - rem < EPS) && lmin <= 0 && lmax >= 0 ? 1 : 0
  return 1 - qi / (n - 1) - j + hasZero
}

function simplicityMax(qi: number, j: number): number {
  return 1 - qi / (Q.length - 1) - j + 1
}

function coverage(dmin: number, dmax: number, lmin: number, lmax: number): number {
  const range = dmax - dmin
  return 1 - (0.5 * ((dmax - lmax) ** 2 + (dmin - lmin) ** 2)) / (0.1 * range) ** 2
}

/**
 * Coverage for an axis that ends at the data (labels only inside it): the
 * labels can never reach past the data, so a gap of up to one step at an end
 * is how such an axis always looks. Measured against the step, not the range,
 * so it does not push the search toward finer steps just to close that gap.
 */
function insideCoverage(dmin: number, dmax: number, lmin: number, lmax: number, step: number): number {
  return 1 - (0.5 * ((dmax - lmax) ** 2 + (dmin - lmin) ** 2)) / step ** 2
}

function coverageMax(dmin: number, dmax: number, span: number): number {
  const range = dmax - dmin
  if (span <= range) return 1
  const half = (span - range) / 2
  return 1 - (0.5 * 2 * half ** 2) / (0.1 * range) ** 2
}

function density(k: number, m: number, dmin: number, dmax: number, lmin: number, lmax: number): number {
  const r = (k - 1) / (lmax - lmin)
  const rt = (m - 1) / (Math.max(lmax, dmax) - Math.min(dmin, lmin))
  return 2 - Math.max(r / rt, rt / r)
}

function densityMax(k: number, m: number): number {
  return k >= m ? 2 - (k - 1) / (m - 1) : 1
}

/**
 * Snaps floating-point drift (0.30000000000000004) back to `grid`. The grid is
 * the step over the skip (step / j), NOT the step: a skipped labeling starts
 * off the step's multiples (5, 15, 25 for step 10, j 2), and snapping to the
 * step would shift every label by half a step.
 */
function clean(v: number, grid: number): number {
  const snapped = Math.round(v / grid) * grid
  const digits = Math.max(0, -Math.floor(Math.log10(grid)) + 2)
  return Math.abs(snapped) < grid * 1e-9 ? 0 : Number(snapped.toFixed(Math.min(digits, 12)))
}

/** Whether neighbouring labels keep `minGap` px apart (positions in px along the axis). */
function legible(values: number[], labels: string[], opts: Required<ExtendedTicksOptions>, dmin: number, dmax: number): boolean {
  const scale = opts.lengthPx / (dmax - dmin)
  let prevEnd = -Infinity
  for (let i = 0; i < values.length; i++) {
    const center = (values[i] - dmin) * scale
    const half = opts.labelExtent(labels[i]) / 2
    if (center - half < prevEnd + opts.minGap) return false
    prevEnd = center + half
  }
  return true
}

/**
 * The best labeling of [dmin, dmax] for an axis `lengthPx` long. Falls back
 * to the two ends when the range is empty or nothing legible fits.
 */
export function extendedTicks(dmin: number, dmax: number, options: ExtendedTicksOptions): ExtendedTicks {
  const opts: Required<ExtendedTicksOptions> = {
    pxPerLabel: 80,
    minGap: 12,
    onlyInside: true,
    integer: false,
    minLabels: 3,
    ...options,
  }
  const ends = (): ExtendedTicks => {
    const values = dmax > dmin ? [dmin, dmax] : [dmin]
    const step = dmax - dmin
    return { values, labels: values.map(v => opts.format(v, step)) }
  }
  if (!Number.isFinite(dmin) || !Number.isFinite(dmax) || !(dmax - dmin > EPS) || !(opts.lengthPx > 0)) {
    return ends()
  }

  // Target label count from the axis length, at least the floor (and 2, so
  // density is defined).
  const m = Math.max(2, opts.minLabels, Math.round(opts.lengthPx / opts.pxPerLabel) + 1)

  // The floor is a rule, not a preference: fewer labels only when no labeling
  // with at least the floor fits legibly (a very short axis).
  return (
    searchLabelings(dmin, dmax, m, Math.max(2, opts.minLabels), opts) ??
    searchLabelings(dmin, dmax, m, 2, opts) ??
    ends()
  )
}

/** The best-scoring legible labeling with at least `kMin` labels, or null. */
function searchLabelings(
  dmin: number,
  dmax: number,
  m: number,
  kMin: number,
  opts: Required<ExtendedTicksOptions>
): ExtendedTicks | null {
  let best: ExtendedTicks | null = null
  let bestScore = -2

  for (let j = 1; j < 50; j++) {
    let anyQ = false
    for (let qi = 0; qi < Q.length; qi++) {
      const q = Q[qi]
      const sm = simplicityMax(qi, j)
      if (W[0] * sm + W[1] + W[2] + W[3] < bestScore) continue
      anyQ = true

      for (let k = kMin; k < 50; k++) {
        const dm = densityMax(k, m)
        if (W[0] * sm + W[1] + W[2] * dm + W[3] < bestScore) break
        // k inside labels sit at least minGap apart, so they need (k - 1) gaps
        // of the axis: no more fit. Without this, an axis nothing fits on
        // (bestScore never rises, so nothing above prunes) walks every
        // candidate: 45 ms for one axis a frame pass starts at 1 px.
        if (opts.onlyInside && (k - 1) * opts.minGap > opts.lengthPx + 1) break

        const delta = (dmax - dmin) / (k + 1) / j / q
        for (let z = Math.ceil(Math.log10(delta)); z < 300; z++) {
          const step = j * q * 10 ** z
          // Inside labels span step * (k - 1) of the range; a larger z only widens it.
          if (opts.onlyInside && step * (k - 1) > dmax - dmin + 2 * EPS * step) break
          const cm = opts.onlyInside ? 1 : coverageMax(dmin, dmax, step * (k - 1))
          if (W[0] * sm + W[1] * cm + W[2] * dm + W[3] < bestScore) break
          // Whole labels need a whole grid: the skipped labeling starts on
          // multiples of step / j, not of the step.
          const grid = step / j
          if (opts.integer && (grid < 1 - EPS || Math.abs(grid - Math.round(grid)) > EPS)) continue

          const minStart = Math.floor(dmax / step) * j - (k - 1) * j
          const maxStart = Math.ceil(dmin / step) * j
          if (minStart > maxStart) continue

          for (let start = minStart; start <= maxStart; start++) {
            const lmin = start * (step / j)
            const lmax = lmin + step * (k - 1)
            if (opts.onlyInside && (lmin < dmin - EPS * step || lmax > dmax + EPS * step)) continue

            const s = simplicity(qi, j, lmin, lmax, step)
            const c = opts.onlyInside ? insideCoverage(dmin, dmax, lmin, lmax, step) : coverage(dmin, dmax, lmin, lmax)
            const g = density(k, m, dmin, dmax, lmin, lmax)
            const partial = W[0] * s + W[1] * c + W[2] * g + W[3]
            if (partial <= bestScore) continue

            const values: number[] = []
            for (let i = 0; i < k; i++) values.push(clean(lmin + i * step, step / j))
            const labels = values.map(v => opts.format(v, step))
            if (!legible(values, labels, opts, dmin, dmax)) continue

            bestScore = partial
            best = { values, labels }
          }
        }
      }
    }
    if (!anyQ) break
  }

  return best
}
