<script lang="ts">
  import { untrack } from 'svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getParticipant, getParticipantOrderVector, getStimuli } from '$lib/data/engine'
  import { count } from '$lib/data/library/format'
  import { peopleWords } from '$lib/data/library/words'
  import { formatDuration } from '$lib/shared/format'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import { medianLength, segmentSpans } from '$lib/data/library/eyeMovementSummary'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import RecordingRows, { type RecordingLayer, type RecordingRow } from './kit/RecordingRows.svelte'
  import RecordingGrid, { type GridRow } from './kit/RecordingGrid.svelte'
  import type { ListView } from './kit/listView.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import EyeMovementOverview, { type ShareRow } from './EyeMovementOverview.svelte'
  import { farFromOthers } from '$lib/metrics/core/numeric'
  import type { EyeMovementLibraryUi, ValuesTask } from './eyeMovementUi.svelte'
  import Rows from './kit/Rows.svelte'
  import ClassificationPage from './ClassificationPage.svelte'
  import ClassificationPane from './ClassificationPane.svelte'
  import ClassifierValuesTask from './ClassifierValuesTask.svelte'
  import { classificationSources, classifiedBy } from '$lib/data/eyeMovements/provenance'
  import { classificationStudy, type ClassificationState } from './classification'

  /**
   * The Eye movements library: the types in the kit's library shell, drawn
   * on the canvas like the Events. The header picker says where: one
   * stimulus, or all of them. With the list showing, each type row for row
   * with it: a mark per person at the share of their recorded time in that
   * type. A type open: each person's recording with every segment of it on
   * one stimulus, or small multiples person by stimulus; segments counted,
   * none or far from the rest in bold. Join draws the types together before
   * anything is committed. Fixation is the reserved baseline type: its name
   * stays, and it neither joins nor takes another type in. Under the types,
   * in every study, one row opens the Classification page: who classifies
   * the eye movements, named at its end.
   */
  interface Props {
    ui: EyeMovementLibraryUi
    /** The stimulus shown, or null for all of them. */
    scope: number | null
  }

  let { ui, scope }: Props = $props()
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
    return { evidence, study: classificationStudy(evidence, classificationSources(evidence, meta.classification, bits), bits) }
  })
  const classificationOpen = $derived(ui.screen !== null && classification !== null)

  const nameOf = (p: number) => (engine.metadata ? getParticipant(engine, p).name : '')
  const stimulusName = $derived(study?.stimuli.find(s => s.id === scope)?.name ?? '')
  const colourOf = (id: number) => ui.item(id)?.color ?? '#888888'
  const idsOf = (item: NamedItem) => item.parts.map(p => p.id)
  const scopeStimuli = $derived(study ? (scope === null ? study.stimuli.map(s => s.id) : [scope]) : [])

  /** A person's recording on a stimulus, or null. */
  function recordingOf(stimulus: number, p: number): { start: number; end: number } | null {
    const cells = study?.cells
    return cells && cells.count(stimulus, p) > 0 ? { start: cells.startTime(stimulus, p), end: cells.endTime(stimulus, p) } : null
  }

  // ── The page's facts, on the stimulus shown or all of them ────────────────
  const totals = $derived.by(() => {
    const cells = study?.cells
    if (!study || !cells || !shown) return null
    const ids = idsOf(shown)
    let segments = 0
    let people = 0
    for (const p of study.order) {
      let n = 0
      for (const s of scopeStimuli) n += segmentSpans(cells, s, p, ids).length / 2
      segments += n
      if (n > 0) people++
    }
    return { segments, people, length: medianLength(cells, ids, scopeStimuli, study.order) }
  })

  // ── A type open ──────────────────────────────────────────────────────────

  /** On one stimulus: each person's recording with every segment of the type; none, or far from the others (outside Tukey's fences), in bold. */
  const people = $derived.by(() => {
    const cells = study?.cells
    const at = scope
    if (!study || !cells || !shown || at === null) return null
    const ids = idsOf(shown)
    const base = study.order.map(p => ({ p, recording: recordingOf(at, p), spans: segmentSpans(cells, at, p, ids) }))
    const far = farFromOthers(base.filter(b => b.recording && b.spans.length > 0).map(b => b.spans.length / 2))
    const rows: RecordingRow[] = base.map(({ p, recording, spans }) => {
      const c = spans.length / 2
      return { id: p, name: nameOf(p), recording, layers: [{ kind: 'occurrences', spans, colour: colourOf(shown.id) }], count: recording ? c : null, strong: recording !== null && (c === 0 || far(c)) }
    })
    return { rows, extent: Math.max(0, ...rows.map(r => r.recording?.end ?? 0)) }
  })

  /** On every stimulus: small multiples, person by stimulus. */
  const grid = $derived.by(() => {
    const cells = study?.cells
    if (!study || !cells || !shown || scope !== null) return null
    const ids = idsOf(shown)
    const stimuli = study.stimuli.map(s => ({ ...s, extent: Math.max(0, ...study.order.map(p => recordingOf(s.id, p)?.end ?? 0)) }))
    const rows: GridRow[] = study.order.map(p => ({
      id: p,
      name: nameOf(p),
      cells: study.stimuli.map(s => {
        const recording = recordingOf(s.id, p)
        return recording ? { recording, spans: segmentSpans(cells, s.id, p, ids) } : null
      }),
    }))
    return { stimuli, rows }
  })

  // ── Overview and Join: a row per type ────────────────────────────────────
  const shareRows = $derived(ui.items.map((i): ShareRow => ({ id: i.id, name: i.name, colour: colourOf(i.id), ids: idsOf(i) })))

  function joinPreview(join: { ids: readonly number[]; into: number | null }) {
    const cells = study?.cells
    const sources = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)].flatMap(id => {
      const item = ui.item(id)
      return item ? [item] : []
    })
    if (!study || !cells || sources.length < 2) return null
    const names = sources.map(s => s.name)
    const title = `${names.join(' and ')} as one type`
    const at = scope
    if (at === null) {
      const joined: ShareRow = { id: -1, name: join.into === null ? 'Joined' : names[0], colour: '#1e293b', ids: sources.flatMap(idsOf) }
      return { kind: 'shares' as const, rows: [...sources.map(s => ({ id: s.id, name: s.name, colour: colourOf(s.id), ids: idsOf(s) })), joined] }
    }
    const rows: RecordingRow[] = study.order.map(p => ({
      id: p,
      name: nameOf(p),
      recording: recordingOf(at, p),
      layers: sources.map((s): RecordingLayer => ({ kind: 'occurrences', spans: segmentSpans(cells, at, p, idsOf(s)), colour: colourOf(s.id) })),
    }))
    const keys = [{ shape: 'band' as const, label: 'recorded' }, ...sources.map(s => ({ shape: 'bar' as const, colour: colourOf(s.id), label: s.name }))]
    return { kind: 'people' as const, rows, keys, title, extent: Math.max(0, ...rows.map(r => r.recording?.end ?? 0)) }
  }
</script>

{#snippet row(item: NamedItem)}
  <RowText name={item.name} parts={item.parts.length} swatch={item.color} />
{/snippet}

{#snippet page(item: NamedItem)}
  <ItemPage {...namedPage(ui, item, 'Eye movements')} colour={{ color: colourOf(item.id), swatches: ui.data.swatches(item.id), oncommit: color => ui.run({ kind: 'colour', id: item.id, color }) }}>
    {#snippet facts()}
      {#if totals}
        <PaneFactRow label="Segments" lines={[count(totals.segments)]} />
        <PaneFactRow label="Occurs for" lines={[peopleWords(totals.people, study?.order.length ?? 0)]} />
        {#if totals.segments > 0}<PaneFactRow label="Median length" lines={[formatDuration(totals.length)]} />{/if}
      {/if}
    {/snippet}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  {#if people}
    <RecordingRows stimulus={scope === null ? null : { id: scope, name: stimulusName }} title="{item.name} on {stimulusName}" sub="One row per person: their recording, and every {item.name.toLowerCase()} segment on it" countLabel="Segments" extent={people.extent} rows={people.rows} />
  {:else if grid}
    <RecordingGrid title="{item.name} per person and stimulus" sub="Each person's recording on each stimulus, with every segment on it" colour={colourOf(item.id)} counted={n => `${count(n)} ${n === 1 ? 'segment' : 'segments'}`} stimuli={grid.stimuli} rows={grid.rows} absent={[]} />
  {/if}
{/snippet}

{#snippet overview(listView: ListView | null)}
  <EyeMovementOverview {listView} rows={shareRows} stimulus={scope} version={ui.version} />
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {@const view = joinPreview(join)}
  {#if view?.kind === 'people'}
    <RecordingRows stimulus={scope === null ? null : { id: scope, name: stimulusName }} title={view.title} sub="Every segment of {view.rows.length === 0 ? 'them' : 'each'} on {stimulusName}, one row per person" keys={view.keys} extent={view.extent} rows={view.rows} />
  {:else if view?.kind === 'shares'}
    <EyeMovementOverview listView={null} rows={view.rows} stimulus={scope} version={ui.version} />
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
  {#if classification}<ClassificationPage {ui} view={classification} />{/if}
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
