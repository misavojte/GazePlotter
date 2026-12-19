<script lang="ts">
  import type { Snippet } from 'svelte'

  /** The panel's foot: a hairline over one row of controls, 52 px, or stacked on the rail's icon column. */
  interface Props {
    stacked?: boolean
    children: Snippet
  }

  const { stacked = false, children }: Props = $props()
</script>

<footer class={['foot', stacked && 'stacked']}>
  {@render children()}
</footer>

<style>
  .foot {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    box-sizing: border-box;
    height: 52px;
    padding: 0 16px 0 8px;
    border-top: 1px solid var(--c-border);
  }

  /* Stacked on the icon column: nothing trails, so nothing reaches past. */
  .stacked {
    --icon-trail: 0px;
    flex-direction: column;
    width: var(--rail-width);
    height: auto;
    padding: 8px 0;
  }
</style>
