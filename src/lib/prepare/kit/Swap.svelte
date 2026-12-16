<script lang="ts">
  import type { Snippet } from 'svelte'
  import { drill, finishOnInput, type Way } from '$lib/shared/motion'

  /**
   * The one place a library's views give way to each other, on the left
   * (the list, a page, a task) and on the canvas (the figure). A new `key`
   * replaces the view; `depth` says how deep it sits (the list 0, a page 1,
   * a task or a page within a page 2). Deeper drills in, shallower drills
   * back (`drill`, as the workspace panel does for a plot); the same depth
   * swaps at once. Any press or key ends a running drill.
   */
  interface Props {
    key: string
    depth: number
    children: Snippet
  }

  let { key, depth, children }: Props = $props()

  // Read when the key changes, before the views swap (a pre-effect runs before the block below), against the depth of the view it replaces.
  let way: Way | null = null
  let last: { key: string; depth: number } | null = null
  $effect.pre(() => {
    if (key === last?.key) return
    way = last === null || depth === last.depth ? null : depth > last.depth ? 'forward' : 'back'
    last = { key, depth }
  })

  const enter = (node: Element) => (way ? drill(node, { way }) : { duration: 0 })
</script>

<div class="swap" use:finishOnInput>
  {#key key}
    <div class="view" in:enter>{@render children()}</div>
  {/key}
</div>

<style>
  .swap {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .view {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
</style>
