import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
import { answeredTargets, type ScreenFilePlan } from '$lib/session/screenFileCheck'
import type { ScreenTarget } from '$lib/data/ingest/screenFiles'
import type { IngestService } from '$lib/session/ingestService.svelte'
import type { StimulusLibraryUi } from './colouredLibraryUi'

/**
 * Attach several pictures, videos and AOI files, the Stimuli library's own
 * task: the one way several files reach the screens of a loaded study,
 * dropped on the Stimuli overview or the workspace, picked with Add
 * files…, or come with a data load and in need of a look. Each file goes
 * where its name says (`plan`); one that needs a look goes nowhere unless
 * a screen is picked for it, a close name only when `near` is ticked.
 * Nothing is attached before the commit.
 */
export class AttachTask {
  readonly kind = 'attach'
  readonly place = new StepPlace()
  /** By file that needs a look, the screen picked for it: an index into its match's options. */
  picks = $state.raw<ReadonlyMap<number, number>>(new Map())
  /** Read the files whose names are close to a participant's as that participant. */
  near = $state(false)
  /** Outlines already on a screen stay beside those an AOI file brings (false: the file's replace them). */
  keep = $state(true)
  /** The commit is reading the files. */
  reading = $state(false)
  /** Where each file read goes as the answers stand; null: left out. */
  readonly targets = $derived.by((): (ScreenTarget | null)[] => answeredTargets(this.plan, this.picks, this.near))

  constructor(
    readonly plan: ScreenFilePlan,
    /** How the files came: "8 files dropped.", "picked", or "added" with a load or from the workspace. */
    readonly came: 'dropped' | 'picked' | 'added'
  ) {}
}

/**
 * The task's commit: reads the files at their screens and attaches them as
 * one step, then the task ends. Nothing is attached when the task was
 * cancelled while the files were read, or none could be.
 */
export async function attachFiles(ui: StimulusLibraryUi, task: AttachTask, ingest: Pick<IngestService, 'screenChanges'>): Promise<void> {
  if (task.reading) return
  task.reading = true
  let changes: Awaited<ReturnType<IngestService['screenChanges']>> = []
  try {
    changes = await ingest.screenChanges(task.plan, task.targets, task.keep)
  } finally {
    task.reading = false
  }
  if (ui.task !== task) return
  if (changes.length === 0 || ui.run({ kind: 'media', changes }).ok) ui.leaveTask()
}
