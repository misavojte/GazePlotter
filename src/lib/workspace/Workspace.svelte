<script lang="ts">
  import { comesBack } from '$lib/shared/motion'
  import { createBoard, setBoard } from '$lib/plots/shared/host/board.svelte'
  import { onDestroy, untrack, type Snippet } from 'svelte'
  import { IndicatorEmpty, IndicatorLoading } from './'
  import { loadingProgress } from './loadingProgress'
  import Grid from './grid/Grid.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import WorkspaceControls from './controls/WorkspaceControls.svelte'
  import { responsive } from './responsive.svelte'
  import { Pane } from './pane'
  import SelectionIndicator from './SelectionIndicator.svelte'
  import { stickyBanner } from './stickyBanner.svelte'
  import Grid2x2Plus from 'lucide-svelte/icons/grid-2x2-plus'
  import Scan from 'lucide-svelte/icons/scan'
  import Download from 'lucide-svelte/icons/download'
  import { exportFiguresModal } from '$lib/modals/definitions'
  import { useContextMenuAction, type MenuItem } from '$lib/context-menu'
  import { addablePlots, addPlot } from './controls/addPlot'
  import { ADD_MENU_WIDTH, addVisualizationActions, toMenuItem } from './controls/config'

  import {
    MIN_WORKSPACE_HEIGHT,
    DEFAULT_GRID_CONFIG,
    calculateGridHeight,
    calculateGridWidth,
    gridBoundsOf,
  } from './grid'
  import {
    GridInteractionController,
    gridGestureAction,
    itemIdsTouchedByMarquee,
  } from './grid/interaction'
  import type { Camera } from '$lib/shared/camera/camera.svelte'
  import type { WorkspaceActions } from './actions.svelte'
  import type { Bounds } from '$lib/shared/camera/core'
  import { openLayout, zoomToSelection } from './camera'
  import { FileDropTarget } from './fileDrop.svelte'
  import {
    isTextEntryTarget,
    resolveWorkspaceShortcut,
    shortcutLabel,
  } from './keys'
  import type { WorkspaceCommandChain } from './commands'

  interface Props {
    onWorkspaceCommandChain: (command: WorkspaceCommandChain) => void
    /** The view onto the grid; owned by GazePlotter so hosts can drive it. */
    camera: Camera
    /** How the wheel and one finger behave (see GazePlotter). */
    gestures?: 'cooperative' | 'canvas'
    /** Show the built-in floating controls (see GazePlotter). */
    controls?: boolean
    /** The host's two ends of the panel (see GazePlotter). */
    lead?: Snippet<[boolean]>
    trail?: Snippet<['top' | 'right' | 'bottom']>
    actions: WorkspaceActions
  }

  const {
    onWorkspaceCommandChain,
    camera,
    gestures = 'cooperative',
    controls = true,
    lead,
    trail,
    actions,
  }: Props = $props()
  const session = getGazePlotterSession()
  const { engine, ingest, grid, workspace, modalState, prepare } = session
  const contextMenuAction = useContextMenuAction()

  // Single upload owner: the drag-drop handler below and the click entry
  // points (the host's import trigger, the empty-state button) all feed
  // ingest.

  function handleWorkspaceBackgroundClick(event: MouseEvent): void {
    // Clicking anywhere in the workspace that isn't a grid item deselects
    // the currently selected plot (and closes the Pane). Clicks inside a
    // grid item keep bubbling — the item's own frame handler runs first
    // and sets selection; this outer handler then runs with a target
    // still inside `.grid-item`, so we no-op.
    const target = event.target as HTMLElement | null
    if (!target) return
    // Chrome that carries its own click semantics keeps them: a plot frame,
    // and anything marked `data-block-select`, the group's action chip
    // included (it is a sibling of the plots, not a child of one).
    if (target.closest('.grid-item, [data-block-select]')) return
    // A held modifier is selection work, never dismissal: a press that stops
    // short of the drag threshold must not wipe the selection the rectangle
    // was about to add to.
    if (event.shiftKey || event.ctrlKey || event.metaKey) return
    grid.clearSelection()
  }

  // Chrome with a pointer meaning of its own: never the start of a canvas
  // drag. What each gesture adds in front of it is where they differ.
  const CONTROLS = 'button, a, input, select, textarea, [role="button"]'

  // Hold Shift or Ctrl/Cmd and drag the desk to draw a selection rectangle.
  // The modifiers mean on a region what they already mean on a plot click:
  // add to the selection. Plots keep the drag they have (an unselected one
  // pans, a selected one moves), so only the bare desk reads the modifier.
  function isMarqueeStart(event: PointerEvent): boolean {
    if (event.pointerType === 'touch') return false
    if (!(event.shiftKey || event.ctrlKey || event.metaKey)) return false
    const target = event.target as HTMLElement | null
    if (!target) return false
    return !target.closest(`.grid-item, [data-owns-drag], ${CONTROLS}`)
  }

  // Drag-to-pan starts from empty space and from unselected plots, whose drag
  // is otherwise unused (a selected plot's drag moves it). Controls and
  // canvases that declare their own drag keep their pointer semantics.
  // The middle button pans from anywhere, plots included, like a design
  // canvas. Touch never drag-pans here: one finger scrolls the page, and
  // two-finger pan and pinch are the frame's own (cameraSurface).
  const MIDDLE_BUTTON = 1
  function shouldStartPan(event: PointerEvent): boolean {
    if (event.pointerType === 'touch') return false
    if (event.button === MIDDLE_BUTTON) return true
    const target = event.target as HTMLElement | null
    if (!target) return false
    if (isMarqueeStart(event)) return false
    return !target.closest(`.grid-item.selected, [data-owns-drag], ${CONTROLS}`)
  }

  // What the rectangle adds to: the selection as it stood when the drag began.
  let marqueeBase: number[] = []

  function applyMarquee(): void {
    const bounds = interaction.marqueeBounds
    if (!bounds) return
    grid.setSelection([
      ...marqueeBase,
      ...itemIdsTouchedByMarquee(grid.positions, bounds, gridConfig),
    ])
  }

  // One finger pans from the same places, minus the mouse-only carve-out: a
  // plot that claims the drag claims it for the mouse (brushing a time
  // window), so honouring it on touch would make the plot a dead zone.
  function canTouchPan(target: Node): boolean {
    const element = target instanceof Element ? target : null
    if (!element) return false
    return !element.closest(`.grid-item.selected, ${CONTROLS}`)
  }

  // On a plot the pan waits for a drag, so a click still selects it.
  function deferPan(event: PointerEvent): boolean {
    if (event.button === MIDDLE_BUTTON) return false
    return (event.target as HTMLElement | null)?.closest('.grid-item') != null
  }

  const gridConfig = DEFAULT_GRID_CONFIG

  // ---------------------------------------------------
  // State tracking (Svelte 5 Runes)
  // ---------------------------------------------------

  // "No grid on screen": ingest owns this state, and it is read straight from
  // there. A mirror on GridState would lag it by a flush for no other reader.
  /** Plots cannot draw while data loads or the study's eye movements are classified: the loading card stands in for them. */
  const isLoading = $derived(ingest.isLoading || engine.classifyProgress !== null)
  const loading = $derived(loadingProgress(ingest, engine.classifyProgress))
  const hasGrid = $derived(!grid.isEmpty && !isLoading)

  let workspaceContainer: HTMLElement | null = $state(null)
  let gridSurface: HTMLElement | null = $state(null)
  let stage: HTMLElement | null = $state(null)
  // Back from a library the board's two layers drill in with the panel's view. Never the frame itself:
  // moved, it would carry the fixed splash and the selection's arrow.
  const boardBack = comesBack(() => prepare.isOpen)
  const gridBack = comesBack(() => prepare.isOpen)

  // Right-click on empty canvas: add a plot where the click was, or act on
  // all plots. The cell is read in the capture phase, before the menu opens.
  let menuCell: { x: number; y: number } | undefined
  function noteMenuCell(event: MouseEvent): void {
    menuCell = undefined
    if (!gridSurface) return
    const rect = gridSurface.getBoundingClientRect()
    const toCell = (px: number, cell: number) =>
      Math.floor(px / camera.zoom / (cell + gridConfig.gap))
    const x = toCell(event.clientX - rect.left, gridConfig.cellSize.width)
    const y = toCell(event.clientY - rect.top, gridConfig.cellSize.height)
    if (x >= 0 && y >= 0) menuCell = { x, y }
  }
  const canvasMenuItems = $derived.by((): MenuItem[] => [
    {
      label: hasGrid ? 'Add visualization here' : 'Add visualization',
      // addPlot inherits from a sole selected plot; say so before the click.
      detail: grid.selectedItem ? "With the selected plot's stimulus and participants" : undefined,
      icon: Grid2x2Plus,
      childrenWidth: ADD_MENU_WIDTH,
      children: addVisualizationActions(addablePlots(engine), vizType =>
        addPlot(session, vizType, menuCell)
      ).map(toMenuItem),
    },
    ...(hasGrid
      ? [
          { isDivider: true as const },
          {
            label: 'Select all plots',
            aside: shortcutLabel('select-all'),
            onAction: () => grid.setSelection(grid.items.map(item => item.id)),
          },
          {
            label: 'Zoom to fit',
            aside: shortcutLabel('zoom-fit'),
            icon: Scan,
            onAction: () => camera.fit(),
          },
          {
            label: 'Download all plots',
            icon: Download,
            onAction: () =>
              modalState.open(exportFiguresModal, { itemIds: grid.items.map(item => item.id) }),
          },
        ]
      : []),
  ])
  const fileDrop = new FileDropTarget()
  // A running parse refuses a drop, so the hint promises nothing it would break.
  const dropOffered = $derived(fileDrop.isActive && !ingest.reading)
  const interaction = new GridInteractionController(
    () => camera,
    () => ({ positions: grid.positions, columns: grid.getAvailableColumns() }),
    gridConfig
  )
  const positionsWithPreview = $derived(interaction.withPreviews(grid.positions))
  const gridHeight = $derived(
    calculateGridHeight(positionsWithPreview, grid.isEmpty, isLoading, gridConfig)
  )
  const gridWidth = $derived(
    calculateGridWidth(positionsWithPreview, gridConfig)
  )

  // The layout's extent in grid px (live previews included, so a dragged
  // plot can pull the view with it): the camera's soft wall and "fit" use it.
  const contentBounds = $derived<Bounds | null>(
    gridBoundsOf(positionsWithPreview, gridConfig)
  )

  // ---------------------------------------------------
  // Initialization Logic
  // ---------------------------------------------------

  $effect(() => {
    camera.setContentBounds(() => contentBounds)
  })

  // A freshly shown grid (first load, a new dataset, a restored workspace)
  // opens at once showing the whole layout, as far as it stays readable.
  // After a load it is ready under the splash, which uncovers it as it clears.
  $effect(() => {
    if (!gridSurface) return
    untrack(() => openLayout(camera, contentBounds))
  })

  // A layout shift (a plot dropped past the origin, or its undo) moves every
  // plot inside the grid; move the camera the other way so none moves on
  // screen. Same flush as the layout change, so no frame shows the jump.
  function followLayoutShift(command: WorkspaceCommandChain): void {
    if (command.type !== 'translateLayout') return
    camera.followShift(
      command.dx * (gridConfig.cellSize.width + gridConfig.gap),
      command.dy * (gridConfig.cellSize.height + gridConfig.gap)
    )
  }

  // Canvas-first: one finger and the wheel pan the canvas, the way they move a map. With
  // nothing loaded there is nothing to pan.
  const touchPanTarget = $derived(
    gestures === 'canvas' && hasGrid ? canTouchPan : null
  )

  $effect(() => {
    workspace.setCommandListener(command => {
      followLayoutShift(command)
      onWorkspaceCommandChain(command)
    })

    return () => {
      workspace.setCommandListener(() => {})
    }
  })

  onDestroy(() => {
    interaction.cancel()
  })

  // ---------------------------------------------------
  // Keyboard Shortcuts (Global)
  // ---------------------------------------------------

  // Shift+1 is a bare key: it waits while a load runs or a dialog is in front.
  // The zoom chords answer always: they act on the workspace's own state, and
  // skipping their `preventDefault` would hand Ctrl+-/0 to the page zoom.
  const fitKey = $derived(!isLoading && !modalState.blocksShortcuts)

  function handleGlobalKeydown(event: KeyboardEvent): void {
    // Undo and Redo go to the history router, which acts on the surface in
    // front (the workspace, or a library in its dialog) and leaves a focused
    // text or number field its own typing undo.
    if (workspace.router.key(event)) return
    const shortcut = resolveWorkspaceShortcut(event)
    // Saving and opening are the session's (GazePlotter.svelte), selection the grid's.
    if (
      shortcut === null ||
      shortcut === 'undo' ||
      shortcut === 'redo' ||
      shortcut === 'save' ||
      shortcut === 'save-as' ||
      shortcut === 'open' ||
      shortcut === 'duplicate' ||
      shortcut === 'copy-image' ||
      shortcut === 'select-all' ||
      shortcut === 'previous-stimulus' ||
      shortcut === 'next-stimulus'
    )
      return

    // A library page is in front: the workspace's keys wait.
    if (session.prepare.isOpen) return

    if (shortcut === 'zoom-fit' || shortcut === 'zoom-selection') {
      // A bare key, unlike the chords below: a field or a modal keeps it.
      if (!fitKey || isTextEntryTarget(event)) return
      event.preventDefault()
      if (shortcut === 'zoom-fit') camera.fit()
      else zoomToSelection(grid, camera)
      return
    }

    event.preventDefault()
    if (shortcut === 'zoom-in') camera.in()
    else if (shortcut === 'zoom-out') camera.out()
    else camera.reset()
  }

  $effect(() => {
    document.addEventListener('keydown', handleGlobalKeydown)
    return () => {
      document.removeEventListener('keydown', handleGlobalKeydown)
    }
  })

  const styleProps = $derived(
    `--min-workspace-height: ${MIN_WORKSPACE_HEIGHT}px; --sticky-banner-height: ${stickyBanner.height}px;`
  )

  // The board: one surface under the grid draws every plot and tile. It takes
  // the camera in the same flush as the grid's transform, and again at every
  // step of the camera's own motion, so the drawn plots and the DOM above them
  // move as one. Unrounded: positions are continuous.
  const board = createBoard()
  setBoard(board)
  $effect(() => {
    const surface = board.surface
    if (!surface) return
    surface.setCamera(-camera.x / camera.zoom, -camera.y / camera.zoom, camera.zoom)
    surface.frame(performance.now())
  })
</script>

{#snippet dropHint()}
  <div class="drop-indicator">
    <div class="drop-copy">
      <p class="drop-title">Drop files to load</p>
      <!-- Over loaded data, say what a drop does to it before it happens. -->
      {#if engine.hasValidData}
        <p class="drop-hint">Data files replace the current data. Images and videos attach to its stimuli.</p>
      {/if}
    </div>
  </div>
{/snippet}

<div class="workspace-wrapper" style={styleProps}>
  <!-- A phone has no room for the panel: the host's two ends make a bar. -->
  {#if responsive.isMobile && (lead || trail)}
    <header class="bar">
      {@render lead?.(false)}
      <span class="bar-space"></span>
      {@render trail?.('bottom')}
    </header>
  {/if}
  <div class="workspace-body">
    <div class="field">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      class="workspace-container"
      class:is-drop-target={dropOffered}
      class:covered={prepare.isOpen}
      bind:this={workspaceContainer}
      role="none"
      inert={prepare.isOpen}
      ondragenter={fileDrop.enter}
      ondragover={fileDrop.over}
      ondragleave={fileDrop.leave}
      ondrop={fileDrop.drop}
      onclick={handleWorkspaceBackgroundClick}
      oncontextmenucapture={noteMenuCell}
      use:contextMenuAction={{
        trigger: 'pointer',
        items: canvasMenuItems,
        disabled: isLoading || !engine.hasValidData || responsive.isMobile,
      }}
      {@attach camera.surface({
        // The grid's drag controller pans; canvas-first adds one finger and the plain wheel.
        pan: false,
        panTarget: touchPanTarget,
      })}
      onmousedown={event => {
        // The browser's middle-click autoscroll would fight the pan.
        if (hasGrid && event.button === MIDDLE_BUTTON) event.preventDefault()
      }}
      use:gridGestureAction={{
        enabled: hasGrid,
        interaction,
        gesture: { kind: 'panning' },
        cursor: 'grabbing',
        shouldStart: shouldStartPan,
        deferStart: deferPan,
        mouseButtons: [0, MIDDLE_BUTTON],
        preventDefaultOnStart: true,
        // Cooperative: one finger still scrolls the page.
        touchAction: 'pan-x pan-y',
      }}
      use:gridGestureAction={{
        enabled: hasGrid,
        interaction,
        gesture: { kind: 'selecting' },
        cursor: 'crosshair',
        shouldStart: isMarqueeStart,
        // Arm: a modifier-click on the desk keeps its own meaning until the
        // press travels past the drag threshold.
        deferStart: () => true,
        touchAction: 'pan-x pan-y',
        onStart: () => (marqueeBase = [...grid.selectedItemIds]),
        onUpdate: applyMarquee,
      }}
    >
      <!-- The board's canvas, kept mounted so WebGL shaders and font atlas survive empty/loading transitions. -->
      <canvas class="board" aria-hidden="true" {@attach board.attach} {@attach boardBack}></canvas>
      {#if dropOffered && (grid.isEmpty || isLoading)}
        <!-- Replaces an indicator card rather than stacking on it: both are
             centred at inset 0, and there are no plots here to preserve. -->
        {@render dropHint()}
      {:else if grid.isEmpty && !isLoading}
        <IndicatorEmpty />
      {:else if isLoading}
        <IndicatorLoading progress={loading} />
      {:else}
        <!-- Lives with the grid it points into, so no branch can strand it.
             Outside .zoom-surface: a transformed ancestor would become the
             containing block for its `position: fixed`. -->
        <SelectionIndicator
          frame={workspaceContainer}
          {camera}
          {gridConfig}
        />
        <div
          class="grid-surface"
          bind:this={gridSurface}
          {@attach gridBack}
          style="transform: translate({camera.x}px, {camera.y}px); width: {gridWidth}px; height: {gridHeight}px; --board-zoom: {camera.zoom};"
        >
          <Grid
            gridItems={grid.items}
            {gridConfig}
            {interaction}
            {gridHeight}
            {gridWidth}
            gridIsEmpty={grid.isEmpty}
            {camera}
          />
        </div>
        <!-- Overlays the plots, never replaces them: dragging a file across
             the way must not unmount every canvas and lose the view. -->
        {#if dropOffered}
          {@render dropHint()}
        {/if}
      {/if}
    </div>
    <!-- A library's data, on the grey surface over the board: the board stays as it was under it, out of reach. -->
    <div class="library-data" bind:this={stage}></div>
    </div>

    <Pane {camera} {actions} {lead} {trail} {controls} {stage} />
  </div>

  {#if controls && responsive.isMobile && !prepare.isOpen}
    <WorkspaceControls {camera} />
  {/if}
</div>

<style>
  .workspace-wrapper {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: var(--min-workspace-height);
    /* One screen tall (below the host's sticky banner, if any): the frame the
       camera looks through. Hosts embedding GazePlotter can set their own
       height with --gp-workspace-height. */
    height: var(
      --gp-workspace-height,
      calc(100dvh - var(--sticky-banner-height, 0px))
    );
    background-color: var(--c-canvas);
  }

  .workspace-body {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
  }

  /* The field right of the panel: the board, and a library's data over it. */
  .field {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
  }

  .library-data {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    pointer-events: none;
  }

  .workspace-container {
    box-sizing: border-box;
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    z-index: 1;
    /* The frame never scrolls: the camera moves the grid inside it. */
    overflow: hidden;
    cursor: grab;
    background-color: var(--c-canvas);
  }

  .bar {
    box-sizing: border-box;
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 44px;
    padding: 0 8px;
    background-color: var(--c-canvas);
    border-bottom: 1px solid var(--c-border);
  }

  .bar-space {
    flex: 1 1 auto;
  }

  .board {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }

  .grid-surface {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: top left;
    /* Only moved, never scaled: the grid inside takes the zoom. No layer
       hint: with one the browser keeps the board's first raster and scales
       that picture, which softens every name and edge at any zoom but 100 %. */
  }

  .covered .board,
  .covered .grid-surface {
    visibility: hidden;
  }

  /* ---- drag-and-drop indicator ---- */

  /* On the frame itself, so the cue holds wherever the camera is. */
  .workspace-container.is-drop-target {
    background-image: none;
    background-color: color-mix(in srgb, var(--c-info) 5%, var(--c-lightgrey));
    outline: 2px dashed var(--c-info);
    outline-offset: -12px;
  }

  /* A white sheet, as a menu is, so it reads over plots; inert, so the
     frame keeps the drop and its enter/leave counter. */
  .drop-indicator {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    z-index: 10;
    pointer-events: none;
  }

  .drop-copy {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    max-width: 320px;
    padding: 16px 24px;
    border-radius: var(--rounded-panel);
    background-color: var(--c-white);
    box-shadow:
      0 0 0 1px var(--c-border-overlay),
      0 2px 4px color-mix(in srgb, var(--c-black) 6%, transparent),
      0 16px 40px -12px color-mix(in srgb, var(--c-black) 22%, transparent);
    text-align: center;
  }

  .drop-title {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: var(--leading-tight);
    color: var(--c-black);
  }

  .drop-hint {
    margin: 0;
    font-size: var(--text-md);
    line-height: var(--leading-normal);
    color: var(--c-darkgrey);
    text-wrap: balance;
  }
</style>
