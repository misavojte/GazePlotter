<script lang="ts">
  import { fade, slide } from 'svelte/transition'
  import { Tween, prefersReducedMotion } from 'svelte/motion'
  import { cubicOut } from 'svelte/easing'
  import IndicatorCard from './IndicatorCard.svelte'
  import ProgressRing from './ProgressRing.svelte'
  import { amountLine, type LoadingProgress } from './loadingProgress'
  import { responsive } from './responsive.svelte'

  /** What the workspace waits for (`loadingProgress`): the app, a download, a read, or the eye movements being classified. */
  interface Props {
    progress: LoadingProgress
  }

  let { progress }: Props = $props()

  // Pre-rendered: what a first visit (and a crawler) reads.
  const STARTING = 'Loading scarf plots, scanpaths, heatmaps and AOI metrics.'

  const motion = (duration: number) => ({
    duration: prefersReducedMotion.current ? 0 : duration,
    easing: cubicOut,
  })

  // The count glides with the ring; a new phase snaps to its value.
  const amount = new Tween(0)
  let lastPhase = ''
  $effect(() => {
    const fresh = progress.phase !== lastPhase
    lastPhase = progress.phase
    if (progress.amount) void amount.set(progress.amount.loaded, { duration: fresh || prefersReducedMotion.current ? 0 : 250 })
  })

  // The "use your own files" hint is for a download worth skipping: 3 s in.
  let slow = $state(false)
  $effect(() => {
    slow = false
    if (progress.phase !== 'download') return
    const timer = setTimeout(() => (slow = true), 3000)
    return () => clearTimeout(timer)
  })

  const line = $derived(amountLine(progress, amount.current))
</script>

<IndicatorCard title={progress.title}>
  <div class="content-inner">
    <ProgressRing
      fraction={progress.fraction}
      phase={progress.phase}
      label={progress.title}
      valuetext={progress.amount?.loaded ? amountLine(progress, progress.amount.loaded) : undefined}
    />
    <div class="text-content">
      {#if progress.amount}
        <div in:fade={motion(200)}>
          {#if progress.source}
            <p>{progress.source}</p>
            <p class="note">{line}</p>
          {:else}
            <p>{line}</p>
          {/if}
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
          {#if progress.skippable && (slow || progress.waiting !== null)}
            <p class="note" transition:slide={motion(200)}>
              {responsive.isMobile ? 'Import' : 'Drop or import'} your own files to use them instead.
            </p>
          {/if}
        </div>
      {:else}
        <p>{STARTING}</p>
      {/if}
    </div>
  </div>
</IndicatorCard>

<style>
  .content-inner {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-top: 8px;
    margin-bottom: 8px;
  }

  .text-content {
    flex: 1;
    /* A long file name or host wraps instead of widening the card. */
    overflow-wrap: anywhere;
    /* Counting digits keep their width, so the line does not jitter. */
    font-variant-numeric: tabular-nums;
  }

  p {
    margin: 0;
    color: var(--c-black);
    line-height: var(--leading-relaxed);
    font-size: var(--text-lg);
  }

  /* Margins, not a gap: a sliding note animates its own spacing too. */
  p + p,
  .status > p,
  .status + p {
    margin-top: 4px;
  }

  .note {
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
  }</style>
