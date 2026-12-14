<script lang="ts">
  import Scan from 'lucide-svelte/icons/scan'
  import ImagePlus from 'lucide-svelte/icons/image-plus'
  import ImageUp from 'lucide-svelte/icons/image-up'
  import Scaling from 'lucide-svelte/icons/scaling'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getAois, getStimuli, mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import { NONE } from '$lib/data/parts/table'
  import { count, mediaLine, mediaWord, plural } from '$lib/data/library/format'
  import { formatPlaybackTime } from '$lib/shared/format'
  import { peopleWords } from '$lib/data/library/words'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import type { AxisKind } from '$lib/data/library/partLibraryData'
  import type { ShownMedium } from '$lib/data/media/table'
  import type { MenuItem } from '$lib/context-menu'
  import { readMediaFile, MEDIA_FILE_ACCEPT, SCREEN_FILE_ACCEPT } from '$lib/session/mediaUpload'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import type { PageLink } from './kit/PageLinks.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import type { AxisLibraryUi } from './colouredLibraryUi'
  import ParticipantRecordings from './ParticipantRecordings.svelte'
  import StimulusScreens from './StimulusScreens.svelte'
  import { screenLanes } from '$lib/data/library/ownScreens'
  import StimuliOverview from './StimuliOverview.svelte'
  import { participantRecordings, recordedBy } from '$lib/data/library/participantSummary'
  import ParticipantsOverview from './ParticipantsOverview.svelte'
  import type { ListView } from './kit/listView.svelte'
  import EventTimeline from './events/EventTimeline.svelte'
  import { stimulusTimeline } from './eventSummary'
  import { getParticipantOrderVector } from '$lib/data/engine'

  /**
   * The Participants or Stimuli library (slice 3b) in the kit's library
   * shell: the list or an item's page on the left; on the right the
   * participant's recordings per stimulus, or the stimulus's picture; with
   * the list showing, every participant's recordings on every stimulus, or
   * every stimulus's picture.
   * Stimuli rows are double height: the picture, the name, and a line
   * saying what the media is; a stimulus's page and its row's right-click
   * have Open AOIs and its file's links (Attach, or Replace, Reset and
   * Remove), built from the data whatever the right side shows.
   */
  interface Props {
    ui: AxisLibraryUi
    axis: AxisKind
    /** Opens the AOIs library on a stimulus. */
    onaois: (stimulus: number) => void
  }

  let { ui, axis, onaois }: Props = $props()
  const { engine, ingest, toastState, prepare } = getGazePlotterSession()
  const stimuli = $derived(axis === 'stimulus')
  const label = $derived(stimuli ? 'Stimuli' : 'Participants')

  // ── Stimuli: the picture in the row, the file verbs and facts on the page ─

  /** Every stimulus's shown file by id (its lead row's), read once per change (not per row). */
  const mediaOf = $derived.by((): ReadonlyMap<number, ShownMedium> => {
    void ui.version
    const out = new Map<number, ShownMedium>()
    for (const item of ui.items) {
      const m = stimulusMedium(engine, item.id)
      if (m && m.kind !== null) out.set(item.id, m)
    }
    return out
  })

  /** How many participants have a recording on each stimulus, by id, and the roster. */
  const coverage = $derived.by((): { byId: ReadonlyMap<number, number>; roster: number } => {
    void ui.version
    const meta = engine.metadata
    const cells = engine.cells
    if (!stimuli || !meta || !cells) return { byId: new Map(), roster: 0 }
    const ids = ui.items.map(i => i.id)
    const counts = recordedBy(cells, ids)
    return { byId: new Map(ids.map((id, k) => [id, counts[k]])), roster: meta.participants.order.length }
  })

  /** Each stimulus that shows each participant's own video: its lanes, by id, read once per change. */
  const lanesOf = $derived.by((): ReadonlyMap<number, ReturnType<typeof screenLanes>> => {
    void ui.version
    const out = new Map<number, ReturnType<typeof screenLanes>>()
    if (!stimuli) return out
    for (const item of ui.items) {
      const lanes = screenLanes(engine, item.id)
      if (lanes.length > 0) out.set(item.id, lanes)
    }
    return out
  })
  /** "Each participant's own video, 24 of 25 people": of those recorded on it, who has a video here. */
  function ownLine(id: number): string | null {
    const lanes = lanesOf.get(id)
    if (!lanes) return null
    const missing = lanes.filter(l => l.problem !== null).length
    return missing === 0
      ? `Each participant's own video, ${plural(lanes.length, 'person', 'people')}`
      : `Each participant's own video, ${count(missing)} of ${count(lanes.length)} missing`
  }

  /**
   * Add files…: pictures, videos and AOI files matched to the screens by
   * name (with `to`, all for that stimulus), the rest asked about in Check
   * files, all added as one undo step. Files dropped on the stimuli take the
   * same way in.
   */
  let filePicker = $state<HTMLInputElement | null>(null)
  let addingTo: number | null = null
  async function attach(files: readonly File[], to: number | null = null) {
    const updates = await ingest.screenChangesFor(files, to)
    if (updates.length === 0) return
    ui.run({ kind: 'media', changes: updates })
  }
  function addFiles(to: number | null) {
    addingTo = to
    filePicker?.click()
  }
  const menu = $derived<MenuItem[]>(stimuli ? [{ label: 'Add files…', onAction: () => addFiles(null) }] : [])

  /** The row and the tile under the pointer: each lights the other. */
  let hovered = $state<number | null>(null)

  let stage = $state<ReturnType<typeof StimulusScreens> | null>(null)
  const shown = $derived(ui.shown)

  /** Whose screen the open stimulus's page shows: null, All participants (or its one screen for everyone). Another stimulus starts on All participants. */
  let screenFor = $state<{ stimulus: number; participant: number | null }>({ stimulus: -1, participant: null })
  const screen = $derived(shown && screenFor.stimulus === shown.id ? screenFor.participant : null)

  /** One screen's file, picked for it: attached, or replacing the one there (a picture keeps its placement). */
  let onePicker = $state<HTMLInputElement | null>(null)
  let pickingFor: { stimulus: number; participant: number | null } | null = null
  /** The stimulus whose picked file is being read. */
  let reading = $state<number | null>(null)
  function pickFor(id: number, participant: number | null = null) {
    pickingFor = { stimulus: id, participant }
    onePicker?.click()
  }
  async function attachOne(file: File, to: { stimulus: number; participant: number | null }) {
    reading = to.stimulus
    let built: Awaited<ReturnType<typeof readMediaFile>>
    try {
      built = await readMediaFile(file)
    } catch {
      toastState.addWarning(`This browser cannot open ${file.name}.`)
      return
    } finally {
      reading = null
    }
    ui.run({ kind: 'media', changes: [{ ...to, file: built }] })
    if (to.stimulus === shown?.id) stage?.fit()
  }

  /**
   * A stimulus's file links. With each participant's own video: Add files…,
   * and on one participant's screen Attach, or Replace and Remove "P14's
   * video". Else Attach without a file; with one Replace, Reset to its own
   * size and Remove (last, in red).
   */
  function mediaLinksOf(id: number): PageLink[] {
    if (lanesOf.has(id)) {
      const add: PageLink = { label: 'Add files…', icon: ImagePlus, onclick: () => addFiles(id) }
      const p = shown?.id === id ? screen : null
      if (p === null) return [add]
      const whose = `${engine.metadata?.participants.itemName[p] ?? ''}'s video`
      const own = mediumOfCell(engine, id, p)
      if (!own || own.kind === null) return [{ label: `Attach ${whose}…`, icon: ImagePlus, onclick: () => pickFor(id, p) }, add]
      return [
        { label: `Replace ${whose}…`, icon: ImageUp, onclick: () => pickFor(id, p) },
        add,
        { label: `Remove ${whose}`, icon: Trash2, danger: true, onclick: () => ui.run({ kind: 'media', changes: [{ stimulus: id, participant: p, file: null }] }) },
      ]
    }
    const m = mediaOf.get(id)
    if (!m || m.kind === null) return [{ label: 'Attach picture or video…', icon: ImagePlus, onclick: () => pickFor(id) }]
    const word = mediaWord([m.kind])
    const own = m.mapping === NONE
    return [
      { label: `Replace ${word}…`, icon: ImageUp, onclick: () => pickFor(id) },
      {
        label: 'Reset to its own size',
        icon: Scaling,
        reason: own ? 'It already sits in its own pixels.' : null,
        onclick: () => ui.run({ kind: 'placement', stimulus: id, region: { x: 0, y: 0, width: m.width, height: m.height } }),
      },
      { label: `Remove ${word}`, icon: Trash2, danger: true, onclick: () => ui.run({ kind: 'media', changes: [{ stimulus: id, participant: null, file: null }] }) },
    ]
  }
  /** A stimulus's own links, on its page and its row's right-click: Open AOIs, then its file's. */
  const linksOf = (item: NamedItem): PageLink[] => (stimuli ? [{ label: 'Open AOIs', icon: Scan, onclick: () => onaois(item.id) }, ...mediaLinksOf(item.id)] : [])
  const aoiCount = $derived(shown && stimuli && engine.metadata ? getAois(engine, shown.id).length : 0)
  const media = $derived(shown && stimuli ? (mediaOf.get(shown.id) ?? null) : null)

  /**
   * The open stimulus's events under its stage: each event on it with every
   * person's occurrences, over the recordings' length. A row opens the event
   * in Events. Read only when the stimulus has an event.
   */
  const eventRows = $derived.by(() => {
    void ui.version
    void engine.eventVersion
    const events = prepare.uis.events
    void events.version
    if (!stimuli || !shown || !engine.metadata || !engine.events) return null
    const channels = events.items.map(i => ({ id: i.id, name: i.name, colour: i.color ?? '#888888' }))
    const line = stimulusTimeline(engine.events, engine.cells, shown.id, channels, [...getParticipantOrderVector(engine)])
    const rows = line.rows.filter(r => r.spans !== null)
    return rows.length === 0 ? null : { ...line, rows }
  })
  function openEvent(id: number) {
    if (!shown) return
    prepare.uis.events.open(id)
    prepare.open('events', shown.id)
  }

  /** The open participant's page facts: on how many stimuli they were recorded, and for how long in all. */
  const recorded = $derived.by(() => {
    void ui.version
    const cells = engine.cells
    if (stimuli || !shown || !engine.metadata || !cells) return null
    const ids = getStimuli(engine).map(s => s.id)
    const on = participantRecordings(cells, shown.id, ids).filter(r => r !== null)
    return { on: on.length, of: ids.length, ms: on.reduce((sum, r) => sum + (r.end - r.start), 0) }
  })
</script>

{#snippet row(item: NamedItem)}
  {#if stimuli}
    {@const m = mediaOf.get(item.id) ?? null}
    <span class="lines">
      <span class="first"><RowText name={item.name} parts={item.parts.length} /></span>
      <span class="second">{ownLine(item.id) ?? `${mediaLine(m)}, ${peopleWords(coverage.byId.get(item.id) ?? 0, coverage.roster)}`}</span>
    </span>
  {:else}
    <RowText name={item.name} parts={item.parts.length} />
  {/if}
{/snippet}

{#snippet page(item: NamedItem)}
  <ItemPage {...namedPage(ui, item, label, linksOf(item))}>
    {#snippet facts()}
      {#if stimuli}
        {@const own = ownLine(item.id)}
        {#if own}
          <PaneFactRow label="Videos" lines={[own]} wrap />
        {:else}
          <PaneFactRow label="File" lines={media ? [media.name, mediaLine(media)] : [mediaLine(null)]} />
        {/if}
        <PaneFactRow label="AOIs" lines={[plural(aoiCount, 'AOI', 'AOIs')]} />
        <PaneFactRow label="Recorded by" lines={[peopleWords(coverage.byId.get(item.id) ?? 0, coverage.roster)]} />
      {:else}
        {@const groups = ui.selections.list.filter(s => s.rows.includes(item.id)).map(s => s.name)}
        {#if recorded}
          <PaneFactRow label="Recorded on" lines={[`${count(recorded.on)} of ${plural(recorded.of, 'stimulus', 'stimuli')}`]} />
          <PaneFactRow label="Recorded for" lines={[formatPlaybackTime(recorded.ms)]} />
        {/if}
        {#if item.parts.length === 1 && item.parts[0].originalName !== item.name}
          <PaneFactRow label="Name in your file" lines={[item.parts[0].originalName]} />
        {/if}
        {#if groups.length > 0}
          <PaneFactRow label="In selections" lines={[groups.join(', ')]} wrap />
        {/if}
      {/if}
    {/snippet}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  {#if stimuli}
    <div class="stage">
      <div class="screens">
      <StimulusScreens
        bind:this={stage}
        stimulus={item.id}
        {screen}
        onscreen={participant => (screenFor = { stimulus: item.id, participant })}
        onmedia={command => ui.run(command)}
        onattach={participant => pickFor(item.id, participant)}
        onaddfiles={() => addFiles(item.id)}
        reading={reading === item.id}
      />
      </div>
      {#if eventRows}
        <!-- As tall as its rows, up to two fifths of the side; past that it scrolls. -->
        <div class="events" style:height="{Math.min(52 + 56 + 32 * eventRows.rows.length, 400)}px">
          <EventTimeline listView={null} stimulus={{ id: item.id, name: item.name }} recordings={eventRows.recordings} extent={eventRows.extent} rows={eventRows.rows} onrow={openEvent} />
        </div>
      {/if}
    </div>
  {:else}
    <ParticipantRecordings participants={[item.id]} />
  {/if}
{/snippet}

{#snippet participantsOverview(listView: ListView | null)}
  <ParticipantsOverview {listView} participants={ui.items} />
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {@const ids = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)]}
  {#if ids.length > 1}
    <ParticipantRecordings participants={ids} title="{ids.map(id => ui.item(id)?.name ?? '').join(' and ')} as one participant" />
  {:else}
    {@render participantsOverview(null)}
  {/if}
{/snippet}

{#snippet overview()}
  <StimuliOverview stimuli={ui.items} lit={hovered} onhover={id => (hovered = id)} onopen={id => ui.open(id)} ondropfiles={(files, to) => void attach(files, to)} />
{/snippet}

{#if stimuli}
  <input
    class="files"
    type="file"
    multiple
    accept={SCREEN_FILE_ACCEPT}
    bind:this={filePicker}
    onchange={e => {
      const files = [...(e.currentTarget.files ?? [])]
      e.currentTarget.value = ''
      void attach(files, addingTo)
    }}
  />
  <input
    class="files"
    type="file"
    accept={MEDIA_FILE_ACCEPT}
    bind:this={onePicker}
    onchange={e => {
      const file = e.currentTarget.files?.[0]
      e.currentTarget.value = ''
      if (file && pickingFor) void attachOne(file, pickingFor)
    }}
  />
{/if}

<Library
  {ui}
  {menu}
  {label}
  {row}
  rowSize={stimuli ? 'tall' : 'regular'}
  {page}
  links={linksOf}
  {data}
  overview={stimuli ? overview : participantsOverview}
  joinView={stimuli ? undefined : joinView}
  lit={hovered}
  onhover={id => (hovered = id)}
  dataName={stimuli ? 'stimuli' : 'recordings'}
/>

<style>
  .files {
    display: none;
  }
  /* The picture fills the right side's height, on the canvas itself. */
  .stage {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  /* The screens take what the events leave, never drawing under them. */
  .screens {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .events {
    flex: none;
    max-height: 40%;
    min-height: 0;
  }
  .lines {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    gap: 2px;
  }
  .first {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .second {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
</style>
