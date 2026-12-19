<script lang="ts">
  import type { Snippet } from 'svelte'
  import RotateCcw from 'lucide-svelte/icons/rotate-ccw'
  import { useTooltipAttachment } from '$lib/tooltip'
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

  const tooltip = useTooltipAttachment()
  const resets = createStageResets()

  function resetAll() {
    for (const reset of resets.current) reset()
  }
</script>

<section class={['stage', first && 'first']} aria-label={label}>
  <h2 class="heading">
    <span class="label">{label}</span>
    {#if resets.current.length}
      <button
        type="button"
        class="reset"
        aria-label="Reset {label} to defaults"
        {@attach tooltip({ content: 'Reset to defaults', position: 'right', beside: '[data-pane]' })}
        onclick={resetAll}
      >
        <RotateCcw size={16} strokeWidth={1.75} />
      </button>
    {/if}
  </h2>
  {@render children()}
</section>

<style>
  /* No rules between stages: the heading and 8 px above it part them, as
     the study's groups, and the panel stays one quiet column. The heading
     is the study's group band: 32 px, its label on the icon column's left
     edge. */
  .heading {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 40px;
    margin: 0;
    padding: 8px var(--edge, 16px) 0;
    box-sizing: border-box;
  }

  .label {
    flex: 1;
    min-width: 0;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    font-weight: 600;
    line-height: 16px;
    color: var(--c-darkgrey);
  }

  /* The same 32 px icon button as a field's pencil, its glyph on the
     content's right edge as the pencils'. */
  .reset {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--field-height);
    height: var(--field-height);
    margin-right: calc(-1 * var(--icon-trail, 0px));
    padding: 0;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    color: var(--c-darkgrey);
    cursor: pointer;
  }

  .reset:hover {
    background: var(--c-well);
    color: var(--c-black);
  }

  .reset:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
</style>
