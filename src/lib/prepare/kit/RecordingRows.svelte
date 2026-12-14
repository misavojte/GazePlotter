<script lang="ts" module>
  /** What is drawn on one recording, bottom to top. */
  export type RecordingLayer =
    /** A channel's occurrences, `[start, end, ...]`: an instant a thin mark, a duration a bar. */
    | { kind: 'occurrences'; spans: Float64Array; colour: string }
    /** Intervals, `[start, end, ...]`: full bars. */
    | { kind: 'intervals'; spans: Float64Array; colour: string }
    /** Single moments as upright marks (a start or an end, a problem). */
    | { kind: 'marks'; times: Float64Array; colour: string; bold?: boolean }
    /** Moments where two channels fire together: a dot each. */
    | { kind: 'dots'; times: Float64Array; colour: string }
    /** A span that fades out (a start that never ends, to the recording's end). */
    | { kind: 'fade'; from: number; to: number; colour: string }

  /** One recording: a person's on a stimulus, or a stimulus of one person. */
  export interface RecordingRow {
    id: number
    name: string
    /** Null: not recorded. */
    recording: { start: number; end: number } | null
    /** Without a recording: why, in amber, in place of "not recorded" (a problem). */
    note?: string | null
    layers: readonly RecordingLayer[]
    /** The value in the count column, if the view has one. */
    count?: number | null
    /** Bold in the count column: nothing at all, or far from the rest. */
    strong?: boolean
  }
</script>

<script lang="ts">
  import StimulusThumb, { anyPicture } from '../StimulusThumb.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { labelWidth, timeTicks } from './timeAxis'
  import TimeAxis from './TimeAxis.svelte'
  import MarkKey, { type KeyEntry } from './MarkKey.svelte'
  import { BAND, drawOccurrences, laneContext } from './lane'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * Recordings on one time axis, a row each: every person's on one
   * stimulus, or one person's on every stimulus. Each recording is a grey
   * band as long as it ran, and on it what the view is about (a channel's
   * occurrences, a type's segments, fixations, would-be intervals). A row
   * not recorded keeps its place with "not recorded". An optional headline
   * names what is shown where the left does not, a key shows each mark
   * once, the time axis is on top. The Events, Participants and Eye
   * movements pages and previews draw with it.
   */
  interface Props {
    /** The stimulus shown, its picture beside the headline where the study has pictures. */
    stimulus?: { id: number; name: string } | null
    title?: string | null
    sub?: string | null
    keys?: readonly KeyEntry[]
    countLabel?: string | null
    extent: number
    rows: readonly RecordingRow[]
  }

  let { stimulus = null, title = null, sub = null, keys = [], countLabel = null, extent, rows }: Props = $props()
  const { engine } = getGazePlotterSession()
  const tooltipAction = useTooltipAction()
  const pictures = $derived(stimulus !== null && anyPicture(engine))

  const ROW = 22
  const nameWidth = $derived(labelWidth(rows.map(r => r.name)))
  let width = $state(0)
  const ticks = $derived(timeTicks(extent))

  function paint(row: RecordingRow, w: number) {
    return (canvas: HTMLCanvasElement) => {
      if (w <= 0 || extent <= 0 || !row.recording) return
      const h = ROW
      const ctx = laneContext(canvas, w, h)
      if (!ctx) return
      const X = (ms: number) => (ms / extent) * w
      const { start, end } = row.recording
      ctx.fillStyle = BAND
      ctx.beginPath()
      ctx.roundRect(X(start), 2, Math.max(2, X(end) - X(start)), h - 4, 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'
      for (const t of ticks) if (t > start && t < end) ctx.fillRect(Math.round(X(t)), 2, 1, h - 4)
      const mid = h / 2
      for (const layer of row.layers) {
        if (layer.kind === 'occurrences') drawOccurrences(ctx, layer.spans, X, mid, layer.colour)
        else if (layer.kind === 'intervals') {
          ctx.fillStyle = layer.colour
          for (let i = 0; i < layer.spans.length; i += 2) {
            ctx.beginPath()
            ctx.roundRect(X(layer.spans[i]), mid - 5, Math.max(2, X(layer.spans[i + 1]) - X(layer.spans[i])), 10, 2)
            ctx.fill()
          }
        } else if (layer.kind === 'marks') {
          ctx.fillStyle = layer.colour
          const bw = layer.bold ? 3 : 1.5
          for (const t of layer.times) ctx.fillRect(X(t) - bw / 2, mid - 8, bw, 16)
        } else if (layer.kind === 'dots') {
          ctx.fillStyle = layer.colour
          for (const t of layer.times) {
            ctx.beginPath()
            ctx.arc(X(t), mid, 4, 0, Math.PI * 2)
            ctx.fill()
          }
        } else {
          const a = X(layer.from)
          const b = Math.max(a + 2, X(layer.to))
          const fade = ctx.createLinearGradient(a, 0, b, 0)
          fade.addColorStop(0, layer.colour)
          fade.addColorStop(1, 'rgba(255, 255, 255, 0)')
          ctx.globalAlpha = 0.45
          ctx.fillStyle = fade
          ctx.fillRect(a, mid - 5, b - a, 10)
          ctx.globalAlpha = 1
        }
      }
    }
  }
</script>

<div class="recordings" style:--label="{nameWidth}px" style:--count="{countLabel ? 56 : 0}px">
  <div class="head">
    {#if title}
      <div class="lead">
        {#if pictures && stimulus}<StimulusThumb stimulus={stimulus.id} name={stimulus.name} width={56} height={34} />{/if}
        <div class="what">
          <div class="title" use:tooltipAction={{ content: title, whenClipped: true }}>{title}</div>
          {#if sub}<div class="sub" use:tooltipAction={{ content: sub, whenClipped: true }}>{sub}</div>{/if}
        </div>
      </div>
    {/if}
    {#if keys.length > 0}
      <div class="keys"><MarkKey {keys} /></div>
    {/if}
    <div class="axis-row">
      <span></span>
      <TimeAxis {ticks} {extent} bind:width />
      {#if countLabel}<span class="count-head">{countLabel}</span>{/if}
    </div>
  </div>
  <div class="rows">
    {#each rows as row (row.id)}
      <div class="row">
        <span class="name" use:tooltipAction={{ content: row.name, whenClipped: true }}>{row.name}</span>
        <div class="lane">
          {#if row.recording}
            <canvas style:width="{width}px" style:height="{ROW}px" {@attach paint(row, width)} aria-hidden="true"></canvas>
          {:else}
            <span class="absent" class:problem={!!row.note} use:tooltipAction={{ content: row.note ?? '', disabled: !row.note, whenClipped: true }}>{row.note ?? 'not recorded'}</span>
          {/if}
        </div>
        {#if countLabel}<span class="count" class:strong={row.strong}>{row.count ?? ''}</span>{/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .recordings {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    padding: 12px 20px 0;
    box-sizing: border-box;
    color: var(--c-black);
  }
  .head {
    flex: none;
  }
  .lead {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .what {
    min-width: 0;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
  }
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .keys {
    margin-top: 12px;
  }
  .axis-row,
  .row {
    display: grid;
    grid-template-columns: var(--label) minmax(0, 1fr) var(--count);
    column-gap: 8px;
    align-items: center;
  }
  .axis-row {
    margin-top: 14px;
    height: 22px;
  }
  .count-head {
    justify-self: end;
    font-size: 11px;
    font-weight: 500;
    color: var(--c-darkgrey);
  }
  .rows {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    /* The scroller reaches the panel's edge: its thumb runs in the margin, never over the last column. */
    margin-right: -20px;
    padding-right: 20px;
    padding-bottom: 16px;
  }
  .row {
    height: 22px;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--c-darkgrey);
  }
  .lane {
    position: relative;
    height: 22px;
  }
  canvas {
    display: block;
  }
  .absent {
    position: absolute;
    left: 6px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 11.5px;
    color: var(--c-faint);
  }
  .absent.problem {
    right: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--c-warning);
  }
  .count {
    justify-self: end;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    color: var(--c-darkgrey);
  }
  .count.strong {
    font-weight: 600;
    color: var(--c-black);
  }
</style>
