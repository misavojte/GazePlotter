import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

/**
 * What Delete holds while it runs on an imported channel: the recordings
 * picked, as `"stimulus participant"` item keys. Every recording the
 * channel is on starts picked: Delete deletes it everywhere unless some
 * are unticked.
 */
export class EventDeleteTask {
  readonly kind = 'delete'
  readonly place = new StepPlace()
  picked = $state.raw<readonly string[]>([])

  constructor(
    readonly id: number,
    readonly name: string,
    all: readonly string[]
  ) {
    this.picked = all
  }
}

/** The key a recording is picked by. */
export const recordingKey = (r: { stimulus: number; participant: number }): string => `${r.stimulus} ${r.participant}`
