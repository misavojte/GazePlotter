<script lang="ts">
  import { fade } from 'svelte/transition'
  import { Tween, prefersReducedMotion } from 'svelte/motion'
  import { cubicOut } from 'svelte/easing'

  /**
   * How far a load or a classification is: a ring filling from 12 o'clock,
   * or a spinner while there is no total yet, the two crossfading so neither
   * jumps. The loading card draws it at 44 px with the percent inside; a
   * line of text draws it small, at the text's size, without the percent.
   */
  interface Props {
    /** 0 to 1, or null for the spinner. */
    fraction: number | null
    /** What is going on: a new key snaps the ring to its value instead of sweeping there. */
    phase: string
    /** The progress bar's accessible name. */
    label: string
    /** The amount in words, for screen readers. */
    valuetext?: string
    small?: boolean
  }

  let { fraction, phase, label, valuetext, small = false }: Props = $props()

  const RADIUS = 17
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS

  const motion = (duration: number) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
  })

  // The ring glides linearly over about one report interval (a parse
  // reports every 200 ms), trailing the truth without surging. A new phase,
  // or a ring fading in, snaps to its value instead of sweeping there.
  const glide = (snap: boolean) => ({ duration: snap || prefersReducedMotion.current ? 0 : 250 })
  const ring = new Tween(0)
  let lastPhase = ''
  let measured = false
  $effect(() => {
    const fresh = phase !== lastPhase
    lastPhase = phase
    if (fraction !== null) void ring.set(fraction, glide(fresh || !measured))
    measured = fraction !== null
  })
</script>

<div
  class="ring"
  class:small
  role="progressbar"
  aria-label={label}
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow={fraction === null ? undefined : Math.floor(fraction * 100)}
  aria-valuetext={valuetext}
>
  <svg viewBox="0 0 40 40" aria-hidden="true">
    <circle class="track" cx="20" cy="20" r={RADIUS} />
    <circle
      class="arc fill"
      class:shown={fraction !== null}
      cx="20"
      cy="20"
      r={RADIUS}
      stroke-dasharray="{ring.current * CIRCUMFERENCE} {CIRCUMFERENCE}"
    />
  </svg>
  <!-- Crossfades with the ring, so neither jumps when the size turns up. -->
  <svg class="spinner" class:shown={fraction === null} viewBox="0 0 40 40" aria-hidden="true">
    <circle
      class="arc"
      cx="20"
      cy="20"
      r={RADIUS}
      stroke-dasharray="{CIRCUMFERENCE / 4} {CIRCUMFERENCE}"
    />
  </svg>
  {#if fraction !== null && !small}
    <span class="percent" aria-hidden="true" transition:fade={motion(300)}>
      {Math.floor(ring.current * 100)}%
    </span>
  {/if}
</div>

<style>
  .ring {
    position: relative;
    width: 44px;
    height: 44px;
    flex-shrink: 0;
  }

  /* At the size of a line of text, beside it. */
  .ring.small {
    width: 18px;
    height: 18px;
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    /* Arcs start at 12 o'clock. */
    transform: rotate(-90deg);
  }

  circle {
    fill: none;
    stroke-width: 3;
  }

  .small circle {
    stroke-width: 5;
  }

  .track {
    stroke: var(--c-lightgrey);
  }

  .arc {
    stroke: var(--c-brand);
    stroke-linecap: round;
  }

  .fill,
  .spinner {
    opacity: 0;
    transition: opacity var(--transition-slow) ease;
  }

  .shown {
    opacity: 1;
  }

  .spinner {
    animation: spin 1s linear infinite;
  }

  .spinner:not(.shown) {
    animation-play-state: paused;
  }

  @keyframes spin {
    from {
      transform: rotate(-90deg);
    }
    to {
      transform: rotate(270deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation-duration: 3s;
    }

    .fill,
    .spinner {
      transition: none;
    }
  }

  .percent {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--text-2xs);
    font-family: var(--font-small);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--c-black);
  }
</style>
