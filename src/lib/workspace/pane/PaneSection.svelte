<script lang="ts">
  import { getContext, untrack } from 'svelte'
  import type { Snippet } from 'svelte'
  import { slide } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { PANE_ACCORDION_KEY, type PaneAccordion } from './accordion'
  import { setPaneRowLayout } from '$lib/shared/components/paneRow'
  import { useTooltipAction } from '$lib/tooltip'

  interface Props {
    title?: string
    /**
     * Short readout to the right of the heading — usually the current value of
     * the picker inside. Lets researchers scan the pane's state without
     * expanding every section. Hidden while the section is open (the fields
     * below already show it); read to screen readers as the heading's
     * description.
     */
    summary?: string
    /** One sentence defining the section's concept ("Stimulus: the image,
     *  video or task…"), shown in the app tooltip on the title: novices learn
     *  the vocabulary where they meet it, experts never see it. */
    definition?: string
    /** Puts every setting in the section back to the plot's default. Offered
     *  (as ↺ on the row) only while something differs from it. */
    onReset?: () => void
    children: Snippet
  }

  let { title, summary, definition, onReset, children }: Props = $props()

  const tooltipAction = useTooltipAction()

  // Every labelled control inside lays out as one pane row (label | control).
  setPaneRowLayout()

  // Stable ID derived from the title, so that when a user switches plots
  // (which recreates the sections but preserves the Pane.svelte state),
  // the previously open section remains open. Untitled sections are
  // uncollapsible and get a random UUID just in case.
  const id = untrack(() => title) ?? crypto.randomUUID()
  const domId = untrack(() => `pane-section-${crypto.randomUUID()}`)
  const accordion = getContext<PaneAccordion | undefined>(PANE_ACCORDION_KEY)

  // Fallback for the no-context case (component used standalone): the
  // section manages its own open state, defaulting to expanded only when
  // there's no heading.
  let standaloneExpanded = $state(untrack(() => title) === undefined)

  // Every section starts open, the same for all; what someone collapses is
  // remembered by the pane's accordion (see accordion.ts).
  const isCollapsible = $derived(title !== undefined)
  const expanded = $derived(
    !isCollapsible
      ? true
      : accordion
        ? (accordion.openStates[id] ?? true)
        : standaloneExpanded,
  )

  function toggle() {
    if (!isCollapsible) return
    if (accordion) {
      const current = accordion.openStates[id] ?? true
      accordion.openStates[id] = !current
    } else {
      standaloneExpanded = !standaloneExpanded
    }
  }
</script>

<section class="pane-section" class:open={expanded}>
  {#if title !== undefined}
    <h3>
      <!-- The row is the hover target; the button holds the name, the summary
           only describes it, so the accessible name stays the title. -->
      <div class="row">
        <button
          type="button"
          class="heading"
          aria-expanded={expanded}
          aria-controls="{domId}-body"
          aria-describedby={summary ? `${domId}-summary` : undefined}
          onclick={toggle}
        >
          <svg class="arrow" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6.5 4.5 L10.5 8.5 L6.5 12.5" />
          </svg>
          <span
            class="label"
            use:tooltipAction={{
              content: definition ?? '',
              disabled: !definition,
              position: 'bottom',
              horizontalAlign: 'start',
              width: 240,
            }}>{title}</span
          >
        </button>
        {#if onReset}
          <button
            type="button"
            class="reset"
            aria-label="Reset {title} to defaults"
            use:tooltipAction={{ content: 'Reset to defaults', position: 'bottom' }}
            onclick={onReset}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.25" />
              <path d="M4.5 2.5v2.75h2.75" />
            </svg>
          </button>
        {/if}
        {#if summary}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <span
            class="summary"
            id="{domId}-summary"
            use:tooltipAction={{ content: summary, position: 'bottom', horizontalAlign: 'end' }}
            onclick={toggle}>{summary}</span
          >
        {/if}
      </div>
    </h3>
  {/if}

  {#if expanded}
    <div
      class="body"
      data-pane-body
      class:no-heading={title === undefined}
      id="{domId}-body"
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
  }

  h3 {
    margin: 0;
    font: inherit;
  }

  /* 32px row inset 8px from the pane edges; its hover fill is the shared
     state layer (ink at --state-hover). */
  .row {
    position: relative;
    display: flex;
    align-items: center;
    height: 32px;
    margin: 0 8px;
    border-radius: var(--rounded-field);
  }

  .row::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }

  .row:hover::after {
    opacity: var(--state-hover);
  }

  .row:active::after {
    opacity: var(--state-pressed);
  }

  /* The 16px chevron slot starts at x 8, so the chevron's axis sits at
     x 16.5 (the centre of the tree line's pixel) and the title at 32px, the
     fields' left edge. */
  .heading {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 100%;
    padding: 0;
    background: none;
    border: none;
    border-radius: inherit;
    color: var(--c-black);
    /* A button doesn't inherit the page font by default (it fell to Arial). */
    font-family: inherit;
    font-size: var(--text-md);
    font-weight: 500;
    line-height: 20px;
    letter-spacing: -0.005em;
    text-align: left;
    cursor: pointer;
  }

  .heading:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .arrow {
    flex: 0 0 16px;
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    color: var(--c-darkgrey);
    transform-origin: 8.5px 8.5px;
    transition:
      transform 180ms var(--ease-standard),
      color var(--transition-fast) var(--ease-standard);
  }

  .row:hover .arrow {
    color: var(--c-black);
  }

  .open .arrow {
    transform: rotate(90deg);
  }

  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ↺ appears on the row's hover (or keyboard focus) only, so a changed
     section costs no permanent ink. */
  .reset {
    position: relative;
    z-index: 1;
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    margin-right: 2px;
    padding: 0;
    border: 0;
    border-radius: var(--rounded);
    background: none;
    color: var(--c-darkgrey);
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }

  .reset svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .row:hover .reset,
  .reset:focus-visible {
    opacity: 1;
  }

  .reset:hover {
    color: var(--c-black);
  }

  .reset:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 0;
  }

  .summary {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 62%;
    padding-right: 8px;
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

  /* Open: the fields below show the value, so the readout steps aside (the
     row's height is fixed, so nothing below moves) and ↺ takes the right end. */
  .open .summary {
    display: none;
  }

  /* Every field is a 32px band, like the section rows, so the pane is one
     list of equal rows (a tree adds no space inside or between groups;
     only the stage hairline separates, 8px each side). */
  /* One indent per level: chevrons at 16, titles at 32, fields at 48. */
  .body {
    padding: 0 16px 0 48px;
    display: flex;
    flex-direction: column;
  }

  .body.no-heading {
    padding-top: 14px;
  }

  @media (prefers-reduced-motion: reduce) {
    .arrow,
    .row::after {
      transition: none;
    }
  }
</style>
