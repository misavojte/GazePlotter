<script lang="ts">
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import type { CellView } from '$lib/data/engine/cellView'
  import { FIXATION_CATEGORY_ID } from '$lib/data/types'
  import { count } from '$lib/data/library/format'
  import { eyeMovementTotalsFor, gapSpans, gapSpansOver, lengthsOf, percentText, segmentSpans, segmentSpansOver, shareOf, typeShare } from '$lib/data/library/eyeMovementSummary'
  import { formatDuration } from '$lib/shared/format'
  import { timeLabel } from './kit/timeAxis'
  import { useTooltipAction } from '$lib/tooltip'
  import PaneTable, { type PaneTableRow } from '$lib/workspace/pane/PaneTable.svelte'
  import Figure from './kit/Figure.svelte'
  import TimeAxis from './kit/TimeAxis.svelte'
  import { laneContext } from './kit/lane'
  import { timeTicks } from './kit/timeAxis'

  /** One eye-movement type: its colour and the category ids it gathers (itself and every type joined into it). */
  interface Type {
    id: number
    name: string
    colour: string
    ids: readonly number[]
  }

  /**
   * What a recording is made of, for someone new to eye tracking: the first
   * ten seconds of one recording as a strip coloured by type, with the
   * recorded time no segment covers in grey, each type the strip shows named
   * once above its longest block that has room (no legend: a type the strip
   * lacks is not named), stepped from the recording in
   * the middle by its share of time in fixations to any other with the
   * arrows; under it a table of every type over all recordings: how many,
   * how long the median one lasts (each person's median, then theirs), its
   * share of all recorded time and the lowest and highest share of one
   * recording. The gaps are a row of their own: recorded time is never
   * hidden. On one stimulus, or (`scope` null) all of them.
   */
  interface Props {
    cells: CellView
    /** Category ids `0 .. typeCount - 1`. */
    typeCount: number
    types: readonly Type[]
    /** The participants, in study order. */
    order: readonly number[]
    stimuli: readonly { id: number; name: string }[]
    scope: number | null
    nameOf: (participant: number) => string
    /** Who classified the eye movements, after "classified by"; null without any. */
    classified: string | null
    /** A Join's preview: its title, and what the join does, said before the rest of the lead. */
    joining?: { title: string; said: string }
  }

  let { cells, typeCount, types, order, stimuli, scope, nameOf, classified, joining }: Props = $props()
  const tooltipAction = useTooltipAction()

  const STRIP_MS = 10_000
  const STRIP_H = 40
  const GAPS = 'Gaps'
  /** One gap, as a tag on the strip and the key name it. */
  const GAP_TAG = 'Gap'

  const scopeStimuli = $derived(scope === null ? stimuli.map(s => s.id) : [scope])
  const where = $derived(scope === null ? 'all stimuli' : (stimuli.find(s => s.id === scope)?.name ?? ''))
  const fixation = $derived(types.find(t => t.ids.includes(FIXATION_CATEGORY_ID)) ?? null)

  /** Every recorded participant's share of time in each type and in gaps; the type rows and the gap row of the table. */
  const table = $derived.by(() => {
    const totals = eyeMovementTotalsFor(cells, typeCount, scope)
    const recorded = order.filter(p => totals.recordedMs[p] > 0)
    const recordedMs = recorded.reduce((sum, p) => sum + totals.recordedMs[p], 0)
    const row = (name: string, swatch: string, durationOf: (p: number) => number, lengths: ReturnType<typeof lengthsOf>) => {
      const shares = recorded.map(p => shareOf(durationOf(p), totals.recordedMs[p]))
      const total = recorded.reduce((sum, p) => sum + durationOf(p), 0)
      const low = Math.min(...shares)
      const high = Math.max(...shares)
      return {
        name,
        swatch,
        shares,
        cells: [name, count(lengths.all.length), lengths.all.length > 0 ? formatDuration(lengths.median) : 'none', percentText(shareOf(total, recordedMs)), low === high ? percentText(low) : `${percentText(low)} to ${percentText(high)}`],
      }
    }
    const rows = types.map(t => row(t.name, t.colour, p => typeShare(totals, t.ids, p).durationMs, lengthsOf(recorded, p => segmentSpansOver(cells, scopeStimuli, p, t.ids))))
    const gapLengths = new Map<number, number>()
    const gaps = lengthsOf(recorded, p => {
      const spans = gapSpansOver(cells, scopeStimuli, p)
      let ms = 0
      for (let i = 0; i < spans.length; i += 2) ms += spans[i + 1] - spans[i]
      gapLengths.set(p, ms)
      return spans
    })
    const gapRow = row(GAPS, 'var(--c-midgrey)', p => gapLengths.get(p) ?? 0, gaps)
    // The recording with the most gaps, by share of its time.
    let most = -1
    for (let i = 0; i < recorded.length; i++) if (gapRow.shares[i] > 0 && (most < 0 || gapRow.shares[i] > gapRow.shares[most])) most = i
    // Recordings by their share of time in fixations, least first; ties keep the study's order.
    const fixationShare = new Map(recorded.map(p => [p, fixation ? shareOf(typeShare(totals, fixation.ids, p).durationMs, totals.recordedMs[p]) : 0]))
    const ranked = [...recorded].sort((a, b) => (fixationShare.get(a) ?? 0) - (fixationShare.get(b) ?? 0))
    return {
      recorded,
      ranked,
      rows: [...rows, gapRow].map((r): PaneTableRow => ({ cells: r.cells, swatch: r.swatch })),
      mostGaps: most < 0 ? null : { name: nameOf(recorded[most]), share: gapRow.shares[most] },
    }
  })

  const middle = $derived(Math.floor((table.ranked.length - 1) / 2))
  /** The recording shown, by its place among the ranked ones; null: the middle one. */
  let picked = $state<number | null>(null)
  const at = $derived(Math.min(table.ranked.length - 1, picked ?? middle))

  function step(by: -1 | 1) {
    const n = table.ranked.length
    if (n > 0) picked = (at + by + n) % n
  }

  /** The strip: the recording's first ten seconds on its stimulus (on All stimuli, the first it was recorded on). */
  const strip = $derived.by(() => {
    if (at < 0) return null
    const p = table.ranked[at]
    const s = scopeStimuli.find(id => cells.recording(id, p) >= 0)
    if (s === undefined) return null
    const lengthMs = cells.sectionEndUs(s, p) / 1000
    return {
      participant: p,
      stimulus: scope === null ? (stimuli.find(x => x.id === s)?.name ?? '') : null,
      extent: Math.min(STRIP_MS, lengthMs),
      whole: lengthMs <= STRIP_MS,
      layers: types.map(t => ({ name: t.name, colour: t.colour, spans: segmentSpans(cells, s, p, t.ids) })),
      gaps: gapSpans(cells, s, p),
    }
  })

  const placeWords = $derived.by(() => {
    const n = table.ranked.length
    if (at === middle) return n % 2 === 1 ? `the middle of the ${count(n)} by time in fixations` : `one of the middle two of the ${count(n)} by time in fixations`
    return `${count(at + 1)} of ${count(n)} by time in fixations, counted from the least`
  })
  const span = $derived(strip ? `${strip.stimulus ? `on ${strip.stimulus}, ` : ''}${strip.whole ? `all ${formatDuration(strip.extent)}` : 'first 10 s'}` : '')

  let width = $state(0)
  const ticks = $derived(strip ? timeTicks(strip.extent, 10) : [])

  /** Rough width of a tag at the small text size, per character, and the room kept between two tags. */
  const TAG_CHAR_PX = 6.8
  const TAG_GAP_PX = 12
  /** Each type the strip shows (the gaps too), named once with that block's length, at its longest block whose tag does not run into another. */
  const tags = $derived.by(() => {
    if (!strip || width <= 0 || !(strip.extent > 0)) return []
    const extent = strip.extent
    const named = [...strip.layers.map(l => ({ name: l.name, spans: l.spans })), { name: GAP_TAG, spans: strip.gaps }]
    const taken: [number, number][] = []
    const out: { name: string; length: string; tick: number; at: number }[] = []
    for (const { name, spans } of named) {
      const blocks: [number, number][] = []
      for (let i = 0; i < spans.length; i += 2) {
        const a = Math.max(0, spans[i])
        const b = Math.min(extent, spans[i + 1])
        if (b > a) blocks.push([a, b])
      }
      blocks.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))
      for (const [a, b] of blocks) {
        // Short, as the time axis writes it: "100 ms", "1.7 s".
        const length = b - a < 1000 ? `${Math.round(b - a)} ms` : `${timeLabel(b - a)} s`
        const half = ((name.length + length.length + 1) * TAG_CHAR_PX) / 2
        const tick = (((a + b) / 2) / extent) * width
        const at = Math.max(half, Math.min(width - half, tick))
        if (taken.some(([l, r]) => at - half < r + TAG_GAP_PX && at + half > l - TAG_GAP_PX)) continue
        taken.push([at - half, at + half])
        out.push({ name, length, tick, at })
        break
      }
    }
    return out
  })

  function paint(view: NonNullable<typeof strip>, w: number) {
    return (canvas: HTMLCanvasElement) => {
      if (w <= 0 || !(view.extent > 0)) return
      const ctx = laneContext(canvas, w, STRIP_H)
      if (!ctx) return
      const X = (ms: number) => (Math.min(view.extent, Math.max(0, ms)) / view.extent) * w
      const fill = (spans: Float64Array, colour: string) => {
        ctx.fillStyle = colour
        for (let i = 0; i < spans.length; i += 2) {
          if (spans[i] >= view.extent || spans[i + 1] <= 0) continue
          const a = X(spans[i])
          ctx.fillRect(a, 0, Math.max(0.6, X(spans[i + 1]) - a), STRIP_H)
        }
      }
      fill(view.gaps, getComputedStyle(canvas).getPropertyValue('--c-midgrey').trim() || '#cdcfd9')
      for (const layer of view.layers) fill(layer.spans, layer.colour)
    }
  }

  const lead = $derived(`${joining ? `${joining.said} ` : ''}${classified ? `Classified by ${classified}, on ${where}.` : `On ${where}.`}`)
  const key = $derived.by(() => {
    const words = [`Share of time: of all recorded time on ${scope === null ? 'every stimulus' : 'this stimulus'}; the range runs from the recording with the least to the one with the most.`, `${GAP_TAG}: recorded time that no segment covers.`]
    if (table.mostGaps) words.push(`Most in ${table.mostGaps.name}, ${percentText(table.mostGaps.share)} of its time.`)
    const missing = order.length - table.recorded.length
    if (missing > 0) words.push(`${count(missing)} of ${count(order.length)} ${order.length === 1 ? 'person has' : 'people have'} no recording ${scope === null ? 'at all' : 'on this stimulus'}.`)
    return words.join(' ')
  })
</script>

<Figure title={joining?.title ?? 'What a recording is made of'} {lead} {key}>
  {#if strip}
    <div class="who">
      <button type="button" class="arrow" aria-label="Previous recording" use:tooltipAction={{ content: 'Previous recording' }} onclick={() => step(-1)}><ChevronLeft size={16} /></button>
      <span class="name" use:tooltipAction={{ content: nameOf(strip.participant), whenClipped: true }}>{nameOf(strip.participant)}</span>
      <button type="button" class="arrow" aria-label="Next recording" use:tooltipAction={{ content: 'Next recording' }} onclick={() => step(1)}><ChevronRight size={16} /></button>
      <span class="place" use:tooltipAction={{ content: `${placeWords}, ${span}`, whenClipped: true }}>{placeWords}, {span}</span>
    </div>
    <div class="strip" bind:clientWidth={width}>
      <div class="tags">
        {#each tags as tag (tag.name)}
          <span class="tag" style:left="{tag.at}px"><b>{tag.name}</b> {tag.length}</span>
          <span class="tick" style:left="{tag.tick}px" aria-hidden="true"></span>
        {/each}
      </div>
      <canvas style:width="{width}px" style:height="{STRIP_H}px" {@attach paint(strip, width)} aria-label="The eye movements of {nameOf(strip.participant)}, {span}"></canvas>
      <TimeAxis {ticks} extent={strip.extent} rule />
    </div>
  {:else}
    <p class="none">No recording {scope === null ? 'in this study' : 'on this stimulus'}.</p>
  {/if}
  {#if table.recorded.length > 0}
    <div class="table">
      <PaneTable label="Eye movement types" columns={[`All ${count(table.recorded.length)} ${table.recorded.length === 1 ? 'recording' : 'recordings'}`, 'Count', 'Median length', 'Share of time', 'Range across recordings']} groups={[{ rows: table.rows }]} />
    </div>
  {/if}
</Figure>

<style>
  .who {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    font-size: var(--text-md);
  }
  .arrow {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: var(--rounded);
    background: none;
    color: var(--c-black);
    cursor: pointer;
  }
  .arrow:hover {
    background: var(--c-well-hover);
  }
  .name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .place {
    flex: 1 1 0;
    min-width: 0;
    margin-left: 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--c-darkgrey);
  }
  .strip {
    margin-top: 10px;
  }
  canvas {
    display: block;
    margin-bottom: 6px;
  }
  .tags {
    position: relative;
    height: 30px;
  }
  .tag {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    white-space: nowrap;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .tag b {
    font-weight: 600;
    color: var(--c-black);
  }
  .tick {
    position: absolute;
    top: 19px;
    width: 1px;
    height: 11px;
    background: var(--c-black);
  }
  .table {
    margin-top: 30px;
  }
  .none {
    margin: 0;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
</style>
