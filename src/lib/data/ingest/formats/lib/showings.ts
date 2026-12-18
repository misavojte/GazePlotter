import { andList } from '$lib/data/library/format'
import { withFreeSuffix } from '$lib/shared/namePattern'

/**
 * A stimulus shown again to one participant, for sources that give each
 * showing its own time 0 (a trial): the second showing is a stimulus of its
 * own, `web.png (2)`, as a device recording's stimulus shown again is, never
 * laid over the first from time 0. The n-th showing has one name for every
 * participant, free of the names `isTaken` claims.
 */
export class Showings {
  /** Per participant and stimulus, its showings (trial keys) in the order met. */
  private readonly trials = new Map<string, string[]>()
  /** Per stimulus, the names of its showings after the first. */
  private readonly names = new Map<string, string[]>()
  private readonly made = new Set<string>()
  /** Per later showing's name, the participants it was shown to. */
  private readonly shownTo = new Map<string, { base: string; participants: Set<string> }>()

  constructor(private readonly isTaken: (name: string) => boolean = () => false) {}

  /** The stimulus that `trial`, a showing of `stimulus` to `participant`, counts for. */
  name(participant: string, stimulus: string, trial: string): string {
    const key = `${participant}\u0000${stimulus}`
    const met = this.trials.get(key) ?? []
    if (met.length === 0) this.trials.set(key, met)
    let n = met.indexOf(trial)
    if (n === -1) n = met.push(trial) - 1
    if (n === 0) return stimulus
    const later = this.names.get(stimulus) ?? []
    this.names.set(stimulus, later)
    while (later.length < n) {
      const name = withFreeSuffix(stimulus, s => this.made.has(s) || this.isTaken(s), later.length + 2)
      this.made.add(name)
      later.push(name)
    }
    const name = later[n - 1]
    const shown = this.shownTo.get(name) ?? { base: stimulus, participants: new Set<string>() }
    shown.participants.add(participant)
    this.shownTo.set(name, shown)
    return name
  }

  /** One line per later showing, in the form of the twin rule's report. */
  report(): string[] {
    return [...this.shownTo].map(
      ([name, { base, participants }]) => `${base} was shown again to ${andList([...participants], 3)}, kept apart as ${name}`
    )
  }
}
