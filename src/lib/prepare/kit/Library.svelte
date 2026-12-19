<script lang="ts" generics="I extends KitItem, C extends { kind: string }, T extends { kind: string }, O extends KitOutcome, F, D extends ListLibraryData<I, C, O, F>, S extends ScreenValue">
  import type { KitItem, KitOutcome, ListLibraryData } from './libraryData'
  import type { Snippet } from 'svelte'
  import { responsive } from '$lib/workspace/responsive.svelte'
  import type { MenuItem } from '$lib/context-menu'
  import { finishOnInput } from '$lib/shared/motion'
  import List from './List.svelte'
  import Frame from './Frame.svelte'
  import NamedTask from './NamedTask.svelte'
  import RenameFigure from './RenameFigure.svelte'
  import Swap from './Swap.svelte'
  import SelectionPage from './SelectionPage.svelte'
  import SelectionTask from './SelectionTask.svelte'
  import { linksAsMenu, type PageLink } from './PageLinks.svelte'
  import { isKitTask, type JoinPreview, type LibraryUi, type ScreenValue } from './libraryUi.svelte'
  import { getLibraryHost } from './host'

  /**
   * Every library in the kit's frame (slice 3b). Left is what it is, one
   * screen at a time, each pushed in sideways: the list (a click opens a
   * page; no selection), an item's page, a saved selection's page, a task,
   * or a screen of the library's own (`ui.screen`). Right is how
   * the item last opened looks in the data (its recordings, picture,
   * occurrences or shares), or a pane of the library's own (the AOI
   * picture); it stays while a task runs, so what a task changes can be
   * checked there. Every edit applies at once, one undo step each; the
   * live region says each change once. Undo and Redo (keys included) are
   * the history router's, on `ui.history`; other keys go to `onkey`.
   */
  interface Props {
    ui: LibraryUi<I, C, T, O, F, D, S>
    /** The library's name ("Participants"): the list's label and where a page's back lands. */
    label: string
    row: Snippet<[I]>
    rowSize?: 'regular' | 'tall'
    /** Actions entries after the shared ones (Pair start and end events…). */
    menu?: MenuItem[]
    /** An item's own links after Join into another (Open AOIs, Delete): its row's right-click. */
    links?: (item: I) => readonly PageLink[]
    /** An item's page, where the list was; it also draws a page within it (`ui.subpage`). */
    page?: Snippet<[I]>
    /** The library's own screen (`ui.screen`), where the list was. */
    screenView?: Snippet<[S]>
    /** Under the rows, fixed above the list's end. */
    foot?: Snippet
    onhover?: (id: number | null) => void
    /** How the shown item looks in the data, on the right. */
    data?: Snippet<[I]>
    /** A right side of the library's own, in place of `data`. */
    pane?: Snippet
    /** The right side while the list shows with nothing open (no page, no task): the whole list in the data (`ui.listed`: what Find and the chosen group leave). */
    overview?: Snippet
    /** The stimulus the right side shows (the header picker), null for all: switching it fades the right through too. */
    scope?: number | null
    /** Rows lit from the right side, as if hovered. */
    lit?: ReadonlySet<number> | null
    /** The right side's name for screen readers; absent, the shown item's. */
    paneLabel?: string
    /** What that data is, in a word ("recordings"): the phone's "Show recordings". */
    dataName: string
    /** The library's own tasks. */
    ownTask?: Snippet<[T]>
    /** The right side while one of the library's own tasks runs: its effect on the data. */
    taskView?: Snippet<[T]>
    /** The right side while Join runs: what the picked items would become. */
    joinView?: Snippet<[JoinPreview]>
    /** A key the library acts on itself (the router takes Undo and Redo first). */
    onkey?: (event: KeyboardEvent) => void
  }

  let { ui, label, row, rowSize = 'regular', menu = [], links, page, screenView, foot, onhover, data, pane, overview, scope = null, lit = null, paneLabel, dataName, ownTask, taskView, joinView, onkey }: Props = $props()
  const overviewShown = $derived(overview !== undefined && !ui.pageOpen && ui.task === null && ui.peek === null)
  const words = $derived(ui.data.words)
  const shown = $derived(ui.shown)
  const openSelection = $derived(ui.selections.open)
  const listMenu = $derived.by((): MenuItem[] => {
    void ui.version
    const shared = ui.listMenu()
    return menu.length > 0 ? [...shared, { isDivider: true }, ...menu] : shared
  })

  /** What the left shows, for Swap: deeper screens come in from the right, shallower ones from the left. */
  const view = $derived(ui.place)

  /** What the right shows, and on which stimulus, for Swap: it drills with the left, and between siblings swaps at once. */
  const paneKey = $derived.by((): string => {
    const on = `${scope ?? 'all'}:`
    if (pane) return `${on}pane`
    if (joinView && ui.join) return `${on}join`
    if (ui.renaming) return `${on}rename`
    const task = ui.task
    if (taskView && task && !isKitTask(task)) return `${on}task:${task.kind}`
    if (overview && overviewShown) return `${on}overview`
    const item = ui.dataItem
    return item ? `${on}data:${item.id}` : `${on}none`
  })

  // On a phone the panel's footer runs along the bottom edge: the app's toasts sit above it.
  $effect(() => {
    if (!responsive.isMobile) return
    ui.notices.lift = 'calc(72px + env(safe-area-inset-bottom, 0px))'
    return () => {
      ui.notices.lift = null
    }
  })

  /** The library's own keys go to the page in front only: a library under another keeps still. Undo and Redo are the history router's. */
  const host = getLibraryHost()
  function key(event: KeyboardEvent) {
    if (event.defaultPrevented || !(host?.isActive ?? true)) return
    onkey?.(event)
  }
  /** A phone shows one side at a time, the list side first. What opens there from the data side (a tile's page, the library's own screen) brings it to the front. */
  let showData = $derived.by(() => {
    void ui.screen
    void overviewShown
    return false
  })
</script>

<svelte:window onkeydown={key} />

{#snippet left()}
  <div class="left" data-popover-edge>
    <Swap key={view.key} depth={view.depth} keepFocus>
      {#if ui.task}
        {const task = $derived(ui.task)}
        {#if isKitTask(task)}
          {#key task}<NamedTask {ui} {task} />{/key}
        {:else}
          {@render ownTask?.(task)}
        {/if}
      {:else if ui.selections.task}
        {#key ui.selections.task}
          <SelectionTask selections={ui.selections} task={ui.selections.task} items={ui.pickItems} one={words.one} many={words.many} />
        {/key}
      {:else if openSelection}
        {#key openSelection.id}
          <SelectionPage selections={ui.selections} selection={openSelection} items={ui.pickItems} one={words.one} many={words.many} onwarn={text => ui.refuse(text)} />
        {/key}
      {:else if ui.screen !== null}
        {@render screenView?.(ui.screen)}
      {:else if ui.pageOpen && shown && page}
        {#key shown.id}{@render page(shown)}{/key}
      {:else}
        <List
          rows={ui.listed}
          total={ui.items.length}
          one={words.one}
          many={words.many}
          menu={listMenu}
          selections={ui.selections}
          groups={ui.groups}
          group={ui.group}
          ongroup={id => ui.chooseGroup(id)}
          current={overviewShown ? null : ui.shownId}
          onopen={id => ui.open(id)}
          onreorder={ids => ui.reorder(ids)}
          grab={cancel => ui.grab(cancel)}
          {row}
          size={rowSize}
          {foot}
          {onhover}
          {lit}
          find={ui.find}
          findShown={ui.findShown}
          onfind={text => (ui.find = text)}
          stamp={id => ui.confirmFor(`row:${id}`)}
          moving={ui.moving}
          menuFor={id => {
            const item = ui.item(id)
            return item ? linksAsMenu([...ui.itemLinks(item), ...(links?.(item) ?? [])]) : []
          }}
        />
      {/if}
    </Swap>
  </div>
{/snippet}

{#snippet right()}
  <Swap key={paneKey} depth={view.depth}>
    {#if pane}
      {@render pane()}
    {:else if joinView && ui.join}
      {const join = $derived(ui.join)}
      {@render joinView({ ids: join.joining, into: typeof join.into === 'number' ? join.into : null })}
    {:else if ui.renaming}
      <RenameFigure rename={ui.renaming} {words} />
    {:else if taskView && ui.task && !isKitTask(ui.task)}
      {@render taskView(ui.task)}
    {:else if overview && overviewShown}
      {@render overview()}
    {:else if ui.dataItem}
      {@render data?.(ui.dataItem)}
    {/if}
  </Swap>
{/snippet}

<div class="lib" {@attach finishOnInput}>
  <p class="sr-only" aria-live="polite">{ui.spoken}</p>
  <Frame {label} paneLabel={paneLabel ?? (overviewShown ? words.many : (ui.dataItem?.name ?? words.many))} {dataName} list={left} pane={right} bind:showData />
</div>

<style>
  .lib {
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    font-family: var(--font-sans);
  }
  .left {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
</style>
