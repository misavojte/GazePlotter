<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { LucideIconComponent } from '$lib/shared/icon'
  import { useTooltipAttachment } from '$lib/tooltip'

  interface Props {
    onclick: (event: MouseEvent) => void
    children: Snippet
    /** A 16 px lucide icon before the label (a labelled icon; icon-only text buttons do not exist). */
    icon?: LucideIconComponent | null
    /** The icon after the label: a "back" step whose icon points to the step beside it. */
    iconEnd?: boolean
    /** The menu this button opens (aria-haspopup), or a pressed state. */
    haspopup?: boolean
    /** Keys this button duplicates, named in words ("Space"). */
    keyshortcuts?: string
    /** In the content column: the label sits on the column's edge and the box reaches 8 px to its left. */
    flush?: boolean
    /** Hover text: what the link opens, when the label alone can't say. */
    title?: string
    /** Id of the text that explains what the action is for (aria-describedby). */
    describedby?: string
    /** Kept in place but unusable here (a fixed toolbar never drops a button). */
    disabled?: boolean
    /** A toggle's state (aria-pressed); leave out for a plain action. */
    pressed?: boolean
  }

  const { onclick, children, title, describedby, icon = null, iconEnd = false, haspopup = false, keyshortcuts, flush = false, disabled = false, pressed }: Props = $props()
  const tooltip = useTooltipAttachment()
</script>

{#snippet glyph()}
  {#if icon}
    {const Icon = $derived(icon)}
    <Icon size={16} strokeWidth={1.75} />
  {/if}
{/snippet}

<button
  type="button"
  class={['pane-edit-link', flush && 'flush']}
  {onclick}
  {disabled}
  {@attach tooltip({ content: title ?? '', disabled: !title })}
  aria-pressed={pressed}
  aria-describedby={describedby}
  aria-haspopup={haspopup ? 'menu' : undefined}
  aria-keyshortcuts={keyshortcuts}
>
  {#if !iconEnd}{@render glyph()}{/if}
  {@render children()}
  {#if iconEnd}{@render glyph()}{/if}
</button>

<style>
  /* A quiet text button with the shared state layer (the same as "Edit…"
     beside a select). End its label with "…" when it opens a dialog. */
  .pane-edit-link {
    position: relative;
    /* Its own width in a column (no stretch); a row's alignment decides its line. */
    width: fit-content;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    color: var(--c-black);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    font-weight: 500;
    line-height: 16px;
    white-space: nowrap;
    cursor: pointer;
  }

  .pane-edit-link::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }

  .flush {
    padding-left: 0;
  }

  .flush::after {
    inset: 0 0 0 -8px;
  }

  .pane-edit-link:disabled {
    color: var(--c-darkgrey);
    cursor: default;
  }

  .pane-edit-link:disabled::after {
    display: none;
  }

  .pane-edit-link:hover::after {
    opacity: var(--state-hover);
  }

  .pane-edit-link:active::after {
    opacity: var(--state-pressed);
  }

  .pane-edit-link:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  @media (pointer: coarse) {
    .pane-edit-link {
      height: 44px;
    }
  }
</style>
