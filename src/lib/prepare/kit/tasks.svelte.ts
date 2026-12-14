import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

/*
 * The kit's tasks, each holding its own answers and where its steps stand.
 * A running task lives on its library's ui, which Prepare keeps across the
 * dialog: closing Prepare and opening it again finds the task as it was
 * left. The task screens only read and write these fields.
 */

/**
 * Join, run by NamedTask. `pick` true starts at "Pick what to join"
 * (Actions); false joins `ids` (an item page's Join into another). `into`
 * set opens at Check.
 */
export class JoinTask {
  readonly kind = 'join'
  readonly place = new StepPlace()
  /** Pick by name (several) or Find (into another). */
  byName = $state('')
  /** Rows tapped while picking: a tap wins over Pick by name, so typing never undoes one. */
  tapped = $state.raw<ReadonlyMap<number, boolean>>(new Map())
  /** The one they join into, when it is one of the rows. */
  chosen = $state<number | null>(null)
  /** Keep them as items too (a library that keeps parts asks); null until chosen. */
  keep = $state<boolean | null>(null)
  /** With keep: the name of what counts them. */
  intoName = $state('')

  constructor(
    readonly ids: readonly number[],
    readonly into: number | null,
    readonly pick: boolean
  ) {
    this.chosen = into
  }
}

/** Rename several by a name pattern, run by NamedTask. */
export class RenameNamesTask {
  readonly kind = 'rename-names'
  readonly place = new StepPlace()
  pattern = $state('')
  patternTo = $state('')
}

/** New selection: a name (offered filled in) and its members. */
export class NewSelectionTask {
  readonly kind = 'new-selection'
  readonly place = new StepPlace()
  name = $state('')
  picked = $state.raw<readonly number[]>([])

  constructor(readonly offered: string) {
    this.name = offered
  }
}

/**
 * Change members of one saved selection; `before` is what it held when the
 * task started, and `absent` the names it keeps that are not in the study.
 * `kept` are those still ticked.
 */
export class MembersTask {
  readonly kind = 'members'
  readonly place = new StepPlace()
  picked = $state.raw<readonly number[]>([])
  kept = $state.raw<readonly string[]>([])

  constructor(
    readonly id: number,
    readonly before: readonly number[],
    readonly absent: readonly string[]
  ) {
    this.picked = before
    this.kept = absent
  }
}
