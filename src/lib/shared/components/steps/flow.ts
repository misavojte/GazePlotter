import type { Step, StepRow } from './step'

/**
 * The step flow, pure: which step opens, which steps can be reached, when the commit
 * may run. One rule serves a Prepare task (empty steps, then Check) and an
 * export (every step a default, no Check): a step needs the person until
 * it is fine and either a good default (`skip`) or already seen.
 */

const settled = (step: Step, seen: ReadonlySet<string>) => step.missing === null && (step.skip === true || seen.has(step.id))

/** Where a flow opens: the first step that still needs the person, else Check, else none (everything folded). */
export function nextOpen(steps: readonly Step[], seen: ReadonlySet<string>): string | null {
  for (const step of steps) if (!step.check && !settled(step, seen)) return step.id
  return steps.find(step => step.check)?.id ?? null
}

export function rowOf(step: Step, open: string | null, seen: ReadonlySet<string>): StepRow {
  if (step.id === open) return 'open'
  if (step.check) return 'todo'
  if (settled(step, seen)) return 'done'
  // A problem shows only on a step the person has been in; a step still ahead stays quiet, whatever it lacks.
  return seen.has(step.id) ? 'problem' : 'todo'
}

/** A step can be gone to directly when every step before it is fine (answered, or a good default). */
export function reachable(steps: readonly Step[], id: string): boolean {
  for (const step of steps) {
    if (step.id === id) return true
    if (!step.check && step.missing !== null) return false
  }
  return false
}

/** Every step is fine, and a flow with a Check has it open. */
export function canFinish(steps: readonly Step[], open: string | null): boolean {
  if (steps.some(step => !step.check && step.missing !== null)) return false
  const check = steps.find(step => step.check)
  return check === undefined || check.id === open
}
