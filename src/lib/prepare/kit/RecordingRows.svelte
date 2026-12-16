<script lang="ts" module>
  /** One recording: a person's on a stimulus, or a stimulus of one person. */
  export interface RecordingRow {
    id: number
    name: string
    /** Null: not recorded. */
    recording: { start: number; end: number } | null
    /** Without a recording: why, in amber, in place of "not recorded" (a problem). */
    note?: string | null
    /** Its fixations, `[start, end, ...]`. */
    spans: Float64Array | null
    /** The value in the count column. */
    count?: number | null
    /** Bold in the count column: nothing at all, or far from the rest. */
    strong?: boolean
  }
</script>

<script lang="ts">
  import { labelWidth, timeTicks } from './timeAxis'
  import TimeAxis from './TimeAxis.svelte'
  import { BAND, drawOccurrences, laneContext } from './lane'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * Recordings on one time axis, a row each. Each recording is a grey band
   * as long as it ran, with its fixations on it. A row not recorded keeps
   * its place with "not recorded". An optional headline names what is shown
   * where the left does not; the time axis is on top.
   */
  interface Props {
    title?: string | null
    countLabel: string
    extent: number
    rows: readonly RecordingRow[]
  }

  let { title = null, countLabel, extent, rows }: Props = $props()
  const tooltipAction = useTooltipAction()

  const ROW = 22
  const SPAN_COLOUR = 'rgba(30, 41, 59, 0.72)'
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
      if (row.spans) drawOccurrences(ctx, row.spans, X, h / 2, SPAN_COLOUR)
    }
  }
</script>

<div class="recordings" style:--label="{nameWidth}px" style:--count="56px">
  <div class="head">
    {#if title}
      <div class="title" use:tooltipAction={{ content: title, whenClipped: true }}>{title}</div>
    {/if}
    <div class="axis-row">
      <span></span>
      <TimeAxis {ticks} {extent} bind:width />
      <span class="count-head">{countLabel}</span>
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
        <span class="count" class:strong={row.strong}>{row.count ?? ''}</span>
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
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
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
