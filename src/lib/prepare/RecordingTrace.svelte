<script lang="ts">
  import { untrack } from 'svelte'
  import { ClassifyBuffers, recordingRefusal, refusalText, runClassifier, traceClassifier } from '$lib/data/eyeMovements/methods'
  import { concat, gazeInputs } from '$lib/data/eyeMovements/gaze'
  import type { Classifier } from '$lib/data/eyeMovements/setting'
  import type { ClassificationSource } from '$lib/data/eyeMovements/provenance'
  import { readRows, rowRanges } from '$lib/data/evidence/store'
  import type { Recording, SampleRecord } from '$lib/data/evidence/types'
  import { FIXATION_CATEGORY_ID } from '$lib/data/types'
  import { getGazePlotterSession } from '$lib/session'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import { laneContext } from './kit/lane'
  import { timeTicks } from './kit/timeAxis'
  import TimeAxis from './kit/TimeAxis.svelte'
  import MarkKey from './kit/MarkKey.svelte'
  import { presetSetting, sideName, type ClassificationState } from './classification'
  import type { EyeMovementLibraryUi } from './eyeMovementUi.svelte'

  /**
   * One recording's signal on the stimulus shown (its whole recording on
   * All stimuli), as a method thresholds it: I-VT's velocity in degrees per
   * second on a log axis (1 to 1000, so both the stillness under the
   * threshold and the saccade peaks read), I2MC's clustering weight from 0
   * to 1; the cutoff line with its value, grey where the eyes were not
   * found. The method drawn is the study's (I-VT's Fixation preset while the
   * files classify), or while comparing with a method, that method. Below
   * it a lane of the fixations the plots use and, while comparing, a lane
   * of the compared side's. A recording the method refuses shows why, in
   * amber, in place of the signal. Reads this recording's samples only.
   */
  interface Props {
    ui: EyeMovementLibraryUi
    view: ClassificationState
    recording: Recording
    record: SampleRecord | null
    source: ClassificationSource
    name: string
    /** The sections drawn, by index in the recording's sections. */
    sections: number[]
    stimulusName: string
    allStimuli: boolean
    /** The compared side while comparing (null: the files), else undefined. */
    compared?: Classifier | null
  }

  let { ui, view, recording, record, source, name, sections, stimulusName, allStimuli, compared }: Props = $props()
  const { engine } = getGazePlotterSession()
  const buffers = new ClassifyBuffers()

  const current = $derived(view.study.setting ? $state.snapshot(view.study.setting) : null)
  /** The method whose signal is drawn. */
  const setting = $derived<Classifier>(compared ? $state.snapshot(compared) : (current ?? presetSetting('ivt', 'fixation')))
  /** The samples with the geometry their angles use: the tracker's, else what was typed on the screen. */
  const gaze = $derived.by(() => {
    void engine.mediaVersion
    return record ? (untrack(() => engine.gazeSources).find(g => g.record === record) ?? null) : null
  })
  const refused = $derived(gaze ? recordingRefusal(setting, gaze) : null)
  const problem = $derived.by(() => {
    if (!gaze || refused?.lacking === 'gazeSamples') return 'This recording has no gaze samples.'
    if (refused?.lacking === 'visualAngle') return 'The gaze samples of this recording have no visual angle.'
    return refused?.refusal ? refusalText(refused.refusal) : null
  })

  /** The span drawn, µs on the recording's clock. */
  const span = $derived.by(() => {
    const shown = sections.map(i => recording.sections[i])
    if (shown.length === 0) return { from: 0, to: recording.durationUs }
    return { from: Math.min(...shown.map(s => s.startUs)), to: Math.max(...shown.map(s => s.endUs)) }
  })
  const extentMs = $derived((span.to - span.from) / 1000)

  /** Per pixel column, the lowest and highest value (joined to the column before, so the line runs on), and whether the eyes were lost in it. */
  interface Columns {
    min: Float64Array
    max: Float64Array
    lost: Uint8Array
  }

  /** The trace, copied out of the reused buffers, and the compared method's fixations while comparing with one. */
  const loaded = $derived(
    gaze && !problem
      ? gazeInputs(gaze).then(inputs => {
          const traces = traceClassifier(setting, inputs, buffers)
          const t = traces[0]
          const signal = concat(traces.map(part => Float64Array.from(part.signal)))
          // A stretch on another screen has its own line; one stretch's runs across.
          const lines = traces.map((part, i) => ({ cutoff: part.cutoff, from: i === 0 ? -Infinity : part.timeUs[0], to: traces[i + 1]?.timeUs[0] ?? Infinity }))
          // A linear signal's axis reaches its highest value and the cutoff, to the next half.
          let top = Math.max(...lines.map(l => l.cutoff))
          for (const v of signal) if (v > top) top = v
          const trace = { ...t, timeUs: concat(traces.map(part => part.timeUs)), signal, found: concat(traces.map(part => part.found)), lines, top: Math.max(0.5, Math.ceil(top * 2) / 2) }
          if (!compared) return { ...trace, comparedSpans: null }
          const f = runClassifier(compared, inputs, buffers).fixations
          const spans: number[] = []
          for (let i = 0; i < f.count; i++) if (f.endUs[i] > span.from && f.startUs[i] < span.to) spans.push(f.startUs[i], f.endUs[i])
          return { ...trace, comparedSpans: spans }
        })
      : null
  )

  interface Trace {
    timeUs: Float64Array
    signal: Float64Array
    found: Uint8Array
  }

  function columnsOf(v: Trace, w: number): Columns {
    const min = new Float64Array(w).fill(Number.NaN)
    const max = new Float64Array(w).fill(Number.NaN)
    const lost = new Uint8Array(w)
    const scale = w / (span.to - span.from)
    // The value of the sample before, NaN after a gap: the line stops where no value exists.
    let before = Number.NaN
    for (let i = 0; i < v.timeUs.length; i++) {
      const t = v.timeUs[i]
      if (t < span.from || t >= span.to) continue
      const x = Math.min(w - 1, Math.floor((t - span.from) * scale))
      if (!v.found[i]) lost[x] = 1
      const s = v.signal[i]
      if (s !== s) {
        before = Number.NaN
        continue
      }
      const low = before === before ? Math.min(s, before) : s
      const high = before === before ? Math.max(s, before) : s
      if (!(min[x] <= low)) min[x] = low
      if (!(max[x] >= high)) max[x] = high
      before = s
    }
    return { min, max, lost }
  }

  /** Fixation rows [r0, r1) of the segment table in the span: `[start, end, ...]` µs. */
  function fixationsIn(r0: number, r1: number): number[] {
    const { startUs, endUs, category } = view.evidence.segments
    const out: number[] = []
    for (let row = r0; row < r1; row++) {
      if (category[row] !== FIXATION_CATEGORY_ID || endUs[row] <= span.from || startUs[row] >= span.to) continue
      out.push(startUs[row], endUs[row])
    }
    return out
  }

  /** The fixations the plots use; while comparing with the files, the files'. */
  const ownLane = $derived.by(() => {
    const read = readRows(view.evidence)
    const r = recording.id
    return { label: `${sideName(current, compared ?? null)} fixations`, spans: fixationsIn(read[r * 2], read[r * 2 + 1]) }
  })
  /** While comparing with the files: their fixations, from the rows the import wrote. */
  const fileSpans = $derived.by(() => {
    if (compared !== null) return null
    const { imported } = rowRanges(view.evidence)
    const r = recording.id
    return fixationsIn(imported[r * 2], imported[r * 2 + 1])
  })
  const comparedLabel = $derived(compared === undefined ? null : `${sideName(compared, current)} fixations`)

  const fixationColour = $derived.by(() => {
    void ui.version
    const meta = engine.metadata
    return meta ? meta.categories.itemColor[meta.categories.partItem[FIXATION_CATEGORY_ID]] : '#1e66c9'
  })

  const HEIGHT = 200
  const LANE = 18
  const LOG_MAX = 3
  /** The signal's axis: log 1 to 1000, or linear from 0 to `top`. */
  interface Axis {
    log: boolean
    top: number
  }
  const yOf = (v: number, a: Axis) => HEIGHT - (a.log ? Math.min(LOG_MAX, Math.max(0, Math.log10(v))) / LOG_MAX : Math.min(1, Math.max(0, v / a.top))) * HEIGHT
  const yTicks = (a: Axis) => (a.log ? [1000, 100, 10, 1] : [a.top, a.top / 2, 0])

  let width = $state(0)
  const ticks = $derived(timeTicks(extentMs))

  function paintSignal(v: Trace & Axis & { lines: { cutoff: number; from: number; to: number }[] }, w: number) {
    return (canvas: HTMLCanvasElement) => {
      if (w <= 0) return
      const ctx = laneContext(canvas, w, HEIGHT)
      if (!ctx) return
      const cols = columnsOf(v, Math.round(w))
      ctx.fillStyle = '#e3e8ef'
      for (let x = 0; x < cols.lost.length; x++) if (cols.lost[x]) ctx.fillRect(x, 0, 1, HEIGHT)
      ctx.strokeStyle = '#d4d9e0'
      ctx.lineWidth = 1
      for (const tick of yTicks(v)) {
        const y = Math.round(yOf(tick, v)) + 0.5
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }
      ctx.fillStyle = '#334155'
      for (let x = 0; x < cols.min.length; x++) {
        if (cols.min[x] !== cols.min[x]) continue
        const top = yOf(cols.max[x], v)
        const bottom = yOf(cols.min[x], v)
        ctx.fillRect(x, top, 1, Math.max(1, bottom - top))
      }
      if (allStimuli) {
        ctx.fillStyle = '#94a3b8'
        for (const s of recording.sections) {
          const x = ((s.startUs - span.from) / (span.to - span.from)) * w
          if (x > 0 && x < w) ctx.fillRect(Math.round(x), 0, 1, HEIGHT)
        }
      }
      ctx.strokeStyle = '#c2410c'
      ctx.lineWidth = 1.5
      const xOf = (us: number) => Math.min(w, Math.max(0, ((us - span.from) / (span.to - span.from)) * w))
      for (const line of v.lines) {
        const y = yOf(line.cutoff, v)
        ctx.beginPath()
        ctx.moveTo(xOf(line.from), y)
        ctx.lineTo(xOf(line.to), y)
        ctx.stroke()
      }
    }
  }

  function paintLane(spans: readonly number[], w: number, colour: string) {
    return (canvas: HTMLCanvasElement) => {
      if (w <= 0) return
      const ctx = laneContext(canvas, w, LANE)
      if (!ctx) return
      ctx.fillStyle = '#e3e8ef'
      ctx.fillRect(0, LANE / 2 - 1, w, 2)
      ctx.fillStyle = colour
      const scale = w / (span.to - span.from)
      for (let i = 0; i < spans.length; i += 2) {
        const a = (Math.max(spans[i], span.from) - span.from) * scale
        const b = (Math.min(spans[i + 1], span.to) - span.from) * scale
        ctx.fillRect(a, 3, Math.max(1, b - a), LANE - 6)
      }
    }
  }
</script>

{#snippet lane(label: string, spans: readonly number[])}
  <div class="row lane-row">
    <span class="lane-name">{label}</span>
    <canvas style:width="{width}px" style:height="{LANE}px" {@attach paintLane(spans, width, fixationColour)} aria-label="{label}: {spans.length / 2}"></canvas>
  </div>
{/snippet}

<div class="trace" style:--label="112px">
  <div class="head">
    <PaneEditLink flush onclick={() => (ui.traced = null)}>All recordings</PaneEditLink>
    <div class="title">{name} {allStimuli ? 'on all stimuli' : `on ${stimulusName}`}</div>
    {#await loaded then v}
      {#if v}
        <div class="keys">
          <MarkKey
            keys={[
              { shape: 'line', colour: '#334155', label: v.signalName },
              { shape: 'line', colour: '#c2410c', label: v.cutoffName },
              { shape: 'band', label: 'eyes not found' },
            ]}
          />
        </div>
      {/if}
    {:catch}
      <span></span>
    {/await}
  </div>
  <div class="plot">
    <div class="row velocity">
      <div class="yaxis" style:height="{HEIGHT}px">
        {#await loaded then v}
          {#if v}
            {#each yTicks(v) as tick (tick)}<span class="ytick" style:top="{yOf(tick, v)}px">{tick}</span>{/each}
            <span class="ytick threshold" style:top="{yOf(v.cutoff, v)}px">{+v.cutoff.toPrecision(4)}</span>
          {/if}
        {:catch}
          <span></span>
        {/await}
      </div>
      <div class="area" bind:clientWidth={width} style:height="{HEIGHT}px">
        {#if problem}
          <p class="problem">{problem}</p>
        {:else if loaded}
          {#await loaded}
            <p class="wait">Reading the samples</p>
          {:then v}
            <canvas style:width="{width}px" style:height="{HEIGHT}px" {@attach paintSignal(v, width)} aria-label="{v.signalName} of {name}, {v.cutoffName}"></canvas>
          {:catch error}
            <p class="problem">{error instanceof Error ? error.message : String(error)}</p>
          {/await}
        {/if}
      </div>
    </div>
    {@render lane(ownLane.label, ownLane.spans)}
    {#if comparedLabel !== null}
      {#if fileSpans}
        {@render lane(comparedLabel, fileSpans)}
      {:else}
        {#await loaded then v}
          {#if v?.comparedSpans}{@render lane(comparedLabel, v.comparedSpans)}{/if}
        {:catch}
          <span></span>
        {/await}
      {/if}
    {/if}
    <div class="row axis-row">
      <span></span>
      <TimeAxis {ticks} extent={extentMs} />
    </div>
  </div>
</div>

<style>
  /* Centred in the canvas at the figures' top offset, as every right side of Prepare. */
  .trace {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 760px;
    height: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: 56px 20px 16px;
    box-sizing: border-box;
    overflow-y: auto;
    color: var(--c-black);
  }
  .head {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin-bottom: 14px;
  }
  .title {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
  }
  .keys {
    margin-top: 8px;
  }
  .row {
    display: grid;
    grid-template-columns: var(--label) minmax(0, 1fr);
    column-gap: 8px;
    align-items: center;
  }
  /* The lowest tick's label hangs half its height below the plot. */
  .velocity {
    margin-bottom: 10px;
  }
  .yaxis {
    position: relative;
    font-size: 11px;
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .ytick {
    position: absolute;
    right: 0;
    transform: translateY(-50%);
  }
  .ytick.threshold {
    right: 40px;
    color: #c2410c;
  }
  .area {
    position: relative;
    min-width: 0;
  }
  canvas {
    display: block;
  }
  .problem,
  .wait {
    margin: 0;
    padding-top: 8px;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
  .problem {
    color: var(--c-warning);
  }
  .lane-row {
    margin-top: 6px;
  }
  .lane-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--c-darkgrey);
    text-align: right;
  }
  .axis-row {
    margin-top: 6px;
  }
  @container library (max-width: 640px) {
    .trace {
      padding-top: 24px;
    }
  }
</style>
