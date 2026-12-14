<script lang="ts">
  import type { Snippet } from 'svelte'
  import { axisIn, axisOut, fadeThroughIn, fadeThroughOut, finishOnInput, type Way } from '$lib/shared/motion'

  /**
   * The one place a library's screens give way to each other (slice 3b).
   * A new `key` replaces the screen; `depth` says how deep it sits (the
   * list 0, a page 1, a task or a page within a page 2), so a deeper screen
   * comes in forward and a shallower one back.
   *
   * `axis`: the left of every library, where the list, a page and a task
   * take turns: M3 shared axis X, the old screen sliding out to the left
   * and fading, the new one sliding in from the right; back is the reverse.
   * `fade`: the data on the right, when another item's takes its place: M3
   * fade through, in place. Under reduced motion the screens swap at once,
   * and any press or key ends a running change.
   */
  interface Props {
    key: string
    depth: number
    motion: 'axis' | 'fade'
    children: Snippet
  }

  let { key, depth, motion, children }: Props = $props()

  // The way is set before the screens swap (a pre-effect runs before the block below).
  let way: Way = 'forward'
  let lastDepth: number | null = null
  $effect.pre(() => {
    void key
    const now = depth
    way = lastDepth !== null && now < lastDepth ? 'back' : 'forward'
    lastDepth = now
  })

  function enter(node: Element) {
    return motion === 'axis' ? axisIn(node, { way }) : fadeThroughIn(node)
  }

  function leave(node: Element) {
    return motion === 'axis' ? axisOut(node, { way }) : fadeThroughOut(node)
  }
</script>

<div class="swap" use:finishOnInput>
  {#key key}
    <div class="view" in:enter out:leave>{@render children()}</div>
  {/key}
</div>

<style>
  /* The old and the new screen share one cell while they change places. */
  .swap {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .view {
    grid-area: 1 / 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
</style>
