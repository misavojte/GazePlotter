<script lang="ts">
  import { onMount } from 'svelte'
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * The place bar in the pane header (3.1): one step back, small, named for
   * where it lands and so for the context ("‹ AOIs on Cereal shelf"), then
   * the screen's title in ink, its h2, focused when a screen opens. A page
   * whose body shows its name as its title keeps the h2 for assistive
   * technology only.
   */
  interface Props {
    /** Ancestors, left to right; empty on a list. Only the last, the step back, is shown. */
    trail?: readonly { label: string; onselect: () => void }[]
    current: string
    /** Whether the title shows in the header (false: it is the name field in the body, the h2 stays for screen readers). */
    showTitle?: boolean
  }

  let { trail = [], current, showTitle = true }: Props = $props()
  let here = $state<HTMLElement | null>(null)
  const tooltipAction = useTooltipAction()

  // A screen opens: focus goes to its place (2.9), unless focus already sits on a control that stayed.
  onMount(() => {
    if (document.activeElement === document.body || document.activeElement === null) here?.focus({ preventScroll: true })
  })
</script>

<nav class="place" aria-label="Place">
  {#if trail.length > 0}
    {@const back = trail[trail.length - 1]}
    <button type="button" class="item back" use:tooltipAction={{ content: 'Back (Esc)', position: 'bottom' }} onclick={back.onselect}>
      <ChevronLeft size={14} strokeWidth={1.75} aria-hidden="true" /><span class="text">{back.label}</span>
    </button>
  {/if}
  <h2 class="item current here" class:sr-only={!showTitle} tabindex="-1" bind:this={here}><span class="text" use:tooltipAction={{ content: current, whenClipped: true }}>{current}</span></h2>
</nav>

<style>
  .place {
    display: flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
    white-space: nowrap;
  }
  .item {
    min-height: 32px;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: var(--text-xl);
    line-height: 20px;
    display: inline-flex;
    align-items: center;
  }
  .current {
    font-weight: 600;
    color: var(--c-black);
  }
  .current:focus-visible,
  .item:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
    border-radius: var(--rounded);
  }
  /* One step back: small and quiet, the chevron and where it lands, which names the context ("AOIs on Cereal shelf"). */
  .back {
    flex: 0 1 auto;
    min-width: 48px;
    gap: 2px;
    padding: 0 8px 0 2px;
    border-radius: var(--rounded-md);
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--c-darkgrey);
    cursor: pointer;
    transition: background-color var(--transition-fast) ease;
  }
  .back:hover {
    background: var(--c-lightgrey);
  }
  .here {
    flex: 0 8 auto;
    min-width: 48px;
  }
  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @media (pointer: coarse) {
    .item {
      min-height: var(--hit-coarse);
    }
  }
</style>
