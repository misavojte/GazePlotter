<script lang="ts">
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import { untrack } from 'svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import type { MenuItem } from '$lib/context-menu'
  import { getGazePlotterSession } from '$lib/session'
  import { getParticipant, getParticipantOrderVector, getStimuli } from '$lib/data/engine'
  import { count, plural } from '$lib/data/library/format'
  import { peopleWords } from '$lib/data/library/words'
  import { NONE } from '$lib/data/parts/table'
  import { coincidences } from '$lib/data/library/partLibraryData'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import type { PageLink } from './kit/PageLinks.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import type { ListView } from './kit/listView.svelte'
  import EventIntervalsTask from './EventIntervalsTask.svelte'
  import EventDeleteTask from './EventDeleteTask.svelte'
  import { EventDeleteTask as DeleteTask, recordingKey } from './eventDelete.svelte'
  import { IntervalsDraft } from './intervalsDraft.svelte'
  import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
  import { presenceCount, stimulusTimeline, summarizeEventChannel, summarizeIntervalDraft, type EventChannelSummary } from './eventSummary'
  import EventRings, { type RingCell, type RingRow } from './events/EventRings.svelte'
  import EventTimeline from './events/EventTimeline.svelte'
  import RecordingRows, { type RecordingLayer, type RecordingRow } from './kit/RecordingRows.svelte'
  import RecordingGrid, { type GridRow } from './kit/RecordingGrid.svelte'
  import { farFromOthers } from '$lib/metrics/core/numeric'
  import type { EventLibraryUi, EventTask } from './colouredLibraryUi'

  /**
   * The Events library: the channels of the study in the kit's library
   * shell, drawn on the canvas. The header picker says where: one stimulus,
   * or all of them. With the list showing: on all stimuli, a ring per
   * channel and stimulus (every recording has it, some, none); on one
   * stimulus, every occurrence along the recording over the recordings' length.
   * Both go row for row with the list. A channel open: each person's
   * recording as a grey band with the channel on it, on the stimulus, or as
   * small multiples on every stimulus. Join and Pair start and end events draw their
   * result the same way before anything is committed.
   */
  interface Props {
    ui: EventLibraryUi
    /** The stimulus shown, or null for all of them. */
    scope: number | null
    /** Shows one stimulus (a stimulus's picture on the all-stimuli rings). */
    onscope: (stimulus: number) => void
  }

  let { ui, scope, onscope }: Props = $props()
  const { engine } = getGazePlotterSession()
  const shown = $derived(ui.shown)

  const menu: MenuItem[] = [{ label: 'Pair start and end events…', onAction: () => ui.start({ kind: 'intervals', draft: new IntervalsDraft(engine, () => ui.version), place: new StepPlace() }) }]

  const AMBER = '#d97706'
  const GREY = '#94a3b8'

  /** The binary stores are not reactive: the library's version and eventVersion say when they change. */
  const study = $derived.by(() => {
    void ui.version
    void engine.eventVersion
    if (!engine.metadata) return null
    const meta = engine.metadata
    return untrack(() => ({
      events: engine.events,
      draws: { reader: engine.getEventReader(), channels: meta.channels, stimuli: meta.stimuli, participants: meta.participants },
      cells: engine.cells,
      order: [...getParticipantOrderVector(engine)],
      stimuli: getStimuli(engine).map(s => ({ id: s.id, name: s.name })),
    }))
  })
  const nameOf = (p: number) => (engine.metadata ? getParticipant(engine, p).name : '')
  const summaryOf = (channel: number, stimulus: number): EventChannelSummary | null =>
    study?.events ? summarizeEventChannel(study.events, study.cells, stimulus, channel, study.order) : null
  /** Every recording on a stimulus, by participant. */
  function recordingsOn(stimulus: number): Map<number, { start: number; end: number }> {
    const out = new Map<number, { start: number; end: number }>()
    const cells = study?.cells
    if (!study || !cells) return out
    for (const p of study.order) if (cells.count(stimulus, p) > 0) out.set(p, { start: cells.startTime(stimulus, p), end: cells.endTime(stimulus, p) })
    return out
  }
  const extentOf = (recs: Map<number, { start: number; end: number }>, ...summaries: (EventChannelSummary | null)[]) =>
    Math.max(0, ...[...recs.values()].map(r => r.end), ...summaries.map(s => s?.extent ?? 0))

  const colourOf = (id: number) => ui.item(id)?.color ?? '#888888'
  const stimulusName = $derived(study?.stimuli.find(s => s.id === scope)?.name ?? '')

  // ── The page's counts: on the stimulus shown, or on all of them (each person once) ──
  const perStimulus = $derived.by(() => (study && shown ? study.stimuli.map(s => ({ stimulus: s, summary: summaryOf(shown.id, s.id) })) : []))
  const counts = $derived.by(() => {
    const on = scope === null ? perStimulus.map(p => p.summary) : perStimulus.filter(p => p.stimulus.id === scope).map(p => p.summary)
    const people = new Set<number>()
    let occurrences = 0
    for (const s of on) {
      if (!s) continue
      occurrences += s.occurrences
      for (const row of s.rows) if (row.spans.length > 0) people.add(row.participant)
    }
    return { occurrences, people: people.size }
  })
  /** An interval channel's recipe and what its pairing skipped where the page looks. */
  const made = $derived.by(() => {
    void ui.version
    return shown ? ui.data.madeFrom(shown.id, scope === null ? null : (engine.metadata?.stimuli.partsOf(scope) ?? [scope])) : null
  })

  /** The plots whose time range starts or ends at the event shown. */
  const usedBy = $derived.by(() => {
    void ui.version
    const n = shown ? ui.data.plotsUsing(shown.id) : 0
    return n === 0 ? 'No plot' : plural(n, 'plot', 'plots')
  })

  /** Delete: a channel holding an imported part runs a task over the recordings it is on; one made only of intervals goes at once. */
  function linksOf(item: NamedItem): PageLink[] {
    void ui.version
    if (ui.data.isImported(item.id)) {
      const all = ui.data.importedRecordings(item.id).map(recordingKey)
      return [{ label: `Delete ${item.name}…`, icon: Trash2, danger: true, onclick: () => ui.start(new DeleteTask(item.id, item.name, all)) }]
    }
    if (!ui.data.isInterval(item.id)) return []
    return [{ label: `Delete ${item.name}`, icon: Trash2, danger: true, onclick: () => ui.run({ kind: 'delete-interval', id: item.id, name: item.name }) }]
  }

  // ── Overviews ────────────────────────────────────────────────────────────

  /** All stimuli: a ring per channel and stimulus. */
  function ringsOf(channels: readonly { id: number; name: string; colour: string; ids: readonly number[] }[]): RingRow[] {
    const events = study?.events
    if (!study || !events) return []
    return channels.map(c => ({
      id: c.id,
      name: c.name,
      colour: c.colour,
      cells: study.stimuli.map(st => {
        const n = presenceCount(events, study.cells, st.id, c.ids, study.order)
        return n.with > 0 ? { have: n.with, of: n.of } : null
      }),
    }))
  }
  const rings = $derived(scope === null ? ringsOf(ui.items.map(i => ({ id: i.id, name: i.name, colour: colourOf(i.id), ids: [i.id] }))) : [])

  /** One stimulus: every occurrence of each channel, over the recordings' length. */
  const timeline = $derived.by(() => {
    const at = scope
    if (!study?.events || at === null) return null
    return stimulusTimeline(study.events, study.cells, at, ui.items.map(i => ({ id: i.id, name: i.name, colour: colourOf(i.id) })), study.order)
  })

  // ── A channel open ───────────────────────────────────────────────────────

  /** On one stimulus: each person's recording with the channel on it; nothing at all, or far from the rest, in bold. */
  const people = $derived.by(() => {
    const at = scope
    if (!study || !shown || at === null) return null
    const summary = summaryOf(shown.id, at)
    const recs = recordingsOn(at)
    const byP = new Map(summary?.rows.map(r => [r.participant, r] as const) ?? [])
    const counts = study.order.map(p => (byP.get(p)?.spans.length ?? 0) / 2)
    const far = farFromOthers(counts.filter((c, k) => c > 0 && recs.has(study.order[k])))
    const rows: RecordingRow[] = study.order.map((p, k) => {
      const recording = recs.get(p) ?? null
      const spans = byP.get(p)?.spans ?? new Float64Array(0)
      const c = counts[k]
      // Counted like the page's facts: occurrences on a row without a recording count too.
      return { id: p, name: nameOf(p), recording, layers: [{ kind: 'occurrences', spans, colour: colourOf(shown.id) }], count: recording || c > 0 ? c : null, strong: recording !== null && (c === 0 || far(c)) }
    })
    // The counts are the page's facts beside it: the headline names what is shown.
    return { rows, extent: extentOf(recs, summary), title: `${shown.name} on ${stimulusName}`, sub: 'One row per person: their recording, and every occurrence on it' }
  })

  /** On every stimulus: small multiples, person by stimulus. */
  const grid = $derived.by(() => {
    if (!study || !shown || scope !== null) return null
    const on = perStimulus.filter(p => p.summary && p.summary.occurrences > 0)
    const recs = on.map(p => recordingsOn(p.stimulus.id))
    const stimuli = on.map((p, k) => ({ id: p.stimulus.id, name: p.stimulus.name, extent: extentOf(recs[k], p.summary) }))
    const rows: GridRow[] = study.order.map(p => ({
      id: p,
      name: nameOf(p),
      cells: on.map((s, k) => {
        const recording = recs[k].get(p)
        if (!recording) return null
        return { recording, spans: s.summary?.rows.find(r => r.participant === p)?.spans ?? new Float64Array(0) }
      }),
    }))
    const absent = perStimulus.filter(p => !(p.summary && p.summary.occurrences > 0)).map(p => p.stimulus.name)
    return { stimuli, rows, absent }
  })

  // ── Join: the channels as one, before anything is committed ───────────────

  function joinPreview(join: { ids: readonly number[]; into: number | null }) {
    const events = study?.events
    const sources = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)]
    if (!study || !events || sources.length === 0) return null
    const names = sources.map(id => ui.item(id)?.name ?? '')
    const intoName = join.into === null ? null : (ui.item(join.into)?.name ?? null)
    const title = `${names.join(' and ')} as one event`
    const at = scope
    if (at === null) {
      const rows = ringsOf([
        ...sources.map((id, k) => ({ id, name: names[k], colour: colourOf(id), ids: [id] })),
        { id: -1, name: intoName ?? 'Joined', colour: '#1e293b', ids: sources },
      ])
      return { kind: 'rings' as const, rows }
    }
    const recs = recordingsOn(at)
    const sums = sources.map(id => summaryOf(id, at))
    const together = coincidences(events, sources, [at], study.order)
    const rows: RecordingRow[] = study.order.map(p => {
      const layers: RecordingLayer[] = sources.map((id, k) => ({ kind: 'occurrences', spans: sums[k]?.rows.find(r => r.participant === p)?.spans ?? new Float64Array(0), colour: colourOf(id) }))
      const both = together.at.get(`${at}:${p}`)
      if (both) layers.push({ kind: 'dots', times: both, colour: '#1e293b' })
      return { id: p, name: nameOf(p), recording: recs.get(p) ?? null, layers }
    })
    const keys = [{ shape: 'band' as const, label: 'recorded' }, ...sources.map((id, k) => ({ shape: 'mark' as const, colour: colourOf(id), label: names[k] })), { shape: 'dot' as const, colour: '#1e293b', label: 'both at the same moment' }]
    return { kind: 'people' as const, rows, keys, title, sub: `Every occurrence from ${sources.length === 2 ? 'both' : 'all'} on ${stimulusName}, one row per person`, extent: extentOf(recs, ...sums) }
  }

  // ── Pair start and end events: the new events, before anything is committed ──

  function draftPreview(task: EventTask) {
    const meta = engine.metadata
    const events = study?.events
    if (!study || !events || !meta || task.kind !== 'intervals') return null
    const pairs = task.draft.shown.flatMap(row => {
      const start = meta.channels.itemNamed(row.draft.startName)
      const end = meta.channels.itemNamed(row.draft.endName)
      return start === NONE && end === NONE ? [] : [{ row, start, end, colour: start === NONE ? '#7c3aed' : colourOf(start) }]
    })
    if (pairs.length === 0) return null
    const at = scope
    if (at === null) {
      const rows: RingRow[] = pairs.map((pair, k) => ({
        id: k,
        name: pair.row.draft.name,
        colour: pair.colour,
        // A verdict per stimulus: all well, a problem, or the pair is not there.
        cells: study.stimuli.map((st): RingCell => {
          const d = summarizeIntervalDraft(study.draws, study.cells, st.id, pair.start, pair.end, study.order)
          const made = plural(d.intervals, 'occurrence', 'occurrences')
          if (d.errors.length > 0) return { status: 'problem', tip: `${plural(d.errors.length, 'problem', 'problems')}, ${made}` }
          return d.intervals > 0 ? { status: 'ok', tip: made } : null
        }),
      }))
      return { kind: 'rings' as const, rows }
    }
    // The pair with problems shows first: that is what the step asks about.
    const drafts = pairs.map(pair => ({ pair, d: summarizeIntervalDraft(study.draws, study.cells, at, pair.start, pair.end, study.order) }))
    const focus = drafts.find(x => x.d.errors.length > 0) ?? drafts[0]
    const recs = recordingsOn(at)
    const byP = new Map(focus.d.summary.rows.map(r => [r.participant, r] as const))
    const rows: RecordingRow[] = study.order.map(p => {
      const stream = focus.d.streams.get(p)
      const errors = focus.d.errors.filter(e => e.participant === p)
      const layers: RecordingLayer[] = [
        { kind: 'intervals', spans: byP.get(p)?.spans ?? new Float64Array(0), colour: focus.pair.colour },
        { kind: 'marks', times: Float64Array.from([...(stream?.starts ?? []), ...(stream?.ends ?? [])]), colour: GREY },
        ...errors.filter(e => e.kind === 'unclosed-start').map((e): RecordingLayer => ({ kind: 'fade', from: e.time, to: e.until, colour: AMBER })),
        { kind: 'marks', times: Float64Array.from(errors.map(e => e.time)), colour: AMBER, bold: true },
      ]
      return { id: p, name: nameOf(p), recording: recs.get(p) ?? null, layers }
    })
    const keys = [
      { shape: 'band' as const, label: 'recorded' },
      { shape: 'bar' as const, colour: focus.pair.colour, label: `${focus.pair.row.draft.name}, while it lasts` },
      { shape: 'mark' as const, colour: GREY, label: 'a start or an end' },
      { shape: 'problem' as const, colour: AMBER, label: 'a problem' },
    ]
    return { kind: 'people' as const, rows, keys, title: `${focus.pair.row.draft.startName} to ${focus.pair.row.draft.endName} on ${stimulusName}`, sub: `The new event ${focus.pair.row.draft.name}, one row per person`, extent: extentOf(recs, focus.d.summary) }
  }
</script>

{#snippet row(item: NamedItem)}
  <RowText name={item.name} parts={item.parts.length} swatch={item.color} />
{/snippet}

{#snippet page(item: NamedItem)}
  <ItemPage {...namedPage(ui, item, 'Events', linksOf(item))} colour={{ color: colourOf(item.id), swatches: ui.data.swatches(item.id), oncommit: color => ui.run({ kind: 'colour', id: item.id, color }) }}>
    {#snippet facts()}
      {#if made}
        <PaneFactRow label="Made from" lines={made.lines} />
        {#if made.skipped > 0}<PaneFactRow label="Skipped" lines={[`${count(made.skipped)} incomplete`]} />{/if}
      {/if}
      <PaneFactRow label="Occurrences" lines={[count(counts.occurrences)]} />
      <PaneFactRow label="Occurs for" lines={[peopleWords(counts.people, study?.order.length ?? 0)]} />
      <PaneFactRow label="Used by" lines={[usedBy]} />
    {/snippet}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  {#if people}
    <RecordingRows stimulus={scope === null ? null : { id: scope, name: stimulusName }} title={people.title} sub={people.sub} countLabel="Occurrences" extent={people.extent} rows={people.rows} />
  {:else if grid}
    <RecordingGrid title="{item.name} per person and stimulus" sub="Each person's recording on each stimulus, with every occurrence on it" colour={colourOf(item.id)} counted={n => `${n} ${item.name}`} stimuli={grid.stimuli} rows={grid.rows} absent={grid.absent} />
  {/if}
{/snippet}

{#snippet overview(listView: ListView | null)}
  {#if timeline && scope !== null}
    <EventTimeline {listView} stimulus={{ id: scope, name: stimulusName }} recordings={timeline.recordings} extent={timeline.extent} rows={timeline.rows} />
  {:else if study}
    <EventRings {listView} stimuli={study.stimuli} rows={rings} onstimulus={onscope} />
  {/if}
{/snippet}

{#snippet ownTask(task: EventTask)}
  {#key task}
    {#if task.kind === 'intervals'}<EventIntervalsTask {ui} {task} />{:else}<EventDeleteTask {ui} {task} />{/if}
  {/key}
{/snippet}

{#snippet preview(view: ReturnType<typeof joinPreview> | ReturnType<typeof draftPreview>)}
  {#if view?.kind === 'people'}
    <RecordingRows stimulus={scope === null ? null : { id: scope, name: stimulusName }} title={view.title} sub={view.sub} keys={view.keys} extent={view.extent} rows={view.rows} />
  {:else if view?.kind === 'rings' && study}
    <EventRings listView={null} stimuli={study.stimuli} rows={view.rows} onstimulus={onscope} />
  {:else}
    {@render overview(null)}
  {/if}
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {@render preview(joinPreview(join))}
{/snippet}

{#snippet taskView(task: EventTask)}
  {@const deleting = task.kind === 'delete' ? ui.item(task.id) : null}
  {#if deleting}
    {@render data(deleting)}
  {:else}
    {@render preview(draftPreview(task))}
  {/if}
{/snippet}

<Library {ui} label="Events" {scope} {row} {menu} {page} links={linksOf} {data} {overview} dataName="occurrences" {ownTask} {taskView} {joinView} />
