<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { stimulusMedium } from '$lib/data/engine'
  import { placedRegion, type Fit, type ScreenPx } from '$lib/data/media/placement'
  import { PLACEMENT_WORDS } from '$lib/data/library/placementWords'
  import { stimulusFixations } from '../aoiOutlines'
  import Figure from '../kit/Figure.svelte'
  import ScreenGrid from './ScreenGrid.svelte'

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
</script>

<Figure title="How was it shown?" lead="The same picture and fixations, placed four ways. Pick what your experiment did, not what looks best.">
  {#if medium?.kind}
    <ScreenGrid {stimulus} {screen} ways={RULES.map(fit => ({ label: PLACEMENT_WORDS[fit].label, region: placedRegion(fit, null, medium.width, medium.height, screen), dots }))} />
  {/if}
</Figure>
