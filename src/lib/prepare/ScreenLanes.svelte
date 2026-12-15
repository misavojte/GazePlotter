<script lang="ts">
  import { formatPlaybackTime } from '$lib/shared/format'
  import { useTooltipAction } from '$lib/tooltip'
  import type { ScreenLane } from '$lib/data/library/ownScreens'

  /**
   * Every participant's own video on a stimulus, one lane each: the
   * recording as a thin line on one time scale, the video as a thick one
   * over it, so a video that starts late or ends early shows. Lanes with a
   * problem come first and say it. On an AOI's lanes (`color` set) the
   * AOI's shown time is drawn in its colour over the video, and each lane
   * says whether it is drawn there and whether its copies were looked at.
   * A lane opens that participant's screen.
   */
  interface Props {
    lanes: readonly ScreenLane[]
    /** The open AOI's colour: its lanes; null: a stimulus's lanes. */
    color?: string | null
    onopen: (participant: number) => void
  }

  let { lanes, color = null, onopen }: Props = $props()
  const tooltipAction = useTooltipAction()
  const aoi = $derived(color !== null)

  /** The scale: from the earliest start to the latest end of any recording or video, ms. */
  const span = $derived.by(() => {
    let from = Infinity
    let to = -Infinity
    for (const l of lanes) {
      from = Math.min(from, l.start, l.video?.start ?? Infinity)
      to = Math.max(to, l.end, l.video?.end ?? -Infinity)
    }
    return Number.isFinite(from) && to > from ? { from, to } : { from: 0, to: 1 }
  })
  /** Spans as [start, end) pairs. */
  const pairs = (spans: readonly number[] | null): [number, number][] => {
    const out: [number, number][] = []
    for (let i = 0; spans && i + 1 < spans.length; i += 2) out.push([spans[i], spans[i + 1]])
    return out
  }
  const at = (ms: number) => `${(100 * (ms - span.from)) / (span.to - span.from)}%`
  const length = (a: number, b: number) => `${(100 * Math.max(0, b - a)) / (span.to - span.from)}%`
  const PROBLEM = { 'no-video': 'No video', 'not-found': 'File not found' } as const

  /** What a lane says at its end: its problem; on an AOI's lanes, whether it is drawn and looked at; else the video's file. */
  function stateOf(lane: ScreenLane): string {
    if (lane.problem) return PROBLEM[lane.problem]
    if (!aoi) return lane.file ?? ''
    if (lane.outlines === 0) return 'Not drawn'
    return lane.unchecked ? 'Copied, not checked' : lane.outlines === 1 ? '1 outline' : `${lane.outlines} outlines`
  }
</script>

<div class="lanes" class:aoi>
  <div class="key" aria-hidden="true">
    <span class="mark rec"></span>Recording
    <span class="mark vid"></span>Video
    {#if aoi}<span class="mark shown" style:background={color}></span>AOI shown{/if}
    <span class="scale">{formatPlaybackTime(span.from)} to {formatPlaybackTime(span.to)}</span>
  </div>
  <ul>
    {#each lanes as lane (lane.participant)}
      <li>
        <button type="button" class="lane" onclick={() => onopen(lane.participant)}>
          <span class="name" use:tooltipAction={{ content: lane.name, whenClipped: true }}>{lane.name}</span>
          <span class="track">
            <span class="rec" style:left={at(lane.start)} style:width={length(lane.start, lane.end)}></span>
            {#if lane.video}
              <span class="vid" class:open={lane.video.end === null} style:left={at(lane.video.start)} style:width={length(lane.video.start, lane.video.end ?? span.to)}></span>
            {/if}
            {#each pairs(lane.shown) as [a, b], k (k)}
              <span class="shown" style:left={at(a)} style:width={length(a, b)} style:background={color}></span>
            {/each}
          </span>
          <span class="state" use:tooltipAction={{ content: stateOf(lane), whenClipped: true }} class:problem={lane.problem === 'not-found'} class:attention={lane.problem === 'no-video' || (lane.problem === null && lane.unchecked)}>{stateOf(lane)}</span>
        </button>
      </li>
    {/each}
  </ul>
</div>

<style>
  .lanes {
    display: flex;
    flex-direction: column;
    gap: 8px;
    height: 100%;
    min-height: 0;
    padding: var(--lanes-pad, 12px 16px);
    overflow: auto;
  }

  .key {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }

  .mark {
    display: inline-block;
    width: 16px;
    border-radius: 1px;
    background: var(--c-darkgrey);

    &.rec {
      height: 2px;
    }

    &.vid {
      height: 6px;
      margin-left: 10px;
      background: var(--c-black);
    }
  }

  .scale {
    margin-left: auto;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .lane {
    display: grid;
    /* The track keeps room on a phone: the name and the state give way first. */
    grid-template-columns: minmax(48px, 220px) minmax(96px, 1fr) minmax(56px, 128px);
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 28px;
    padding: 0 8px;
    border: none;
    border-radius: var(--rounded);
    background: none;
    font: inherit;
    text-align: left;
    color: var(--c-black);
    cursor: pointer;

    &:hover,
    &:focus-visible {
      background: var(--c-lightgrey);
    }
  }

  .name,
  .state {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .state {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);

    &.problem {
      color: var(--c-error);
    }

    &.attention {
      color: var(--c-black);
      font-weight: 500;
    }
  }

  .track {
    position: relative;
    height: 6px;
  }

  /* The key's swatches share these classes and stay in its line. */
  .track > .rec,
  .track > .vid,
  .track > .shown {
    position: absolute;
    top: 50%;
    border-radius: 1px;
    transform: translateY(-50%);
  }

  .track > .rec {
    height: 2px;
    background: var(--c-darkgrey);
  }

  .track > .vid {
    height: 6px;
    background: var(--c-black);

    &.open {
      opacity: 0.5;
    }
  }

  /* On an AOI's lanes the video recedes and the AOI's shown time, in its colour, is read over it. */
  .track > .shown {
    height: 6px;
  }

  .aoi .vid,
  .aoi .mark.vid {
    background: var(--c-midgrey);
  }

  .mark.shown {
    height: 6px;
    margin-left: 10px;
  }
</style>
