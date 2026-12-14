<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { plotRegistry, getPlotDisplayName, getPlotSubtitle } from '$lib/plots/registry'
  import PaneSheet from './PaneSheet.svelte'
  import PaneSectionList from './PaneSectionList.svelte'
  import BulkPaneSettings from './BulkPaneSettings.svelte'
  import { setPaneEditItems } from './paneEditItems'
  import { PANE_WIDTH } from './transition'
  import type { Snippet } from 'svelte'
  import type { Camera } from '$lib/shared/camera/camera.svelte'
  import type { WorkspaceActions } from '../actions.svelte'
  import StudyPane from './StudyPane.svelte'
  import LibraryPage from '$lib/prepare/LibraryPage.svelte'
  import PaneBack from './PaneBack.svelte'
  import PaneTitle from './PaneTitle.svelte'
  import PaneFoot from './PaneFoot.svelte'
  import WorkspaceControls from '../controls/WorkspaceControls.svelte'
  import { fly } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { prefersReducedMotion } from 'svelte/motion'
  import { PLOT_GLYPHS } from '$lib/plots/glyphs'
  import Download from 'lucide-svelte/icons/download'
  import { exportFiguresModal } from '$lib/modals/definitions'
  import { responsive } from '../responsive.svelte'
  import { isTextEntryTarget } from '../keys'
  import { useContextMenu } from '$lib/context-menu'
  import Copy from 'lucide-svelte/icons/copy'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import Layers from 'lucide-svelte/icons/layers'
  import { useTooltipAction } from '$lib/tooltip'
  import { DELETE_KEY_LABEL, withShortcut } from '../keys'
  import { commitGridItemsRemoval, duplicateGridItems } from '../grid/itemCommands'

  /**
   * The workspace's one panel, docked at the left on a desktop (a phone
   * gets the plot's settings as a sheet). It drills, as a map's panel
   * does: the study with nothing selected, a plot's settings with one
   * selected, the shared settings of several. Because it is always there,
   * selecting never resizes or covers the field. Collapsed, it is the same
   * panel at the width of its icons, as a navigation rail is a drawer's:
   * every item stays where it was and only its words go.
   */
  interface Props {
    camera: Camera
    actions: WorkspaceActions
    /** The host's identity of the study, at the panel's top; `true` when the line leads back to the study. */
    lead?: Snippet<[boolean]>
    /** The host's last control (help), at the panel's foot; given the side it opens to. */
    trail?: Snippet<['top' | 'right' | 'bottom']>
    /** The built-in controls show (see GazePlotter). */
    controls: boolean
    /** The grey surface over the board, where an open library shows its data. */
    stage: HTMLElement | null
  }

  const { camera, actions, lead, trail, controls, stage }: Props = $props()

  const contextMenuState = useContextMenu()

  // Export is not a setting: it lives on the Export step and in the plot's
  // right-click menu, so the pane holds settings only.
  const { grid, modalState, prepare, workspace, engine } = getGazePlotterSession()
  const tooltipAction = useTooltipAction()


  // Pane/sheet visibility is driven by paneOpenId (explicitly opened by a
  // click on desktop or by the mobile FAB). Selection alone never
  // implies the pane is open, which makes the two-step mobile flow
  // possible (the click handler sets both state fields together on
  // desktop).
  const paneItem = $derived(
    grid.paneOpenId === null
      ? null
      : (grid.items.find(i => i.id === grid.paneOpenId) ?? null)
  )

  const definition = $derived(
    paneItem ? (plotRegistry as Record<string, any>)[paneItem.type] : null
  )

  const paneSections = $derived(definition?.paneSections ?? [])

  // Single-plot pane: sections edit just this item. (BulkPaneSettings overrides
  // this context for the multi-selection subtree.) Reactive via the getter.
  setPaneEditItems(() => (paneItem ? [paneItem] : []))

  const title = $derived(paneItem ? getPlotDisplayName(paneItem.type) : '')

  // Multi-selection (desktop): the pane shows the sections shared by every
  // selected plot for bulk editing, instead of one plot's full settings.
  // `selectedCount` is the single source — single vs bulk is just cardinality.
  const isBulk = $derived(grid.selectedCount > 1)

  // The selection's verbs live with its settings: the pane header acts on
  // what the pane edits, one plot or all selected.
  const editedIds = $derived(grid.selectedCount > 1 ? [...grid.selectedItemIds] : paneItem ? [paneItem.id] : [])
  const duplicate = () => duplicateGridItems(workspace, grid, editedIds, !responsive.isMobile)
  const remove = () => commitGridItemsRemoval(workspace, grid.items, editedIds)
  const bulkTitle = $derived(`${grid.selectedCount} plots selected`)

  // A figure is exported from the plots it shows: the header's third verb.
  const download = () => modalState.open(exportFiguresModal, { itemIds: editedIds })
  const showsPlot = $derived(isBulk || (paneItem !== null && paneSections.length > 0))
  // A library opened over the study or a plot: the panel holds it, the view
  // under it waits as it was (its scroll, and the control that opened it).
  const library = $derived(prepare.isOpen)
  // Only the study folds to a rail: a plot's settings and a library are what
  // the panel is opened for, so they come out at full width and the rail returns after.
  const rail = $derived(!grid.inspectorShown && !showsPlot && !library)
  // What the plot shows, under its name: two scarf plots differ by it.
  const scope = $derived(
    isBulk || !paneItem
      ? ''
      : (getPlotSubtitle(paneItem, engine) ?? []).map(part => part.value).join(', ')
  )
  const plotGlyph = $derived(paneItem && !isBulk ? (PLOT_GLYPHS as Record<string, string | undefined>)[paneItem.type] : undefined)
  // Going in slides from the right, coming back from the left: the panel
  // drills, and the motion says which way. A short, quiet slide (the owner
  // preferred it over the M3 shared axis for the panel, 2026-12-13).
  const DRILL = $derived({ duration: prefersReducedMotion.current ? 0 : 200, easing: cubicOut })
  const toggle = () => (grid.inspectorShown = rail)
  const toggleLabel = $derived(rail ? 'Expand the panel' : 'Collapse the panel')
  // A tooltip in the panel stands just outside it, level with its control:
  // it never covers a neighbour, at both widths.
  const BESIDE = { position: 'right', beside: '[data-pane]' } as const
  const desktopAriaLabel = $derived(library ? 'Prepare' : isBulk ? 'Bulk plot settings' : showsPlot ? `${title} settings` : 'Study')
  const removeLabel = $derived(isBulk ? `Remove ${grid.selectedCount} plots` : 'Remove plot')

  // Desktop: closing the pane also deselects (clearSelection() clears
  // paneOpenId transitively). Mobile: keep the plot selected so the FAB
  // returns and the user can still drag; closePane() only closes the sheet.
  function close() {
    if (responsive.isMobile && !isBulk) {
      grid.closePane()
    } else {
      grid.clearSelection()
      // A closer look taken at the plot ends with it.
      camera.comeBack()
    }
  }

  // Escape closes whichever surface is open (desktop pane, bulk pane, or
  // mobile sheet). Keyed on paneItem/isBulk so the listener detaches when
  // nothing is open, avoiding a global key handler that'd fire on every keystroke.
  $effect(() => {
    if (!paneItem && !isBulk) return
    function onKey(e: KeyboardEvent) {
      // A surface in front owns Escape, including a modal this pane opened
      // (Download plot) that would otherwise close both at once. Capture, so
      // the modal's own `window` listener cannot clear this state first.
      if (modalState.activeModal || prepare.isOpen || contextMenuState.current) return
      if (e.key === 'Escape') {
        e.preventDefault()
        // A focused field is the nearer layer: the first Escape leaves it
        // (its value is already applied), the next one closes the pane.
        if (isTextEntryTarget(e)) {
          ;(e.target as HTMLElement).blur()
          return
        }
        close()
      }
    }
    document.addEventListener('keydown', onKey, { capture: true })
    return () =>
      document.removeEventListener('keydown', onKey, { capture: true })
  })

</script>

<!-- The open libraries, the front one shown: each keeps its place while one opened from it is in front. -->
{#snippet libraries()}
  {#each prepare.stack as open, index (open.id)}
    <LibraryPage
      {open}
      below={prepare.stack[index - 1]?.library ?? null}
      isActive={open.id === prepare.front?.id && !modalState.activeModal}
      covered={open.id !== prepare.front?.id}
      {lead}
      {stage}
    />
  {/each}
{/snippet}

{#if responsive.isMobile}
  {#if library}
    <!-- A phone: the library takes the field, one side at a time. -->
    <aside class="pane phone" data-pane aria-label="Prepare">
      <div class="inner">
        <div class="library">{@render libraries()}</div>
        {#if controls}<PaneFoot><WorkspaceControls {camera} historyOnly /></PaneFoot>{/if}
      </div>
    </aside>
  {:else if paneItem && paneSections.length}
    <PaneSheet {title} onClose={close}>
      <PaneSectionList sections={paneSections} item={paneItem} />
    </PaneSheet>
  {/if}
{:else}
  <aside class="pane" class:rail data-pane aria-label={rail ? 'Study, collapsed' : desktopAriaLabel} style:--pane-width="{PANE_WIDTH}px">
    <div class="inner">
      <div class="main">
      <!-- Under an open library the study or the plot waits, out of sight: back returns to it as it was. -->
      <div class="views" class:covered={library} inert={library}>
      {#if showsPlot}
        <!-- The way back up, where the study's name stays: the panel's
             first line is the same line in both views. -->
        <PaneBack label="Back to the study" onclick={close}>{@render lead?.(true)}</PaneBack>
        <!-- Keyed: a single/bulk switch remounts the view, resetting its scroll. -->
        {#key isBulk}
          <div class="view" in:fly|global={{ x: 16, ...DRILL }}>
            <PaneTitle title={isBulk ? bulkTitle : title}>
              {#snippet glyph()}
                {#if plotGlyph}<span class="picture" aria-hidden="true">{@html plotGlyph}</span>{:else}<Layers size={16} strokeWidth={1.75} aria-hidden="true" />{/if}
              {/snippet}
              {#snippet verbs()}
                <span class="verbs">
                  <button type="button" class="tool" onclick={duplicate} aria-label="Duplicate" use:tooltipAction={{ content: withShortcut('Duplicate', 'duplicate'), position: 'top' }}>
                    <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button type="button" class="tool" onclick={download} aria-label="Download as a figure" use:tooltipAction={{ content: 'Download as a figure', position: 'top' }}>
                    <Download size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <button type="button" class="tool remove" onclick={remove} aria-label={removeLabel} use:tooltipAction={{ content: `${removeLabel} (${DELETE_KEY_LABEL})`, position: 'top' }}>
                    <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </span>
              {/snippet}
            </PaneTitle>
            <div class="body">
              {#if isBulk}
                <BulkPaneSettings items={grid.selectedItems} />
              {:else if paneItem}
                <PaneSectionList sections={paneSections} item={paneItem} />
              {/if}
            </div>
          </div>
        {/key}
      {:else}
        <!-- Open: the mark and the study's name, the fold control at the
             line's end. Folded: the control alone, on the icon column, as a
             navigation rail's menu button. It rides the panel's edge between
             the two, and its drawing changes with it. -->
        <div class="top study">
          <span class="who">{@render lead?.(false)}</span>
          <button
            type="button"
            class="tool fold"
            aria-expanded={!rail}
            aria-label={toggleLabel}
            onclick={toggle}
            use:tooltipAction={{ content: toggleLabel, ...BESIDE }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path class="bar" d="M4 7 H20" />
              <path class="bar" d="M4 12 H20" />
              <path class="bar" d="M4 17 H20" />
              <path class="tip" d="M20 8 L16 12 L20 16" />
            </svg>
          </button>
        </div>
        <div class="view" in:fly|global={{ x: -16, ...DRILL }}>
          <div class="body"><StudyPane {actions} {camera} {rail} /></div>
        </div>
      {/if}
      </div>
      {#if library}
        <div class="library" in:fly|global={{ x: 16, ...DRILL }}>{@render libraries()}</div>
      {/if}
      </div>
      <!-- One sequence at both widths: left to right, or top to bottom in
           the rail, Add plot first and help last. -->
      <PaneFoot stacked={rail}>
        {#if controls}<WorkspaceControls {camera} vertical={rail} historyOnly={library} />{:else}<span class="grow"></span>{/if}
        {@render trail?.(rail ? 'right' : 'top')}
      </PaneFoot>
    </div>
  </aside>
{/if}

<style>
  /* Part of the window, edge to edge and full height: white, with a
     hairline to the field. One grid in every view: content between x = 16
     and 16 from the right edge; icons centred on x = 28 (the icon column,
     16 to 40); names from x = 56; group and field labels on the icon
     column's left edge. A row's box reaches 8 px past the content on each
     side; a trailing icon button reaches --icon-trail past it, so its
     glyph, not its box, ends on the content's edge. The rail is the panel
     cut at x = 56, so folding moves no icon sideways. Clipped, never scrolled:
     focus or a pointer in the rail must not shift its icons. */
  .pane {
    --rail-width: 56px;
    /* Folding moves the panel's edge and the board with it: a spatial
       spring, one for every part that changes place with the edge. */
    --fold-time: var(--spring-spatial-time);
    --fold-ease: var(--spring-spatial);
    --icon-trail: 9px;
    order: -1;
    flex: 0 0 var(--pane-width);
    min-width: 0;
    box-sizing: border-box;
    overflow: clip;
    /* Chrome, not a document: a select-all or a drag never paints its words. */
    user-select: none;
    background-color: var(--c-panel);
    border-right: 1px solid var(--c-border);
    transition: flex-basis var(--fold-time) var(--fold-ease);
  }

  .pane.rail {
    flex-basis: var(--rail-width);
  }

  /* Never narrower than the open panel, so the rail clips it; wider when the
     spring carries the edge past its rest, so the hairlines reach it. */
  .inner {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: max(100%, calc(var(--pane-width) - 1px));
    height: 100%;
  }

  .grow {
    flex: 1 1 auto;
  }

  /* The panel's views over its foot; a library lies over the view it was opened from. */
  .main {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .views {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    /* Coming back from a library, as from a plot: the view returns from the
       left (DRILL's slide, 200 ms, cubic out). */
    transition:
      opacity 200ms cubic-bezier(0.33, 1, 0.68, 1),
      transform 200ms cubic-bezier(0.33, 1, 0.68, 1);
  }

  .views.covered {
    visibility: hidden;
    opacity: 0;
    transform: translateX(-16px);
    transition: none;
  }

  .library {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--c-panel);
  }

  /* A phone: the library over the whole field, under the bar. */
  .pane.phone {
    position: absolute;
    inset: 0;
    z-index: 3;
    flex: none;
    border-right: 0;
  }

  .phone .inner {
    width: 100%;
  }

  .phone .library {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
  }

  /* The panel's first line: the study's identity, in both views. Its end
     folds the panel; at the study the whole line does. */
  .top {
    flex: none;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: 52px;
    padding: 0 8px;
  }

  /* The study's line is as wide as the panel is at the moment, so its end
     travels with the panel's edge; folded, the mark and the name give way
     and the control stands on the icon column. */
  .top.study {
    width: calc(var(--pane-width) - 1px);
    /* The fold control trails as every icon at a line's end: its glyph ends
       on the content's edge. */
    padding-right: calc(16px - var(--icon-trail));
    transition:
      width var(--fold-time) var(--fold-ease),
      padding var(--fold-time) var(--fold-ease);
  }

  .rail .top.study {
    width: var(--rail-width);
    padding: 0 12px;
  }

  .who {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    padding-left: 8px;
    overflow: hidden;
    transition:
      opacity 120ms ease,
      padding var(--fold-time) var(--fold-ease);
  }

  .rail .who {
    padding-left: 0;
    opacity: 0;
  }

  /* Open, the bars draw back from an arrow that points at the side the
     panel folds to; folded, they are the three full bars of a menu. */
  .bar {
    transform-box: fill-box;
    transform-origin: left center;
    transform: scaleX(0.5);
    transition: transform var(--fold-time) var(--fold-ease);
  }

  .tip {
    transition:
      opacity var(--fold-time) var(--fold-ease),
      transform var(--fold-time) var(--fold-ease);
  }

  .rail .bar {
    transform: none;
  }

  .rail .tip {
    opacity: 0;
    transform: translateX(4px);
  }

  .view {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .verbs {
    flex: none;
    display: flex;
    gap: 2px;
    margin-right: calc(-1 * var(--icon-trail));
  }

  .tool.remove:hover {
    color: var(--c-error);
    background: color-mix(in srgb, var(--c-error) 9%, transparent);
  }

  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: 16px;
    /* Rows scroll under the head's hairline, as under the foot's. */
    border-top: 1px solid var(--c-border);
  }

  .tool {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--rounded-md);
    background: none;
    color: var(--c-black);
    cursor: pointer;
    transition:
      background-color var(--transition-fast) ease,
      transform var(--transition-fast) ease;
  }

  .tool:hover {
    background: var(--c-well);
  }

  .tool:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .views,
    .pane,
    .top.study,
    .who,
    .bar,
    .tip {
      transition: none;
    }
  }

  /* The 48 by 32 picture at the icon column's 40 px. */
  .picture {
    flex: none;
    display: flex;
    width: 48px;
    height: 32px;
    margin: -2px -4px;
    transform: scale(0.8333);
  }
</style>
