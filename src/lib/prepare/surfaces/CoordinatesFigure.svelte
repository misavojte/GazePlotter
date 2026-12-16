<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { stimulusMedium } from '$lib/data/engine'
  import Figure from '../kit/Figure.svelte'
  import ScreenThumb from '../ScreenThumb.svelte'
  import { readingKinds, readingsShown } from './coordinatesFigure'
  import { COORDINATES_WORDS, originOf } from './coordinatesWords'

  /** The same gaze read each way its values allow, over its picture: the wrong one is upside down or off. */
  let { participants }: { participants: readonly number[] } = $props()
  const { engine } = getGazePlotterSession()

  const shown = $derived.by(() => {
    void engine.mediaVersion
    const [kind] = readingKinds(engine, participants)
    return kind ? readingsShown(engine, kind) : null
  })
  const medium = $derived(shown ? stimulusMedium(engine, shown.stimulus) : null)
  let width = $state(0)
  const GAP = 28
  const w = $derived(Math.floor((width - GAP) / 2))
  const h = $derived(shown ? Math.round((w * shown.screen.height) / shown.screen.width) : 0)
</script>

<Figure title="The same gaze, read two ways">
  <div class="grid" bind:clientWidth={width}>
    {#if shown && w > 0}
      {#each shown.readings as r (r.coordinates)}
        {@const o = originOf(r.coordinates)}
        <figure>
          <div class="box" style:height="{h}px">
            <ScreenThumb width={w} height={h} screen={shown.screen} region={shown.region} picture={medium?.kind ? { blob: engine.files.getBlob(medium.file), kind: medium.kind } : null} dots={r.dots} clip />
            <svg width={w} height={h} aria-hidden="true">
              <path d="M{o.x * w} {o.y * h} h{w * 0.2} M{o.x * w} {o.y * h} v{o.down * h * 0.3}" />
              <circle cx={o.x * w} cy={o.y * h} r="5" />
            </svg>
          </div>
          <figcaption>{COORDINATES_WORDS[r.coordinates].label}</figcaption>
        </figure>
      {/each}
    {/if}
  </div>
</Figure>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 28px;
  }
  figure {
    margin: 0;
  }
  .box {
    position: relative;
  }
  svg {
    position: absolute;
    inset: 0;
    overflow: visible;
    fill: none;
  }
  path {
    stroke: var(--c-stimuli);
    stroke-width: 2.5;
  }
  circle {
    fill: var(--c-stimuli);
  }
  figcaption {
    margin-top: 10px;
    font-size: var(--text-md);
    font-weight: 600;
    text-align: center;
  }
</style>
