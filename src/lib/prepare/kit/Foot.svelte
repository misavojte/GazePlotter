<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * The fixed footer of the lists and every task (3.13): a hairline on top,
   * the note slot on the left beside the buttons (Secondary text), above
   * them where they leave it no room, the buttons
   * right-aligned. On a phone the note sits above stretched buttons:
   * Cancel one share, the button after it two.
   */
  interface Props {
    /** The note: on Check, what the commit does or why it cannot. */
    note?: string | null
    /** Id for the note, so a refused commit can be described by it. */
    noteId?: string
    children: Snippet
  }

  let { note = null, noteId, children }: Props = $props()
</script>

<div class="foot">
  <p class="note" id={noteId} aria-live="polite">{note ?? ''}</p>
  <div class="buttons">{@render children()}</div>
</div>

<style>
  .foot {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 12px var(--edge, 16px) calc(12px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--c-border);
    background: var(--c-panel);
  }
  .note {
    flex: 1 1 88px;
    min-width: 0;
    margin: 0;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
    text-wrap: balance;
  }
  .note:empty {
    flex-basis: 0;
  }
  .buttons {
    display: flex;
    flex: none;
    margin-left: auto;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
  }
  @container library (max-width: 640px) {
    .foot {
      flex-flow: column nowrap;
      align-items: stretch;
      gap: 8px;
    }
    .note:empty {
      display: none;
    }
    .note {
      flex-basis: auto;
    }
    .buttons {
      margin-left: 0;
      display: grid;
      grid-auto-flow: column;
      grid-template-columns: 1fr;
      grid-auto-columns: 2fr;
    }
    .buttons > :global(:only-child) {
      grid-column: 1 / -1;
    }
  }
</style>
