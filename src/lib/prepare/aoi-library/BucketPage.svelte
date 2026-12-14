<script lang="ts">
  import { LIBRARY_LABELS } from '../panelState.svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import ItemPage from '../kit/ItemPage.svelte'
  import MadeFromTree, { type MadeFromNode } from './MadeFromTree.svelte'
  import { getLibraryUi } from './ui.svelte'
  import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
  import { count, plural } from '$lib/data/library/format'
  import { BUCKET_TITLES, bucketDefinition, peopleWords } from '$lib/data/library/words'
  import type { Bucket } from './libraryData'

  /**
   * A bucket opened (3.24, slice 3b): No AOI, Outside the stimulus or No
   * gaze position, on the kit's item page. No AOI's name is the page's
   * title, renamed in place (it renames the plot label in all plots), with
   * its Colour; the others have a fixed title. Then one plain table, as on
   * an AOI's page: what it holds, Looked at by, Fixations, one line on
   * this stimulus and one on all stimuli. Neutral: a bucket is neither good nor bad.
   * No AOI also lists the names in your file that point at no AOI (an AOI
   * deleted: its marks stay in the file), each with Make it its own…, the
   * same Move an AOI page offers for the names joined into it.
   */
  interface Props {
    bucket: Bucket
  }

  let { bucket }: Props = $props()
  const ui = getLibraryUi()
  const noAoi = $derived(bucket === 'no-aoi')
  const pick = (table: typeof ui.numbers) => (bucket === 'no-aoi' ? table.noAoi : bucket === 'outside' ? table.outside : table.noGaze)
  const here = $derived(ui.stimulus)
  const scope = $derived(here === null ? ui.numbersAll : ui.numbers)
  const inScope = $derived(pick(scope))
  // Outside the stimulus is told apart in this scope (its bucket is listed).
  const definition = $derived(bucketDefinition(bucket, scope.outside !== null))
  const all = $derived(pick(ui.numbersAll))

  /** The names in your file that count for no AOI: Move brings each back as its own AOI, or joins it into one. */
  const madeFrom = $derived.by((): MadeFromNode[] => {
    if (!noAoi) return []
    void ui.version
    return ui.data.parts(null).map((row): MadeFromNode => ({
      kind: 'file',
      name: row.name,
      value: plural(row.fixations, 'fixation', 'fixations'),
      ariaLabel: `Move ${row.name}: its own AOI, or into one`,
      onopen: () => ui.start({ kind: 'move', aoi: null, moving: { kind: 'name', name: row.name }, choice: null, name: '', place: new StepPlace() }),
    }))
  })

  /** No AOI's name and colour change as one command; each confirms on its own field. */
  function change(name: string, color: string, field: 'name' | 'colour'): boolean {
    const ok = ui.run({ kind: 'renameNoAoi', name, color }, { stay: true }).ok
    if (ok) ui.confirmOn(`field:${field}`)
    return ok
  }
</script>

<ItemPage
  back={LIBRARY_LABELS.aois}
  onback={() => ui.closePage()}
  name={bucket === 'no-aoi' ? ui.noAoi.name : BUCKET_TITLES[bucket]}
  rename={noAoi ? { oncommit: name => (change(name, ui.noAoi.color, 'name') ? 'done' : 'keep'), stamp: ui.confirmFor('field:name') } : null}
  colour={noAoi ? { color: ui.noAoi.color, swatches: ui.swatchesFor(null), oncommit: color => change(ui.noAoi.name, color, 'colour'), onpreview: color => ui.previewColor(null, color), stamp: ui.confirmFor('field:colour') } : null}
>
  {#snippet facts()}
    <PaneFactRow label="Holds" lines={[definition]} wrap />
    {#if inScope}
      <PaneFactRow label="Looked at by" lines={[peopleWords(inScope.participants, ui.numbersAll.roster)]} />
    {/if}
    {#if here !== null || all}
      <PaneFactRow
        label="Fixations"
        lines={[...(here === null ? [] : [inScope ? `${count(inScope.fixations)} on this stimulus` : 'Not counted on this stimulus']), ...(all ? [`${count(all.fixations)} on all stimuli`] : [])]}
      />
    {/if}
  {/snippet}
  {#if madeFrom.length > 0}
    <MadeFromTree root={{ name: ui.noAoi.name, color: ui.noAoi.color, fixations: all?.fixations ?? 0 }} nodes={madeFrom} />
  {/if}
</ItemPage>
