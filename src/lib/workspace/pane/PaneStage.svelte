<script lang="ts">
  import type { Snippet } from 'svelte'
  import RotateCcw from 'lucide-svelte/icons/rotate-ccw'
  import { useTooltipAction } from '$lib/tooltip'
  import { createStageResets } from './paneStage'

  /**
   * One stage of a plot's settings: a heading (Data, Method, Visualization)
   * over its sections, the only grouping the pane draws. The heading offers
   * ↺ while any section under it differs from the plot's default.
   */
  interface Props {
    label: string
    first?: boolean
    children: Snippet
  }

  let { label, first = false, children }: Props = $props()

  const tooltipAction = useTooltipAction()
  const resets = createStageResets()

  function resetAll() {
    for (const reset of resets.current) reset()
  }
</script>

<section class="stage" class:first aria-label={label}>
  <h2 class="heading">
    <span class="label">{label}</span>
    {#if resets.current.length}
      <button
        type="button"
        class="reset"
        aria-label="Reset {label} to defaults"
        use:tooltipAction={{ content: 'Reset to defaults', position: 'bottom' }}
        onclick={resetAll}
      >
        <RotateCcw size={14} />
      </button>
    {/if}
  </h2>
  {@render children()}
</section>

<style>
  .stage {
    padding-bottom: 16px;
    border-top: 1px solid var(--c-border);
  }

  .stage.first {
    border-top: 0;
  }

  .heading {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 44px;
    margin: 0;
    padding: 4px var(--edge, 16px) 0;
    box-sizing: border-box;
  }

  .label {
    flex: 1;
    min-width: 0;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 20px;
    color: var(--c-black);
  }

  .reset {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-right: -6px;
    padding: 0;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    color: var(--c-darkgrey);
    cursor: pointer;
  }

  .reset:hover {
    background: var(--c-lightgrey);
    color: var(--c-black);
  }

  .reset:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
</style>
