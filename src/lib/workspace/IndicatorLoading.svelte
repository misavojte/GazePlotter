<script lang="ts">
  import { fade, slide } from 'svelte/transition'
  import type { TransitionConfig } from 'svelte/transition'
  import { Tween, prefersReducedMotion } from 'svelte/motion'
  import { cubicOut } from 'svelte/easing'
  import { onMount } from 'svelte'
  import { amountLine, type LoadingProgress } from './loadingProgress'
  import { useSplash } from './splash.svelte'
  import { ease, ms, reducedMotion } from '$lib/shared/motion'
  import { getGazePlotterSession } from '$lib/session'

  /** What the workspace waits for (`loadingProgress`): the app, a download, a read, or the eye movements being classified. */
  interface Props {
    progress: LoadingProgress
  }

  let { progress }: Props = $props()

  const { ingest } = getGazePlotterSession()
  const splash = useSplash()

  // What GazePlotter is, one line at a time while it loads. The first is
  // pre-rendered: what a first visit (and a crawler) reads.
  const LINES = [
    'Free, open-source eye-tracking visualization that runs in your browser.',
    'Scarf plots, scanpaths, heatmaps, transition matrices and AOI metrics.',
    'Your data stays on your computer. Nothing is uploaded to a server.',
    'Reads Tobii Pro Lab, SMI BeGaze, Pupil Cloud, GazePoint, OGAMA and Varjo.',
    'No installation and no registration.',
    'Published in Behavior Research Methods. Please cite it in your research.',
  ]
  const LINE_MS = 3200
  let shown = $state(0)
  $effect(() => {
    const timer = setInterval(() => (shown = (shown + 1) % LINES.length), LINE_MS)
    return () => clearInterval(timer)
  })

  const motion = (duration: number) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
  })

  // The bar glides linearly over about one report interval (a parse reports
  // every 200 ms), trailing the truth without surging. A new phase, or a
  // bar that had no total, snaps to its value instead of sweeping there.
  const filled = new Tween(0)
  let lastPhase = ''
  let measured = false
  $effect(() => {
    const fresh = progress.phase !== lastPhase || !measured
    lastPhase = progress.phase
    measured = progress.fraction !== null
    if (progress.fraction !== null)
      void filled.set(progress.fraction, { duration: fresh || prefersReducedMotion.current ? 0 : 250 })
  })

  // A load still going after 3 s earns its numbers and, for a download
  // worth skipping, the way out. A fast one shows neither.
  const LINGER_MS = 3000
  let lingering = $state(false)
  onMount(() => {
    const timer = setTimeout(() => (lingering = true), LINGER_MS)
    return () => clearTimeout(timer)
  })

  // The count glides with the bar; a new phase snaps to its value.
  const counted = new Tween(0)
  let countedPhase = ''
  $effect(() => {
    const fresh = progress.phase !== countedPhase
    countedPhase = progress.phase
    if (progress.amount)
      void counted.set(progress.amount.loaded, { duration: fresh || prefersReducedMotion.current ? 0 : 250 })
  })
  const amount = $derived(lingering ? amountLine(progress, counted.current) : '')

  // For screen readers: the phase, what is read, how far.
  const spoken = $derived(
    [progress.title, progress.source, progress.amount ? amountLine(progress, progress.amount.loaded) : '']
      .filter(Boolean)
      .join(', ')
  )

  // Over a workspace (a new load), the desk settles in over it.
  function arrive(_node: Element): TransitionConfig {
    if (reducedMotion()) return { duration: 0 }
    return { duration: ms('medium'), easing: ease('decelerate'), css: t => `opacity: ${t}` }
  }

  // Up from mount until its leaving has ended.
  onMount(() => {
    splash.up = true
    return () => (splash.up = false)
  })

  // The splash stays at least this long from the mark's first frame: its
  // build (0.85 s), then the whole mark and name a moment. A slow load is
  // never held; a fast one is not a flash.
  const SHOWN_MIN_MS = 1600
  // The bar always runs to its end before the splash goes.
  const FINISH_MS = 450
  // M3 fade through: the mark, name and lines go first, then the desk.
  const EXIT_MS = 300
  const FACE_OUT_SHARE = 0.5

  /** How long the mark has been on screen: its build animation knows when it began, also on the pre-rendered page. */
  function shownFor(node: Element): number {
    const start = node.querySelector('.disc')?.getAnimations()[0]?.startTime
    const now = document.timeline.currentTime
    return typeof start === 'number' && typeof now === 'number' ? now - start : Infinity
  }

  // The handover. The workspace is ready under the splash, panel and plots
  // drawn. The bar finishes (and the splash stays its least time), then the
  // splash goes as a fade through: the face lifts and fades, then the desk
  // fades and uncovers the workspace. One timeline, so nothing waits on a frame.
  function clear(node: Element): TransitionConfig {
    if (reducedMotion()) return { duration: 0 }
    const from = progress.fraction === null ? 0 : filled.current
    const hold = Math.max(from < 1 ? FINISH_MS : 0, SHOWN_MIN_MS - shownFor(node))
    const total = hold + EXIT_MS
    const finish = ease('standard')
    const lift = ease('accelerate')
    const uncover = ease('decelerate')
    return {
      duration: total,
      css: (_t, u) => {
        const at = u * total
        const done = hold > 0 ? finish(Math.min(at / hold, 1)) : 1
        const p = Math.max(0, (at - hold) / EXIT_MS)
        const face = lift(Math.min(p / FACE_OUT_SHARE, 1))
        const desk = uncover(Math.max(0, (p - FACE_OUT_SHARE) / (1 - FACE_OUT_SHARE)))
        return `opacity: ${1 - desk}; --fill: ${from + (1 - from) * done}; --done: ${done}; --gone: ${face}`
      },
    }
  }

  // M3 shared axis Y: a line leaves upward as the next rises into its place.
  const LINE_RISE_PX = 10
  function lineOut(_node: Element): TransitionConfig {
    if (reducedMotion()) return { duration: 0 }
    const curve = ease('accelerate')
    return {
      duration: ms('short'),
      css: (_t, u) => `opacity: ${1 - curve(u)}; transform: translateY(${-LINE_RISE_PX * curve(u)}px)`,
    }
  }
  function lineIn(_node: Element): TransitionConfig {
    if (reducedMotion()) return { duration: 0 }
    return {
      delay: ms('short') * 0.6,
      duration: ms('medium') + ms('short'),
      easing: ease('decelerate'),
      css: (t, u) => `opacity: ${t}; transform: translateY(${LINE_RISE_PX * u}px)`,
    }
  }
</script>

<!-- The app's own face while it gets ready: the whole window is the desk,
     the mark and the name at its centre, a slim bar and one line on what
     GazePlotter is under them. Nothing else shows: there is nothing to work
     with yet. The mark builds itself once (the disc springs up, the eye's
     ring and its two lines of sight draw), the name rises after it, then the
     bar and the line. Pure CSS: it plays from the first paint of the
     pre-rendered page. -->
<div class="splash" in:arrive out:clear>
  <div class="face">
    <svg class="mark" viewBox="0 0 100 100" width="72" height="72" aria-hidden="true">
      <clipPath id="splash-mark-disc">
        <circle cx="50" cy="50" r="50" />
      </clipPath>
      <g clip-path="url(#splash-mark-disc)">
        <circle class="disc" cx="50" cy="50" r="49.9" />
        <circle class="pupil" cx="50" cy="50" r="20" pathLength="1" />
        <!-- The logo's chevron as the disc shows it: two lines, its apex lies outside. -->
        <path class="sight" d="M0 18 L100 31" pathLength="1" />
        <path class="sight" d="M0 87 L100 65.5" pathLength="1" />
      </g>
    </svg>
    <p class="app">GazePlotter</p>
  </div>
  <div class="state">
    <!-- M3 linear progress: it runs while there is no total, then fills. -->
    <div
      class="bar"
      class:running={progress.fraction === null}
      role="progressbar"
      aria-label={progress.title}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={progress.fraction === null ? undefined : Math.floor(progress.fraction * 100)}
      aria-valuetext={spoken}
    >
      <span class="track">
        <span class="fill" style="--level: {progress.fraction === null ? 0 : filled.current}"></span>
        {#if progress.fraction === null}
          <span class="fill run"></span>
        {/if}
      </span>
      <!-- Beside the bar on its line, as a legend's end values: it moves nothing. -->
      {#if amount}
        <span class="amount" aria-hidden="true" in:fade={motion(200)}>{amount}</span>
      {/if}
    </div>
    <!-- Polite: a new phase is announced, not just shown. -->
    <p class="sr-only" aria-live="polite">{progress.title}</p>
    <div class="lines" aria-hidden="true">
      {#key shown}
        <p class="line" in:lineIn out:lineOut>{LINES[shown]}</p>
      {/key}
    </div>
    <!-- Always present, so screen readers announce a note when it appears. -->
    <div class="status" role="status">
      {#if progress.waiting === 'offline'}
        <p class="note" transition:slide={motion(200)}>
          You're offline. The download continues when you're back online.
        </p>
      {:else if progress.waiting === 'retrying'}
        <p class="note" transition:slide={motion(200)}>Download interrupted. Retrying…</p>
      {/if}
    </div>
    <!-- Only for the host's download worth skipping: slow or stuck. -->
    {#if progress.skippable && (lingering || progress.waiting !== null)}
      <p class="note" transition:slide={motion(200)}>
        <button type="button" class="own" onclick={() => void ingest.openAndLoadFiles()}>Use your own files instead</button>
      </p>
    {/if}
  </div>
</div>

<style>
  /* Over the panel too. The mark and the name sit on the window's centre:
     the lines under them hang below, out of the centring. */
  .splash {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    padding: 24px;
    background: var(--c-canvas);
    text-align: center;
  }

  .own {
    padding: 0;
    border: 0;
    background: none;
    color: var(--c-info);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
  }

  .own:hover,
  .own:focus-visible {
    text-decoration: underline;
  }

  /* Lifts and fades as the splash clears (--gone, 0 to 1), gone before the
     desk, so it never lies over the plots it uncovers. */
  .face {
    opacity: calc(1 - var(--gone, 0));
    display: flex;
    flex-direction: column;
    align-items: center;
    transform: scale(calc(1 + 0.06 * var(--gone, 0)));
  }

  .mark {
    display: block;
    overflow: visible;
  }

  .disc {
    fill: #cd1404;
    transform-origin: 50px 50px;
    animation: disc 600ms var(--spring-spatial) both;
  }

  .pupil,
  .sight {
    fill: none;
    stroke: #fff;
    stroke-width: 14;
    animation: draw 520ms var(--ease-emphasized-decelerate) both;
  }

  /* Drawn from 12 o'clock, clockwise. */
  .pupil {
    transform-origin: 50px 50px;
    transform: rotate(-90deg);
    animation-delay: 140ms;
  }

  .sight {
    animation-delay: 240ms;
  }

  .app {
    animation: rise 520ms var(--ease-emphasized-decelerate) 300ms both;
  }

  .state {
    opacity: calc(1 - var(--gone, 0));
    animation: show 400ms var(--ease-emphasized-decelerate) 520ms both;
  }

  @keyframes disc {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
    30% {
      opacity: 1;
    }
    to {
      transform: scale(1);
    }
  }

  /* The dash grows to the whole length and the gap closes, so the drawn
     line ends seamless (a dash offset leaves a hairline where it starts). */
  @keyframes draw {
    from {
      stroke-dasharray: 0 1;
    }
    to {
      stroke-dasharray: 1 0;
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
  }

  @keyframes show {
    from {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .disc,
    .pupil,
    .sight,
    .app,
    .state {
      animation: none;
    }

    .run {
      animation-duration: 4s;
    }
  }

  .app {
    margin: 16px 0 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 32px;
    color: var(--c-black);
  }

  /* No height under the name, so the mark does not move as notes come and go. */
  .state {
    position: relative;
    width: min(420px, 100%);
    height: 0;
  }

  .bar {
    position: relative;
    width: 200px;
    height: 4px;
    margin: 28px auto 0;
  }

  .track {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: 2px;
    background: color-mix(in srgb, var(--c-info) 18%, transparent);
  }

  /* Out of the centring, so the bar stays on the name's axis. */
  .amount {
    position: absolute;
    top: 50%;
    left: calc(100% + 12px);
    transform: translateY(-50%);
    color: var(--c-darkgrey);
    font-size: var(--text-xs);
    line-height: 1;
    white-space: nowrap;
    /* Counting digits keep their width, so the line does not jitter. */
    font-variant-numeric: tabular-nums;
  }

  .fill {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-info);
    transform-origin: left center;
    /* The level read so far; --fill, from the splash, while the bar finishes. */
    transform: scaleX(var(--fill, var(--level)));
  }

  /* No total yet: a short stretch sweeps across, as M3's indeterminate bar. */
  .run {
    inset: 0 auto 0 0;
    width: 40%;
    /* Gives way to the fill as the bar finishes. */
    opacity: calc(1 - 3 * var(--done, 0));
    animation: run 1.4s var(--ease-standard) infinite;
  }

  @keyframes run {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(250%);
    }
  }

  /* Room for two lines, so a long one wraps and the notes under it stay put. */
  .lines {
    position: relative;
    height: 40px;
    margin-top: 14px;
  }

  .line {
    position: absolute;
    inset: 0 0 auto;
    margin: 0;
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
    line-height: var(--leading-relaxed);
  }

  .note {
    margin: 4px 0 0;
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
    line-height: var(--leading-relaxed);
  }
</style>
