import { untrack } from 'svelte'
import { nextOpen, rowOf, canFinish, reachable } from './flow'
import type { Step, StepRow } from './step'

/**
 * Where a flow stands: the open step (by id, so steps that come and go
 * never shift it; null until the flow first opens) and the steps already
 * seen. Whoever owns the work keeps it, so a flow shown again (a Prepare
 * task after the dialog was closed) stands where it was left.
 */
export class StepPlace {
  open = $state<string | null>(null)
  seen = $state<ReadonlySet<string>>(new Set())
}

/**
 * A flow over its place: the host makes one and gives it to the Stepper;
 * the rules are flow.ts.
 */
export class StepFlow {
  readonly #steps: () => readonly Step[]
  readonly #onopen: ((step: Step | null) => void) | undefined
  readonly #place: StepPlace

  constructor(steps: () => readonly Step[], onopen?: (step: Step | null) => void, place: StepPlace = new StepPlace()) {
    this.#steps = steps
    this.#onopen = onopen
    this.#place = place
    if (place.open === null) place.open = untrack(() => nextOpen(steps(), place.seen))
  }

  get open(): string | null {
    return this.#place.open
  }

  get steps(): readonly Step[] {
    return this.#steps()
  }
  /** The open step; when it has left the flow (its condition went away), the step the flow would open now. */
  get current(): Step | null {
    const steps = this.steps
    const id = steps.some(step => step.id === this.open) ? this.open : nextOpen(steps, this.#place.seen)
    return steps.find(step => step.id === id) ?? null
  }
  row(step: Step): StepRow {
    return rowOf(step, this.current?.id ?? null, this.#place.seen)
  }
  /** Whether a step still ahead can be opened directly (everything before it is fine). */
  reachable(step: Step): boolean {
    return reachable(this.steps, step.id)
  }
  get canFinish(): boolean {
    return canFinish(this.steps, this.current?.id ?? null)
  }
  /**
   * Where Next leads: always the following step, in order. Good defaults
   * only decide where the flow opens; Next never jumps over them, so the
   * person walks the steps they asked to walk. To go further at once, a
   * step ahead is opened directly (`reachable`).
   */
  get target(): string | null {
    const steps = this.steps
    const at = steps.findIndex(step => step.id === this.current?.id)
    if (at === -1 || steps[at].check) return null
    return steps[at + 1]?.id ?? null
  }

  /** Next: the open step is fine; go where it leads. */
  next(): void {
    const open = this.current
    if (!open || open.check || open.missing !== null) return
    this.#place.seen = new Set([...this.#place.seen, open.id])
    this.#go(this.target)
  }
  /** Change: open a step. Going ahead directly accepts the fine steps passed over, so Next never walks back to them. */
  change(id: string): void {
    if (id === this.open) return
    const steps = this.steps
    const to = steps.findIndex(step => step.id === id)
    const from = steps.findIndex(step => step.id === this.current?.id)
    if (to > from) this.#place.seen = new Set([...this.#place.seen, ...steps.slice(0, to).filter(step => step.missing === null).map(step => step.id)])
    this.#go(id)
  }

  /** A step left is seen: if it still lacks something, its row says what (only reachable steps can be left: the open one, or a done one reopened). */
  #go(id: string | null): void {
    const left = this.current
    if (left) this.#place.seen = new Set([...this.#place.seen, left.id])
    this.#place.open = id
    this.#onopen?.(this.current)
  }
}
