<script lang="ts">
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import { untrack } from 'svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import type { MenuItem } from '$lib/context-menu'
  import { getGazePlotterSession } from '$lib/session'
  import { getParticipant, getParticipantOrderVector, getStimuli } from '$lib/data/engine'
  import { andList, count, plural } from '$lib/data/library/format'
  import { peopleWords } from '$lib/data/library/words'
  import { NONE } from '$lib/data/parts/table'
  import { EVENT_STRIDE } from '$lib/data/binary/schema'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import type { PageLink } from './kit/PageLinks.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import EventIntervalsTask from './EventIntervalsTask.svelte'
  import EventDeleteTask from './EventDeleteTask.svelte'
  import { EventDeleteTask as DeleteTask, recordingKey } from './eventDelete.svelte'
  import { IntervalsDraft } from './intervalsDraft.svelte'
  import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
  import { presenceCount, stimulusEvents, summarizeEventChannel, summarizeIntervalDraft, type EventChannelSummary } from './eventSummary'
  import EventLanes from './events/EventLanes.svelte'
  import EventTiles, { type EventTile } from './events/EventTiles.svelte'
  import PersonRows, { type PersonNote, type PersonRow } from './events/PersonRows.svelte'
  import PairFigure, { type PairExample, type PairFault } from './events/PairFigure.svelte'
  import Figure from './kit/Figure.svelte'
  import { timeLabel } from './kit/timeAxis'
  import type { EventLibraryUi, EventTask } from './colouredLibraryUi'

  /**
   * The Events library: the channels of the study in the kit's library
   * shell, each right side one centred figure (kit Figure). The header
   * picker says where: one stimulus, or all of them. Across stimuli the
   * figure is a tile per stimulus with a ring of people; within one
   * stimulus, time runs from its onset. With the list showing: on all
   * stimuli, the events and people of each stimulus (E2); on one, a lane
   * per event over time under a line of who still records (E1). An event
   * open: on all stimuli, the people who had it on each (E4); on one,
   * person by person (E3). Pair start and end events draws the new event
   * the same two ways before anything is committed (T1). Each figure says
   * who it counts: who did not record, who recorded without the event,
   * who still records.
   */
  interface Props {
    ui: EventLibraryUi
    /** The stimulus shown, or null for all of them. */
    scope: number | null
    /** Shows one stimulus (a stimulus's tile across stimuli). */
    onscope: (stimulus: number) => void
  }

  let { ui, scope, onscope }: Props = $props()
  const { engine } = getGazePlotterSession()
  const shown = $derived(ui.shown)

  const menu: MenuItem[] = [{ label: 'Pair start and end events…', onAction: () => ui.start({ kind: 'intervals', draft: new IntervalsDraft(engine, () => ui.version), place: new StepPlace() }) }]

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

  // ── Across stimuli: tiles; within one stimulus: time from its onset ────────

  const total = $derived(study?.order.length ?? 0)
  const peopleOf = (n: number) => plural(n, 'person', 'people')

  /** E2, no stimulus and nothing open: per stimulus, the events there and the people who have any, out of everyone. */
  const stimulusTiles = $derived.by((): EventTile[] => {
    const events = study?.events
    if (!study || !events || scope !== null) return []
    const listed = new Set(ui.items.map(i => i.id))
    return study.stimuli.map(st => {
      const on = [...events.channelsOn(st.id)].filter(c => listed.has(c))
      const have = on.length === 0 ? 0 : presenceCount(events, study.cells, st.id, on, study.order).with
      return { id: st.id, name: st.name, have, of: total, first: on.length === 0 ? 'No events' : plural(on.length, 'event', 'events'), second: on.length === 0 ? 'for nobody' : `${count(have)} of ${peopleOf(total)}`, faded: false }
    })
  })

  /** E1, one stimulus and nothing open: a lane per event happening there. */
  const lanes = $derived.by(() => {
    const at = scope
    if (!study?.events || at === null) return null
    return stimulusEvents(study.events, study.cells, at, ui.items.map(i => ({ id: i.id, name: i.name, ids: [i.id] })), study.order)
  })
  const binWords = (ms: number) => (ms === 500 ? 'one half second' : ms === 1000 ? 'one second' : ms < 60000 ? `${ms / 1000} s` : `${ms / 60000} min`)

  /** E4, an event open without a stimulus: per stimulus, the people who had it out of those who recorded it. */
  const itemTiles = $derived.by((): EventTile[] =>
    perStimulus.map(({ stimulus, summary }) => {
      const rows = summary?.rows ?? []
      const recorded = rows.filter(r => r.recording !== null).length
      const have = rows.filter(r => r.spans.length > 0).length
      const times = summary?.occurrences ?? 0
      if (have === 0) return { id: stimulus.id, name: stimulus.name, have: 0, of: rows.length, first: 'Never here', second: recorded === 0 ? 'Nobody recorded it' : `${peopleOf(recorded)} recorded it`, faded: true }
      return { id: stimulus.id, name: stimulus.name, have, of: rows.length, first: `${(times / have).toFixed(1)} times each`, second: `${count(have)} of ${peopleOf(rows.length)}`, faded: false }
    })
  )

  /** E3, an event open on one stimulus: a row per person who had it; who recorded without it, and who did not record. */
  const person = $derived.by(() => {
    const at = scope
    if (!study || !shown || at === null) return null
    const summary = summaryOf(shown.id, at)
    const rows = summary?.rows ?? []
    const drawn: PersonRow[] = rows.filter(r => r.spans.length > 0).map(r => ({ id: r.participant, name: nameOf(r.participant), recording: r.recording, spans: r.spans, count: r.spans.length / 2 }))
    const zero = rows.filter(r => r.recording !== null && r.spans.length === 0).map(r => nameOf(r.participant))
    const there = new Set(rows.map(r => r.participant))
    const absent = study.order.filter(p => !there.has(p)).map(nameOf)
    const recorded = rows.filter(r => r.recording !== null).length
    const had = drawn.filter(r => r.recording !== null).length
    const loose = drawn.length - had
    const times = summary?.occurrences ?? 0
    const lasting = drawn.some(r => r.spans.some((t, i) => i % 2 === 1 && t > r.spans[i - 1]))
    const lead =
      recorded === 0
        ? `${plural(times, 'time', 'times')}, for ${peopleOf(drawn.length)}. Nobody has a recording here, so the time runs to the last one.`
        : `${plural(times, 'time', 'times')}, for ${count(had)} of the ${peopleOf(recorded)} who recorded it.${loose > 0 ? ` ${peopleOf(loose)} more had it without a recording.` : ''}`
    return {
      rows: drawn,
      extent: summary?.extent ?? 0,
      title: `${shown.name} on ${stimulusName}, person by person`,
      lead,
      key: `Grey: how long each recording ran. Each mark: one ${shown.name}${lasting ? ', as long as it lasted' : ''}.`,
      notes: [
        { label: `Recorded, no ${shown.name}: ${count(zero.length)}`, text: zero.join(', ') },
        { label: `Did not record this stimulus: ${count(absent.length)}`, text: absent.join(', ') },
      ],
    }
  })

  // ── Join: the events as one, before anything is committed ─────────────────

  /**
   * What a running Join previews: on one stimulus, a lane per picked event
   * and one for them as one, on one scale; across stimuli, the joined
   * event's tiles (people who had either, out of those who recorded).
   */
  function joinPreview(join: JoinPreview) {
    const events = study?.events
    const sources = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)]
    if (!study || !events || sources.length < 2) return null
    const names = sources.map(id => ui.item(id)?.name ?? '')
    const title = `${andList(names)} as one event`
    const into = join.into === null ? null : (ui.item(join.into)?.name ?? null)
    const at = scope
    if (at !== null) {
      const joined = { id: -1, name: into === null ? 'As one' : `As one: ${into}`, ids: sources }
      const data = stimulusEvents(events, study.cells, at, [...sources.map((id, k) => ({ id, name: names[k], ids: [id] })), joined], study.order)
      // The picked events in the order picked, the joined lane last.
      const lanes = [...sources.flatMap(id => data.lanes.filter(l => l.id === id)), ...data.lanes.filter(l => l.id === -1)]
      return { kind: 'lanes' as const, title, data: { ...data, lanes }, into: sources[0] }
    }
    const tiles: EventTile[] = study.stimuli.map(st => {
      const n = presenceCount(events, study.cells, st.id, sources, study.order)
      let times = 0
      for (const p of study.order) for (const id of sources) times += events.occurrences(st.id, id, p).length / EVENT_STRIDE
      if (n.with === 0) return { id: st.id, name: st.name, have: 0, of: n.of, first: 'Never here', second: n.of === 0 ? 'Nobody recorded it' : `${peopleOf(n.of)} recorded it`, faded: true }
      return { id: st.id, name: st.name, have: n.with, of: n.of, first: plural(times, 'time', 'times'), second: `${count(n.with)} of ${peopleOf(n.of)}`, faded: false }
    })
    return { kind: 'tiles' as const, title, tiles, into: sources[0] }
  }

  // ── Pair start and end events: the new event, before anything is committed ──

  /**
   * T1: what the new event would be. On one stimulus, its occurrences
   * person by person, every start or end that pairs with nothing in amber,
   * then who is left out and why; on all stimuli, a tile per stimulus. With
   * several pairs, the first with something left out shows.
   */
  function pairView(task: EventTask) {
    const meta = engine.metadata
    if (!study || !meta || task.kind !== 'intervals') return null
    // Before a way to pair is picked, the pairs the names suggest stand in, so the first step can show how pairing works.
    const offered = task.draft.method === null ? task.draft.found : task.draft.shown
    const pairs = offered.flatMap(row => {
      const start = meta.channels.itemNamed(row.draft.startName)
      const end = meta.channels.itemNamed(row.draft.endName)
      return start === NONE && end === NONE ? [] : [{ row, start, end, name: row.draft.name || `${row.draft.startName} to ${row.draft.endName}` }]
    })
    if (pairs.length === 0) return null
    const on = scope === null ? study.stimuli.map(s => s.id) : [scope]
    const drafts = pairs.map(pair => ({ pair, per: on.map(st => summarizeIntervalDraft(study.draws, study.cells, st, pair.start, pair.end, study.order)) }))
    const faulty = drafts.find(x => x.per.some(d => d.errors.length > 0))
    const focus = faulty ?? drafts[0]
    const name = focus.pair.name
    const which = pairs.length > 1 ? ` One of ${pairs.length} new events: the first${faulty ? ' with a start or an end left out' : ''}.` : ''

    if (scope === null) {
      const tiles: EventTile[] = study.stimuli.map((st, k) => {
        const d = focus.per[k]
        const rows = d.summary.rows
        const recorded = rows.filter(r => r.recording !== null).length
        const have = rows.filter(r => r.spans.length > 0).length
        const left = d.errors.length
        const first = d.intervals === 0 ? (left > 0 ? `None made, ${count(left)} left out` : 'Not here') : left > 0 ? `${plural(d.intervals, 'time', 'times')}, ${count(left)} left out` : plural(d.intervals, 'time', 'times')
        const second = have > 0 ? `${count(have)} of ${peopleOf(rows.length)}` : recorded === 0 ? 'Nobody recorded it' : `${peopleOf(recorded)} recorded it`
        return { id: st.id, name: st.name, have, of: rows.length, first, second, warn: left > 0, faded: d.intervals === 0 && left === 0 }
      })
      return {
        kind: 'tiles' as const,
        title: `${name} on each stimulus, as it would be made`,
        lead: `Each ring: the people who would have it, out of those who recorded that stimulus. Pick one to see it person by person.${which}`,
        tiles,
      }
    }

    const d = focus.per[0]
    const recorded = d.summary.rows.filter(r => r.recording !== null).length
    const had = d.summary.rows.filter(r => r.recording !== null && r.spans.length > 0).length
    const wrong = new Set(d.errors.map(e => e.participant))
    const rows: PersonRow[] = d.summary.rows.map(r => ({ id: r.participant, name: nameOf(r.participant), recording: r.recording, spans: r.spans, count: r.spans.length / 2 }))
    // The example: the first person whose marks all pair, with their first new event.
    const clean = d.summary.rows.find(r => r.spans.length > 0 && !wrong.has(r.participant))
    const example: PairExample | null = clean ? { name: nameOf(clean.participant), recording: clean.recording, start: clean.spans[0], end: clean.spans[1] } : null
    const faults: PairFault[] = d.summary.rows
      .filter(r => wrong.has(r.participant))
      .map(r => {
        const stream = d.streams.get(r.participant)
        return {
          id: r.participant,
          name: nameOf(r.participant),
          recording: r.recording,
          starts: stream?.starts ?? new Float64Array(0),
          ends: stream?.ends ?? new Float64Array(0),
          spans: r.spans,
          errors: d.errors.filter(e => e.participant === r.participant).map(e => ({ time: e.time, kind: e.kind })),
        }
      })
    const none = d.summary.rows.filter(r => r.spans.length === 0)
    const neither = none.every(r => {
      const stream = d.streams.get(r.participant)
      return !stream || (stream.starts.length === 0 && stream.ends.length === 0)
    })
    const noneNames = none.map(r => nameOf(r.participant))
    const notRecorded = study.order.length - d.summary.rows.length
    const notes: PersonNote[] = [
      { label: `No ${name}: ${count(none.length)}`, text: noneNames.length > 0 && neither ? `${andList(noneNames)} ${noneNames.length === 1 ? 'has' : 'have'} neither event` : noneNames.join(', ') },
      { label: `Did not record ${stimulusName}: ${count(notRecorded)}`, text: notRecorded > 0 ? 'The other participants' : '' },
    ]
    // The figure follows the task's open step: how pairing works first, then what it makes, and on the errors step what it leaves out.
    const step = task.place.open
    const show: 'example' | 'rows' | 'faults' = step === 'errors' && faults.length > 0 ? 'faults' : (step === 'method' || step === null) && example ? 'example' : 'rows'
    const words = {
      example: {
        title: `A start and its end become one ${name}`,
        lead: `${example?.name ?? ''} on ${stimulusName}: each start pairs with the next end.`,
        key: undefined,
      },
      rows: {
        title: `${name} on ${stimulusName}, person by person`,
        lead: `${plural(d.intervals, 'time', 'times')} for ${count(had)} of the ${peopleOf(recorded)} who recorded it, as it would be made.${which}`,
        key: `Grey: how long each recording ran. Each bar: one ${name}, from a start to the next end.`,
      },
      faults: {
        title: `${plural(faults.length, 'person needs', 'people need')} a look`,
        lead: `What pairs with nothing is left out; the rest of their marks still pair.${which}`,
        key: `Grey: how long each recording ran. Each bar: one ${name} made.`,
      },
    }[show]
    return {
      kind: 'rows' as const,
      ...words,
      figure: {
        name,
        startName: focus.pair.row.draft.startName,
        endName: focus.pair.row.draft.endName,
        startColor: focus.pair.start === NONE ? 'var(--c-darkgrey)' : colourOf(focus.pair.start),
        endColor: focus.pair.end === NONE ? 'var(--c-darkgrey)' : colourOf(focus.pair.end),
        example,
        rows,
        extent: d.summary.extent,
        notes,
        faults,
        show,
      },
    }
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
  {#if person}
    <Figure title={person.title} lead={person.lead} key={person.key}>
      <PersonRows rows={person.rows} extent={person.extent} countLabel="Times" notes={person.notes} color={colourOf(item.id)} />
    </Figure>
  {:else if scope === null}
    {const places = $derived(itemTiles.filter(t => t.have > 0).length)}
    <Figure
      title="{item.name} on each stimulus"
      lead="{plural(counts.occurrences, 'time', 'times')}, for {count(counts.people)} of {peopleOf(total)}, on {count(places)} of the {count(itemTiles.length)} stimuli. Each ring fills with the people who had it there, out of those who recorded that stimulus. Pick one to see it person by person."
    >
      <EventTiles tiles={itemTiles} color={colourOf(item.id)} onopen={onscope} />
    </Figure>
  {/if}
{/snippet}

{#snippet overview()}
  {#if lanes && scope !== null}
    <Figure
      title="When events happen on {stimulusName}"
      lead="{lanes.lanes.length === 0 ? `None of the ${count(ui.items.length)} events happen here.` : `${count(lanes.lanes.length)} of the ${count(ui.items.length)} events happen here.`} {lanes.recorded === 0 ? 'Nobody recorded it.' : `${count(lanes.recorded)} of ${peopleOf(total)} recorded it, for up to ${timeLabel(lanes.longest)} s.`}"
      key={lanes.lanes.length === 0 ? undefined : `Each bar counts occurrences in ${binWords(lanes.bin)}, all lanes on one scale; the tallest bar is ${count(lanes.tallest)}. Lanes run in the order things usually first happen.`}
    >
      <EventLanes data={lanes} stimulus={stimulusName} {colourOf} />
    </Figure>
  {:else if study}
    <Figure title="Which stimulus each event belongs to" lead="{plural(ui.items.length, 'event', 'events')} on {plural(study.stimuli.length, 'stimulus', 'stimuli')}. Each ring fills with the people who have any event there, out of all {count(total)}. Pick a stimulus to see when they happen.">
      <EventTiles tiles={stimulusTiles} color="var(--c-events)" onopen={onscope} />
    </Figure>
  {/if}
{/snippet}

{#snippet ownTask(task: EventTask)}
  {#key task}
    {#if task.kind === 'intervals'}<EventIntervalsTask {ui} {task} />{:else}<EventDeleteTask {ui} {task} />{/if}
  {/key}
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {const view = $derived(joinPreview(join))}
  {const note = $derived(ui.join?.note ?? null)}
  {#if view?.kind === 'lanes'}
    <Figure
      title={view.title}
      lead="Joined, they become one event: every occurrence of each counts as one of it, here on {stimulusName}.{note ? ` ${note}` : ''}"
      key="The last lane is the joined event. Each bar counts occurrences in {binWords(view.data.bin)}, all lanes on one scale."
    >
      <EventLanes data={view.data} stimulus={stimulusName} colourOf={id => colourOf(id === -1 ? view.into : id)} />
    </Figure>
  {:else if view?.kind === 'tiles'}
    <Figure
      title={view.title}
      lead="Joined, they become one event. Each ring fills with the people who had either of them there, out of those who recorded that stimulus.{note ? ` ${note}` : ''}"
      key="Pick a stimulus to see each of them and the joined event over time."
    >
      <EventTiles tiles={view.tiles} color={colourOf(view.into)} onopen={onscope} />
    </Figure>
  {:else}
    {@render overview()}
  {/if}
{/snippet}

{#snippet taskView(task: EventTask)}
  {const deleting = $derived(task.kind === 'delete' ? ui.item(task.id) : null)}
  {const pair = $derived(deleting ? null : pairView(task))}
  {#if deleting}
    {@render data(deleting)}
  {:else if pair?.kind === 'rows'}
    <Figure title={pair.title} lead={pair.lead} key={pair.key}>
      <PairFigure {...pair.figure} color="var(--c-events)" />
    </Figure>
  {:else if pair?.kind === 'tiles'}
    <Figure title={pair.title} lead={pair.lead}>
      <EventTiles tiles={pair.tiles} color="var(--c-events)" onopen={onscope} />
    </Figure>
  {:else}
    {@render overview()}
  {/if}
{/snippet}

<Library {ui} label="Events" {scope} {row} {menu} {page} links={linksOf} {data} {overview} dataName="occurrences" {ownTask} {taskView} {joinView} />
