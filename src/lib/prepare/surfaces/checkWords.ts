import type { Check, CheckState } from '$lib/data/library/surfaces'
import { count } from '$lib/data/library/format'

/** Each state in words, for those who do not see the mark. */
export const CHECK_WORDS: Record<CheckState, string> = {
  known: 'known',
  needed: 'needs your answer',
  optional: 'only for degrees of visual angle',
  unknown: 'cannot be known',
}

/** What a check says under its label: its value, or what pressing it does. */
export function checkLine(check: Check): string {
  if (check.state === 'needed') {
    if (check.key === 'placement') return `Choose for ${count(check.stimuli.length)}`
    return check.key === 'coordinates' ? 'Choose' : 'Add its size'
  }
  if (check.state === 'unknown' && check.from === null && check.key !== 'placement') return 'Cannot be known'
  // Known for some: how many says more than the way in.
  if (check.state === 'optional' && check.value === 'Not known') return 'Add for degrees'
  return check.value
}
