// hi wins when lo > hi; callers with crossable bounds make the bound explicit or use clampOrCentre.
export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value))
}

/** Display rounding, symmetric about zero: ties go away from it (Math.round sends -10.5 to -10). */
export const roundHalfAway = (v: number): number => (v < 0 ? -Math.round(-v) : Math.round(v))
