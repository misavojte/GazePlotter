<script lang="ts">
  import { setContext } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { plotRegistry, getPlotDisplayName } from '$lib/plots/registry'
  import { exportFiguresModal } from '$lib/modals/definitions'
  import { plotDataExport } from './dataExport'
  import PaneHeader from './PaneHeader.svelte'
  import PaneSection from './PaneSection.svelte'
  import PaneEditLink from './PaneEditLink.svelte'
  import PaneEditRow from './PaneEditRow.svelte'
  import PaneSheet from './PaneSheet.svelte'
  import PaneSectionList from './PaneSectionList.svelte'
  import BulkPaneSettings from './BulkPaneSettings.svelte'
  import { setPaneEditItems } from './paneEditItems'
  import { PANE_ACCORDION_KEY, type PaneAccordion } from './accordion'
  import { PANE_TRANSITION, slideFlex } from './transition'
  import { responsive } from '../responsive.svelte'
  import { isTextEntryTarget } from '../keys'
  import { useContextMenu } from '$lib/context-menu'

  const contextMenuState = useContextMenu()

  // Shared open states for every PaneSection inside this Pane.
  // Opening or closing one section does not affect other sections.
  const accordion = $state<PaneAccordion>({ openStates: {} })
  setContext(PANE_ACCORDION_KEY, accordion)

  const { engine, grid, modalState } = getGazePlotterSession()

  // One exporter, two doors: the single-plot pane preseeds its own item, the
  // bulk pane preseeds the selection. Same modal either way.
  function openExport() {
    const ids = isBulk
      ? grid.selectedItems.map(item => item.id)
      : paneItem
        ? [paneItem.id]
        : []
    if (ids.length === 0) return
    modalState.open(exportFiguresModal, { itemIds: ids })
  }

  // Pane/sheet visibility is driven by paneOpenId (explicitly opened by a
  // click on desktop or by the mobile FAB). Selection alone no longer
  // implies the pane is open — that decoupling is what enables the
  // two-step mobile flow while leaving desktop behavior unchanged (the
  // click handler sets both state fields together on desktop).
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
  const bulkTitle = $derived(`${grid.selectedCount} plots selected`)
  const desktopAriaLabel = $derived(
    isBulk ? 'Bulk plot settings' : `${title} settings`
  )

  // The plot's data (also in its right-click menu). Declared after paneItem and
  // isBulk: SSR evaluates $derived eagerly, so a forward reference throws (TDZ).
  const dataExport = $derived.by(() =>
    isBulk || !paneItem ? null : plotDataExport(paneItem.settings, engine, modalState)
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

{#snippet exportSection()}
  <PaneSection title="Export">
    <PaneEditRow>
      <PaneEditLink onclick={openExport}>
        {isBulk ? 'Download plots' : 'Download plot'}
      </PaneEditLink>
      {#if dataExport}
        <PaneEditLink onclick={dataExport.open} title={dataExport.title}>
          {dataExport.label}
        </PaneEditLink>
      {/if}
    </PaneEditRow>
  </PaneSection>
{/snippet}

<!-- Desktop pane body: bulk shared-sections when several plots are selected,
     otherwise the single plot's full settings. One shell, one transition —
     only the content branches on cardinality. -->
{#snippet desktopBody()}
  <!-- Keyed: a single/bulk switch remounts the body, resetting its scroll. -->
  {#key isBulk}
    <PaneHeader title={isBulk ? bulkTitle : `${title} settings`} onClose={close} />
    <div class="body">
      {#if isBulk}
        <BulkPaneSettings items={grid.selectedItems} />
      {:else if paneItem}
        <PaneSectionList sections={paneSections} item={paneItem} />
      {/if}
      {@render exportSection()}
    </div>
  {/key}
{/snippet}

{#if responsive.isMobile}
  {#if paneItem && paneSections.length}
    <PaneSheet {title} onClose={close}>
      <PaneSectionList sections={paneSections} item={paneItem} />
      {@render exportSection()}
    </PaneSheet>
  {/if}
{:else if isBulk || (paneItem && paneSections.length)}
  <!-- Desktop side pane. Conditionally mounted with `slideFlex` on the
       x axis. We animate both `width` AND `flex-basis` — the built-in
       `slide` only animates width, which is silently ignored by a flex
       item whose container sets `flex: 0 0 <size>` (the fixed basis
       wins over width in the flex algorithm, so nothing visually moves). -->
  <aside
    class="pane"
    aria-label={desktopAriaLabel}
    transition:slideFlex={{
      axis: 'x',
      duration: PANE_TRANSITION.duration,
      easing: PANE_TRANSITION.easing,
    }}
  >
    <div class="pane-content">
      {@render desktopBody()}
    </div>
  </aside>
{/if}

<style>
  .pane {
    --pane-width: 400px;
    flex: 0 0 var(--pane-width);
    /* A flex item never narrower than its content's min-content would grow
       with a long nowrap text (a section summary naming two long events);
       0 keeps the pane at its width, and its content truncates instead. */
    min-width: 0;
    align-self: stretch;
    background-color: var(--c-white);
    z-index: 2;
    box-sizing: border-box;
    border-left: 1px solid var(--c-border-overlay);
    transition: background-color var(--transition-slow) ease;
  }

  /* The workspace is one screen tall on desktop, so the pane fills its
     height and scrolls its own body; no sticky positioning needed. */
  .pane-content {
    height: 100%;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    /* Keep content at natural width so the animated outer container clips
       it rather than squishing it — gives a true slide feel. The pane's
       width less its 1px left border. */
    min-width: calc(var(--pane-width) - 1px);
  }

  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  /* Form-control compactness is opt-in per control via the `compact` prop,
     passed explicitly by the pane sections. No `:global()` overrides. */
</style>
