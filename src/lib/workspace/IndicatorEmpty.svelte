<script lang="ts">
  import { responsive } from './responsive.svelte'
  import Button from '$lib/shared/components/Button.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { importModal } from '$lib/modals/import/import/definition'
  import SupportedInputs from '$lib/shared/SupportedInputs.svelte'
  import IndicatorCard from './IndicatorCard.svelte'

  const { engine, errorService, ingest, modalState, workspace } =
    getGazePlotterSession()

  const canResetLayout = $derived(engine.hasValidData)
  // A layout saved with no plots has nothing to return to.
  const hasLayoutToRestore = $derived((ingest.loadedLayout?.length ?? 0) > 0)
  // Emptied by removing the last plots: the likely wish is to have them back.
  const undoRemoval = $derived(
    workspace.history.lastUndoCommand?.type === 'removeGridItems' ? workspace.router.undoLabel : null
  )
  const fatalLoadError = $derived(errorService.fatalLoad)
  // A loader failed (a dropped download): running it again may work.
  const canRetry = $derived(ingest.canRetry)
  // Parser messages often lack a final period; the next sentence follows it.
  const fatalSentence = $derived.by(() => {
    const text = fatalLoadError?.userMessage.trim() ?? ''
    return /[.!?]$/.test(text) ? text : `${text}.`
  })

  const cardTitle = $derived(
    fatalLoadError
      ? 'Data load failed'
      : canResetLayout
        ? 'Workspace empty'
        : 'No data loaded'
  )

  const openImport = () => void modalState.open(importModal, {})

  const handleResetLayout = () => {
    workspace.resetLayoutGuarded(ingest.loadedLayout, 'IndicatorEmpty')
  }
</script>

<IndicatorCard title={cardTitle}>
  <div class="content-inner">
    <p>
      {#if fatalLoadError}
        {fatalSentence} Copy the details for a problem report, or import different data.
      {:else if canResetLayout}
        Data is loaded, but no plots are shown. Add one with Add
        Visualization{responsive.isMobile ? '' : ' or by right-clicking here'}{hasLayoutToRestore ? ', reset the layout,' : ''} or import
        new data.
      {:else}
        Drop eye-tracking files anywhere here, or import them to start.
      {/if}
    </p>
    {#if !fatalLoadError && !canResetLayout}
      <!-- Answers "will my export work?" before the first try. -->
      <div class="formats"><SupportedInputs /></div>
    {/if}
    <div class="actions">
      {#if canRetry}
        <Button variant="primary" onclick={() => ingest.retryLoad()}>
          Try again
        </Button>
      {/if}
      {#if fatalLoadError}
        <Button onclick={() => errorService.copyDetails(fatalLoadError)}>Copy details</Button>
      {:else if canResetLayout}
        {#if undoRemoval}
          <Button variant="primary" onclick={() => workspace.router.undo()}>
            {undoRemoval}
          </Button>
        {/if}
        {#if hasLayoutToRestore}
          <Button onclick={handleResetLayout}>Reset layout</Button>
        {/if}
      {/if}
      <!-- The lone first step is the primary one. -->
      <Button
        variant={!fatalLoadError && !canResetLayout ? 'primary' : 'secondary'}
        onclick={openImport}
      >
        Import workspace or data
      </Button>
    </div>
  </div>
</IndicatorCard>

<style>
  .content-inner {
    text-align: left;
  }

  p {
    margin: 0 0 24px 0;
    color: var(--c-black);
    line-height: var(--leading-relaxed);
    font-size: var(--text-lg);
  }

  /* Pulls up under the message: a footnote to it, not a paragraph of its own. */
  .formats {
    margin: -8px 0 24px;
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: flex-start;
  }
</style>
