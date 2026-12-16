import type { SurfaceGroup } from '$lib/data/library/surfaces'
import { plural, stimuliWord } from '$lib/data/library/format'

/** A screen's name: its size in pixels, or that it is not known. */
export const screenName = (group: Pick<SurfaceGroup, 'px' | 'unknown'>): string => (group.unknown ? 'No known screen' : group.px ? `${group.px.width} × ${group.px.height} px` : 'Size not known')

export const peopleWord = (n: number): string => plural(n, 'person', 'people')

/** Whether some stimulus was shown on more than one of these surfaces, to other people. */
export function sharesStimuli(groups: readonly SurfaceGroup[]): boolean {
  const seen = new Set<number>()
  return groups.some(g => g.stimuli.some(s => seen.has(s)) || (g.stimuli.forEach(s => seen.add(s)), false))
}

/** What is on one surface of several, by what tells them apart: its stimuli, or its people. */
export function groupTitle(group: SurfaceGroup, groups: readonly SurfaceGroup[]): string {
  const who = sharesStimuli(groups) ? peopleWord(group.participants.length) : stimuliWord(group.stimuli.length)
  if (group.kind === 'picture') return `${who} in the real world, ${group.unknown ? 'size not known' : 'gaze mapped onto the picture'}`
  if (group.unknown) return `${who} on no known screen`
  return `${who} on ${groups.find(g => g.kind === 'screen') === group ? 'one screen' : 'another screen'}`
}
