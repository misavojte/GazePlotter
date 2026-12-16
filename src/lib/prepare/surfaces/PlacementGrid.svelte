<script lang="ts">
  import { fitOf, type Fit, type ScreenPx } from '$lib/data/media/placement'
  import type { Rect } from '$lib/data/media/mediaAlignment'
  import { PLACEMENT_ORDER, PLACEMENT_WORDS } from '$lib/data/library/placementWords'
  import PlacementMark from '../PlacementMark.svelte'
  import ChoiceGrid from './ChoiceGrid.svelte'

  /** How the experiment showed a picture: each rule drawn with this picture on this screen. `typed` offers a typed position, for one stimulus alone. */
  interface Props {
    value: Fit | null
    picture: { width: number; height: number }
    screen: ScreenPx | null
    rect?: Rect | null
    typed: boolean
    onchange: (fit: Fit) => void
  }

  let { value, picture, screen, rect = null, typed, onchange }: Props = $props()
  const options = $derived(PLACEMENT_ORDER.filter(fit => typed || fit !== 'custom').map(fit => ({ value: fit, label: PLACEMENT_WORDS[fit].label })))
</script>

<ChoiceGrid name="How the experiment showed it" {options} {value} onchange={v => onchange(fitOf(v))}>
  {#snippet figure(v)}
    <PlacementMark fit={fitOf(v)} width={picture.width} height={picture.height} {screen} rect={v === 'custom' ? rect : null} />
  {/snippet}
</ChoiceGrid>
