<script lang="ts">
  import { untrack } from 'svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getParticipant, getParticipantOrderVector, getStimuli } from '$lib/data/engine'
  import { andList, count } from '$lib/data/library/format'
  import { peopleWords } from '$lib/data/library/words'
  import { formatDuration } from '$lib/shared/format'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import { lengthsOf, segmentSpansOver } from '$lib/data/library/eyeMovementSummary'
  import { FIXATION_CATEGORY_ID } from '$lib/data/types'
  import { CLASSIFIERS } from '$lib/data/eyeMovements/methods'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import type { ListView } from './kit/listView.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import EyeMovementComposition from './EyeMovementComposition.svelte'
  import EyeMovementDurations from './EyeMovementDurations.svelte'
  import type { EyeMovementLibraryUi, ValuesTask } from './eyeMovementUi.svelte'
  import Rows from './kit/Rows.svelte'
  import ClassificationPage from './ClassificationPage.svelte'
  import ClassificationPane from './ClassificationPane.svelte'
  import ClassifierValuesTask from './ClassifierValuesTask.svelte'
  import { classificationSources, classifiedBy } from '$lib/data/eyeMovements/provenance'
  import { classificationStudy, classifiedWords, type ClassificationState } from './classification'

  /**
   * The Eye movements library: the types in the kit's library shell, each
   * right side one centred figure. The header picker says where: one
   * stimulus, or all of them. With the list showing: what a recording is
   * made of (one recording's first ten seconds by type, and a table of the
   * types over all recordings). A type open: how long its segments last,
   * as a histogram with the classifier's shortest fixation and a dot per
   * person's median. Join draws the types together before anything is
   * committed. Fixation is the reserved baseline type: its name stays, and
   * it neither joins nor takes another type in. Under the types, in every
   * study, one row opens the Classification page: who classifies the eye
   * movements, named at its end.
   */
  interface Props {
    ui: EyeMovementLibraryUi
    /** The stimulus shown, or null for all of them. */
    scope: number | null
    /** Opens the Screen page over this library: the screen's size and the viewing distance give visual angle. */
    onscreen: () => void
  }

  let { ui, scope, onscreen }: Props = $props()
  const { engine } = getGazePlotterSession()
  const shown = $derived(ui.shown)

  /** The binary stores are not reactive: the library's version says when they change. */
  const study = $derived.by(() => {
    void ui.version
    if (!engine.metadata) return null
    return untrack(() => ({
      cells: engine.cells,
      order: [...getParticipantOrderVector(engine)],
      stimuli: getStimuli(engine).map(s => ({ id: s.id, name: s.name })),
    }))
  })
  /** Who classifies the eye movements: the evidence, the setting and each recording's source. */
  const classification = $derived.by((): ClassificationState | null => {
    void ui.version
    // Rows that land, and a new setting, install the evidence anew: that bumps the media version.
    void engine.mediaVersion
    const meta = engine.metadata
    const evidence = untrack(() => engine.evidence)
    void engine.capabilityVersion
    if (!meta || !evidence) return null
    const bits = untrack(() => engine.recordingCapabilities)
    return { evidence, study: classificationStudy(evidence, classificationSources(evidence, untrack(() => engine.gazeSources), meta.classification, bits), bits) }
  })
  const classificationOpen = $derived(ui.screen !== null && classification !== null)

  const nameOf = (p: number) => (engine.metadata ? getParticipant(engine, p).name : '')
  const stimulusName = $derived(study?.stimuli.find(s => s.id === scope)?.name ?? '')
  const colourOf = (id: number) => ui.item(id)?.color ?? '#888888'
  const idsOf = (item: NamedItem) => item.parts.map(p => p.id)
  const scopeStimuli = $derived(study ? (scope === null ? study.stimuli.map(s => s.id) : [scope]) : [])

  // ── The page's facts and its figure, on the stimulus shown or all of them ──
  /** How long the shown type's segments last: every length, each person's median and theirs. */
  const lengths = $derived.by(() => {
    const cells = study?.cells
    if (!study || !cells || !shown) return null
    const ids = idsOf(shown)
    return lengthsOf(study.order, p => segmentSpansOver(cells, scopeStimuli, p, ids))
  })
  /** The people with a recording on the stimulus shown, or on any. */
  const recorded = $derived(study?.cells ? study.order.filter(p => scopeStimuli.some(s => study.cells?.recording(s, p) !== -1)).length : 0)
  const classified = $derived(classification ? (engine.classifyProgress !== null ? null : classifiedWords(classification.study.sources)) : null)
  /** The study's sampling rates, distinct, ascending. */
  const rates = $derived(classification ? [...new Set(classification.study.samples.flatMap(s => (s ? [s.hz] : [])))].sort((a, b) => a - b) : [])
  /** The setting's shortest fixation, for a type that gathers fixations, when the setting classified any recording. */
  function minimumOf(item: NamedItem): { ms: number; method: string } | null {
    const setting = classification?.study.setting
    if (!setting || setting.params.minFixationUs === null || !idsOf(item).includes(FIXATION_CATEGORY_ID)) return null
    if (!classification?.study.sources.recordings.some(r => r.from === 'derived')) return null
    return { ms: setting.params.minFixationUs / 1000, method: CLASSIFIERS[setting.method].name }
  }
  const where = $derived(scope === null ? 'on all stimuli' : `on ${stimulusName}`)

  // ── Overview and Join ────────────────────────────────────────────────────
  const types = $derived(ui.items.map(i => ({ id: i.id, name: i.name, colour: colourOf(i.id), ids: idsOf(i) })))

  /** A running Join: every type as it would be, the picked ones as one in the place of the one they join into. */
  function joinPreview(join: JoinPreview) {
    const sources = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)].flatMap(id => {
      const item = ui.item(id)
      return item ? [item] : []
    })
    if (sources.length < 2) return null
    const lead = sources[0]
    const joined = { id: lead.id, name: join.into === null ? 'Joined' : lead.name, colour: colourOf(lead.id), ids: sources.flatMap(idsOf) }
    const picked = new Set(sources.map(s => s.id))
    const after = types.flatMap(t => (t.id === lead.id ? [joined] : picked.has(t.id) ? [] : [t]))
    const names = sources.map(s => s.name)
    const said = `Joined, ${andList(names)} become one type${join.into === null ? '' : `, ${lead.name}`}: the strip and the table show the recordings as they would be.${ui.join?.note ? ` ${ui.join.note}` : ''}`
    return { types: after, joining: { title: `${andList(names)} as one type`, said } }
  }
</script>

{#snippet row(item: NamedItem)}
  <RowText name={item.name} parts={item.parts.length} swatch={item.color} />
{/snippet}

{#snippet page(item: NamedItem)}
  <ItemPage {...namedPage(ui, item, 'Eye movements')} colour={{ color: colourOf(item.id), swatches: ui.data.swatches(item.id), oncommit: color => ui.run({ kind: 'colour', id: item.id, color }) }}>
    {#snippet facts()}
      {#if lengths}
        <PaneFactRow label="Segments" lines={[count(lengths.all.length)]} />
        <PaneFactRow label="Occurs for" lines={[peopleWords(lengths.people.length, study?.order.length ?? 0)]} />
        {#if lengths.all.length > 0}<PaneFactRow label="Median length" lines={[formatDuration(lengths.median)]} />{/if}
      {/if}
    {/snippet}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  {#if lengths && study}
    <EyeMovementDurations name={item.name} colour={colourOf(item.id)} {lengths} {recorded} people={study.order.length} {where} {classified} minimum={minimumOf(item)} {rates} {nameOf} />
  {/if}
{/snippet}

{#snippet overview(_listView: ListView | null)}
  {#if study?.cells && engine.metadata}
    <EyeMovementComposition cells={study.cells} typeCount={engine.metadata.categories.partIds} {types} order={study.order} stimuli={study.stimuli} {scope} {nameOf} {classified} />
  {/if}
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {@const view = joinPreview(join)}
  {#if view && study?.cells && engine.metadata}
    <EyeMovementComposition cells={study.cells} typeCount={engine.metadata.categories.partIds} types={view.types} order={study.order} stimuli={study.stimuli} {scope} {nameOf} {classified} joining={view.joining} />
  {:else}
    {@render overview(null)}
  {/if}
{/snippet}

{#snippet classificationRow()}
  <RowText name="Classification" word={classification ? classifiedBy(classification.study.sources, engine.classifyProgress !== null) : null} />
{/snippet}

{#snippet foot()}
  <div class="dock">
    <Rows rows={[{ id: 0, name: 'Classification' }]} label="Classification" row={classificationRow} onopen={() => ui.showScreen('classification')} />
  </div>
{/snippet}

{#snippet classificationScreen()}
  {#if classification}<ClassificationPage {ui} view={classification} {onscreen} />{/if}
{/snippet}

{#snippet classificationPane()}
  {#if classification}<ClassificationPane {ui} view={classification} {scope} {stimulusName} />{/if}
{/snippet}

{#snippet ownTask(task: ValuesTask)}
  {#if classification}
    <ClassifierValuesTask {ui} {task} view={classification} />
  {/if}
{/snippet}

<Library
  {ui}
  label="Eye movements"
  {scope}
  {row}
  {page}
  {data}
  {overview}
  {joinView}
  {foot}
  {ownTask}
  screenView={classificationScreen}
  pane={classificationOpen ? classificationPane : undefined}
  paneLabel={classificationOpen ? 'Fixations per recording' : undefined}
  dataName={classificationOpen ? 'recordings' : 'segments'}
/>

<style>
  /* Who classified the eye movements, always in view under the types. */
  .dock {
    flex: none;
    padding: 4px 0 8px;
    border-top: 1px solid var(--c-border);
    background: var(--c-white);
  }
</style>
