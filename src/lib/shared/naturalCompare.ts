// String compare (no number conversion) stays exact for runs beyond 2^53.
function compareDigitRuns(a: string, b: string): number {
  const x = a.replace(/^0+/, '')
  const y = b.replace(/^0+/, '')
  if (x.length !== y.length) return x.length - y.length
  return x < y ? -1 : x > y ? 1 : 0
}

// Digit runs compare by value so P2 sorts before P10; later parts break ties.
// Text parts use the fixed 'en' locale: ingest order is stored, so it must not depend on the machine.
export function naturalCompare(a: string, b: string): number {
  const aParts = a.match(/(\d+|\D+)/g) || []
  const bParts = b.match(/(\d+|\D+)/g) || []
  for (let i = 0; i < Math.min(aParts.length, bParts.length); i++) {
    if (/^\d+$/.test(aParts[i]) && /^\d+$/.test(bParts[i])) {
      const diff = compareDigitRuns(aParts[i], bParts[i])
      if (diff !== 0) return diff
    } else {
      const cmp = aParts[i].localeCompare(bParts[i], 'en')
      if (cmp !== 0) return cmp
    }
  }
  const lengthDiff = aParts.length - bParts.length
  if (lengthDiff !== 0) return lengthDiff
  // Raw code-unit order makes the result a total order (E01 vs E1 are not equal).
  return a < b ? -1 : a > b ? 1 : 0
}
