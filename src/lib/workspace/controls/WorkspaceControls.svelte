<script lang="ts">
  import Grid2x2Plus from 'lucide-svelte/icons/grid-2x2-plus'
  import Redo2 from 'lucide-svelte/icons/redo-2'
  import Settings2 from 'lucide-svelte/icons/settings-2'
  import Undo2 from 'lucide-svelte/icons/undo-2'
  import X from 'lucide-svelte/icons/x'
  import type { MenuItem } from '$lib/context-menu'
  import { getGazePlotterSession } from '$lib/session'
  import { addablePlots, addPlot } from './addPlot'
  import { responsive } from '../responsive.svelte'
  import type { Camera } from '$lib/shared/camera/camera.svelte'

  import { ADD_MENU_MAX_HEIGHT, ADD_MENU_WIDTH, addVisualizationItems } from './config'
  import ControlButton from './ControlButton.svelte'
  import { shortcutLabel, withShortcut } from '../keys'
  import { zoomToSelection } from '../camera'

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

  // A disabled control says why. Loading gates every one of them alike: it replaces
  // the grid and its history, so there is nothing to undo into.
  const undoLabel = $derived(workspace.router.undoLabel ?? (workspace.router.canUndo ? 'Undo' : 'Nothing to undo'))
  const redoLabel = $derived(workspace.router.redoLabel ?? (workspace.router.canRedo ? 'Redo' : 'Nothing to redo'))
  const addLabel = $derived(
    !isValidData
      ? 'Add plot (load data first)'
      : grid.selectedItem !== null
        ? "Add plot (with the selected plot's stimulus and participants)"
        : 'Add plot'
  )
  const addItems = $derived(addVisualizationItems(addablePlots(engine), vizType => addPlot(session, vizType)))

  // Mobile: a selected plot whose settings sheet is closed gets a floating
  // Edit / Deselect pair (desktop opens the pane on selection instead).
  const showPlotControls = $derived(
    responsive.isMobile && grid.selectedItemId !== null && grid.paneOpenId === null
  )
  const edit = () => {
    if (grid.selectedItemId !== null) grid.openPane(grid.selectedItemId)
  }

  const zoomPercent = $derived(`${Math.round(camera.zoom * 100)}%`)
  const zoomItems = $derived<MenuItem[]>([
    { label: 'Zoom in', aside: shortcutLabel('zoom-in'), disabled: !camera.canZoomIn, onAction: () => camera.in() },
    { label: 'Zoom out', aside: shortcutLabel('zoom-out'), disabled: !camera.canZoomOut, onAction: () => camera.out() },
    { label: 'Zoom to fit', aside: shortcutLabel('zoom-fit'), onAction: () => camera.fit() },
    {
      label: 'Zoom to selection',
      aside: shortcutLabel('zoom-selection'),
      disabled: grid.selectedCount === 0,
      onAction: () => zoomToSelection(grid, camera),
    },
    { label: 'Zoom to 100%', aside: shortcutLabel('zoom-reset'), onAction: () => camera.reset() },
  ])

  const isMobile = $derived(responsive.isMobile)
  // Tooltips and menus open away from the controls, into the room there is.
  const side = $derived(vertical ? 'right' : 'top')
</script>

  <div
    class={['controls', isMobile && !historyOnly && 'strip', vertical && 'vertical']}
    aria-label="Workspace controls"
    role="toolbar"
    aria-orientation={vertical ? 'vertical' : 'horizontal'}
  >
    {#if showPlotControls && !historyOnly}
      <!-- Mobile, a plot selected with its sheet closed: the strip swaps to
           the two actions that matter then. -->
      <div class="group">
        <ControlButton label="Edit plot settings" icon={Settings2} onclick={edit} {side} showLabel />
        <ControlButton label="Deselect" icon={X} onclick={() => grid.clearSelection()} {side} showLabel />
      </div>
    {:else}
      <div class="group">
        {#if !historyOnly}
          <ControlButton
            label={addLabel}
            icon={Grid2x2Plus}
            items={addItems}
            disabled={inactive}
            search="Search visualizations"
            menuWidth={ADD_MENU_WIDTH}
            menuMaxHeight={ADD_MENU_MAX_HEIGHT}
            caption={vertical || isMobile ? undefined : 'Add plot'}
            filled={!vertical && !isMobile}
            {side}
          />
          <span class="divider" aria-hidden="true"></span>
        {/if}
        <ControlButton
          label={workspace.router.canUndo ? withShortcut(undoLabel, 'undo') : undoLabel}
          icon={Undo2}
          onclick={() => workspace.router.undo()}
          disabled={isProcessing || !workspace.router.canUndo}
          {side}
        />
        <ControlButton
          label={workspace.router.canRedo ? withShortcut(redoLabel, 'redo') : redoLabel}
          icon={Redo2}
          onclick={() => workspace.router.redo()}
          disabled={isProcessing || !workspace.router.canRedo}
          {side}
        />
      </div>

      {#if !historyOnly}
        <span class="spacer"></span>
        <!-- Zoom is the gestures' (wheel, pinch): this only says how far, and
             its menu holds the steps and their keys, as in Figma. -->
        <ControlButton
          label="Zoom"
          text={zoomPercent}
          items={zoomItems}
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
