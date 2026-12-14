<!--
  One tile on the board. The board draws it (the sheet, its shadows, the name,
  the selection's ring and grips: render/chrome/tile.ts) and the plot on it;
  this element tree is the tile's unseen mirror, laid over the drawn tile at
  the same unrounded board px: it takes the pointer (select, move, resize,
  the right-click menu) and holds the name for assistive technology.
-->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import {
    gridGestureAction,
    type GridGestureParams,
    type GridInteractionController,
    type ResizeDirection,
  } from './interaction'
  import { getGazePlotterSession } from '$lib/session'
  import type { PlotSubtitleParts } from '$lib/plots/definePlot'
  import { responsive } from '../responsive.svelte'
  import { useContextMenuAction, type MenuItem } from '$lib/context-menu'
  import { useTooltip } from '$lib/tooltip'
  import { estimateTooltipWidth } from '$lib/tooltip/tooltipState.svelte'
  import { getBoard, setTileStack, type TileStack } from '$lib/plots/shared/host/board.svelte'
  import { GRID_ITEM_FOOT_HEIGHT } from './const'
  import { TILE_REACH, tileKit, type TileState, type TileTarget } from '$lib/render/chrome/tile'
  import type { PlotHit } from '$lib/render/chrome/hover'
  import type { PlotHandle, Surface } from '$lib/render/surface'
  import type { TileRects } from './pixels'
  import { Tween } from 'svelte/motion'
  import { ease, ms, reducedMotion } from '$lib/shared/motion'

  const { grid } = getGazePlotterSession()
  const contextMenuAction = useContextMenuAction()
  const tooltip = useTooltip()
  const board = getBoard()

  type GridRect = { id: number; x: number; y: number; w: number; h: number }
  type GridEvent<T> = (payload: T) => void

  interface Props {
    id: number
    /** Its cells, grid units: what a move or a resize starts from. */
    x: number
    y: number
    w: number
    h: number
    /** Where the tile, its sheet and its strip belong on the board, board px, a hand's travel included. */
    rects: TileRects
    minW?: number
    minH?: number
    title?: string
    subtitle?: PlotSubtitleParts
    /** The plot, given the sheet and strip as they are drawn now, mid-glide included. */
    body: Snippet<[Pick<TileRects, 'sheet' | 'strip'>]>
    interaction: GridInteractionController
    onmove: GridEvent<GridRect[]>
    onresize: GridEvent<GridRect>
    /** The right-click menu's items; it opens at the pointer. */
    menuItems?: MenuItem[]
  }

  let {
    id,
    x,
    y,
    w,
    h,
    rects,
    minW = 1,
    minH = 1,
    title = '',
    subtitle,
    body,
    interaction,
    onmove,
    onresize,
    menuItems,
  }: Props = $props()

  const item = $derived({ id, x, y, w, h })
  const minimumSize = $derived({ w: minW, h: minH })
  const isPreviewed = $derived(interaction.previewRects.some(rect => rect.id === id))
  const isDragging = $derived(isPreviewed && interaction.mode === 'moving')
  const isResizing = $derived(isPreviewed && interaction.mode === 'resizing')
  // Visual selection: every selected item shows the outline.
  const isSelected = $derived(grid.selectedItemIds.includes(id))
  // Sole selection: this is the only selected item. The resize handles are
  // sole-only: they are inherently single-item.
  const isSoleSelection = $derived(grid.selectedItemId === id)
  // A selection rectangle is still being dragged: the handles would churn as it grows over one plot after another.
  const isSettled = $derived(interaction.mode !== 'selecting')

  // Group member: selected as part of a multi-selection. Members carry no ring
  // of their own (the group's contour bounds them) and drag the whole group.
  const isGroupMember = $derived(isSelected && grid.selectedCount > 1)

  // What a drag of this item moves: the whole selection when it belongs to a
  // multi-selection, otherwise just this item.
  const moveItems = $derived(
    isGroupMember
      ? grid.selectedItems.map(i => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h }))
      : [item]
  )

  // Native controls and anything marked `data-block-select` (a plot's press
  // targets, the grips) keep their own clicks: no selection, no hover ring.
  const BLOCK_SELECTOR =
    'button, a, [role="button"], input, select, textarea, [data-block-select]'

  function onFrameClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null
    if (target?.closest(BLOCK_SELECTOR)) return
    // Cmd (mac) / Ctrl (win) / Shift: additive multi-select. A 2D grid has no
    // linear range, so Shift toggles in and out.
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      window.getSelection?.()?.removeAllRanges?.()
      grid.toggleInSelection(id)
      return
    }
    // Plain click: select only this item. Desktop: selection opens the
    // settings pane. Mobile: a tap only selects (so the plot becomes
    // draggable); the floating Edit FAB opens the sheet.
    const wasSole = grid.selectedItemId === id
    grid.selectOnly(id)
    if (!wasSole && !responsive.isMobile) {
      grid.openPane(id)
    }
  }

  // While its right-click menu is open the plot keeps the hover ring, so the
  // menu's target stays visible once the pointer moves into the menu.
  let isMenuTarget = $state(false)
  // The pointer is over the tile and not over one of the plot's press targets.
  let isHovered = $state(false)

  function onPointerMove(e: PointerEvent) {
    const target = e.target as HTMLElement | null
    isHovered = !target?.closest(BLOCK_SELECTOR)
  }

  // ── The drawn tile.
  let handle = $state.raw<PlotHandle<unknown, PlotHit<TileTarget>, TileState> | null>(null)

  const tileState = $derived<TileState>({
    selected: isSelected,
    mate: isGroupMember,
    hovered: isHovered || grid.pointedItemId === id,
    menu: isMenuTarget,
    grips: isSoleSelection && isSettled && !isPreviewed,
    dragging: isDragging,
  })

  // The plot on this tile fills in `plot` and says when it could not be drawn.
  let failure = $state<string | null>(null)
  const stack: TileStack = {
    plot: null,
    get failure() {
      return failure
    },
    set failure(next) {
      failure = next
    },
    raise() {
      handle?.raise()
      stack.plot?.raise()
    },
  }
  setTileStack(stack)

  // A card that is let go, or stands aside for one in hand, glides to its cells on M3's emphasized
  // curve; the card in hand follows the pointer at once, and reduced motion places it at once. The
  // DOM mirror, the drawn tile and the plot all read this one value, so they never part.
  const shown = Tween.of(() => rects, {
    duration: () => (isPreviewed || reducedMotion() ? 0 : ms('medium')),
    easing: ease('emphasized'),
  })
  const tile = $derived(shown.current.tile)

  // The drawn tile is the reach over the gap above (where a risen name stands), the band and the
  // sheet; the strip under it is board, or the plot's playback. The sheet stays where the cells put it.
  const drawn = $derived({ x: tile.x, y: tile.y - TILE_REACH, width: tile.width, height: Math.max(tile.height - GRID_ITEM_FOOT_HEIGHT, 0) + TILE_REACH })
  const tileInput = $derived({
    title,
    subtitle: subtitle ?? [],
    failure,
    height: drawn.height,
  })

  /** The input the handle holds. */
  let sent: unknown = null

  $effect(() => {
    const surface = board?.surface
    if (!surface) return
    return untrack(() => register(surface))
  })

  function register(surface: Surface) {
    const h = surface.add(tileKit, tileInput, drawn.x, drawn.y, drawn.width, drawn.height)
    sent = tileInput
    h.setState(tileState)
    // Enters by opacity alone, at the next frame with the plot on it.
    h.setOpacity(0)
    const frame = requestAnimationFrame(() => h.setOpacity(1))
    h.raise()
    stack.plot?.raise()
    handle = h
    return () => {
      cancelAnimationFrame(frame)
      h.remove()
      handle = null
    }
  }

  $effect(() => {
    const next = tileInput
    if (!handle || next === sent) return
    sent = next
    handle.setInput(next)
  })

  $effect(() => {
    const { x, y, width, height } = drawn
    handle?.setRect(x, y, width, height)
  })

  $effect(() => {
    const next = tileState
    handle?.setState(next)
  })

  // Raised over its neighbours wherever its mirror is: selected, or in hand.
  $effect(() => {
    if (isSelected || isPreviewed) stack.raise()
  })

  // The name's tooltips: a cut name in full, what each part of the subtitle is.
  let tooltipShown = false
  function onHeaderMove(e: PointerEvent) {
    const h = handle
    const canvas = board?.canvas
    if (!h || !canvas || !board) return
    const rect = canvas.getBoundingClientRect()
    const hit = h.hit(e.clientX - rect.left, e.clientY - rect.top)
    if (!hit || hit.rows.length === 0) {
      if (tooltipShown) tooltip.update(null, 0)
      tooltipShown = false
      return
    }
    const at = board.clientOf(h, hit.x, hit.y)
    const rows = [...hit.rows]
    tooltip.update({ content: rows, x: at.x + 5, y: at.y + 5, width: estimateTooltipWidth(rows) })
    tooltipShown = true
  }
  function onHeaderLeave() {
    if (tooltipShown) tooltip.update(null, 0)
    tooltipShown = false
  }

  // Frame-level drag: once the item is selected, the whole frame is a drag
  // target (the band, the sheet), with no dedicated Move button.
  // `shouldStart` leaves out what has its own press (a plot's press targets,
  // the grips). The move arms instead of starting: under the drag threshold
  // the press is a click that toggles selection.
  const moveGesture = $derived<GridGestureParams>({
    enabled: isSelected,
    interaction,
    gesture: { kind: 'moving', items: moveItems },
    cursor: 'move',
    deferStart: () => true,
    preventDefaultOnMove: true,
    shouldStart: event => {
      const target = event.target as HTMLElement | null
      return !!target && !target.closest(BLOCK_SELECTOR)
    },
    onStart: () => stack.raise(),
    onCommit: rects => onmove(rects),
  })

  const CORNERS = [
    ['top-left', 'tl'],
    ['top-right', 'tr'],
    ['bottom-left', 'bl'],
    ['bottom-right', 'br'],
  ] as const

  const resizeGesture = (direction: ResizeDirection): GridGestureParams => ({
    enabled: true,
    interaction,
    gesture: { kind: 'resizing', item, min: minimumSize, direction },
    // Diagonal cursors: tl/br share one axis, tr/bl the other.
    cursor: direction === 'tl' || direction === 'br' ? 'nwse-resize' : 'nesw-resize',
    // Arm: a press holds the grip and a drag resizes, so a click on a corner
    // flashes no drop preview.
    claimPress: true,
    deferStart: () => true,
    preventDefaultOnMove: true,
    onStart: () => stack.raise(),
    onCommit: ([rect]) => onresize(rect),
  })
</script>

<div
  class="grid-item"
  data-no-fit
  class:is-being-dragged={isDragging}
  class:resizing={isResizing}
  class:is-ghosted={isPreviewed}
  class:selected={isSelected}
  style:transform="translate({tile.x}px, {tile.y}px)"
  style:width="{tile.width}px"
  style:height="{tile.height}px"
  style:--foot="{GRID_ITEM_FOOT_HEIGHT}px"
  role="figure"
  aria-label={title}
  use:contextMenuAction={{
    trigger: 'pointer',
    items: menuItems,
    disabled: !menuItems || responsive.isMobile,
    onOpen: () => (isMenuTarget = true),
    onClose: () => (isMenuTarget = false),
  }}
>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="grid-item-frame"
    class:selected={isSelected}
    onclick={onFrameClick}
    onpointermove={onPointerMove}
    onpointerleave={() => (isHovered = false)}
    use:gridGestureAction={moveGesture}
  >
    <div class="grid-item-header" onpointermove={onHeaderMove} onpointerleave={onHeaderLeave}>
      <h3 class="grid-item-title">{title}</h3>
    </div>

    <div class="grid-item-body">
      {@render body(shown.current)}
    </div>
    <div class="grid-item-foot"></div>
  </div>

  {#if isSoleSelection && isSettled}
    <!-- Corner resize grips over the drawn ones, each with its own direction.
         Each carries data-block-select so its clicks don't toggle selection. -->
    {#each CORNERS as [corner, direction] (direction)}
      <div
        class="corner-handle {corner}"
        data-block-select
        use:gridGestureAction={resizeGesture(direction)}
        aria-hidden="true"
      ></div>
    {/each}
  {/if}
</div>

<style>
  .grid-item {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 1;
    box-sizing: border-box;
    cursor: default;
  }

  /* Selected items stand above unselected peers, so their grips are reached
     where a neighbour overlaps them; in hand above everything. */
  .grid-item.selected {
    z-index: 10;
  }

  .grid-item.is-being-dragged,
  .grid-item.resizing,
  .grid-item.is-ghosted {
    z-index: 100;
  }

  .grid-item-frame {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    position: relative;
  }

  .grid-item-frame.selected {
    /* Once selected the whole frame is a grab target; a drag moves the selection. */
    cursor: move;
  }

  /* The band the name is drawn in. */
  .grid-item-header {
    flex: none;
    height: var(--band);
    user-select: none;
    -webkit-user-select: none;
  }

  /* The accessible name; the board draws the one that is seen. */
  .grid-item-title {
    margin: 0;
    color: transparent;
    font-size: var(--text-md);
    line-height: var(--band);
    overflow: hidden;
    white-space: nowrap;
  }

  /* The sheet: exactly the plot's rectangle. */
  .grid-item-body {
    position: relative;
    flex-grow: 1;
    min-height: 0;
  }

  /* The strip under the sheet: board, where the mirror of a plot that plays lays its controls. */
  .grid-item-foot {
    flex: none;
    height: var(--foot);
  }

  /* The grips' hit areas over the drawn arcs at the sheet's corners: the arcs
     lie just outside the sheet and reach 20 px along each edge (tile.ts). */
  .corner-handle {
    --margin: calc(4px * var(--unzoom));
    --arm: calc(22px * var(--unzoom));
    --outset: calc(var(--ring) + var(--margin));
    position: absolute;
    z-index: 7;
    width: calc(var(--margin) + var(--arm));
    height: calc(var(--margin) + var(--arm));
  }

  /* While the plot moves or resizes, its grips stay with the ghost. */
  .grid-item.is-ghosted .corner-handle {
    visibility: hidden;
  }

  .corner-handle.top-left,
  .corner-handle.top-right {
    top: calc(var(--band) - var(--outset));
  }
  .corner-handle.bottom-left,
  .corner-handle.bottom-right {
    bottom: calc(var(--foot) - var(--outset));
  }
  .corner-handle.top-left,
  .corner-handle.bottom-left {
    left: calc(-1 * var(--outset));
  }
  .corner-handle.top-right,
  .corner-handle.bottom-right {
    right: calc(-1 * var(--outset));
  }
  .corner-handle.top-left,
  .corner-handle.bottom-right {
    cursor: nwse-resize;
  }
  .corner-handle.top-right,
  .corner-handle.bottom-left {
    cursor: nesw-resize;
  }
</style>
