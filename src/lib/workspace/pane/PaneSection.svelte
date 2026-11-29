<script lang="ts">
import { getContext, untrack } from 'svelte'
  import type { Snippet } from 'svelte'
  import { slide } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import { PANE_ACCORDION_KEY, type PaneAccordion } from './accordion'

  interface Props {
    title?: string
    /**
     * Short readout shown to the right of the heading — usually the current
     * value of the picker inside. Lets researchers scan the pane's state
     * without expanding every section.
     */
    summary?: string
    /**
     * Initial expanded state used until the user toggles this section (i.e.
     * while its `openStates` entry is unset). Use it to nominate the most-
     * likely-useful section to start expanded (e.g., Stimulus). Sections are
     * independent, so several may set this.
     */
    defaultOpen?: boolean
    children: Snippet
  }

  let { title, summary, defaultOpen = false, children }: Props = $props()

  // Stable ID derived from the title, so that when a user switches plots
  // (which recreates the sections but preserves the Pane.svelte state),
  // the previously open section (e.g., 'Group') remains open. Untitled
  // sections are uncollapsible and get a random UUID just in case.
  const id = untrack(() => title) ?? crypto.randomUUID()
  const accordion = getContext<PaneAccordion | undefined>(PANE_ACCORDION_KEY)

  // Fallback for the no-context case (component used standalone): the
  // section manages its own open state, defaulting to expanded only when
  // there's no heading.
  let standaloneExpanded = $state(untrack(() => title) === undefined)

  const isCollapsible = $derived(title !== undefined)
  const expanded = $derived(
    !isCollapsible
      ? true
      : accordion
        ? (accordion.openStates[id] ?? defaultOpen)
        : standaloneExpanded,
  )

  function toggle() {
    if (!isCollapsible) return
    if (accordion) {
      const current = accordion.openStates[id] ?? defaultOpen
      accordion.openStates[id] = !current
    } else {
      standaloneExpanded = !standaloneExpanded
    }
  }
</script>

<section class="pane-section">
  {#if title !== undefined}
    <button class="heading" aria-expanded={expanded} onclick={toggle}>
      <span class="icon" class:expanded>
        <ChevronDown size={14} strokeWidth={1.5} />
      </span>
      <span class="label">{title}</span>
      {#if summary}<span class="summary" title={summary}>{summary}</span>{/if}
    </button>
  {/if}

  {#if expanded}
    <div
      class="body"
      class:no-heading={title === undefined}
      transition:slide|local={{ duration: 180, easing: cubicOut, axis: 'y' }}
    >
      {@render children()}
    </div>
  {/if}
</section>

<style>
  .pane-section {
    display: flex;
    flex-direction: column;
    position: relative;
  }

  /* Top divider: a hairline inset by the section's horizontal padding so
     it lines up with the heading and body content. */
  .pane-section::before {
    content: '';
    position: absolute;
    top: 0;
    left: 16px;
    right: 16px;
    height: 1px;
    background-color: var(--c-border);
  }

  /* Skip on the first section so it sits flush under the pane header. */
  .pane-section:first-of-type::before {
    content: none;
  }

  .heading {
    display: flex;
    align-items: center;
    gap: var(--spacing-xs);
    padding: 12px 16px 10px;
    color: var(--c-black);
    font-size: var(--text-md);
    /* A step under the pane title's 600, so the title leads. */
    font-weight: 500;
    letter-spacing: -0.005em;
    text-align: left;
    background: none;
    border: none;
    width: 100%;
    cursor: pointer;
  }

  /* Keyboard focus only, the rail's ring. */
  .heading:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .icon {
    display: flex;
    align-items: center;
    justify-content: center;
    /* Negative margin to pull icon flush with typical padding without
       shrinking the click target of the heading itself */
    margin-left: -4px;
    line-height: 0;
    /* Muted until the heading is reached for: the cue that it opens. */
    color: var(--c-darkgrey);
    transition:
      transform var(--transition-fast) ease,
      color var(--transition-fast) ease;
    transform: rotate(-90deg); /* points right when collapsed */
  }

  .heading:hover .icon {
    color: var(--c-black);
  }

  .icon.expanded {
    transform: rotate(0deg); /* points down when expanded */
  }

  .label {
    line-height: 1;
    margin-top: 1px;
  }

  /* Right-aligned readout of the section's current state. Muted, mixed-
     case, smaller weight so the section title still dominates. Truncates
     gracefully if the value is long (e.g. a verbose stimulus name). */
  .summary {
    margin-left: auto;
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    font-weight: 400;
    line-height: 1;
    /* Room for descenders (g, p, y) that line-height 1 and overflow hidden
       would clip, taken back by the margins so the heading keeps its height. */
    padding-block: 0.2em;
    margin-top: calc(1px - 0.2em);
    margin-bottom: -0.2em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 60%;
  }

  .body {
    padding: 4px 16px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .body.no-heading {
    padding-top: 14px;
  }
</style>
