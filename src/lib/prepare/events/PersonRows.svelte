<script lang="ts" module>
  /** One person's row: their recording on the stimulus, the event on it, and its count. */
  export interface PersonRow {
    id: number
    name: string
    /** Their recording in ms from the stimulus's onset; null when they have occurrences without one. */
    recording: { start: number; end: number } | null
    /** The event, `[start, end, ...]` in ms: an instant a thin mark, a lasting one a bar as long as it lasted. */
    spans: Float64Array
    /** Moments drawn as warnings (a start or an end that pairs with nothing), in ms. */
    warnings?: Float64Array
    count: number
  }

  /** A line under the rows: who is not drawn, and why. */
  export interface PersonNote {
    label: string
    text: string
    warn?: boolean
  }
</script>

<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  import { count } from '$lib/data/library/format'
  import TimeAxis from '../kit/TimeAxis.svelte'
  import { timeTicks } from '../kit/timeAxis'
  import { BAND, laneContext } from '../kit/lane'

  /**
   * One event on one stimulus, person by person (E3, and the pairing
   * task's preview T1): each person a row with their recording as a grey
   * band, the event on it in its colour, warnings in amber, and how many times
   * on the right. One time axis under the rows; then a line for each group
   * of people the rows leave out, with their names. Inside the kit's
   * Figure: the words are the caller's.
   */
  interface Props {
    rows: readonly PersonRow[]
    extent: number
    /** The count column's head ("Times"). */
    countLabel: string
    /** Lines under the rows; one with no names (a count of 0) is left out. */
    notes: readonly PersonNote[]
    /** The event's colour, as the plots draw it; the Events colour for an event not made yet. */
    color: string
  }

  let { rows, extent, countLabel, notes, color }: Props = $props()
  const tooltipAction = useTooltipAction()
  const ticks = $derived(timeTicks(extent))
  let width = $state(0)
  const ROW_H = 12

  /** The colours a canvas cannot read itself: `color` resolved through CSS (a token or a hex), and the warning token. */
  function colours(canvas: HTMLCanvasElement) {
    canvas.style.color = color
    const css = getComputedStyle(canvas)
    return { event: css.color, warning: css.getPropertyValue('--c-warning').trim() }
  }

  function paint(row: PersonRow, w: number) {
    return (canvas: HTMLCanvasElement) => {
      if (w <= 0 || extent <= 0) return
      const ctx = laneContext(canvas, w, ROW_H)
      if (!ctx) return
      const ink = colours(canvas)
      const X = (ms: number) => (ms / extent) * w
      if (row.recording) {
        ctx.fillStyle = BAND
        ctx.fillRect(X(row.recording.start), 0, Math.max(1, X(row.recording.end) - X(row.recording.start)), ROW_H)
      }
      ctx.fillStyle = ink.event
      for (let i = 0; i < row.spans.length; i += 2) {
        const a = X(row.spans[i])
        ctx.fillRect(a, 0, Math.max(2, X(row.spans[i + 1]) - a), ROW_H)
      }
      if (!row.warnings) return
      ctx.fillStyle = ink.warning
      for (const t of row.warnings) ctx.fillRect(X(t) - 1, 0, 3, ROW_H)
    }
  }
</script>

<div class="rows">
  <span></span>
  <span></span>
  <span class="head">{countLabel}</span>
  {#each rows as row (row.id)}
    <span class="name" use:tooltipAction={{ content: row.name, whenClipped: true }}>{row.name}</span>
    <canvas style:width="{width}px" style:height="{ROW_H}px" {@attach paint(row, width)} aria-hidden="true"></canvas>
    <span class="count">{count(row.count)}</span>
  {/each}
  <span></span>
  <TimeAxis {ticks} {extent} rule bind:width />
  <span></span>
</div>

<div class="notes">
  {#each notes.filter(n => n.text !== '') as note, i (i)}
    {@const line = `${note.label} ${note.text}`}
    <p class="note" use:tooltipAction={{ content: line, whenClipped: true }}>
      <span class="label" class:warn={note.warn}>{note.label}</span>
      {note.text}
    </p>
  {/each}
</div>

<style>
  .rows {
    display: grid;
    grid-template-columns: 184px minmax(0, 1fr) 56px;
    column-gap: 12px;
    row-gap: 6px;
    align-items: center;
  }
  .head {
    font-size: 11px;
    line-height: 14px;
    color: var(--c-darkgrey);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: 12px;
  }
  canvas {
    display: block;
  }
  .count {
    font-size: var(--text-sm);
    line-height: 12px;
    font-variant-numeric: tabular-nums;
  }
  .notes {
    display: flex;
    flex-direction: column;
    margin-top: 14px;
  }
  .note {
    margin: 0;
    height: 20px;
    line-height: 20px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
  .label {
    font-weight: 600;
    color: var(--c-black);
  }
  .label.warn {
    color: var(--c-warning);
  }
  @container library (max-width: 640px) {
    .rows {
      grid-template-columns: 96px minmax(0, 1fr) 48px;
      column-gap: 8px;
    }
  }
</style>
