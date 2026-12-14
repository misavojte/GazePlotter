/**
 * One step of a guided flow: a Prepare task or an export. A step says what
 * it holds and, when it is not fine yet, why; the flow (flow.ts) decides
 * from that alone which step is open, where Next goes and when the commit
 * may run.
 */
export interface Step {
  /** Stable within its flow ("pairs", "file"). */
  id: string
  title: string
  /** What the step holds, on its row once done; null while it holds nothing. */
  answer: string | null
  /** Why the step is not fine yet ("Tick at least one pair."); null when it is. */
  missing: string | null
  /** The Check step: the last, never done, and the commit waits for it to be open. */
  check?: boolean
  /** One pick answers it: it moves on by itself when its answer changes. */
  auto?: boolean
  /** Its answer is a good default (a filled-in name, an export's file options): the flow does not open on it, and it shows as done. */
  skip?: boolean
}

/** How a step's row shows: open (the card), done (answer and Change), a problem (its reason and Change), or still to come. */
export type StepRow = 'open' | 'done' | 'problem' | 'todo'
