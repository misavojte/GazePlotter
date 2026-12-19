<script lang="ts">
  import { useTooltipAttachment } from '$lib/tooltip'
  import { count } from '$lib/data/library/format'
  import TimeAxis from '../kit/TimeAxis.svelte'
  import { timeTicks } from '../kit/timeAxis'
  import type { StimulusEvents } from '../eventSummary'

  /**
   * The events of one stimulus over time from its onset (E1): on top, how
   * many people are still recording, a grey area stepping down from
   * everyone who recorded it to those who record longest, on a scale from
   * none to all who recorded it; under it a lane per event, its
   * occurrences counted per time bin as bars, every lane on one scale; on
   * the right of each lane how many people have it and how often. The
   * lanes come in the order things usually first happen. One time axis
   * under them all. Inside the kit's Figure: the words are the caller's.
   */
  interface Props {
    data: StimulusEvents
    /** The stimulus's name, for the empty state. */
    stimulus: string
    /** A lane's colour, by its id: the event's own, as the plots draw it. */
    colourOf: (lane: number) => string
  }

  let { data, stimulus, colourOf }: Props = $props()
  const tooltip = useTooltipAttachment()
  const ticks = $derived(timeTicks(data.extent))
  const binCount = $derived(data.lanes[0]?.bins.length ?? 1)
  /** The area's height in its own units: everyone recording at the top. */
  const STEP_H = 28

  /** The top edge of the area, and the area closed down to the base. */
  const stepPath = $derived.by(() => {
    const steps = data.stillRecording
    const top = Math.max(1, data.recorded)
    if (steps.length === 0 || data.extent <= 0) return ''
    const y = (n: number) => 1 + (1 - n / top) * (STEP_H - 1)
    let d = `M${steps[0].at} ${y(steps[0].people)}`
    for (let i = 1; i < steps.length; i++) d += ` H${steps[i].at} V${y(steps[i].people)}`
    return `${d} H${data.extent}`
  })
  const areaPath = $derived(stepPath ? `${stepPath} V${STEP_H} H0 Z` : '')
  const startPeople = $derived(data.stillRecording[0]?.people ?? 0)
  const endPeople = $derived(data.stillRecording[data.stillRecording.length - 1]?.people ?? 0)
</script>

<div class="lanes">
  {#if data.recorded > 0}
    <span class="name step-name">People recording</span>
    <span class="cell step">
      <svg viewBox="0 0 {data.extent} {STEP_H}" preserveAspectRatio="none" role="img" aria-label="{startPeople} people recording at the start, {endPeople} at the end">
        <path d={areaPath} class="area" />
        <path d={stepPath} fill="none" stroke="var(--c-darkgrey)" stroke-width="1.5" vector-effect="non-scaling-stroke" />
      </svg>
    </span>
    <span class="side scale" aria-hidden="true"><span>{count(data.recorded)}</span><span>0</span></span>
  {/if}

  {#each data.lanes as lane (lane.id)}
    <span class="name lane-name" {@attach tooltip({ content: lane.name, whenClipped: true })}>{lane.name}</span>
    <span class="cell bars">
      <svg viewBox="0 0 {binCount} 26" preserveAspectRatio="none" role="img" aria-label="{lane.name}: {lane.times} occurrences over time">
        {#each lane.bins as n, k (k)}
          {#if n > 0}
            {const h = $derived((n / Math.max(1, data.tallest)) * 26)}
            <rect x={k + 0.1} y={26 - h} width="0.8" height={h} fill={colourOf(lane.id)} />
          {/if}
        {/each}
      </svg>
    </span>
    <span class="side">
      <span class="people">{count(lane.people)} of {lane.of} {lane.of === 1 ? 'person' : 'people'}</span>
      <span class="times">{count(lane.times)} {lane.times === 1 ? 'time' : 'times'}</span>
    </span>
  {:else}
    <span class="none">No event happens on {stimulus}.</span>
  {/each}

  <span></span>
  <TimeAxis {ticks} extent={data.extent} rule />
  <span></span>
</div>

<style>
  .lanes {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr) 108px;
    column-gap: 12px;
    align-items: end;
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 16px;
  }
  .lane-name {
    padding-bottom: 4px;
    font-size: var(--text-md);
  }
  /* On the area's base line, as each lane's name sits on its bars' (the area keeps 10 px under it). */
  .step-name {
    padding-bottom: 4px;
    margin-bottom: 10px;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
  .cell {
    position: relative;
    display: block;
    min-width: 0;
  }
  .cell svg {
    display: block;
    width: 100%;
  }
  .step {
    height: 34px;
    display: flex;
    align-items: flex-end;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--c-grey);
  }
  .step svg {
    height: 28px;
  }
  /* The area's scale: all who recorded it at its top, none at its base. */
  .side.scale {
    justify-content: space-between;
    align-self: start;
    height: 34px;
    padding-top: 2px;
    box-sizing: border-box;
    font-size: 11px;
    line-height: 12px;
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .area {
    fill: color-mix(in srgb, var(--c-darkgrey) 16%, transparent);
  }
  .bars {
    height: 34px;
    display: flex;
    align-items: flex-end;
    border-bottom: 1px solid var(--c-grey);
  }
  .bars svg {
    height: 26px;
  }
  .side {
    display: flex;
    flex-direction: column;
    min-width: 0;
    white-space: nowrap;
  }
  .people {
    font-size: var(--text-sm);
    line-height: 16px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .times {
    font-size: 11px;
    line-height: 14px;
    color: var(--c-darkgrey);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .none {
    grid-column: 1 / -1;
    padding: 12px 0;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
  @container library (max-width: 640px) {
    .lanes {
      grid-template-columns: 96px minmax(0, 1fr) 92px;
      column-gap: 8px;
    }
  }
</style>
