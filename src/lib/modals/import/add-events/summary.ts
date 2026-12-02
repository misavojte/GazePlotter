import { countText } from '$lib/shared/format'

/** Up to three names, then how many more. */
export function listNames(names: string[], shown = 3): string {
  if (names.length <= shown) return names.join(', ')
  return `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`
}

/**
 * The line the Add events dialog opens with: how many files, how many match
 * the loaded stimuli, which do not, and which are assigned in the next step
 * (XML/JSON files name no stimulus, so they cannot match on their own).
 * "3 event files: 2 match loaded stimuli, 1 does not (extra.csv)."
 */
export function describeEventFiles({
  matched,
  unmatched,
  toMap,
}: {
  matched: string[]
  unmatched: string[]
  toMap: string[]
}): string {
  const total = matched.length + unmatched.length + toMap.length
  // One file is "the event file", not "1 event file: 1 matches".
  if (total === 1) {
    if (matched.length) return 'The event file matches loaded stimuli.'
    if (unmatched.length) return `The event file (${unmatched[0]}) matches no loaded stimulus.`
    return 'The event file is assigned to a stimulus in the next step.'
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
  if (toMap.length > 0)
    parts.push(
      `${toMap.length} ${toMap.length === 1 ? 'is' : 'are'} assigned to a stimulus in the next step`
    )
  return `${countText(total, 'event file')}: ${parts.join(', ')}.`
}
