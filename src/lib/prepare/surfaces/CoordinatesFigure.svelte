<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import Figure from '../kit/Figure.svelte'
  import { readingKinds, readingsShown } from './coordinatesFigure'
  import { COORDINATES_WORDS, originOf } from './coordinatesWords'
  import ScreenGrid from './ScreenGrid.svelte'

  /** The same gaze read each way its values allow, over its picture: the wrong one is upside down or off. */
  let { participants }: { participants: readonly number[] } = $props()
  const { engine } = getGazePlotterSession()

  const shown = $derived.by(() => {
    void engine.mediaVersion
    const [kind] = readingKinds(engine, participants)
    return kind ? readingsShown(engine, kind) : null
  })
</script>

<Figure title="The same gaze, read two ways" lead="At the orange mark, x and y are zero. Read the wrong way, the fixations land upside down or off the picture.">
  {#if shown}
    <ScreenGrid stimulus={shown.stimulus} screen={shown.screen} ways={shown.readings.map(r => ({ label: COORDINATES_WORDS[r.coordinates].label, region: shown.region, dots: r.dots }))}>
      {#snippet over(i, w, h)}
        {const o = $derived(originOf(shown.readings[i].coordinates))}
        <svg width={w} height={h} aria-hidden="true">
          <path d="M{o.x * w} {o.y * h} h{w * 0.2} M{o.x * w} {o.y * h} v{o.down * h * 0.3}" />
          <circle cx={o.x * w} cy={o.y * h} r="5" />
        </svg>
      {/snippet}
    </ScreenGrid>
  {/if}
</Figure>

<style>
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
</style>
