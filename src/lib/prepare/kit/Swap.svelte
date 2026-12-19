<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import { drill, finishOnInput, type Way } from '$lib/shared/motion'

  /**
   * The one place a library's views give way to each other, on the left
   * (the list, a page, a task) and on the canvas (the figure). A new `key`
   * replaces the view; `depth` says how deep it sits (the list 0, a page 1,
   * a task or a page within a page 2). Deeper drills in, shallower drills
   * back (`drill`, as the workspace panel does for a plot); the same depth
   * swaps at once. Any press or key ends a running drill.
   *
   * With `keepFocus`, focus that goes with the view replaced is put where a
   * keyboard goes on from: on what opened that view (`data-opens` with its
   * key), where it shows again, else on the new view's title.
   */
  interface Props {
    key: string
    depth: number
    keepFocus?: boolean
    children: Snippet
  }

  let { key, depth, keepFocus = false, children }: Props = $props()

  // Read when the key changes, before the views swap (a pre-effect runs before the block below), against the depth of the view it replaces.
  let way: Way | null = null
  let last: { key: string; depth: number } | null = null
  $effect.pre(() => {
    if (key === last?.key) return
    way = last === null || depth === last.depth ? null : depth > last.depth ? 'forward' : 'back'
    if (keepFocus && last !== null) void refocus(last.key, document.activeElement)
    last = { key, depth }
  })

  let root = $state<HTMLElement | null>(null)
  async function refocus(from: string, held: Element | null) {
    await tick()
    if (held === null || held.isConnected) return
    // A figure measures its place before it draws: two frames later what opened the view is there.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    if (document.activeElement !== document.body) return
    // The figure stands apart from the list, on the stage; a library under this one is hidden.
    const openers = [...document.querySelectorAll<HTMLElement>(`[data-opens="${CSS.escape(from)}"]`)]
    const to = openers.find(opener => opener.offsetParent !== null) ?? root?.querySelector<HTMLElement>('h2[tabindex]')
    to?.focus()
  }

  const enter = (node: Element) => (way ? drill(node, { way }) : { duration: 0 })
</script>

<div class="swap" bind:this={root} {@attach finishOnInput}>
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
