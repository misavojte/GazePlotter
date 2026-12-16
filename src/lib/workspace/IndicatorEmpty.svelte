<script lang="ts">
  import { responsive } from './responsive.svelte'
  import Button from '$lib/shared/components/Button.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import SupportedInputs from '$lib/shared/SupportedInputs.svelte'
  import IndicatorCard from './IndicatorCard.svelte'

  const { engine, errorService, ingest, workspace, examples } = getGazePlotterSession()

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
    fatalLoadError ? 'The data could not be loaded' : canResetLayout ? 'No plots' : 'Open eye-tracking data'
  )

  // The first step is the system file picker itself: Import's dialog adds
  // links and folders, which the header's Import and a drop already reach.
  const chooseFiles = () => void ingest.openAndLoadFiles('files')

  const handleResetLayout = () => {
    if (ingest.loadedLayout) workspace.apply({ type: 'setLayoutState', layoutState: ingest.loadedLayout, source: 'workspace' })
  }
</script>

<IndicatorCard title={cardTitle}>
  <p>
    {#if fatalLoadError}
      {fatalSentence}
    {:else if canResetLayout}
      Add a plot with Add plot{responsive.isMobile ? '' : ', or right-click here'}.
    {:else if responsive.isMobile}
      Choose files from an eye tracker or a saved workspace.
    {:else}
      Drop files or a folder from an eye tracker anywhere here, or choose them.
    {/if}
  </p>
  {#if !fatalLoadError && !canResetLayout}
    <!-- Answers "will my export work?" before the first try. -->
    <div class="formats"><SupportedInputs /></div>
  {/if}
  {#if !canResetLayout || fatalLoadError || undoRemoval || hasLayoutToRestore}
    <div class="actions">
      {#if fatalLoadError}
        {#if canRetry}
          <Button variant="primary" onclick={() => ingest.retryLoad()}>Try again</Button>
        {/if}
        <Button variant={canRetry ? 'secondary' : 'primary'} onclick={chooseFiles}>Choose other files</Button>
        <Button onclick={() => errorService.copyDetails(fatalLoadError)}>Copy details</Button>
      {:else if canResetLayout}
        {#if undoRemoval}
          <Button variant="primary" onclick={() => workspace.router.undo()}>{undoRemoval}</Button>
        {/if}
        {#if hasLayoutToRestore}
          <Button onclick={handleResetLayout}>Reset layout</Button>
        {/if}
      {:else}
        <Button variant="primary" onclick={chooseFiles}>Choose files</Button>
        <!-- Someone without data at hand can still see what GazePlotter does. -->
        {#each examples as example (example.name)}
          <Button onclick={() => void ingest.loadFrom(example.load, 'example')}>Open {example.name}</Button>
        {/each}
      {/if}
    </div>
  {/if}
</IndicatorCard>

<style>
  p {
    margin: 0;
    color: var(--c-black);
    line-height: var(--leading-relaxed);
    font-size: var(--text-lg);
  }

  .formats {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--c-border);
  }

  /* Side by side, the first step first: one row reads as one choice. */
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 24px;
  }
</style>
