// hi wins when lo > hi; callers with crossable bounds make the bound explicit or use clampOrCentre.
export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value))
}
