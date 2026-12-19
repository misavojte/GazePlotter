<script lang="ts">
  import { LIBRARY_LABELS } from '../panelState.svelte'
  import { nameKey } from '$lib/data/parts/table'
  import { isStill, shapeAt } from '$lib/data/aois/outlines'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import ItemPage from '../kit/ItemPage.svelte'
  import MadeFromTree, { type MadeFromNode } from './MadeFromTree.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import PaneEmptyLine from '$lib/workspace/pane/PaneEmptyLine.svelte'
  import { confirm } from '$lib/shared/motion'
  import StimulusTile from '../StimulusTile.svelte'
  import OutlineThumb from './OutlineThumb.svelte'
  import { getLibraryUi } from './ui.svelte'
  import { canSeparate, countsState, isOn } from './steps'
  import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
  import { count, plural } from '$lib/data/library/format'
  import { countByWord, flowWords, notDrawnWords, outlineName, peopleWords, ruleMeaning, ruleName } from '$lib/data/library/words'
  import type { CountBy, LibraryAoi } from './libraryData'

  /**
   * One AOI's page on the kit's item page (3.24, slice 3b): a small back link
   * naming the context ("AOIs on Shelf 11"); the name as the page's title,
   * changed in place; one plain table (Colour, Looked at by, Fixations, one
   * line on this stimulus and one on all stimuli, Counted by with Change, Made from N names in your file with Show); "Outlines on
   * Shelf 11" as tiles and Add outline (no counts on tiles: overlapping
   * outlines count a fixation once, so they would not add up), and Make it
   * its own on this stimulus; then Join into another AOI and Delete as
   * visible links; no footer (New AOI lives on the list). Everything applies at once,
   * confirms on its object and is repaired with Undo. Where an outline
   * cannot be checked (no gaze X and Y) nothing about outlines is shown: the
   * band above the picture says why, once.
   */
  interface Props {
    aoi: LibraryAoi
  }

  let { aoi }: Props = $props()
  const ui = getLibraryUi()

  const here = $derived(ui.stimulus)
  const counts = $derived(countsState(aoi, ui.stimuli))
  const counting = $derived(aoi.countBy === 'outline')
  const software = $derived(ui.software)
  const absent = $derived(here !== null && !isOn(aoi, here.id))

  // ── Outlines on this stimulus ─────────────────────────────────────────────

  const parts = $derived.by(() => {
    void ui.version
    return here ? ui.data.outlines(here.id, aoi.name) : []
  })
  const pictureBlob = $derived(here ? ui.data.media(here.id) : null)

  function addOutline(event: MouseEvent) {
    if (event.detail > 1) return
    if (here) ui.addOutline(aoi.name, here.id)
  }

  /** Line 2 of an outline tile (3.7): Not counted, Moves or Still. */
  function tileWord(video: boolean, still: boolean): string | null {
    if (!counting) return 'Not counted'
    if (video) return still ? 'Still' : 'Moves'
    return null
  }

  // ── Name and colour ───────────────────────────────────────────────────────

  function recolor(color: string) {
    if (ui.run({ kind: 'recolor', aoi: aoi.name, color }, { stay: true }).ok) ui.confirmOn('field:colour')
  }

  // ── The counting rule ─────────────────────────────────────────────────────

  /** The radio list is the switch: a pick applies at once and confirms on the option; the header Undo takes it back. */
  function setCountBy(next: string) {
    const countBy: CountBy = next === 'outline' ? 'outline' : 'given'
    if (aoi.countBy === countBy) return
    if (ui.run({ kind: 'setCountBy', aoi: aoi.name, countBy }, { stay: true }).ok) ui.confirmOn('rule')
  }

  /**
   * The consequence slot: what switching to the option not picked would do,
   * from the very preview its commit runs; to outlines, also the stimuli it
   * leaves for want of an outline (drawing one there brings it back).
   */
  const consequence = $derived.by(() => {
    void ui.version
    if (counts.kind !== 'choice') return null
    const other: CountBy = aoi.countBy === 'outline' ? 'given' : 'outline'
    const outcome = ui.data.preview({ kind: 'setCountBy', aoi: aoi.name, countBy: other })
    if (!outcome.ok || !outcome.effect.flow) return null
    const reached = new Set(outcome.effect.perStimulus.map(p => p.stimulus)).size
    const flow = flowWords(other, aoi.name, software, outcome.effect.flow, reached, ui.stimulusName)
    return other === 'outline' && counts.undrawn.length > 0 ? `${flow} ${notDrawnWords(aoi.name, counts.undrawn.map(ui.stimulusName))}` : flow
  })

  const ruleOptions = $derived([
    { value: 'given', label: ruleName('given', software), description: ruleMeaning('given', aoi.name, software) },
    { value: 'outline', label: ruleName('outline', software), description: ruleMeaning('outline', aoi.name, software) },
  ])

  // ── Made from: its parts by name, and the AOIs it counts ──────────────────

  const madeOf = $derived.by(() => {
    void ui.version
    return ui.data.parts(aoi.name)
  })
  const fixationWord = (n: number) => plural(n, 'fixation', 'fixations')

  /**
   * The tree's branches: each name it is made from (a name in your file, the
   * name outlines were drawn under, or both) opens Move (its own AOI, or into
   * another), marks and outlines alike; each AOI counted here opens its page.
   * Shown once it is made of more than its own name.
   */
  /** Own AOI's name starts on a free one. */
  const suggest = (name: string) => ({ name, suggested: name })

  const madeFrom = $derived.by((): MadeFromNode[] => {
    void ui.version
    const all = ui.numbersAll.aois
    const move = (name: string) => () => ui.start({ kind: 'move', aoi: aoi.name, moving: { kind: 'name', name }, choice: null, name: '', place: new StepPlace() })
    const ariaLabel = (name: string) => `Move ${name}: its own AOI, or into another`
    const made = madeOf.length >= 2 || (madeOf.length === 1 && madeOf[0].name !== aoi.name)
    const named: MadeFromNode[] = made
      ? madeOf.map(row => ({
          kind: row.file ? 'file' : 'drawn',
          name: row.name,
          value: row.file || row.fixations > 0 ? fixationWord(row.fixations) : plural(row.outlines, 'outline', 'outlines'),
          ariaLabel: ariaLabel(row.name),
          onopen: move(row.name),
        }))
      : []
    const kept = aoi.keeps.map((part): MadeFromNode => {
      const a = ui.aoiNamed(part)
      return { kind: 'aoi', name: a?.name ?? part, color: a?.color ?? null, value: fixationWord(all.get(part)?.fixations ?? 0), ariaLabel: `Open ${part}`, onopen: () => a && ui.open(a.id) }
    })
    return [...named, ...kept]
  })

  /** The AOIs that count this one too: its page says so, and Stop ends it there. */
  const keptIn = $derived(ui.items.filter(a => a.keeps.some(k => nameKey(k) === nameKey(aoi.name))))

  /** An AOI made only of the AOIs it counts has no rows or outlines of its own: no counting rule, no outlines. */
  const own = $derived(aoi.hasFileHits || aoi.outlined.length > 0 || aoi.keeps.length === 0)

  // ── The table ─────────────────────────────────────────────────────────────

  const inScope = $derived(here === null ? ui.numbersAll.aois.get(aoi.name) : absent ? undefined : ui.numbers.aois.get(aoi.name))
  const roster = $derived(ui.numbersAll.roster)
  const hereFixations = $derived(here === null ? null : absent ? 'Not on this stimulus' : `${count(inScope?.fixations ?? 0)} on this stimulus`)
  const allFixations = $derived(`${count(ui.numbersAll.aois.get(aoi.name)?.fixations ?? 0)} on all stimuli`)
  const showAll = $derived(here === null || aoi.stimuli.some(id => id !== here.id && isOn(aoi, id)))

  /** Its counting rule shows open: by Change here, or by a Counted by door elsewhere (the library holds it). */
  const ruleOpen = $derived(ui.ruleOpen === aoi.id)

  // ── Make it its own here ──────────────────────────────────────────────────

  const separable = $derived.by(() => {
    const s = here
    if (!s || absent) return null
    const named = (ui.data.fileNames(aoi.name).get(s.id) ?? []).length > 0 || parts.length > 0
    return canSeparate(aoi, s) && named ? s : null
  })
</script>

<ItemPage
  back={LIBRARY_LABELS.aois}
  onback={() => ui.closePage()}
  name={aoi.name}
  rename={{ oncommit: (to, via) => ui.rename(aoi.id, to, via), stamp: ui.confirmFor('field:name') }}
  colour={{ color: aoi.color, swatches: ui.swatchesFor(aoi.name), oncommit: recolor, onpreview: color => ui.previewColor(aoi.name, color), stamp: ui.confirmFor('field:colour') }}
  links={[...ui.itemLinks(aoi), ui.deleteLink(aoi)]}
>
  {#snippet facts()}
    {#if !absent}
      <PaneFactRow label="Looked at by" lines={[peopleWords(inScope?.participants ?? 0, roster)]} />
    {/if}
    <PaneFactRow label="Fixations" lines={[...(hereFixations === null ? [] : [hereFixations]), ...(showAll ? [allFixations] : [])]} />
    {#if inScope && inScope.shares.length > 0}
      <!-- Plots that need one AOI per fixation refuse where AOIs share fixations: say with which, and how many. -->
      <PaneFactRow label="Shares" lines={inScope.shares.map(s => `${fixationWord(s.fixations)} with ${s.name}`)} />
    {/if}
    {#if own}
      <div {@attach confirm(ui.confirmFor('rule'))}>
        <PaneFactRow label="Counted by" lines={[countByWord(aoi.countBy, software)]}>
          {#snippet door()}
            {#if counts.kind === 'choice'}<PaneEditLink onclick={() => (ui.ruleOpen = ruleOpen ? null : aoi.id)}>{ruleOpen ? 'Close' : 'Change'}</PaneEditLink>{/if}
          {/snippet}
        </PaneFactRow>
      </div>
    {/if}
    {#if own && ruleOpen && counts.kind === 'choice'}
      <div class="rule">
        <InputRadio layout="list" ariaLabel="Counted by, for {aoi.name}" value={aoi.countBy} options={ruleOptions} onchange={event => (setCountBy(event.detail), (ui.ruleOpen = null))} />
        {#if consequence}<p class="consequence">{consequence}</p>{/if}
      </div>
    {/if}
    {#each keptIn as keeper (keeper.id)}
      <PaneFactRow label="Also counted in" lines={[keeper.name]} swatch={keeper.color}>
        {#snippet door()}<PaneEditLink onclick={() => ui.run({ kind: 'unkeep', aoi: keeper.name, part: aoi.name }, { stay: true })}>Stop</PaneEditLink>{/snippet}
      </PaneFactRow>
    {/each}
  {/snippet}
  {#if madeFrom.length > 0}
    <MadeFromTree
      root={{ name: aoi.name, color: aoi.color, fixations: ui.numbersAll.aois.get(aoi.name)?.fixations ?? 0 }}
      nodes={madeFrom}
      note={counting && madeFrom.some(n => n.kind === 'file') ? `These marks do not count while ${aoi.name} counts its outlines.` : null}
    />
  {/if}
  {#if own && here === null && aoi.stimuli.some(id => ui.stimuli.some(s => s.id === id && s.hasGazePositions))}
    <PaneSection title="Outlines">
      <PaneEmptyLine text="Outlines are drawn on one stimulus at a time. Pick a stimulus to add or change them." />
    </PaneSection>
  {:else if own && here !== null && here.hasGazePositions}
    <PaneSection title={absent ? `Not on ${here.name} yet` : `Outlines on ${here.name}`}>
      {#if here.media === null}
        <div class="act"><PaneEditLink flush onclick={() => ui.onattach?.(here.id)}>Attach picture or video</PaneEditLink></div>
      {:else}
        {const media = $derived(here.media)}
        <div class="tiles" role="group" aria-label="Outlines on {here.name}">
          {#each parts as part, index (index)}
            {const word = $derived(tileWord(media.kind === 'video', isStill(part)))}
            <StimulusTile size="small" name={outlineName(index)} onclick={() => ui.pick(index)}>
              {#snippet thumb(width, height)}
                <OutlineThumb blob={pictureBlob} {media} outlines={[{ shape: shapeAt(part, ui.player.us), color: aoi.color }]} dashed={!counting} {width} {height} crop badge />
              {/snippet}
              {#snippet line()}{word}{/snippet}
            </StimulusTile>
          {/each}
          <StimulusTile size="small" add name={absent ? 'Draw it here…' : 'Add outline…'} label={absent ? `Draw ${aoi.name} on ${here.name}` : undefined} onclick={() => addOutline(new MouseEvent('click'))} />
        </div>
        {#if separable}
          <div class="act"><PaneEditLink flush onclick={() => ui.start({ kind: 'separate', aoi: aoi.name, stimulus: separable.id, ...suggest(ui.freeName(`${aoi.name} 2`)), place: new StepPlace() })}>Make it its own on {separable.name}…</PaneEditLink></div>
        {/if}
      {/if}
    </PaneSection>
  {/if}
</ItemPage>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, 90px);
    gap: 12px;
    padding-block: 8px;
  }
  .act {
    padding-block: 4px;
  }
  .rule {
    margin: 0 8px;
    border-radius: var(--rounded-field);
  }
  .consequence {
    min-height: 48px;
    margin: 8px 0 0;
    padding: 0 8px 0 48px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
</style>
