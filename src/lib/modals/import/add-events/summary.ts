import { countText, listNames } from '$lib/shared/format'

/**
 * The line the Add events dialog opens with: how many files, how many match
 * the loaded stimuli, and which do not.
 * "3 event files: 2 match loaded stimuli, 1 does not (extra.csv)."
 */
export function describeEventFiles({ matched, unmatched }: { matched: string[]; unmatched: string[] }): string {
  const total = matched.length + unmatched.length
  // One file is "the event file", not "1 event file: 1 matches".
  if (total === 1) {
    return matched.length ? 'The event file matches loaded stimuli.' : `The event file (${unmatched[0]}) matches no loaded stimulus.`
  }
  const parts: string[] = []
  if (matched.length > 0)
    parts.push(`${matched.length} ${matched.length === 1 ? 'matches' : 'match'} loaded stimuli`)
  if (unmatched.length > 0) {
    const one = unmatched.length === 1
    // After "k match loaded stimuli", "do not" reads on; alone it would not.
    const verb =
      matched.length > 0
        ? one ? 'does not' : 'do not'
        : one ? 'matches no loaded stimulus' : 'match no loaded stimulus'
    parts.push(`${unmatched.length} ${verb} (${listNames(unmatched)})`)
  }
  return `${countText(total, 'event file')}: ${parts.join(', ')}.`
}
