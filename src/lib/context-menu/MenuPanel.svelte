<script lang="ts">
  import type { Snippet } from 'svelte'
  import { scale } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { portal } from '$lib/shared/placement'

  /** The floating card of one menu level: the main menu and every flyout. */
  interface Props {
    x: number
    y: number
    zIndex: number
    width: number
    /** CSS max-height of the scrolling body. */
    maxHeight: string
    /** Id of the element to portal into (flyouts); unset renders in place. */
    host?: string
    element?: HTMLDivElement | null
    header?: Snippet
    children: Snippet
  }

  let {
    x,
    y,
    zIndex,
    width,
    maxHeight,
    host = undefined,
    element = $bindable(null),
    header = undefined,
    children,
  }: Props = $props()

  const portalTo = (node: HTMLElement, id: string | undefined) =>
    id ? portal(node, id) : undefined
</script>

<div
  class="menu"
  role="menu"
  bind:this={element}
  use:portalTo={host}
  style={`left:${x}px; top:${y}px; z-index:${zIndex}; width:${width}px;`}
  in:scale={{ duration: 150, start: 0.96, easing: cubicOut }}
>
  {@render header?.()}
  <div
    class="menu-content scroll-slim"
    onscroll={e => e.stopPropagation()}
    style={`max-height:${maxHeight};`}
  >
    {@render children()}
  </div>
</div>

<style>
  .menu {
    position: fixed;
    pointer-events: auto;
    background: var(--c-white);
    border: 1px solid var(--c-border-overlay);
    border-radius: 12px;
    overflow: hidden;
  }

  .menu-content {
    overflow-y: auto;
    overflow-x: hidden;
    padding: 4px 0;
  }
</style>
