<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    onclick: () => void
    children: Snippet
    /** Hover text: what the link opens, when the label alone can't say. */
    title?: string
    /** Id of the text that explains what the action is for (aria-describedby). */
    describedby?: string
  }

  const { onclick, children, title, describedby }: Props = $props()
</script>

<button type="button" class="pane-edit-link" {onclick} {title} aria-describedby={describedby}>
  {@render children()}
</button>

<style>
  /* A quiet text button with the shared state layer (the same as "Edit…"
     beside a select). End its label with "…" when it opens a dialog. */
  .pane-edit-link {
    position: relative;
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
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
</style>
