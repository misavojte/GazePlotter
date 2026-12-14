<script lang="ts">
  import X from 'lucide-svelte/icons/x'
  import { getGazePlotterSession } from '$lib/session'
  import { addablePlots, addPlot } from './addPlot'
  import { responsive } from '../responsive.svelte'
  import type { Camera } from '$lib/shared/camera/camera.svelte'

  import { createEditPlotControl, createToolControls } from './config'
  import ControlButton from './ControlButton.svelte'
  import { shortcutLabel } from '../keys'
  import { zoomToSelection } from '../camera'
  import type { ControlAction } from './config'

  /**
   * The workspace's own controls: adding a plot, history, zoom. One set in
   * three places: the panel's foot, the same foot stacked when the panel is
   * a rail, and a phone's strip along the bottom. Always there, so a plot
   * is added from any state of the panel.
   */
  interface Props {
    camera: Camera
    /** Stacked, with menus opening to the right: the rail. */
    vertical?: boolean
    /** Undo and Redo alone: over a library, where there is no board to add to or zoom. */
    historyOnly?: boolean
  }

  const { camera, vertical = false, historyOnly = false }: Props = $props()
  const session = getGazePlotterSession()
  const { ingest, engine, workspace, grid } = session

  const isProcessing = $derived(ingest.isLoading)
  const isValidData = $derived(engine.hasValidData)
  const inactive = $derived(isProcessing || !isValidData)

  const visualizations = $derived(addablePlots(engine))

  const tools = $derived.by(() => {
    const byId = Object.fromEntries(
      createToolControls({
        undoLabel: workspace.router.undoLabel,
        redoLabel: workspace.router.redoLabel,
        canUndo: workspace.router.canUndo,
        canRedo: workspace.router.canRedo,
        isProcessing,
        isValidData,
        inheritsSelection: grid.selectedItem !== null,
        visualizations,
        onUndo: () => workspace.router.undo(),
        onRedo: () => workspace.router.redo(),
        onAddVisualization: vizType => addPlot(session, vizType),
      }).map(control => [control.id, control])
    )
    return {
      add: byId['add-visualization'],
      history: [byId['undo'], byId['redo']],
    }
  })

  // Mobile: a selected plot whose settings sheet is closed gets a floating
  // Edit / Deselect pair (desktop opens the pane on selection instead).
  const showPlotControls = $derived(
    responsive.isMobile && grid.selectedItemId !== null && grid.paneOpenId === null
  )
  const editControl = $derived(
    createEditPlotControl(() => {
      if (grid.selectedItemId !== null) grid.openPane(grid.selectedItemId)
    })
  )

  const zoomPercent = $derived(`${Math.round(camera.zoom * 100)}%`)
  const zoomActions = $derived<ControlAction[]>([
    { label: 'Zoom in', aside: shortcutLabel('zoom-in'), disabled: !camera.canZoomIn, run: () => camera.in() },
    { label: 'Zoom out', aside: shortcutLabel('zoom-out'), disabled: !camera.canZoomOut, run: () => camera.out() },
    { label: 'Zoom to fit', aside: shortcutLabel('zoom-fit'), run: () => camera.fit() },
    {
      label: 'Zoom to selection',
      aside: shortcutLabel('zoom-selection'),
      disabled: grid.selectedCount === 0,
      run: () => zoomToSelection(grid, camera),
    },
    { label: 'Zoom to 100%', aside: shortcutLabel('zoom-reset'), run: () => camera.reset() },
  ])

  const isMobile = $derived(responsive.isMobile)
  // Tooltips and menus open away from the controls, into the room there is.
  const side = $derived(vertical ? 'right' : 'top')
</script>

  <div
    class="controls"
    class:strip={isMobile && !historyOnly}
    class:vertical
    aria-label="Workspace controls"
    role="toolbar"
    aria-orientation={vertical ? 'vertical' : 'horizontal'}
  >
    {#if showPlotControls && !historyOnly}
      <!-- Mobile, a plot selected with its sheet closed: the strip swaps to
           the two actions that matter then. -->
      <div class="group">
        <ControlButton
          label={editControl.label}
          icon={editControl.icon}
          actions={editControl.actions}
          {side}
          showLabel
        />
        <ControlButton
          label="Deselect"
          icon={X}
          actions={[{ label: 'Deselect', run: () => grid.clearSelection() }]}
          {side}
          showLabel
        />
      </div>
    {:else}
      <div class="group">
        {#if !historyOnly}
          <ControlButton
            label={tools.add.label}
            icon={tools.add.icon}
            actions={tools.add.actions}
            disabled={tools.add.disabled}
            search={tools.add.search}
            menuWidth={tools.add.menuWidth}
            menuMaxHeight={tools.add.menuMaxHeight}
            caption={vertical || isMobile ? undefined : 'Add plot'}
            filled={!vertical && !isMobile}
            {side}
          />
          <span class="divider" aria-hidden="true"></span>
        {/if}
        {#each tools.history as control (control.id)}
          <ControlButton
            label={control.label}
            icon={control.icon}
            actions={control.actions}
            disabled={control.disabled}
            {side}
          />
        {/each}
      </div>

      {#if !historyOnly}
        <span class="spacer"></span>
        <!-- Zoom is the gestures' (wheel, pinch): this only says how far, and
             its menu holds the steps and their keys, as in Figma. -->
        <ControlButton
          label="Zoom"
          text={zoomPercent}
          actions={zoomActions}
          disabled={inactive}
          menuWidth={240}
          {side}
        />
      {/if}
    {/if}
  </div>


<style>
  .controls {
    box-sizing: border-box;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .controls.vertical,
  .vertical .group {
    flex-direction: column;
  }

  /* Phones: a full-width strip under the field. */
  .controls.strip {
    flex: 0 0 auto;
    width: 100%;
    height: calc(44px + env(safe-area-inset-bottom, 0px));
    padding: 0 12px env(safe-area-inset-bottom, 0px);
    background-color: var(--c-white);
    border-top: 1px solid var(--c-border);
  }

  .spacer {
    flex: 1 1 auto;
  }

  /* Stacked, the foot is as tall as its buttons: no room to push apart, and
     the spacer's own gap would break their even step. */
  .vertical .spacer {
    display: none;
  }

  .group {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .divider {
    flex: none;
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background-color: var(--c-border);
  }

  .vertical .divider {
    width: 20px;
    height: 1px;
    margin: 4px 0;
  }
</style>
