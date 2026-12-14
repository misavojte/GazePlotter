<script lang="ts">
  import Copy from 'lucide-svelte/icons/copy'
  import MoveRight from 'lucide-svelte/icons/move-right'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import PageLinks, { type PageLink } from '../kit/PageLinks.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import Screen from '../kit/Screen.svelte'
  import { getLibraryUi } from './ui.svelte'
  import OutlineShapeRows from './OutlineShapeRows.svelte'
  import { copyBlock, countsState, redrawBlock } from './steps'
  import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
  import { clock } from '$lib/data/library/format'
  import { countedFact, insideFact, outlineName, REFUSE, videoCriterion } from '$lib/data/library/words'
  import type { LibraryAoi } from './libraryData'

  /**
   * One outline of the open AOI on the open stimulus (3.24): how many
   * fixations its own geometry holds, whether its AOI counts it (with the
   * door to the counting rule), on video the hit rule, and its shape: kind,
   * frame or corners, exact numbers (OutlineShapeRows). Redraw, on a still
   * outline only (a moving one is edited at the playhead), is the one act
   * in the body, off while the outline is hidden at the playhead; the rest
   * are visible links at the end (Copy to other stimuli…, Move… to a new
   * AOI or into another, and Delete, at once, with Undo). Editing
   * the outline (a drag, a keyframe) keeps this page open.
   */
  interface Props {
    aoi: LibraryAoi
    index: number
  }

  let { aoi, index }: Props = $props()
  const ui = getLibraryUi()

  const here = $derived(ui.stimulus)
  const parts = $derived.by(() => {
    void ui.version
    return here ? ui.data.outlines(here.id, aoi.name) : []
  })
  const part = $derived(parts[index] ?? null)
  const inside = $derived.by(() => {
    void ui.version
    return here ? ui.data.insideCounts(here.id, aoi.name)[index] : undefined
  })
  const counting = $derived(aoi.countBy === 'outline')
  const video = $derived(here?.media?.kind === 'video')
  /** Why Redraw is not offered (moving) or is off (hidden at the playhead), else null. */
  const block = $derived(part ? redrawBlock(part, ui.editUs) : null)
  const hasRule = $derived(countsState(aoi, ui.stimuli).kind === 'choice')
  const counted = $derived(countedFact(aoi.name, counting, ui.software))

  // A removed or undone outline returns to the AOI page.
  $effect(() => {
    if (!part) ui.pick(null)
  })

  function redraw() {
    if (here) ui.addOutline(aoi.name, here.id, index)
  }

  /** Why Copy is off: no other stimulus of the same size, or every one has this outline already. */
  const COPY_OFF = { 'no-fit': 'No other stimulus of the same size.', 'all-there': 'Every stimulus of the same size has it.' }

  const links = $derived.by((): PageLink[] => {
    void ui.version
    const s = here
    if (!s || !part) return []
    // On each participant's own video an outline is copied to the other participants' videos of this stimulus.
    const viewer = ui.data.viewedOn(s.id)
    const copyOff = viewer !== null ? null : copyBlock(aoi, s.id, index, ui.stimuli, (stimulus, name) => ui.data.outlines(stimulus, name))
    return [
      {
        label: viewer === null ? 'Copy to other stimuli…' : 'Copy to other participants…',
        icon: Copy,
        reason: viewer !== null ? (ui.screens.length < 2 ? 'No other participant has a video here.' : null) : copyOff === null ? null : COPY_OFF[copyOff],
        onclick: () => ui.start({ kind: 'copy', aoi: aoi.name, from: s.id, participant: viewer, part: index, ticked: [], place: new StepPlace() }),
      },
      { label: 'Move…', icon: MoveRight, onclick: () => ui.start({ kind: 'move', aoi: aoi.name, moving: { kind: 'outline', stimulus: s.id, index }, choice: null, name: '', place: new StepPlace() }) },
      {
        label: `Delete ${outlineName(index)}`,
        icon: Trash2,
        danger: true,
        onclick: () => ui.run({ kind: 'editOutline', aoi: aoi.name, stimulus: s.id, part: index, edit: { kind: 'remove' } }),
      },
    ]
  })
</script>

{#snippet ruleDoor()}
  <PaneEditLink onclick={() => ui.toRule()}>Counted by</PaneEditLink>
{/snippet}

<Screen
  trail={[
    { label: 'AOIs', onselect: () => ui.closePage() },
    { label: aoi.name, onselect: () => ui.pick(null) },
  ]}
  current={outlineName(index)}
>
  <PaneSection>
    {#if inside !== undefined}
      {@const value = insideFact(inside)}
      <PaneFactRow label="Inside the outline" lines={value.lines} tone={value.tone} />
    {/if}
    <PaneFactRow label="Counted" lines={counted.lines} door={hasRule ? ruleDoor : undefined} />
    {#if video}
      <PaneFactRow label="Counts when" lines={[videoCriterion('screen')]} wrap />
    {/if}
    <OutlineShapeRows aoi={aoi.name} {index} />
    {#if block !== 'moving'}
      <div class="act">
        <PaneEditLink flush onclick={redraw} disabled={block === 'hidden'} title={block === 'hidden' ? REFUSE.hiddenHere(clock(ui.editUs)) : undefined}>Redraw…</PaneEditLink>
      </div>
    {/if}
  </PaneSection>
  <PageLinks {links} />
</Screen>

<style>
  .act {
    padding-block: 8px;
  }
</style>
