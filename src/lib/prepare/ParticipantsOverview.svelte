<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimuli } from '$lib/data/engine'
  import { formatPlaybackTime } from '$lib/shared/format'
  import type { ListView } from './kit/listView.svelte'
  import StimulusColumns from './kit/StimulusColumns.svelte'
  import { timeLabel } from './kit/timeAxis'
  import { BAND, LaneTip, laneContext } from './kit/lane'
  import { recordingTable, type Recording } from '$lib/data/library/participantSummary'

  /**
   * The Participants library's right side while its list shows: who was
   * recorded on what, row for row with the list. A column per stimulus,
   * each drawn to its own scale from 0 to its latest recording end, written
   * under its name; in each cell the participant's recording on it as a grey
   * band from where it started to where it ended, so a late start, a short
   * recording and a missing one show. Not recorded: no band, "not recorded".
   */
  interface Props {
    listView: ListView | null
    participants: readonly { id: number; name: string }[]
  }

  let { listView, participants }: Props = $props()
  const { engine } = getGazePlotterSession()

  const COL = 132
  const PAD = 6
  const ROW = 32

  const table = $derived.by(() => {
    if (!engine.metadata) return null
    const stimuli = getStimuli(engine)
    const cells = untrack(() => engine.cells)
    if (!cells) return null
    const { recordings, extents } = recordingTable(
      cells,
      participants.map(p => p.id),
      stimuli.map(s => s.id)
    )
    const at = new Map(participants.map((p, k) => [p.id, recordings[k]] as const))
    return { stimuli: stimuli.map((s, i) => ({ id: s.id, name: s.name, scale: `${timeLabel(extents[i])} s` })), extents, at }
  })

  function paint(row: readonly (Recording | null)[], extents: readonly number[], w: number) {
    return (canvas: HTMLCanvasElement) => {
      const ctx = laneContext(canvas, w, ROW)
      if (!ctx) return
      ctx.fillStyle = BAND
      row.forEach((r, k) => {
        const extent = extents[k]
        if (!r || extent <= 0) return
        const X = (ms: number) => k * COL + PAD + (ms / extent) * (COL - 2 * PAD)
        ctx.beginPath()
        ctx.roundRect(X(r.start), 9, Math.max(2, X(r.end) - X(r.start)), ROW - 18, 2)
        ctx.fill()
      })
    }
  }

  const tip = new LaneTip()

  /** The cell under the pointer, in the tooltip above it: how long the recording ran. */
  function describe(event: PointerEvent, participant: { id: number; name: string }, row: readonly (Recording | null)[]) {
    const el = event.currentTarget
    if (!(el instanceof HTMLElement) || !table) return
    const box = el.getBoundingClientRect()
    const k = Math.floor((event.clientX - box.left) / COL)
    const s = table.stimuli[k]
    if (!s) return tip.hide()
    const r = row[k]
    tip.show(`${participant.id}:${k}`, new DOMRect(box.left + k * COL + PAD, box.top, COL - 2 * PAD, box.height), [
      { key: `${participant.name} on ${s.name}`, value: r ? formatPlaybackTime(r.end - r.start) : 'Not recorded' },
    ])
  }
</script>

{#snippet cells(participant: { id: number; name: string }, width: number)}
  {#if table}
    {@const row = table.at.get(participant.id) ?? []}
    <div class="cells" role="presentation" onpointermove={e => describe(e, participant, row)} onpointerleave={() => tip.hide()}>
      <canvas style:width="{width}px" style:height="{ROW}px" {@attach paint(row, table.extents, width)} aria-hidden="true"></canvas>
      {#each row as r, k (k)}
        {#if !r}<span class="absent" style:left="{k * COL + PAD}px">not recorded</span>{/if}
      {/each}
    </div>
  {/if}
{/snippet}

{#if table}
  <StimulusColumns {listView} stimuli={table.stimuli} rows={participants} {cells} column={COL} />
{/if}

<style>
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
</style>
