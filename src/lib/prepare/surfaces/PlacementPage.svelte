<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimulus, stimulusMedium } from '$lib/data/engine'
  import { placementOpen } from '$lib/data/library/placementOpen'
  import { PLACEMENT_WORDS } from '$lib/data/library/placementWords'
  import type { SurfaceGroup } from '$lib/data/library/surfaces'
  import { stimuliWord } from '$lib/data/library/format'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import PaneDivider from '$lib/workspace/pane/PaneDivider.svelte'
  import Rows from '../kit/Rows.svelte'
  import RowText from '../kit/RowText.svelte'
  import Screen from '../kit/Screen.svelte'
  import type { StimulusLibraryUi } from '../colouredLibraryUi'
  import PlacementGrid from './PlacementGrid.svelte'
  import ScreenAsk from './ScreenAsk.svelte'

  /**
   * How the experiment showed several stimuli at once: one rule for all of
   * them, as one script mostly shows them, and each of them under it with
   * its own rule, one press from its page. `stimuli` stay the same while
   * the page is open, so a second thought changes the same ones.
   */
  interface Props {
    ui: StimulusLibraryUi
    groups: readonly SurfaceGroup[]
    stimuli: readonly number[]
    back: { label: string; onselect: () => void }
  }

  let { ui, groups, stimuli, back }: Props = $props()
  const { engine } = getGazePlotterSession()

  const rows = $derived.by(() => {
    void engine.mediaVersion
    return stimuli.flatMap(id => {
      const shown = stimulusMedium(engine, id)
      return shown && shown.kind !== null ? [{ id, name: getStimulus(engine, id).name, shown, open: placementOpen(engine, id) }] : []
    })
  })
  const first = $derived(rows[0])
  const fit = $derived(rows.every(r => r.shown.fit === first?.shown.fit) ? (first?.shown.fit ?? null) : null)
  const screen = $derived.by(() => {
    void engine.mediaVersion
    return first ? (untrack(() => engine.cells)?.commonScreen(first.id) ?? null) : null
  })
</script>

{#snippet row(r: (typeof rows)[number])}
  <RowText name={r.name} word={r.shown.fit ? PLACEMENT_WORDS[r.shown.fit].label : r.open ? 'Not said' : 'Fills the screen'} />
{/snippet}

<Screen {back} current="Placement">
  {#if first}
    <PaneSection title="How were these {stimuliWord(rows.length)} shown?">
      <PlacementGrid value={fit} picture={first.shown} {screen} typed={false} onchange={next => ui.run({ kind: 'placement', stimuli: rows.map(r => r.id), placement: { fit: next, rect: null } }, { stay: true })} />
      <ScreenAsk {ui} groups={groups.filter(g => rows.some(r => r.open === 'screen' && g.stimuli.includes(r.id)))} />
    </PaneSection>
    <div class="gap"></div>
    <PaneDivider />
    <Rows {rows} label="Stimuli" {row} onopen={id => ui.open(id)} />
  {/if}
</Screen>

<style>
  .gap {
    height: 14px;
  }
</style>
