<script lang="ts" module>
  import type { Rect } from '$lib/data/media/mediaAlignment'
  import type { ScreenPx } from '$lib/data/media/placement'

  /** One way to read a stimulus: where its picture sits, where its fixations fall, and its name. */
  export interface ScreenWay {
    label: string
    region: Rect | null
    dots: Float64Array | null
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { stimulusMedium } from '$lib/data/engine'
  import ScreenThumb from '../ScreenThumb.svelte'

  /** One stimulus on its screen drawn each way it could be read, two in a row, each with its name under it: the differences are seen, not described. */
  interface Props {
    stimulus: number
    screen: ScreenPx
    ways: readonly ScreenWay[]
    /** Drawn over a way's screen of `w` by `h` px. */
    over?: Snippet<[number, number, number]>
  }

  let { stimulus, screen, ways, over }: Props = $props()
  const { engine } = getGazePlotterSession()
  const medium = $derived(stimulusMedium(engine, stimulus))
  const picture = $derived(medium?.kind ? { blob: engine.files.getBlob(medium.file), kind: medium.kind } : null)

  let width = $state(0)
  const GAP = 28
  const w = $derived(Math.floor((width - GAP) / 2))
  const h = $derived(Math.round((w * screen.height) / screen.width))
</script>

<div class="grid" style:gap="{GAP}px" bind:clientWidth={width}>
  {#if w > 0}
    {#each ways as way, i (way.label)}
      <figure>
        <div class="screen">
          <ScreenThumb width={w} height={h} {screen} region={way.region} {picture} dots={way.dots} clip />
          {@render over?.(i, w, h)}
        </div>
        <figcaption>{way.label}</figcaption>
      </figure>
    {/each}
  {/if}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  figure {
    margin: 0;
  }
  .screen {
    position: relative;
  }
  figcaption {
    margin-top: 10px;
    font-size: var(--text-md);
    font-weight: 600;
    text-align: center;
  }
</style>
