<script lang="ts">
  import Scan from 'lucide-svelte/icons/scan'
  import Frame from 'lucide-svelte/icons/frame'
  import ImagePlus from 'lucide-svelte/icons/image-plus'
  import ImageUp from 'lucide-svelte/icons/image-up'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import { untrack } from 'svelte'
  import { needsScreen, type Fit } from '$lib/data/media/placement'
  import { getGazePlotterSession } from '$lib/session'
  import { getAois, mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import { count, mediaLine, mediaWord, plural } from '$lib/data/library/format'
  import { peopleWords } from '$lib/data/library/words'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import type { ShownMedium } from '$lib/data/media/table'
  import type { MenuItem } from '$lib/context-menu'
  import { readMediaFile, MEDIA_FILE_ACCEPT, SCREEN_FILE_ACCEPT } from '$lib/session/mediaUpload'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import type { PageLink } from './kit/PageLinks.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import type { StimulusLibraryUi, StimulusScreen, StimulusTask } from './colouredLibraryUi'
  import CheckMark from './surfaces/CheckMark.svelte'
  import SurfacePage from './surfaces/SurfacePage.svelte'
  import SurfaceFigure from './surfaces/SurfaceFigure.svelte'
  import PlacementGrid from './surfaces/PlacementGrid.svelte'
  import ScreenAsk from './surfaces/ScreenAsk.svelte'
  import PlacementPage from './surfaces/PlacementPage.svelte'
  import PlacementCandidates from './surfaces/PlacementCandidates.svelte'
  import CoordinatesPage from './surfaces/CoordinatesPage.svelte'
  import CoordinatesFigure from './surfaces/CoordinatesFigure.svelte'
  import AnotherScreen from './surfaces/AnotherScreenTask.svelte'
  import AnotherScreenFigure from './surfaces/AnotherScreenFigure.svelte'
  import { screenName } from './surfaces/surfaceWords'
  import { surfaceGroups, type Check, type SurfaceGroup } from '$lib/data/library/surfaces'
  import type { Trial } from '$lib/data/media/screenChange'
  import { placementOpen } from '$lib/data/library/placementOpen'
  import { PLACEMENT_ORDER, PLACEMENT_WORDS } from '$lib/data/library/placementWords'
  import StimulusScreens from './StimulusScreens.svelte'
  import { screenLanes } from '$lib/data/library/ownScreens'
  import StimuliOverview from './StimuliOverview.svelte'
  import StimuliJoin from './StimuliJoin.svelte'
  import AttachFilesTask from './AttachFilesTask.svelte'
  import AttachFigure from './AttachFigure.svelte'
  import { AttachTask } from './attachTask.svelte'
  import { plainPlan } from '$lib/session/screenFileCheck'
  import { recordedBy } from '$lib/data/library/participantSummary'

  /**
   * The Stimuli library in the kit's library shell: the list or a
   * stimulus's page on the left; on the right its picture, or with the
   * list showing every stimulus's.
   * Rows are double height: the picture, the name, and a line
   * saying what the media is; a stimulus's page and its row's right-click
   * have Open AOIs and its file's links (Attach, or Replace, Reset and
   * Remove), built from the data whatever the right side shows.
   */
  interface Props {
    ui: StimulusLibraryUi
    /** Opens the AOIs library on a stimulus. */
    onaois: (stimulus: number) => void
  }

  let { ui, onaois }: Props = $props()
  const SCREEN_LABEL: Record<StimulusScreen['view'], string> = { surface: 'The eye and the screen', placement: 'How it was shown', coordinates: 'The gaze, read each way' }
  const { engine, ingest, toastState } = getGazePlotterSession()
  const label = 'Stimuli'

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
    if (!meta || !cells) return { byId: new Map(), roster: 0 }
    const ids = ui.items.map(i => i.id)
    const counts = recordedBy(cells, ids)
    return { byId: new Map(ids.map((id, k) => [id, counts[k]])), roster: meta.participants.order.length }
  })

  /** Each stimulus that shows each participant's own video: its lanes, by id, read once per change. */
  const lanesOf = $derived.by((): ReadonlyMap<number, ReturnType<typeof screenLanes>> => {
    void ui.version
    const out = new Map<number, ReturnType<typeof screenLanes>>()
    for (const item of ui.items) {
      const lanes = screenLanes(engine, item.id)
      if (lanes.length > 0) out.set(item.id, lanes)
    }
    return out
  })
  /** What the study's gaze was measured on, with its checks: the one source of them all (`surfaceGroups`). */
  const groups = $derived.by((): SurfaceGroup[] => {
    void ui.version
    void engine.mediaVersion
    void engine.hitEpoch
    return surfaceGroups(engine, names => names.join(', '))
  })
  const groupOf = (trial: Trial | null) => (trial === null ? undefined : groups.find(g => g.trials.some(([s, p]) => s === trial[0] && p === trial[1])))
  /** The stimuli whose placement nobody has said. */
  const unplaced = $derived(new Set(groups.flatMap(g => g.checks.filter(c => c.key === 'placement' && c.state === 'needed').flatMap(c => c.stimuli))))

  /** The trial whose surface is open: the one its page was opened on, until another screen is picked there. */
  let at = $derived(ui.screen?.view === 'surface' ? ui.screen.at : null)
  const surface = $derived(ui.screen?.view === 'surface' ? (groupOf(at) ?? groups[0] ?? null) : null)
  /** Opens where a check is answered. One stimulus alone is placed on its own page. */
  function openCheck(group: SurfaceGroup, check: Check) {
    // The card goes with the pointer still on it.
    point(null)
    if (check.key === 'placement') {
      const ids = check.stimuli.length > 0 ? check.stimuli : group.stimuli
      if (ids.length === 1) ui.open(ids[0])
      else ui.showScreen({ view: 'placement', stimuli: ids })
    } else if (check.key === 'coordinates') ui.showScreen({ view: 'coordinates', participants: group.participants })
    else ui.showScreen({ view: 'surface', at: group.trials[0] })
  }
  /** Back from a screen of the library: to the stimulus's page it was opened on, or the list. */
  const back = $derived({ label: ui.pageOpen ? (ui.shown?.name ?? label) : label, onselect: () => ui.closeScreen() })

  /** The placement rules as a menu: each, picked, counts for every one of `ids`, one undo step. Those that need the screen's size wait for it. */
  function placementItems(ids: readonly number[]): MenuItem[] {
    const cells = untrack(() => engine.cells)
    const known = cells !== null && ids.some(id => cells.commonScreen(id) !== null)
    return PLACEMENT_ORDER.filter(fit => fit !== 'custom').map(fit => ({
      label: PLACEMENT_WORDS[fit].label,
      disabled: needsScreen(fit) && !known,
      disabledReason: "The screen's size is not known.",
      onAction: () => ui.run({ kind: 'placement', stimuli: [...ids], placement: { fit, rect: null } }),
    }))
  }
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

  /** The stimuli pointed at, lit as rows and as tiles: a row's or a tile's own, or those a check is still open on. */
  let pointed = $state.raw<ReadonlySet<number> | null>(null)
  const point = (ids: readonly number[] | null) => (pointed = ids === null ? null : new Set(ids))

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
  const linksOf = (item: NamedItem): PageLink[] => [{ label: 'Open AOIs', icon: Scan, onclick: () => onaois(item.id) }, ...mediaLinksOf(item.id)]
  const aoiCount = $derived(shown && engine.metadata ? getAois(engine, shown.id).length : 0)
  const media = $derived(shown ? (mediaOf.get(shown.id) ?? null) : null)

  /** The surfaces the open stimulus was shown on: one, or one per screen size. */
  const shownOn = $derived(shown ? groups.filter(g => g.stimuli.includes(shown.id)) : [])
  const mapped = $derived(shownOn.some(g => g.kind === 'picture'))
  const commonScreen = $derived.by(() => {
    void engine.mediaVersion
    return shown ? (untrack(() => engine.cells)?.commonScreen(shown.id) ?? null) : null
  })
  const unsaid = $derived(shown !== null && unplaced.has(shown.id))
  /** What the open stimulus's place among the gaze still waits for: its rule, or its screen. */
  const placeOpen = $derived.by(() => {
    void engine.mediaVersion
    return shown ? placementOpen(engine, shown.id) : null
  })
  /** Its people whose gaze data start nobody said. */
  const startOpen = $derived(shownOn.flatMap(g => (g.checks.some(c => c.key === 'coordinates' && c.stimuli.includes(shown?.id ?? -1)) ? g.participants : [])))

  /** A placement rule picked on the stimulus's page; the typed position starts where the picture sits now, at its own size top left where it has no place. */
  function choosePlacement(id: number, fit: Fit) {
    if (!media || media.fit === fit) return
    ui.run({ kind: 'placement', stimuli: [id], placement: { fit, rect: fit === 'custom' ? (media.region ?? { x: 0, y: 0, width: media.width, height: media.height }) : null } }, { stay: true })
  }
</script>

{#snippet row(item: NamedItem)}
  {const m = $derived(mediaOf.get(item.id) ?? null)}
  <RowText name={item.name} parts={item.parts.length} second={ownLine(item.id) ?? `${mediaLine(m)}, ${peopleWords(coverage.byId.get(item.id) ?? 0, coverage.roster)}`} />
  {#if unplaced.has(item.id)}<span role="img" aria-label="Placement not said"><CheckMark state="needed" /></span>{/if}
{/snippet}

{#snippet page(item: NamedItem)}
  <ItemPage {...namedPage(ui, item, label, linksOf(item))}>
    {#snippet facts()}
      {const own = $derived(ownLine(item.id))}
      {#if own}
        <PaneFactRow label="Videos" lines={[own]} wrap />
      {:else}
        <PaneFactRow label="File" lines={media ? [media.name, mediaLine(media)] : [mediaLine(null)]} />
      {/if}
      <PaneFactRow label="AOIs" lines={[plural(aoiCount, 'AOI', 'AOIs')]} />
      <PaneFactRow label="Recorded by" lines={[peopleWords(coverage.byId.get(item.id) ?? 0, coverage.roster)]} />
      {#each shownOn as g (g.key)}
        <PaneFactRow label={g.kind === 'picture' ? 'Measured on' : 'Shown on'} lines={[g.kind === 'picture' ? 'The picture itself' : screenName(g)]}>
          {#snippet door()}<PaneEditLink onclick={() => ui.showScreen({ view: 'surface', at: g.trials.find(([s]) => s === item.id) ?? g.trials[0] })}>{g.kind === 'picture' ? 'Size…' : 'Screen…'}</PaneEditLink>{/snippet}
        </PaneFactRow>
      {/each}
    {/snippet}
    {#if media && !ownLine(item.id) && shownOn.length > 0 && !mapped}
      <div class="placement">
        <h3><CheckMark state={placeOpen ? 'needed' : media.unplaced ? 'unknown' : 'known'} />Placement</h3>
        <PlacementGrid value={media.fit} picture={media} screen={commonScreen} rect={media.fit === 'custom' ? media.region : null} typed onchange={fit => choosePlacement(item.id, fit)} />
        <ScreenAsk {ui} groups={placeOpen === 'screen' ? shownOn : []} />
        {#if startOpen.length > 0}
          <PaneEditLink flush onclick={() => ui.showScreen({ view: 'coordinates', participants: startOpen })}>Where the gaze data start…</PaneEditLink>
        {/if}
        {#if media.unplaced && !placeOpen}
          <PaneEditLink flush onclick={() => addFiles(item.id)}>Attach each person's screen recording…</PaneEditLink>
        {/if}
      </div>
    {/if}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  {#if startOpen.length > 0}
    <CoordinatesFigure participants={startOpen} />
  {:else if unsaid && commonScreen}
    <PlacementCandidates stimulus={item.id} screen={commonScreen} />
  {:else}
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
  {/if}
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {const ids = $derived([...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)])}
  <StimuliJoin {ids} into={join.into} nameOf={id => ui.item(id)?.name ?? ''} note={ui.join?.note ?? null} />
{/snippet}

{#snippet ownTask(task: StimulusTask)}
  {#key task}
    {#if task.kind === 'attach'}<AttachFilesTask {ui} {task} />{:else}<AnotherScreen {ui} {task} {groups} />{/if}
  {/key}
{/snippet}

{#snippet taskView(task: StimulusTask)}
  {#key task}
    {#if task.kind === 'attach'}<AttachFigure {task} stimuli={ui.items} version={ui.version} />{:else}<AnotherScreenFigure {task} {groups} />{/if}
  {/key}
{/snippet}

{#snippet screenView(screen: StimulusScreen)}
  {#if screen.view === 'placement'}
    <PlacementPage {ui} {groups} stimuli={screen.stimuli} {back} />
  {:else if screen.view === 'coordinates'}
    <CoordinatesPage {ui} {groups} participants={screen.participants} {back} />
  {:else if surface}
    <SurfacePage {ui} {groups} group={surface} {back} onselect={trial => (at = trial)} />
  {/if}
{/snippet}

{#snippet screenPane()}
  {#if ui.screen?.view === 'placement'}
    {const ids = $derived(ui.screen.stimuli)}
    {const open = $derived(ids.find(id => unplaced.has(id)))}
    {const size = $derived(open === undefined ? null : (engine.cells?.commonScreen(open) ?? null))}
    {#if open !== undefined && size}
      <PlacementCandidates stimulus={open} screen={size} />
    {:else}
      <StimuliOverview stimuli={ui.items.filter(i => ids.includes(i.id))} groups={[]} {unplaced} lit={null} onpoint={() => undefined} onopen={id => ui.open(id)} ondropfiles={(files, to) => void attach(files, to, 'dropped')} />
    {/if}
  {:else if ui.screen?.view === 'coordinates'}
    <CoordinatesFigure participants={ui.screen.participants} />
  {:else if surface}
    <SurfaceFigure {groups} group={surface} />
  {/if}
{/snippet}

{#snippet overview()}
  <StimuliOverview stimuli={ui.items} {groups} {unplaced} oncheck={openCheck} lit={pointed} onpoint={point} onopen={id => ui.open(id)} ondropfiles={(files, to) => void attach(files, to, 'dropped')} />
{/snippet}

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

<Library
  {ui}
  {menu}
  {label}
  {row}
  rowSize="tall"
  {page}
  links={linksOf}
  {data}
  {overview}
  {joinView}
  {ownTask}
  {taskView}
  lit={pointed}
  onhover={id => point(id === null ? null : [id])}
  {screenView}
  pane={ui.screen !== null && ui.task === null ? screenPane : undefined}
  paneLabel={ui.screen !== null ? SCREEN_LABEL[ui.screen.view] : undefined}
  dataName={ui.screen === null ? 'stimuli' : 'the drawing'}
/>

<style>
  .placement {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px var(--edge);
    border-top: 1px solid var(--c-border);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 20px;
  }
  .files {
    display: none;
  }
</style>
