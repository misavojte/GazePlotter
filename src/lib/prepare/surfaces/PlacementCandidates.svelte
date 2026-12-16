<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { stimulusMedium } from '$lib/data/engine'
  import { placedRegion, type Fit, type ScreenPx } from '$lib/data/media/placement'
  import { PLACEMENT_WORDS } from '$lib/data/library/placementWords'
  import { stimulusFixations } from '../aoiOutlines'
  import Figure from '../kit/Figure.svelte'
  import ScreenThumb from '../ScreenThumb.svelte'

  /**
   * A stimulus nobody has said the placement of: its picture and its
   * fixations under each rule, side by side. No numbers: how many fixations
   * fall on the picture must not choose the rule for the experimenter.
   */
  let { stimulus, screen }: { stimulus: number; screen: ScreenPx } = $props()
  const { engine } = getGazePlotterSession()

  const RULES: readonly Fit[] = ['fit', 'centre', 'corner', 'stretch']
  const medium = $derived(stimulusMedium(engine, stimulus))
  const dots = $derived.by(() => {
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return cells ? stimulusFixations(cells, stimulus, 400).points : null
  })
  let width = $state(0)
  const GAP = 28
  const w = $derived(Math.floor((width - GAP) / 2))
  const h = $derived(Math.round((w * screen.height) / screen.width))
</script>

<Figure title="How was it shown?" lead="Pick what your experiment did, not what looks best.">
  <div class="grid" bind:clientWidth={width}>
    {#if w > 0 && medium?.kind}
      {#each RULES as fit (fit)}
        <figure>
          <ScreenThumb width={w} height={h} {screen} region={placedRegion(fit, null, medium.width, medium.height, screen)} picture={{ blob: engine.files.getBlob(medium.file), kind: medium.kind }} {dots} clip />
          <figcaption>{PLACEMENT_WORDS[fit].label}</figcaption>
        </figure>
      {/each}
    {/if}
  </div>
</Figure>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px 28px;
  }
  figure {
    margin: 0;
  }
  figcaption {
    margin-top: 8px;
    font-size: var(--text-md);
    font-weight: 600;
    text-align: center;
  }
</style>
