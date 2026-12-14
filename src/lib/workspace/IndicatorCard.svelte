<script lang="ts">
  import { fade } from 'svelte/transition'
  import { prefersReducedMotion } from 'svelte/motion'
  import { cubicIn, cubicOut } from 'svelte/easing'
  import type { Snippet } from 'svelte'

  interface Props {
    title: string
    children: Snippet
  }

  let { title, children }: Props = $props()
</script>

<!-- A replaced card is nearly gone before the new one shows: never two states at once. -->
<div
  class="workspace-indicator"
  in:fade={{ duration: prefersReducedMotion.current ? 0 : 300, easing: cubicIn }}
  out:fade={{ duration: prefersReducedMotion.current ? 0 : 150, easing: cubicOut }}
>
  <!-- One sheet on the desk, as a plot is: the title is its first line. -->
  <div class="indicator-card">
    <!-- Polite: a new phase ("Reading data") is announced, not just shown. -->
    <h3 class="indicator-title" aria-live="polite">{title}</h3>
    {@render children()}
  </div>
</div>

<style>
  .workspace-indicator {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10;
  }

  /* The plot sheet's corner and layered shadow (GridItem). */
  .indicator-card {
    max-width: 460px;
    width: 100%;
    box-sizing: border-box;
    padding: 28px 32px 32px;
    background-color: var(--c-white);
    border-radius: 14px;
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--c-black) 5%, transparent),
      0 1px 2px color-mix(in srgb, var(--c-black) 5%, transparent),
      0 8px 24px -8px color-mix(in srgb, var(--c-black) 10%, transparent);
  }

  .indicator-title {
    margin: 0 0 12px;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    letter-spacing: -0.01em;
    font-weight: 600;
    color: var(--c-black);
    line-height: var(--leading-tight);
    text-wrap: balance;
  }

  @media (max-width: 600px) {
    .indicator-card {
      margin: 0 16px;
      padding: 24px;
    }
  }
</style>
