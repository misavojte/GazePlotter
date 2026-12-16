<script lang="ts">
  import Scan from 'lucide-svelte/icons/scan'
  import Frame from 'lucide-svelte/icons/frame'
  import ImagePlus from 'lucide-svelte/icons/image-plus'
  import ImageUp from 'lucide-svelte/icons/image-up'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import { untrack } from 'svelte'
  import { fitOf, needsScreen, type Fit } from '$lib/data/media/placement'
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
  import type { AxisLibraryUi, AxisScreen } from './colouredLibraryUi'
  import PlacementMark from './PlacementMark.svelte'
  import ScreenPage from './ScreenPage.svelte'
  import Rows from './kit/Rows.svelte'
  import { screenSummary } from './screenPage'
  import ScreenFigure from './ScreenFigure.svelte'
  import { PLACEMENT_ORDER, PLACEMENT_WORDS } from './placementWords'
  import ParticipantRecordings from './ParticipantRecordings.svelte'
  import StimulusScreens from './StimulusScreens.svelte'
  import { screenLanes } from '$lib/data/library/ownScreens'
  import StimuliOverview, { type Placing } from './StimuliOverview.svelte'
  import { placementOpen } from '$lib/data/library/placementOpen'
  import StimuliJoin from './StimuliJoin.svelte'
  import AttachFilesTask from './AttachFilesTask.svelte'
  import AttachFigure from './AttachFigure.svelte'
  import { AttachTask } from './attachTask.svelte'
  import { plainPlan } from '$lib/session/screenFileCheck'
  import { participantRecordings, recordedBy } from '$lib/data/library/participantSummary'
  import ParticipantsOverview from './ParticipantsOverview.svelte'
  import type { ListView } from './kit/listView.svelte'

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
  const { engine, ingest, toastState } = getGazePlotterSession()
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
  /** What is still open on each stimulus, in list order (`placementOpen`). */
  const openPlacements = $derived.by((): ReadonlyMap<number, 'rule' | 'screen'> => {
    void ui.version
    void engine.mediaVersion
    const out = new Map<number, 'rule' | 'screen'>()
    if (!stimuli) return out
    for (const { id } of ui.items) {
      const what = placementOpen(engine, id)
      if (what) out.set(id, what)
    }
    return out
  })
  /** The placement rules as a menu: each, picked, counts for every one of `ids`, one undo step. Those that need the screen's size wait for it. */
  function placementItems(ids: readonly number[]): MenuItem[] {
    const cells = untrack(() => engine.cells)
    const known = cells !== null && ids.some(id => cells.commonScreen(id) !== null)
    return PLACEMENT_ORDER.filter(fit => fit !== 'custom').map(fit => ({
      label: PLACEMENT_WORDS[fit].label,
      disabled: needsScreen(fit) && !known,
      disabledReason: "The screen's size is unknown. Set it on the Screen page.",
      onAction: () => ui.run({ kind: 'placement', stimuli: [...ids], placement: { fit, rect: null } }),
    }))
  }
  /**
   * The line above the tiles while something is still open; null without
   * one. The screen comes first, as the rules rest on it; then one menu
   * sets the rule for every picture without one.
   */
  const placing = $derived.by((): Placing | null => {
    const needScreen = [...openPlacements].filter(([, what]) => what === 'screen').map(([id]) => id)
    const ids = needScreen.length > 0 ? needScreen : [...openPlacements.keys()]
    if (ids.length === 0) return null
    const one = ids.length === 1
    const what = one ? (ui.items.find(i => i.id === ids[0])?.name ?? '') : `${count(ids.length)} ${mediaWord(ids.map(id => mediaOf.get(id)?.kind ?? 'image'))}`
    if (needScreen.length > 0) return { text: `Where gaze fell on ${what} is not known until you set the screen, so AOI hits may be wrong.`, onscreen: () => ui.showScreen('screen') }
    return {
      text: `How did your experiment show ${what}? Until you choose, ${one ? 'it sits' : 'they sit'} at the screen's top left, so AOI hits may be wrong. If people could pan or zoom, no choice fits: open the stimulus.`,
      items: placementItems(ids),
    }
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
   * Several files, dropped on the stimuli or picked with Add files…: the
   * Attach task shows where each goes (with `to`, all for that stimulus)
   * before anything is attached. One file dropped on a tile that goes to
   * the screen for everyone without a look is attached at once, as Attach
   * on its page is.
   */
  let filePicker = $state<HTMLInputElement | null>(null)
  let addingTo: number | null = null
  async function attach(files: readonly File[], to: number | null, came: 'dropped' | 'picked') {
    const plan = await ingest.planScreenFiles(files, to)
    const meta = engine.metadata
    const cells = engine.cells
    if (!plan || !meta || !cells) return
    if (to !== null && files.length === 1 && plainPlan(meta, cells, plan)) {
      const changes = await ingest.screenChanges(plan, plan.matches.map(m => m.target), true)
      if (changes.length > 0) ui.run({ kind: 'media', changes })
      return
    }
    ui.start(new AttachTask(plan, came))
  }
  function addFiles(to: number | null) {
    addingTo = to
    filePicker?.click()
  }
  /**
   * Actions: add files, and how the experiment showed the pictures, as one
   * rule for every stimulus with a picture (those of the open selection
   * when one is open), one undo step. Rules that need the screen's size
   * wait for it.
   */
  const menu = $derived.by((): MenuItem[] => {
    if (!stimuli) return []
    void engine.mediaVersion
    const open = ui.selections.open
    const ids = open ? open.rows : ui.items.map(i => i.id)
    const whose = open ? `the pictures of ${open.name}` : 'every picture'
    return [
      { label: 'Add files…', onAction: () => addFiles(null) },
      {
        label: `Show ${whose} as`,
        icon: Frame,
        children: placementItems(ids),
      },
    ]
  })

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
    return [
      { label: `Replace ${word}…`, icon: ImageUp, onclick: () => pickFor(id) },
      { label: `Remove ${word}`, icon: Trash2, danger: true, onclick: () => ui.run({ kind: 'media', changes: [{ stimulus: id, participant: null, file: null }] }) },
    ]
  }
  /** A stimulus's own links, on its page and its row's right-click: Open AOIs, then its file's. */
  const linksOf = (item: NamedItem): PageLink[] => (stimuli ? [{ label: 'Open AOIs', icon: Scan, onclick: () => onaois(item.id) }, ...mediaLinksOf(item.id)] : [])
  const aoiCount = $derived(shown && stimuli && engine.metadata ? getAois(engine, shown.id).length : 0)
  const media = $derived(shown && stimuli ? (mediaOf.get(shown.id) ?? null) : null)

  /** The open stimulus's screens, by size, the most people first, and whether an export mapped its gaze onto the picture. */
  const measured = $derived.by(() => {
    void engine.mediaVersion
    void ui.version
    const cells = untrack(() => engine.cells)
    if (!stimuli || !shown || !cells) return null
    return { screens: cells.screensOn(shown.id), mapped: cells.isMapped(shown.id) }
  })
  /** The "Measured on" lines: each screen size and, with more than one, how many people had it. */
  const measuredLines = $derived.by((): string[] => {
    if (!measured) return []
    if (measured.mapped) return ['The picture itself', 'The export mapped the gaze onto it']
    const size = (e: (typeof measured.screens)[number]) => (e.size ? `${e.size.width} × ${e.size.height} px` : 'Size unknown')
    if (measured.screens.length <= 1) return [measured.screens[0] ? size(measured.screens[0]) : 'Size unknown']
    return measured.screens.map(e => `${size(e)}, ${plural(e.people, 'person', 'people')}`)
  })
  /** How the experiment showed the stimulus, as options: those that need the screen's size wait for it. */
  const placementOptions = $derived.by(() => {
    const known = measured?.screens.some(e => e.size !== null) ?? false
    return PLACEMENT_ORDER.map(fit => {
      const off = needsScreen(fit) && !known
      const { label, description } = PLACEMENT_WORDS[fit]
      return { value: fit, label, description, disabled: off, reason: off ? description : null }
    })
  })

  /** The Screen row's word: what is known of the study's screens. */
  const screenWord = $derived.by(() => {
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return cells ? screenSummary(cells).word : null
  })

  /** A placement rule picked on the stimulus's page; the typed position starts where the picture sits now. */
  function choosePlacement(id: number, fit: Fit) {
    if (!media || media.fit === fit) return
    ui.run({ kind: 'placement', stimuli: [id], placement: { fit, rect: fit === 'custom' ? media.region : null } }, { stay: true })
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
      <span class="second">{ownLine(item.id) ?? `${openPlacements.has(item.id) ? `${m?.kind === 'video' ? 'Video' : 'Picture'}, ${openPlacements.get(item.id) === 'rule' ? 'placement not set' : 'screen not set'}` : mediaLine(m)}, ${peopleWords(coverage.byId.get(item.id) ?? 0, coverage.roster)}`}</span>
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
        {#if measuredLines.length > 0}
          <PaneFactRow label="Measured on" lines={measuredLines}>
            {#snippet door()}{#if measured?.screens.some(e => e.size !== null)}<PaneEditLink onclick={() => ui.showScreen('screen')}>Screen…</PaneEditLink>{/if}{/snippet}
          </PaneFactRow>
        {/if}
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
    {#if stimuli && media && !ownLine(item.id) && measured && !measured.mapped}
      {@const shownMedia = media}
      <PaneSection>
        {#if !measured.screens.some(e => e.size !== null)}
          <p class="needs">Three rules need the screen's size. <PaneEditLink flush onclick={() => ui.showScreen('screen')}>Set the screen…</PaneEditLink></p>
        {/if}
        {#key shownMedia.fit}
          <InputRadio layout="list" legend="How the experiment showed it" options={placementOptions} value={shownMedia.fit ?? ''} onchange={e => choosePlacement(item.id, fitOf(e.detail))}>
            {#snippet figure(value: string)}
              <PlacementMark fit={fitOf(value)} width={shownMedia.width} height={shownMedia.height} screen={measured.screens.find(e => e.size !== null)?.size ?? null} rect={value === 'custom' ? shownMedia.region : null} />
            {/snippet}
          </InputRadio>
        {/key}
        <p class="moved">If the {shownMedia.kind === 'video' ? 'video' : 'picture'} moved on the screen (scrolled, panned or zoomed), no rule fits: attach each participant's screen recording, or import gaze that your eye-tracking software already mapped onto the {shownMedia.kind === 'video' ? 'video' : 'picture'}.</p>
        <div class="moved-link"><PaneEditLink flush onclick={() => addFiles(item.id)}>Attach screen recordings…</PaneEditLink></div>
      </PaneSection>
    {/if}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  {#if stimuli}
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

{#snippet stimuliJoinView(join: JoinPreview)}
  {@const ids = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)]}
  <StimuliJoin {ids} into={join.into} nameOf={id => ui.item(id)?.name ?? ''} note={ui.join?.note ?? null} />
{/snippet}

{#snippet ownTask(task: AttachTask)}
  {#key task}<AttachFilesTask {ui} {task} />{/key}
{/snippet}

{#snippet taskView(task: AttachTask)}
  {#key task}<AttachFigure {task} stimuli={ui.items} version={ui.version} />{/key}
{/snippet}

{#snippet screenRow()}
  <RowText name="Screen" word={screenWord} />
{/snippet}

{#snippet foot()}
  <div class="dock">
    <Rows rows={[{ id: 0, name: 'Screen' }]} label="Screen" row={screenRow} onopen={() => ui.showScreen('screen')} />
  </div>
{/snippet}

{#snippet screenView(_screen: AxisScreen)}
  <ScreenPage {ui} />
{/snippet}

{#snippet screenPane()}
  <ScreenFigure />
{/snippet}

{#snippet overview()}
  <StimuliOverview stimuli={ui.items} {placing} lit={hovered} onhover={id => (hovered = id)} onopen={id => ui.open(id)} ondropfiles={(files, to) => void attach(files, to, 'dropped')} />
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
      void attach(files, addingTo, 'picked')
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
  joinView={stimuli ? stimuliJoinView : joinView}
  ownTask={stimuli ? ownTask : undefined}
  taskView={stimuli ? taskView : undefined}
  lit={hovered}
  onhover={id => (hovered = id)}
  foot={stimuli ? foot : undefined}
  screenView={stimuli ? screenView : undefined}
  pane={stimuli && ui.screen === 'screen' ? screenPane : undefined}
  paneLabel={stimuli && ui.screen === 'screen' ? 'Screen and eye' : undefined}
  dataName={ui.screen === 'screen' ? 'the screen' : stimuli ? 'stimuli' : 'recordings'}
/>

<style>
  /* The study's screen, always in view under the stimuli. */
  .dock {
    flex: none;
    padding: 4px 0 8px;
    border-top: 1px solid var(--c-border);
    background: var(--c-white);
  }
  .moved {
    margin: 8px 0 0;
    font-size: var(--text-sm);
    line-height: 17px;
    color: var(--c-darkgrey);
  }
  .moved-link {
    margin-top: 4px;
  }
  .needs {
    margin: 0 0 8px;
    font-size: var(--text-sm);
    line-height: 17px;
    color: var(--c-darkgrey);
  }
  .files {
    display: none;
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
