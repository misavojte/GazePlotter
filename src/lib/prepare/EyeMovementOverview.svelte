<script lang="ts" module>
  /** One type's row: its colour and the category ids it gathers (itself and every type joined into it). */
  export interface ShareRow {
    id: number
    name: string
    colour: string
    ids: readonly number[]
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getAllParticipants } from '$lib/data/engine'
  import { eyeMovementTotalsFor, percentText, shareOf, typeShare } from '$lib/data/library/eyeMovementSummary'
  import type { ListView } from './kit/listView.svelte'
  import AlignedRows from './kit/AlignedRows.svelte'
  import TimeAxis from './kit/TimeAxis.svelte'
  import { median } from '$lib/metrics/core/numeric'
  import { BAND, LaneTip, laneContext } from './kit/lane'

  /**
   * Every eye-movement type, row for row with the list: a thin upright mark
   * per person at the share of their recorded time spent in that type, on
   * one axis from 0 to 100 % under the rows, and the median person's share
   * at the row's end. A recording mostly of one type (lost tracking, say)
   * stands apart from the rest. A type that is all of everyone's time says
   * so instead. On one stimulus, or (`stimulus` null) all of them.
   */
  interface Props {
    listView: ListView | null
    rows: readonly ShareRow[]
    stimulus: number | null
    /** Bumped when the data or a type's parts change. */
    version: number
  }

  let { listView, rows, stimulus, version }: Props = $props()
  const { engine } = getGazePlotterSession()

  const ROW = 32
  const MEDIAN_W = 56
  const TICKS = [0, 0.25, 0.5, 0.75, 1]

  /** Each row's people: their names and shares, in the dataset's participant order; the median share. */
  const shares = $derived.by(() => {
    void version
    const meta = engine.metadata
    const cells = untrack(() => engine.cells)
    if (!meta || !cells) return new Map<number, { names: string[]; values: Float64Array; median: number; all: boolean }>()
    const totals = eyeMovementTotalsFor(cells, meta.categories.partIds, stimulus)
    const people = getAllParticipants(engine).filter(p => typeShare(totals, [], p.id).totalMs > 0)
    return new Map(
      rows.map(row => {
        const values = Float64Array.from(people, p => {
          const s = typeShare(totals, row.ids, p.id)
          return shareOf(s.durationMs, s.totalMs)
        })
        return [row.id, { names: people.map(p => p.name), values, median: median([...values]), all: values.length > 0 && values.every(v => v >= 1) }] as const
      })
    )
  })

  /** Some type is not all of everyone's time: the axis and its key are needed. */
  const plotted = $derived(rows.some(r => !shares.get(r.id)?.all))

  function paint(row: ShareRow, w: number) {
    return (canvas: HTMLCanvasElement) => {
      const data = shares.get(row.id)
      if (!data || w <= 0) return
      const ctx = laneContext(canvas, w, ROW)
      if (!ctx) return
      ctx.fillStyle = BAND
      ctx.fillRect(0, ROW / 2 - 0.5, w, 1)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
      for (const t of TICKS) ctx.fillRect(Math.round(t * (w - 1)), ROW / 2 - 4, 1, 8)
      ctx.fillStyle = row.colour
      ctx.globalAlpha = data.values.length > 60 ? 0.45 : 0.75
      for (const v of data.values) ctx.fillRect(v * (w - 1.5), ROW / 2 - 7, 1.5, 14)
      ctx.globalAlpha = 1
    }
  }

  const tip = new LaneTip()

  /** The person nearest the pointer, in the tooltip above their mark. */
  function describe(event: PointerEvent, row: ShareRow) {
    const el = event.currentTarget
    const data = shares.get(row.id)
    if (!(el instanceof HTMLElement) || !data) return
    const box = el.getBoundingClientRect()
    const at = (event.clientX - box.left) / box.width
    let best = -1
    for (let i = 0; i < data.values.length; i++) if (best < 0 || Math.abs(data.values[i] - at) < Math.abs(data.values[best] - at)) best = i
    if (best < 0 || Math.abs(data.values[best] - at) * box.width > 6) return tip.hide()
    const v = data.values[best]
    tip.show(`${row.id}:${best}`, new DOMRect(box.left + v * (box.width - 1.5), box.top + box.height / 2 - 7, 1.5, 14), [
      { key: data.names[best], value: `${percentText(v)} of recorded time` },
    ])
  }
</script>

{#snippet head()}{/snippet}

{#snippet lane(row: ShareRow, width: number)}
  {@const data = shares.get(row.id)}
  <div class="lane">
    {#if data?.all}
      <span class="all">all recorded time</span>
    {:else}
      <canvas style:width="{Math.max(0, width - MEDIAN_W)}px" style:height="{ROW}px" onpointermove={e => describe(e, row)} onpointerleave={() => tip.hide()} {@attach paint(row, Math.max(0, width - MEDIAN_W))}></canvas>
      <span class="median">{data && data.values.length > 0 ? percentText(data.median) : ''}</span>
    {/if}
  </div>
{/snippet}

{#snippet foot()}
  {#if plotted}
  <div class="foot">
    <TimeAxis ticks={TICKS} extent={1} label={t => `${Math.round(t * 100)}`} unit="%" rule />
    <span class="median-head">Median</span>
  </div>
  <div class="caption">Each mark: one person's share of their recorded time</div>
  {/if}
{/snippet}

<AlignedRows {listView} {rows} {lane} {head} {foot} footHeight={plotted ? 52 : 0} />

<style>
  .lane {
    display: flex;
    align-items: center;
    height: 100%;
  }
  canvas {
    display: block;
    flex: none;
  }
  .median {
    flex: none;
    width: 56px;
    text-align: right;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    color: var(--c-darkgrey);
  }
  .all {
    padding-left: 2px;
    font-size: 11.5px;
    color: var(--c-darkgrey);
  }
  .foot {
    display: flex;
    padding-left: var(--names);
  }
  .median-head {
    flex: none;
    width: 56px;
    padding-top: 4px;
    text-align: right;
    font-size: 11px;
    font-weight: 500;
    color: var(--c-darkgrey);
  }
  .caption {
    padding: 2px 0 12px var(--names);
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
</style>
