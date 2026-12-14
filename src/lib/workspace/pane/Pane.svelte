<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { plotRegistry, getPlotDisplayName } from '$lib/plots/registry'
  import PaneHeader from './PaneHeader.svelte'
  import PaneSheet from './PaneSheet.svelte'
  import PaneSectionList from './PaneSectionList.svelte'
  import BulkPaneSettings from './BulkPaneSettings.svelte'
  import { setPaneEditItems } from './paneEditItems'
  import { PANE_WIDTH, slideFromRight } from './transition'
  import { untrack } from 'svelte'
  import type { Camera } from '$lib/shared/camera/camera.svelte'
  import { gridBoundsOf } from '../grid/pixels'
  import { responsive } from '../responsive.svelte'
  import { isTextEntryTarget } from '../keys'
  import { useContextMenu } from '$lib/context-menu'
  import Copy from 'lucide-svelte/icons/copy'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import { useTooltipAction } from '$lib/tooltip'
  import { DELETE_KEY_LABEL, withShortcut } from '../keys'
  import { commitGridItemsRemoval, duplicateGridItems } from '../grid/itemCommands'

  interface Props {
    /** The field's camera: an opened pane pans what it edits out from under itself. */
    camera: Camera
  }

  const { camera }: Props = $props()

  const contextMenuState = useContextMenu()

  // Export is not a setting: it lives on the Export step and in the plot's
  // right-click menu, so the pane holds settings only.
  const { grid, modalState, workspace } = getGazePlotterSession()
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

  // The pane lies over the field's right edge, as a map's panel does: when
  // it opens on plots it would cover, the field pans just enough to show
  // them beside it, at the same zoom. A new edited set pans again; a plot
  // dragged while the pane is open never does.
  function uncoverEdited(): void {
    const ids = editedIds
    untrack(() => {
      const items = grid.items.filter(item => ids.includes(item.id))
      const bounds = gridBoundsOf(items, grid.config)
      if (bounds) camera.uncover(bounds)
    })
  }
  const desktopAriaLabel = $derived(
    isBulk ? 'Bulk plot settings' : `${title} settings`
  )

  // Desktop: closing the pane also deselects (clearSelection() clears
  // paneOpenId transitively). Mobile: keep the plot selected so the FAB
  // returns and the user can still drag; closePane() only closes the sheet.
  function close() {
    if (responsive.isMobile && !isBulk) {
      grid.closePane()
    } else {
      grid.clearSelection()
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
      if (modalState.activeModal || contextMenuState.current) return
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

<!-- Desktop pane body: bulk shared-sections when several plots are selected,
     otherwise the single plot's full settings. One shell, one transition —
     only the content branches on cardinality. -->
{#snippet desktopBody()}
  <!-- Keyed: a single/bulk switch remounts the body, resetting its scroll. -->
  {#key isBulk}
    <PaneHeader title={isBulk ? bulkTitle : title} onClose={close}>
      {#snippet end()}
        <button
          type="button"
          class="verb"
          onclick={duplicate}
          use:tooltipAction={{ content: withShortcut('Duplicate', 'duplicate'), position: 'bottom' }}
        >
          <Copy size={15} strokeWidth={1.75} aria-hidden="true" />
          Duplicate
        </button>
        <button
          type="button"
          class="verb icon remove"
          onclick={remove}
          aria-label={isBulk ? `Remove ${grid.selectedCount} plots` : 'Remove plot'}
          use:tooltipAction={{ content: `Remove (${DELETE_KEY_LABEL})`, position: 'bottom' }}
        >
          <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {/snippet}
    </PaneHeader>
    <div class="body">
      {#if isBulk}
        <BulkPaneSettings items={grid.selectedItems} />
      {:else if paneItem}
        <PaneSectionList sections={paneSections} item={paneItem} />
      {/if}
    </div>
  {/key}
{/snippet}

{#if responsive.isMobile}
  {#if paneItem && paneSections.length}
    <PaneSheet {title} onClose={close}>
      <PaneSectionList sections={paneSections} item={paneItem} />
    </PaneSheet>
  {/if}
{:else if isBulk || (paneItem && paneSections.length)}
  <!-- Desktop side pane, over the field's right edge: opening it never
       resizes the field, so the plots hold still. -->
  <aside
    class="pane"
    data-panel
    aria-label={desktopAriaLabel}
    style:--pane-width="{PANE_WIDTH}px"
    {@attach uncoverEdited}
    transition:slideFromRight
  >
    <div class="pane-content">
      {@render desktopBody()}
    </div>
  </aside>
{/if}

<style>
  .pane {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: var(--pane-width);
    background-color: var(--c-white);
    z-index: 3;
    box-shadow: -1px 0 0 var(--c-border-overlay), -8px 0 24px color-mix(in srgb, var(--c-black) 6%, transparent);
    box-sizing: border-box;
    transition: background-color var(--transition-slow) ease;
  }

  /* The workspace is one screen tall on desktop, so the pane fills its
     height and scrolls its own body; no sticky positioning needed. */
  .pane-content {
    height: 100%;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
  }

  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  /* The header's verbs: quiet until hovered, the shared state layer. */
  .verb {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 10px 0 8px;
    border: 0;
    border-radius: var(--rounded-md);
    background: none;
    color: var(--c-black);
    font: inherit;
    font-size: var(--text-md);
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color var(--transition-fast) ease,
      color var(--transition-fast) ease;
  }

  .verb.icon {
    width: 32px;
    padding: 0;
    justify-content: center;
    color: var(--c-darkgrey);
  }

  .verb:hover,
  .verb:focus-visible {
    background: var(--c-lightgrey);
  }

  .verb.remove:hover {
    color: var(--c-error);
    background: color-mix(in srgb, var(--c-error) 8%, transparent);
  }

  .verb:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
</style>
