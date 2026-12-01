// Outer min means lo > hi yields hi, matching every migrated call site.
export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value))
}
