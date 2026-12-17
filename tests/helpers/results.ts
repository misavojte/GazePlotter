/** Test views of the flat result layouts, so assertions read per window and per dot. */

/** An aoi-vector timeseries' windows as rows: window w is `[w × totalSlots, (w + 1) × totalSlots)` of `vectors`. */
export function windowRows(result: { vectors: Float64Array; timeline: readonly number[]; slots: { totalSlots: number } }): number[][] {
  const stride = result.slots.totalSlots
  return result.timeline.map((_, w) => Array.from(result.vectors.subarray(w * stride, (w + 1) * stride)))
}

/** A distribution slot's dot values, plain. */
export const dotValues = (d: { individualValues: Float64Array | null }): number[] | null => (d.individualValues ? Array.from(d.individualValues) : null)

/** A distribution slot's dot owners, by name. */
export const dotNames = (d: { individualOwners: Uint32Array | null; ownerNames: readonly string[] }): string[] | null =>
  d.individualOwners ? Array.from(d.individualOwners, o => d.ownerNames[o]) : null
