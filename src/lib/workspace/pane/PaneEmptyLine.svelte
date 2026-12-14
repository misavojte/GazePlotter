<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * An empty state: one sentence in the Empty role (13/400 darkgrey) at the
   * content column, the only content of its section body, with at most one
   * text button after it on its own row. No illustration, card or heading.
   */
  interface Props {
    text: string
    children?: Snippet
  }

  let { text, children }: Props = $props()
</script>

<p class="empty">{text}</p>
{#if children}<div class="act">{@render children()}</div>{/if}

<style>
  .empty {
    margin: 0;
    padding-block: 8px;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-darkgrey);
  }
  .act {
    display: flex;
  }
</style>
