<script lang="ts" module>
  import type { PairingErrorKind } from '$lib/data/events/intervals'

  /** One person's pairing as drawn in the example: their recording and the first start and end that pair. */
  export interface PairExample {
    name: string
    recording: { start: number; end: number } | null
    start: number
    end: number
  }

  /** A person whose marks do not all pair: every start and end they have, what was made, and what was left out. */
  export interface PairFault {
    id: number
    name: string
    recording: { start: number; end: number } | null
    starts: Float64Array
    ends: Float64Array
    /** The occurrences made, `[start, end, ...]` in ms. */
    spans: Float64Array
    errors: readonly { time: number; kind: PairingErrorKind }[]
  }

  /** Played once a session: on later visits the figure rests on its last frame. */
  let played = false
</script>

<script lang="ts">
  import RotateCcw from 'lucide-svelte/icons/rotate-ccw'
  import TriangleAlert from 'lucide-svelte/icons/triangle-alert'
  import { onDestroy, onMount, untrack } from 'svelte'
  import { count, plural } from '$lib/data/library/format'
  import { reducedMotion } from '$lib/shared/motion'
  import { useTooltipAction } from '$lib/tooltip'
  import { estimateTextWidth } from '$lib/shared/textMeasure'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import { BAND } from '../kit/lane'
  import { timeLabel } from '../kit/timeAxis'
  import PersonRows, { type PersonNote, type PersonRow } from './PersonRows.svelte'

  /**
   * The pairing task's figure on one stimulus (T1), following the task's
   * open step. How to pair: one person's own start and end marks becoming
   * the new event, zoomed to that stretch, built up once in 2.8 s and
   * resting on its last frame (at once under reduced motion, on later
   * visits and at the first press or key). What it makes: the new event
   * person by person. What it leaves out (the errors step): the first
   * people concerned, each zoomed to their own marks, the mark left out
   * flagged with what went wrong. Inside the kit's Figure, whose words are
   * the caller's.
   */
  interface Props {
    /** The new event's name. */
    name: string
    startName: string
    endName: string
    startColor: string
    endColor: string
    /** The new event's colour (the Events colour: it is not made yet). */
    color: string
    example: PairExample | null
    rows: readonly PersonRow[]
    extent: number
    notes: readonly PersonNote[]
    faults: readonly PairFault[]
    /** What the task's open step asks about: how pairing works (the example), what it makes (the rows), or what it leaves out (the faults). */
    show: 'example' | 'rows' | 'faults'
  }

  let { name, startName, endName, startColor, endColor, color, example, rows, extent, notes, faults, show }: Props = $props()

  const tooltipAction = useTooltipAction()
  const PLAY_MS = 2800
  const SHOWN_FAULTS = 3
  let width = $state(0)
  let p = $state(played || reducedMotion() ? 1 : 0)
  let frame = 0

  function play() {
    cancelAnimationFrame(frame)
    if (reducedMotion()) {
      p = 1
      return
    }
    const from = performance.now()
    const tick = (now: number) => {
      p = Math.min(1, (now - from) / PLAY_MS)
      if (p < 1) frame = requestAnimationFrame(tick)
    }
    p = 0
    frame = requestAnimationFrame(tick)
  }
  /** Input never waits for the figure. */
  function finish() {
    if (p >= 1) return
    cancelAnimationFrame(frame)
    p = 1
  }
  // The example builds itself the first time it shows, once a session.
  $effect(() => {
    if (show !== 'example' || played) return
    played = true
    untrack(play)
  })
  onMount(() => {
    window.addEventListener('pointerdown', finish, true)
    window.addEventListener('keydown', finish, true)
  })
  onDestroy(() => {
    cancelAnimationFrame(frame)
    if (typeof window === 'undefined') return
    window.removeEventListener('pointerdown', finish, true)
    window.removeEventListener('keydown', finish, true)
  })

  const phase = (a: number, b: number) => {
    const t = Math.max(0, Math.min(1, (p - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  /** A scale from `lo` to `hi` ms across the width. Each part of the figure stands alone, so each spans what it shows. */
  const scale = (lo: number, hi: number) => (ms: number) => (hi > lo ? ((ms - lo) / (hi - lo)) * width : 0)
  /** The example's stretch: a little before its start, room after its end for the tag. */
  const XE = $derived(example ? scale(example.start - 0.6 * (example.end - example.start), example.end + 1.8 * (example.end - example.start)) : scale(0, 1))
  /** A person's stretch: from their first mark to their last, with some air. */
  function rowScale(f: PairFault) {
    let lo = Infinity
    let hi = -Infinity
    for (const t of [...f.starts, ...f.ends, ...f.spans]) {
      lo = Math.min(lo, t)
      hi = Math.max(hi, t)
    }
    const pad = hi > lo ? (hi - lo) * 0.15 : 1000
    return scale(lo - pad, hi + pad)
  }
  /** A recording's band inside a scale's stretch, clipped to the width. */
  const band = (X: (ms: number) => number, rec: { start: number; end: number }) => {
    const a = Math.max(0, X(rec.start))
    const b = Math.min(width, X(rec.end))
    return { x: a, w: Math.max(0, b - a) }
  }

  // ── The example: marks, the drop to the bar, the bar and its tag ──────────

  const CHIP = 'New event'
  const CHIP_W = Math.ceil(estimateTextWidth(CHIP, 12)) + 18
  const LEAD = 18
  const scene = $derived.by(() => {
    if (!example || width <= 0) return null
    const xs = XE(example.start)
    const xe = XE(example.end)
    // "Start" and "End" over their marks; too close, each turns away from the other.
    const close = xe - xs < (estimateTextWidth('Start', 12) + estimateTextWidth('End', 12)) / 2 + 8
    const length = `${timeLabel(example.end - example.start)} s`
    const lengthFits = xe - xs > estimateTextWidth(length, 12) + 10
    // The tag joins the bar by a short line: after its end, else before its start, else under it.
    const nameW = estimateTextWidth(name, 14) + 8
    const need = LEAD + CHIP_W + 8 + nameW
    const side = xe + need <= width ? 'after' : xs - need >= 0 ? 'before' : 'under'
    return { xs, xe, close, length, lengthFits, side }
  })
  const height = $derived(scene?.side === 'under' ? 128 : 100)
  const sentence = $derived(
    example
      ? `${example.name}'s ${startName} at ${timeLabel(example.start)} s and ${endName} at ${timeLabel(example.end)} s become one ${name}, ${timeLabel(example.end - example.start)} s long.`
      : ''
  )

  // ── What went wrong, person by person ─────────────────────────────────────

  const WRONG: Record<PairingErrorKind, string> = {
    'unclosed-start': 'A start that never ends',
    'double-start': 'A second start before the end',
    'orphan-end': 'An end with no start',
  }
  const shownFaults = $derived(faults.slice(0, SHOWN_FAULTS))
  const moreFaults = $derived(faults.slice(SHOWN_FAULTS))
  const faultLine = (f: PairFault) => {
    const first = f.errors[0]
    const words = first.kind === 'unclosed-start' && f.spans.length === 0 ? `${WRONG[first.kind]}, so no ${name}` : `${WRONG[first.kind]}: left out`
    return f.errors.length > 1 ? `${words}, and ${count(f.errors.length - 1)} more` : words
  }
  const faultSentence = (f: PairFault) => `${f.name}: ${faultLine(f)}, at ${timeLabel(f.errors[0].time)} s.`
</script>

{#snippet flag(x: number, top: number, bottom: number, fill: string, right: boolean, faint = false)}
  <g opacity={faint ? 0.45 : 1}>
    <line x1={x} y1={top} x2={x} y2={bottom} stroke={fill} stroke-width="2.5" />
    <polygon points={right ? `${x},${top} ${x + 10},${top + 5} ${x},${top + 10}` : `${x},${top} ${x - 10},${top + 5} ${x},${top + 10}`} {fill} />
  </g>
{/snippet}

{#if show === 'example' && example}
  <div class="grid example">
    <span class="who" use:tooltipAction={{ content: example.name, whenClipped: true }}>{example.name}</span>
    <div class="art" bind:clientWidth={width}>
      {#if scene}
        <svg {width} {height} role="img" aria-label={sentence}>
          {#if example.recording}
            {@const b = band(XE, example.recording)}
            <rect x={b.x} y="38" width={b.w} height="14" fill={BAND} />
          {/if}
          <g opacity={phase(0, 0.18)}>
            {@render flag(scene.xs, 26, 52, startColor, true)}
            <text x={scene.close ? scene.xs + 3 : scene.xs} y="20" text-anchor={scene.close ? 'end' : 'middle'} class="mark">Start</text>
          </g>
          <g opacity={phase(0.22, 0.4)}>
            {@render flag(scene.xe, 26, 52, endColor, false)}
            <text x={scene.close ? scene.xe - 3 : scene.xe} y="20" text-anchor={scene.close ? 'start' : 'middle'} class="mark">End</text>
          </g>
          {#each [scene.xs, scene.xe] as x (x)}
            <line x1={x} y1="54" x2={x} y2={54 + 18 * phase(0.46, 0.66)} class="drop" />
          {/each}
          <g opacity={phase(0.7, 0.92)} style:color>
            <rect x={scene.xs} y="74" width={Math.max(2, scene.xe - scene.xs)} height="20" rx="2" fill="currentColor" />
            {#if scene.lengthFits}
              <text x={(scene.xs + scene.xe) / 2} y="88" text-anchor="middle" class="length">{scene.length}</text>
            {/if}
            {#if scene.side === 'after'}
              <line x1={scene.xe + 2} y1="84" x2={scene.xe + LEAD} y2="84" class="leader" />
              <rect x={scene.xe + LEAD} y="74" width={CHIP_W} height="20" rx="10" class="chip" />
              <text x={scene.xe + LEAD + CHIP_W / 2} y="88" text-anchor="middle" class="chip-text">{CHIP}</text>
              <text x={scene.xe + LEAD + CHIP_W + 8} y="89" class="name">{name}{scene.lengthFits ? '' : `, ${scene.length}`}</text>
            {:else if scene.side === 'before'}
              <line x1={scene.xs - 2} y1="84" x2={scene.xs - LEAD} y2="84" class="leader" />
              <rect x={scene.xs - LEAD - CHIP_W} y="74" width={CHIP_W} height="20" rx="10" class="chip" />
              <text x={scene.xs - LEAD - CHIP_W / 2} y="88" text-anchor="middle" class="chip-text">{CHIP}</text>
              <text x={scene.xs - LEAD - CHIP_W - 8} y="89" text-anchor="end" class="name">{name}{scene.lengthFits ? '' : `, ${scene.length}`}</text>
            {:else}
              <line x1={scene.xs + 8} y1="96" x2={scene.xs + 8} y2="106" class="leader" />
              <rect x={scene.xs} y="106" width={CHIP_W} height="20" rx="10" class="chip" />
              <text x={scene.xs + CHIP_W / 2} y="120" text-anchor="middle" class="chip-text">{CHIP}</text>
              <text x={scene.xs + CHIP_W + 8} y="121" class="name">{name}{scene.lengthFits ? '' : `, ${scene.length}`}</text>
            {/if}
          </g>
        </svg>
      {/if}
    </div>
    <span></span>
  </div>
  <div class="replay"><PaneEditLink icon={RotateCcw} onclick={play}>Replay</PaneEditLink></div>
{/if}

{#if show === 'rows'}
  <PersonRows {rows} {extent} countLabel="Times" {notes} {color} />
{/if}

{#if show === 'faults' && faults.length > 0}
  <div class="faults">
      {#each shownFaults as f (f.id)}
        {@const X = rowScale(f)}
        <div class="grid fault">
          <span></span>
          <p class="fault-text"><span class="warn-icon"><TriangleAlert size={12} strokeWidth={2.25} aria-hidden="true" /></span>{faultLine(f)}</p>
          <span></span>
          <span class="who" use:tooltipAction={{ content: f.name, whenClipped: true }}>{f.name}</span>
          <div class="art" bind:clientWidth={width}>
            <svg {width} height="34" role="img" aria-label={faultSentence(f)}>
              {#if f.recording}
                {@const b = band(X, f.recording)}
                <rect x={b.x} y="12" width={b.w} height="12" fill={BAND} />
              {/if}
              {#each f.spans as _, i (i)}
                {#if i % 2 === 0}<rect x={X(f.spans[i])} y="27" width={Math.max(2, X(f.spans[i + 1]) - X(f.spans[i]))} height="5" style:fill={color} />{/if}
              {/each}
              {#each f.starts as t, i (i)}{@render flag(X(t), 6, 24, startColor, true, f.errors.some(e => e.time === t && e.kind !== 'orphan-end'))}{/each}
              {#each f.ends as t, i (i)}{@render flag(X(t), 6, 24, endColor, false, f.errors.some(e => e.time === t && e.kind === 'orphan-end'))}{/each}
              {#each f.errors as e, i (i)}
                <g transform="translate({X(e.time) - 6}, -6)" class="warn"><polygon points="6,0 12,11 0,11" /><text x="6" y="9.5" text-anchor="middle">!</text></g>
              {/each}
            </svg>
          </div>
          <span></span>
        </div>
      {/each}
      {#if moreFaults.length > 0}
        <p class="quiet more">And {plural(moreFaults.length, 'more person', 'more people')}.</p>
      {/if}
  </div>
{/if}

<style>
  /* The same three columns as the person rows: names, drawing, count. */
  .grid {
    display: grid;
    grid-template-columns: 184px minmax(0, 1fr) 56px;
    column-gap: 12px;
    align-items: center;
  }
  .who {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .example .who {
    align-self: start;
    margin-top: 38px;
    line-height: 14px;
  }
  .art {
    min-width: 0;
  }
  svg {
    display: block;
    overflow: visible;
  }
  svg text {
    font-family: inherit;
    font-size: 12px;
  }
  .mark {
    fill: var(--c-black);
    font-weight: 500;
  }
  .drop {
    stroke: var(--c-black);
    stroke-dasharray: 3 3;
  }
  .length {
    fill: #ffffff;
    font-weight: 600;
  }
  .leader {
    stroke: currentColor;
    stroke-width: 1.5;
  }
  .chip {
    fill: var(--c-white);
    stroke: currentColor;
  }
  .chip-text {
    fill: currentColor;
    font-weight: 600;
  }
  svg text.name {
    fill: var(--c-black);
    font-size: 14px;
    font-weight: 600;
  }
  .replay {
    margin: 4px 0 0 188px;
  }
  .faults {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .warn-icon {
    display: inline-flex;
    color: var(--c-warning);
  }
  .quiet {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .warn polygon {
    fill: var(--c-warning);
  }
  .warn text {
    fill: #ffffff;
    font-size: 8px;
    font-weight: 700;
  }
  .fault {
    row-gap: 4px;
  }
  .fault-text {
    display: flex;
    gap: 6px;
    align-items: baseline;
    margin: 4px 0 0;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-warning);
  }
  @container library (max-width: 640px) {
    .grid {
      grid-template-columns: 96px minmax(0, 1fr) 48px;
      column-gap: 8px;
    }
    .replay {
      margin-left: 96px;
    }
  }
</style>
