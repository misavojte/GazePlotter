<script lang="ts">
  import { count } from '$lib/data/library/format'
  import type { Lengths } from '$lib/data/library/eyeMovementSummary'
  import { formatDuration } from '$lib/shared/format'
  import Figure from './kit/Figure.svelte'

  /**
   * How long one eye-movement type lasts, for someone new to eye tracking:
   * a linear histogram of every segment's length from 0, each bar a whole
   * number of sample periods when the study has one rate (3 samples, 25 ms,
   * at 120 Hz), so no bar holds more possible lengths than another; the
   * longest few in one bar past the axis with their count. The classifier's
   * shortest fixation is a grey band ("under 60 ms: not a fixation for
   * I-VT") when the type gathers fixations, the median a dashed line. Under
   * it a dot per person at their own median length, the lowest named. The
   * axis reaches the 95th percentile rounded up to 100, 200, 500 ms and on,
   * so a saccade's few dozen ms and a fixation's few hundred both read.
   */
  interface Props {
    name: string
    colour: string
    lengths: Lengths
    /** The people with a recording here, and all of them. */
    recorded: number
    people: number
    /** "on Map" or "on all stimuli". */
    where: string
    /** Who classified the eye movements, after "classified by"; null without any. */
    classified: string | null
    /** The classifier's shortest fixation, when this type gathers its fixations. */
    minimum: { ms: number; method: string } | null
    /** The study's sampling rates, distinct, ascending. */
    rates: readonly number[]
    nameOf: (participant: number) => string
  }

  let { name, colour, lengths, recorded, people, where, classified, minimum, rates, nameOf }: Props = $props()

  /** The name inside a sentence: a plain capitalised word in lower case ("fixation"), any other name as it is. */
  const word = $derived(/^[A-Z][a-z]*( [a-z]+)*$/.test(name) ? name.toLowerCase() : name)
  const n = $derived(lengths.all.length)
  const binLabel = (ms: number) => `${+ms.toFixed(1)}`

  const TOP = 10
  const PLOT_H = 230
  const LEFT = 40
  const RIGHT = 40
  const EXTENTS = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 60_000, 120_000, 300_000]
  const BINS = 40

  /** The axis, its bins and their counts, and what lies past it. */
  const histogram = $derived.by(() => {
    const all = lengths.all
    const p95 = all.length > 0 ? all[Math.min(all.length - 1, Math.floor(all.length * 0.95))] : 0
    const extent = EXTENTS.find(e => e >= p95) ?? EXTENTS[EXTENTS.length - 1]
    const period = rates.length === 1 ? 1000 / rates[0] : null
    const samples = period === null ? null : Math.max(1, Math.round(extent / BINS / period))
    const bin = period === null || samples === null ? extent / BINS : samples * period
    // On the sample lattice, edges sit half a period below each whole number of samples, so a length a hair off a whole period lands in one bar.
    const offset = period === null ? 0 : period / 2
    const bins = Math.ceil((extent + offset) / bin)
    const end = bins * bin - offset
    const counts = new Uint32Array(bins)
    let over = 0
    for (const ms of all) {
      const i = Math.floor((ms + offset) / bin)
      if (i >= bins) over++
      else counts[Math.max(0, i)]++
    }
    let high = over
    for (const c of counts) if (c > high) high = c
    const step = niceStep(high)
    const top = Math.max(step, Math.ceil(high / step) * step)
    return { end, bin, offset, period, counts, over, top, step, samples, axis: axisTicks(end) }
  })

  /** A round step for a count axis of three to five lines. */
  function niceStep(high: number): number {
    if (high <= 4) return 1
    const raw = high / 4
    const pow = 10 ** Math.floor(Math.log10(raw))
    return [1, 2, 5, 10].map(m => m * pow).find(s => s >= raw) ?? 10 * pow
  }

  /** Round ms ticks from 0, at most six. */
  function axisTicks(end: number): number[] {
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]
    const step = steps.find(s => end / s <= 5) ?? steps[steps.length - 1]
    return Array.from({ length: Math.floor(end / step + 1e-9) + 1 }, (_, i) => i * step)
  }

  let width = $state(0)
  const plotW = $derived(Math.max(0, width - LEFT - RIGHT))
  const X = (ms: number) => LEFT + (Math.min(histogram.end, Math.max(0, ms)) / histogram.end) * plotW
  const Y = (c: number) => TOP + PLOT_H - (c / histogram.top) * PLOT_H
  const barW = $derived(Math.max(1, Math.min(14, (histogram.bin / histogram.end) * plotW - 2)))
  const overX = $derived(width - 12)

  const yTicks = $derived(Array.from({ length: Math.floor(histogram.top / histogram.step) + 1 }, (_, i) => i * histogram.step))
  const median = $derived(lengths.median)
  const medianX = $derived(median >= histogram.end ? overX : X(median))
  const medianRight = $derived(medianX > width - 120)

  /** Each person's median, placed (past the axis: at the bar past it), lowest first. */
  const dots = $derived(
    lengths.people.map((p, i) => ({ ...p, x: p.median >= histogram.end ? overX : X(p.median), y: 24 + (((i * 7) % 11) - 5) }))
  )
  const lowest = $derived(lengths.people.reduce<Lengths['people'][number] | null>((low, p) => (low === null || p.median < low.median ? p : low), null))
  const lowestX = $derived(lowest ? Math.min(width - 70, Math.max(LEFT + 50, lowest.median >= histogram.end ? overX : X(lowest.median))) : 0)

  const rateWords = $derived(rates.length === 0 ? '' : ` Recorded at ${rates.length === 1 ? rates[0] : `${rates.slice(0, -1).join(', ')} and ${rates[rates.length - 1]}`} Hz.`)
  const lead = $derived(`${count(n)} ${word} ${n === 1 ? 'segment' : 'segments'} of ${count(lengths.people.length)} ${lengths.people.length === 1 ? 'person' : 'people'} ${where}${classified ? `, classified by ${classified}` : ''}.${rateWords}`)
  const binWords = $derived(
    `${binLabel(histogram.bin)} ms${histogram.samples === null ? '' : `, ${histogram.samples} ${histogram.samples === 1 ? 'sample' : 'samples'} at ${rates[0]} Hz`}`
  )
  /** The lengths bar `i` holds: on the sample lattice its whole numbers of samples, else its span. */
  function binRange(i: number): string {
    const { bin, period } = histogram
    const last = period === null ? (i + 1) * bin : (i + 1) * bin - period
    return last - i * bin < 0.05 ? `${binLabel(i * bin)} ms` : `${binLabel(i * bin)} to ${binLabel(last)} ms`
  }
  const caption = $derived(`Length in ms; each bar counts the segments in ${binWords}`)
  const key = $derived.by(() => {
    const none = recorded - lengths.people.length
    const words = [`Dashed line: the median of the people's medians below.`]
    if (none > 0) words.push(`${count(none)} recorded ${none === 1 ? 'person has' : 'people have'} no ${word} segment ${where}.`)
    if (people > recorded) words.push(`${count(people - recorded)} of ${count(people)} ${people === 1 ? 'person was' : 'people were'} not recorded ${where}.`)
    return words.join(' ')
  })
</script>

<Figure title="How long each {word} lasts" {lead} {key}>
  {#if n === 0}
    <p class="none">No {word} segment {where}.</p>
  {:else}
    <div class="plot" bind:clientWidth={width}>
      {#if width > 0}
        {const h = $derived(histogram)}
        <svg {width} height="290" role="img" aria-label="Histogram of {word} lengths, median {formatDuration(median)}">
          {#each yTicks as t (t)}
            <line x1={LEFT} x2={width - RIGHT} y1={Y(t)} y2={Y(t)} class="grid" />
            <text x={LEFT - 8} y={Y(t) + 4} class="tick" text-anchor="end">{count(t)}</text>
          {/each}
          {#if minimum && minimum.ms > 0 && minimum.ms < h.end}
            <rect x={LEFT} y={TOP} width={X(minimum.ms) - LEFT} height={PLOT_H} class="band" />
            <text x={LEFT + 6} y={TOP + 14} class="tick">under {formatDuration(minimum.ms)}:</text>
            <text x={LEFT + 6} y={TOP + 28} class="tick">not a fixation</text>
            <text x={LEFT + 6} y={TOP + 42} class="tick">for {minimum.method}</text>
          {/if}
          {#each h.counts as c, i (i)}
            {#if c > 0}
              {const a = $derived(X(i * h.bin - h.offset))}
              {const b = $derived(X((i + 1) * h.bin - h.offset))}
              <rect x={(a + b) / 2 - barW / 2} y={Y(c)} width={barW} height={TOP + PLOT_H - Y(c)} fill={colour}><title>{binRange(i)}: {count(c)}</title></rect>
            {/if}
          {/each}
          <rect x={overX - barW / 2} y={Y(h.over)} width={barW} height={TOP + PLOT_H - Y(h.over)} fill={colour} />
          <text x={overX} y={Y(h.over) - 4} class="count" text-anchor="middle">{count(h.over)}</text>
          <line x1={medianX} x2={medianX} y1={4} y2={TOP + PLOT_H} class="median" />
          <text x={medianRight ? medianX - 6 : medianX + 6} y={14} class="label" text-anchor={medianRight ? 'end' : 'start'}>median {formatDuration(median)}</text>
          <line x1={LEFT} x2={width - 2} y1={TOP + PLOT_H} y2={TOP + PLOT_H} class="axis" />
          {#each h.axis as t (t)}
            <text x={X(t)} y={TOP + PLOT_H + 18} class="tick" text-anchor="middle">{t}</text>
          {/each}
          <text x={overX} y={TOP + PLOT_H + 18} class="tick" text-anchor="middle">over</text>
          <text x={LEFT} y={TOP + PLOT_H + 42} class="caption">{caption}</text>
        </svg>
        <div class="dots-head">Each person's median length</div>
        <svg {width} height="60" role="img" aria-label="One dot per person at their median {word} length">
          <line x1={LEFT} x2={width - RIGHT} y1={24} y2={24} class="grid" />
          {#each dots as d (d.participant)}
            <circle cx={d.x} cy={d.y} r="4" fill={colour} fill-opacity="0.75"><title>{nameOf(d.participant)}: {formatDuration(d.median)}</title></circle>
          {/each}
          {#if lowest}
            <text x={lowestX} y={11} class="label" text-anchor="middle">{nameOf(lowest.participant)}: {formatDuration(lowest.median)}</text>
          {/if}
          {#each h.axis as t (t)}
            <text x={X(t)} y={50} class="tick" text-anchor="middle">{t}</text>
          {/each}
        </svg>
      {/if}
    </div>
  {/if}
</Figure>

<style>
  .plot {
    min-height: 380px;
  }
  svg {
    display: block;
    overflow: visible;
    font-family: inherit;
  }
  .grid {
    stroke: var(--c-midgrey);
  }
  .axis {
    stroke: var(--c-black);
  }
  .median {
    stroke: var(--c-black);
    stroke-dasharray: 3 3;
  }
  .band {
    fill: var(--c-midgrey);
    opacity: 0.55;
  }
  .tick {
    font-size: 11px;
    fill: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .count {
    font-size: 11px;
    fill: var(--c-black);
    font-variant-numeric: tabular-nums;
  }
  .label {
    font-size: 12px;
    fill: var(--c-black);
  }
  .caption {
    font-size: 12px;
    fill: var(--c-darkgrey);
  }
  .dots-head {
    margin-top: 22px;
    font-size: var(--text-md);
    font-weight: 600;
  }
  .none {
    margin: 0;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
</style>
