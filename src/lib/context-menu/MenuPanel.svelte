<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { TransitionConfig } from 'svelte/transition'
  import { portal } from '$lib/shared/placement'
  import { ease, ms, reducedMotion } from '$lib/shared/motion'

  /** The floating card of one menu level: the main menu and every flyout. */
  interface Props {
    x: number
    /** The top edge, or the bottom edge when the panel `rises`. */
    y: number
    /** Stands above `y`, hanging from its bottom edge. */
    rises?: boolean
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
    rises = false,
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

  // The card settles in from its anchor's corner: a fade and a slight
  // grow, short and decelerating. It leaves at once, as a choice is made.
  const open = (_node: Element): TransitionConfig => {
    if (reducedMotion()) return { duration: 0 }
    return {
      duration: ms('short'),
      easing: ease('decelerate'),
      css: t => `opacity: ${t}; transform: scale(${0.97 + 0.03 * t})`,
    }
  }
</script>

<div
  class="menu"
  role="menu"
  bind:this={element}
  use:portalTo={host}
  class:rises
  style={`left:${x}px; ${rises ? `bottom:calc(100dvh - ${y}px)` : `top:${y}px`}; z-index:${zIndex}; width:${width}px;`}
  in:open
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
  /* A white sheet over the desk and its plots: a hairline ring and a soft
     layered shadow, the selected plot's lift. Portalled out of the app's
     tree, so it states its own type. */
  .menu {
    position: fixed;
    pointer-events: auto;
    transform-origin: top left;
    background: var(--c-white);
    border-radius: var(--rounded-panel);
    box-shadow:
      0 0 0 1px var(--c-border-overlay),
      0 2px 4px color-mix(in srgb, var(--c-black) 6%, transparent),
      0 16px 40px -12px color-mix(in srgb, var(--c-black) 22%, transparent);
    overflow: hidden;
    font-family: var(--font-sans);
    font-size: var(--text-md);
    line-height: var(--leading-tight);
    color: var(--c-black);
  }

  /* Settles in from the side it grew from. */
  .menu.rises {
    transform-origin: bottom left;
  }

  /* Border-box: the height cap holds the inset too, as the layout estimates it. */
  .menu-content {
    box-sizing: border-box;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 4px 0;
  }
</style>
