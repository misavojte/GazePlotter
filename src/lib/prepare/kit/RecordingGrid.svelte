<script lang="ts" module>
  /** One person on one stimulus: their recording and the channel's occurrences on it (null: not recorded there). */
  export type GridCell = { recording: { start: number; end: number }; spans: Float64Array } | null
  export interface GridRow {
    id: number
    name: string
    cells: readonly GridCell[]
  }
</script>

<script lang="ts">
  import StimulusColumns from './StimulusColumns.svelte'
  import { labelWidth } from './timeAxis'
  import { useTooltipAction } from '$lib/tooltip'
  import { BAND, LaneTip, drawOccurrences, laneContext } from './lane'

  /**
   * One thing on every stimulus, person by person (an event channel, an
   * eye-movement type): in each cell that person's recording on that
   * stimulus as a grey band, as long as it ran, with every occurrence on
   * it. An empty band: recorded, never had it; no band: not recorded. The
   * stimuli are StimulusColumns' columns, past the edge they scroll sideways.
   */
  interface Props {
    title?: string | null
    sub?: string | null
    colour: string
    /** A cell's count in words, for its tooltip ("3 occurrences"). */
    counted: (n: number) => string
    stimuli: readonly { id: number; name: string; extent: number }[]
    rows: readonly GridRow[]
    /** Stimuli it never occurs on, named once under the grid. */
    absent: readonly string[]
  }

  let { title = null, sub = null, colour, counted, stimuli, rows, absent }: Props = $props()

  const COL = 200
  const GAP = 12
  const ROW = 24

  function paint(row: GridRow, width: number) {
    return (canvas: HTMLCanvasElement) => {
      const ctx = laneContext(canvas, width, ROW)
      if (!ctx) return
      row.cells.forEach((cell, k) => {
        const ext = stimuli[k].extent
        if (!cell || ext <= 0) return
        const X = (ms: number) => k * COL + (ms / ext) * (COL - GAP)
        ctx.fillStyle = BAND
        ctx.beginPath()
        ctx.roundRect(X(cell.recording.start), 3, Math.max(2, X(cell.recording.end) - X(cell.recording.start)), ROW - 6, 2)
        ctx.fill()
        drawOccurrences(ctx, cell.spans, X, ROW / 2, colour)
      })
    }
  }

  const tooltipAction = useTooltipAction()
  const tip = new LaneTip()

  /** The cell under the pointer, in the tooltip above it: its count and how long it ran. */
  function describe(event: PointerEvent, row: GridRow) {
    const el = event.currentTarget
    if (!(el instanceof HTMLElement)) return
    const box = el.getBoundingClientRect()
    const k = Math.floor((event.clientX - box.left) / COL)
    const s = stimuli[k]
    if (!s) return tip.hide()
    const cell = row.cells[k]
    const value = cell ? `${counted(cell.spans.length / 2)}, recorded for ${Math.round((cell.recording.end - cell.recording.start) / 1000)} s` : 'Not recorded'
    tip.show(`${row.id}:${k}`, new DOMRect(box.left + k * COL, box.top, COL - GAP, box.height), [{ key: `${row.name} on ${s.name}`, value }])
  }
</script>

{#snippet cells(row: GridRow, width: number)}
  <div class="cells" onpointermove={e => describe(e, row)} onpointerleave={() => tip.hide()} role="presentation">
    <canvas style:width="{width}px" style:height="{ROW}px" {@attach paint(row, width)} aria-hidden="true"></canvas>
    {#each row.cells as cell, k (k)}
      {#if !cell}<span class="absent" style:left="{k * COL + 4}px">not recorded</span>{/if}
    {/each}
  </div>
{/snippet}

{#snippet never()}
  <span class="never" use:tooltipAction={{ content: absent.join(', '), whenClipped: true }}>Never on {absent.join(', ')}</span>
{/snippet}

<div class="grid">
  {#if title}<div class="title" use:tooltipAction={{ content: title, whenClipped: true }}>{title}</div>{/if}
  {#if sub}<div class="sub" use:tooltipAction={{ content: sub, whenClipped: true }}>{sub}</div>{/if}
  <div class="columns">
    <StimulusColumns listView={null} {stimuli} {rows} {cells} key={absent.length > 0 ? never : undefined} column={COL} rowHeight={ROW} nameWidth={labelWidth(rows.map(r => r.name)) + 8} />
  </div>
</div>

<style>
  .grid {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    padding-top: 12px;
    box-sizing: border-box;
    color: var(--c-black);
  }
  /* The heading keeps its height however many rows follow; the rows scroll. */
  .title,
  .sub {
    flex: none;
    padding: 0 20px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
  }
  .sub {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .columns {
    flex: 1;
    min-height: 0;
  }
  .cells {
    position: relative;
    height: 100%;
  }
  canvas {
    display: block;
  }
  .absent {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    font-size: 11px;
    color: var(--c-faint);
    pointer-events: none;
  }
  .never {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
