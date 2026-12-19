<script lang="ts">
  import type { Snippet } from 'svelte'
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import { useTooltipAttachment } from '$lib/tooltip'

  /**
   * The header of a stimulus that shows each participant's own video, over
   * what it switches: All participants (every participant's lane) or one
   * participant, stepped through with the arrows or Alt+Left and Alt+Right.
   * `tools` sit at the header's end, beside whose screen they act on.
   * Without `children` it is the header alone, for a figure that lays out
   * what it switches itself.
   */
  interface Props {
    /** The participants with a screen of their own, in study order. */
    participants: readonly { participant: number; name: string }[]
    /** The participant whose screen is open; null: All participants. */
    screen: number | null
    onscreen: (participant: number | null) => void
    tools?: Snippet
    children?: Snippet
  }

  let { participants, screen, onscreen, tools, children }: Props = $props()
  const tooltip = useTooltipAttachment()

  const at = $derived(screen === null ? -1 : participants.findIndex(p => p.participant === screen))
  const name = $derived(at >= 0 ? participants[at].name : '')

  function step(by: -1 | 1) {
    const n = participants.length
    if (n === 0) return
    const next = at < 0 ? (by > 0 ? 0 : n - 1) : (at + by + n) % n
    onscreen(participants[next].participant)
  }

  function onkeydown(e: KeyboardEvent) {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    step(e.key === 'ArrowLeft' ? -1 : 1)
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['screens', children && 'whole']} {onkeydown}>
  <div class="head" role="group" aria-label="Whose screen">
    <button type="button" class="tab" aria-pressed={screen === null} onclick={() => onscreen(null)}>All participants</button>
    <span class="who">
      <button type="button" class="arrow" aria-label="Previous participant" {@attach tooltip({ content: 'Previous participant (Alt+Left)' })} onclick={() => step(-1)}><ChevronLeft size={16} /></button>
      <button type="button" class="tab" aria-pressed={screen !== null} onclick={() => step(1)} disabled={screen !== null}>{screen === null ? 'One participant' : name}</button>
      <button type="button" class="arrow" aria-label="Next participant" {@attach tooltip({ content: 'Next participant (Alt+Right)' })} onclick={() => step(1)}><ChevronRight size={16} /></button>
    </span>
    {#if tools}<span class="tools">{@render tools()}</span>{/if}
  </div>
  {#if children}
    <div class="body">
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .screens {
    display: flex;
    flex-direction: column;
    min-height: 0;

    &.whole {
      height: 100%;
    }
  }

  .head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: var(--screens-pad, 8px 16px 0);
  }

  .who {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .tools {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .tab,
  .arrow {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    border: none;
    border-radius: var(--rounded);
    background: none;
    font: inherit;
    color: var(--c-darkgrey);
    cursor: pointer;

    &:hover:not(:disabled) {
      background: var(--c-lightgrey);
    }

    &[aria-pressed='true'] {
      color: var(--c-black);
      font-weight: 500;
      background: var(--c-lightgrey);
    }

    &:disabled {
      cursor: default;
    }
  }

  .arrow {
    padding: 0 4px;
  }

  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
</style>
