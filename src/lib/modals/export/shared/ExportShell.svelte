<script lang="ts">
  import type { Snippet } from 'svelte'
  import Stepper from '$lib/shared/components/steps/Stepper.svelte'
  import { StepFlow } from '$lib/shared/components/steps/StepFlow.svelte'
  import type { Step } from '$lib/shared/components/steps/step'
  import { getGazePlotterSession } from '$lib/session'
  import { yieldToPaint } from '$lib/data/export/progress'
  import ExportProgressBar from './ExportProgressBar.svelte'

  /**
   * Common frame of every export modal: the stable design width (the modal
   * shell clamps it on smaller viewports, so the dialog never resizes as
   * steps open and close), the steps (the app's one Stepper: every step
   * starts as a good default, so the flow opens at the last step, Check,
   * which says what will be written and ends with Cancel beside Export), and
   * the busy-guarded export run with its progress bar.
   */
  interface Props {
    canExport?: boolean
    exportLabel?: string
    onExport: () => Promise<unknown>
    /** Replaces the export service's progress (figures report their own). */
    progress?: { position: number; total: number; name: string } | null
    steps: readonly Step[]
    /** A step's work, by the step's id. */
    body: Snippet<[string]>
  }

  let {
    canExport = true,
    exportLabel = 'Export Data',
    onExport,
    progress,
    steps,
    body,
  }: Props = $props()
  const flow = new StepFlow(() => steps)
  const { exportService, modalState } = getGazePlotterSession()
  let isExporting = $state(false)

  // One UI tick first, so the "Exporting..." state paints before the work.
  const handleExport = async () => {
    if (!canExport || !flow.canFinish || isExporting) return
    isExporting = true
    try {
      await yieldToPaint()
      await onExport()
    } finally {
      isExporting = false
    }
  }
</script>

<div class="container">
  {#snippet stepBody(step: Step)}
    {@render body(step.id)}
  {/snippet}
  <Stepper
    {flow}
    body={stepBody}
    oncancel={() => modalState.close()}
    commit={{ label: isExporting ? 'Exporting…' : exportLabel, disabled: !canExport || !flow.canFinish || isExporting, note: null, run: handleExport }}
  />
  <ExportProgressBar
    progress={progress === undefined ? exportService.progress : progress}
  />
</div>

<style>
  .container {
    display: flex;
    flex-direction: column;
    width: 840px;
    max-width: 100%;
  }
</style>
