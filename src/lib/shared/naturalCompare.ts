// Digit runs compare by value so P2 sorts before P10; later parts break ties.
// Text parts use the fixed 'en' locale: ingest order is stored, so it must not depend on the machine.
export function naturalCompare(a: string, b: string): number {
  const aParts = a.match(/(\d+|\D+)/g) || []
  const bParts = b.match(/(\d+|\D+)/g) || []
  for (let i = 0; i < Math.min(aParts.length, bParts.length); i++) {
    if (/^\d+$/.test(aParts[i]) && /^\d+$/.test(bParts[i])) {
      const diff = parseInt(aParts[i], 10) - parseInt(bParts[i], 10)
      if (diff !== 0) return diff
    } else {
      const cmp = aParts[i].localeCompare(bParts[i], 'en')
      if (cmp !== 0) return cmp
    }
  }
  return aParts.length - bParts.length
}
