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
   * The workspace bar: one white island floating at the field's top left
   * (a strip along the bottom on phones): adding a plot, history, zoom.
   * Zoom to fit lives in the field's menu and on its shortcut.
   */
  interface Props {
    camera: Camera
  }

  const { camera }: Props = $props()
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
  // Tooltips and menus open away from the bar, into the field.
  const side = $derived(isMobile ? 'top' : 'bottom')
</script>

<div
  class="rail"
  class:horizontal={isMobile}
  aria-label="Workspace controls"
  role="toolbar"
  aria-orientation="horizontal"
>
  {#if showPlotControls}
    <!-- Mobile, a plot selected with its sheet closed: the strip swaps to
         the two actions that matter then. -->
    <div class="group">
      <ControlButton
        label={editControl.label}
        icon={editControl.icon}
        actions={editControl.actions}
        side={side}
        showLabel
      />
      <ControlButton
        label="Deselect"
        icon={X}
        actions={[{ label: 'Deselect', run: () => grid.clearSelection() }]}
        side={side}
        showLabel
      />
    </div>
  {:else}
    <div class="group">
      <ControlButton
        label={tools.add.label}
        icon={tools.add.icon}
        actions={tools.add.actions}
        disabled={tools.add.disabled}
        search={tools.add.search}
        menuWidth={tools.add.menuWidth}
        menuMaxHeight={tools.add.menuMaxHeight}
        caption={isMobile ? undefined : 'Add plot'}
        {side}
      />
      <span class="divider" aria-hidden="true"></span>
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

    <span class="divider" aria-hidden="true"></span>
    <!-- Zoom is the gestures' (wheel, pinch): the bar only says how far,
         and its menu holds the steps and their keys, as in Figma. -->
    <ControlButton
      label="Zoom"
      text={zoomPercent}
      actions={zoomActions}
      disabled={inactive}
      menuWidth={240}
      {side}
    />
  {/if}
</div>

<style>
  /* One white island floating over the field, the study menu's sibling. */
  .rail {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 2px;
    height: 44px;
    padding: 0 4px;
    background-color: var(--c-white);
    border-radius: 12px;
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--c-black) 6%, transparent),
      0 2px 8px color-mix(in srgb, var(--c-black) 8%, transparent);
    pointer-events: auto;
  }

  /* Phones: a full-width strip under the field. */
  .rail.horizontal {
    flex: 0 0 auto;
    justify-content: space-between;
    width: 100%;
    height: calc(44px + env(safe-area-inset-bottom, 0px));
    padding: 0 12px env(safe-area-inset-bottom, 0px);
    border-radius: 0;
    box-shadow: none;
    border-top: 1px solid var(--c-border);
  }

  .rail.horizontal > .divider {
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
</style>
