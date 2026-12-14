<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  import type { ListView } from '../kit/listView.svelte'
  import AlignedRows from '../kit/AlignedRows.svelte'
  import StimulusThumb, { anyPicture } from '../StimulusThumb.svelte'
  import { timeLabel, timeTicks } from '../kit/timeAxis'
  import TimeAxis from '../kit/TimeAxis.svelte'
  import MarkKey from '../kit/MarkKey.svelte'
  import { laneContext } from '../kit/lane'
  import { getGazePlotterSession } from '$lib/session'
  import type { StimulusTimelineRow as TimelineRow } from '../eventSummary'

  /**
   * Every occurrence of every channel along one stimulus, row for row with
   * the list on the left: an instant a thin mark, a duration a faint bar,
   * many together reading darker. Behind them the recordings' length: a
   * heavier grey while everyone still records, lighter as recordings end.
   * One time axis under the rows.
   */
  interface Props {
    /** The list beside it, row for row; null where no list stands beside it (a task's preview): then it names its own rows. */
    listView: ListView | null
    stimulus: { id: number; name: string }
    /** Every recording on the stimulus, start and end in ms. */
    recordings: readonly { start: number; end: number }[]
    extent: number
    rows: readonly TimelineRow[]
    /** Opens a row's event: each lane is then a button. */
    onrow?: (id: number) => void
  }

  let { listView, stimulus, recordings, extent, rows, onrow }: Props = $props()
  const tooltipAction = useTooltipAction()

  const { engine } = getGazePlotterSession()
  /** A picture slot only where the study has pictures at all; a placeholder where this stimulus lacks one. */
  const pictures = $derived(anyPicture(engine))
  const BAND = [223, 229, 236]
  const ROW = 32
  const ticks = $derived(timeTicks(extent))
  /** The background in steps: from each recording's end, one fewer still records. */
  const bands = $derived.by(() => {
    if (recordings.length === 0 || extent <= 0) return []
    const cuts = [...new Set([0, ...recordings.map(r => r.end).filter(e => e < extent), extent])].sort((a, b) => a - b)
    return cuts.slice(0, -1).map((a, i) => ({ from: a, to: cuts[i + 1], running: recordings.filter(r => r.end > a && r.start < cuts[i + 1]).length }))
  })
  const sub = $derived(`Every occurrence along ${timeLabel(extent)} s, ${recordings.length} ${recordings.length === 1 ? 'recording' : 'recordings'}`)
  const alpha = $derived(recordings.length > 60 ? 0.12 : recordings.length > 25 ? 0.2 : 0.32)

  function paint(row: TimelineRow, w: number) {
    return (canvas: HTMLCanvasElement) => {
      if (w <= 0 || extent <= 0) return
      const h = ROW
      const ctx = laneContext(canvas, w, h)
      if (!ctx) return
      const X = (ms: number) => (ms / extent) * w
      for (const b of bands) {
        if (b.running === 0) continue
        ctx.fillStyle = `rgba(${BAND[0]}, ${BAND[1]}, ${BAND[2]}, ${0.25 + (0.75 * b.running) / recordings.length})`
        ctx.fillRect(X(b.from), 0, X(b.to) - X(b.from) + 0.5, h)
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      for (const t of ticks) if (t > 0) ctx.fillRect(Math.round(X(t)), 0, 1, h)
      ctx.fillRect(0, h - 1, w, 1)
      if (!row.spans) return
      ctx.fillStyle = row.colour
      for (let i = 0; i < row.spans.length; i += 2) {
        const a = X(row.spans[i])
        const len = X(row.spans[i + 1]) - a
        if (len < 1.5) {
          ctx.globalAlpha = alpha
          ctx.fillRect(a, h / 2 - 10, 1.4, 20)
        } else {
          ctx.globalAlpha = alpha * 0.5
          ctx.fillRect(a, h / 2 - 6, len, 12)
        }
      }
      ctx.globalAlpha = 1
    }
  }
</script>

{#snippet head()}
  {#if pictures}<StimulusThumb stimulus={stimulus.id} name={stimulus.name} width={48} height={28} />{/if}
  <div class="what">
    <div class="title" use:tooltipAction={{ content: stimulus.name, whenClipped: true }}>{stimulus.name}</div>
    <div class="sub" use:tooltipAction={{ content: sub, whenClipped: true }}>{sub}</div>
  </div>
{/snippet}

{#snippet lane(row: TimelineRow, width: number)}
  <canvas style:width="{width}px" style:height="{ROW}px" {@attach paint(row, width)} aria-hidden="true"></canvas>
  {#if !row.spans}<span class="absent">not on {stimulus.name}</span>{/if}
  {#if onrow}<button type="button" class="open" aria-label="Open {row.name} in Events" use:tooltipAction={{ content: `Open ${row.name} in Events` }} onclick={() => onrow(row.id)}></button>{/if}
{/snippet}

{#snippet foot()}
  <div class="foot">
    <TimeAxis {ticks} {extent} rule />
    <div class="key">
      <MarkKey
        keys={[
          { shape: 'band', colour: 'linear-gradient(90deg, rgb(223 229 236) 45%, rgb(223 229 236 / 0.45) 45%)', label: 'grey: recordings still running, lighter as they end' },
          { shape: 'mark', colour: 'color-mix(in srgb, var(--c-black) 50%, transparent)', label: 'one occurrence; many together read darker' },
        ]}
      />
    </div>
  </div>
{/snippet}

<AlignedRows {listView} {rows} {lane} {head} {foot} footHeight={56} />

<style>
  .what {
    min-width: 0;
    margin-left: 10px;
  }
  .what:first-child {
    margin-left: 0;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    font-weight: 600;
  }
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .foot {
    padding-left: var(--names);
    background: color-mix(in srgb, var(--c-lightgrey) 50%, var(--c-white));
  }
  canvas {
    display: block;
  }
  /* The whole lane opens its event; the pointer says so, the lane stays as drawn. */
  .open {
    position: absolute;
    inset: 0;
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
  }
  .open:hover {
    background: rgb(0 0 0 / 0.04);
  }
  .open:focus-visible {
    outline: 2px solid var(--c-brand);
    outline-offset: -2px;
  }
  .absent {
    position: absolute;
    left: 8px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 11px;
    color: var(--c-faint);
  }
  .key {
    padding: 8px 0 16px;
  }
</style>
