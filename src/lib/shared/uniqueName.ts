/** The first `base (n)` with n >= from that `isTaken` does not claim. */
export function withFreeSuffix(base: string, isTaken: (name: string) => boolean, from = 2): string {
  let n = from
  while (isTaken(`${base} (${n})`)) n++
  return `${base} (${n})`
}
