<script lang="ts" generics="T extends { id: number; name: string }">
  import { onDestroy, type Snippet } from 'svelte'
  import type { AnimationConfig } from 'svelte/animate'
  import type { Attachment } from 'svelte/attachments'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import GripVertical from 'lucide-svelte/icons/grip-vertical'
  import { confirm, reorder } from '$lib/shared/motion'
  import { useContextMenuAction, type MenuItem } from '$lib/context-menu'
  import { useTooltipAction } from '$lib/tooltip'
  import { moveBy, moveTo } from './order'

  /**
   * The rows of every library's list (slice 3b). A row is a button: a click
   * opens its page, and it ends in a chevron that says so; Up and Down move
   * focus; the row shown is marked current. When the list can be reordered
   * (`onreorder`), a grip shows at the row's left edge on hover (always on
   * touch) and the row moves: with a mouse it lifts once the pointer moves a
   * few pixels, so a click stays a click; on touch, by its grip, so the rest
   * of the row still scrolls the list. The lifted row follows the pointer,
   * the others glide aside, the list scrolls near its edges, and the drop
   * reports the whole new order (one undo step). Alt+Up and Alt+Down move the
   * focused row. Rows glide only when a move or a commit moved them.
   * Right-click (or a long press) on a row opens the same items as its
   * page's links (`menuFor`), an accelerator, never the only way.
   */
  interface Props {
    rows: readonly T[]
    label: string
    /** The row's content, the library's own. */
    row: Snippet<[T]>
    /** One line (32 px) or two (56 px: a picture, the name and a second line). */
    size?: 'regular' | 'tall'
    /** A click on a row: open its page. */
    onopen: (id: number) => void
    /** The rows can move: a drop or an Alt+arrow reports the new order of every id. Absent: they stay. */
    onreorder?: (ids: number[]) => void
    /** A drag is a gesture from its lift to its drop (Undo and Redo off; Esc reverts it through `cancel`): the returned end ends it. */
    grab?: (cancel: () => void) => () => void
    /** The row whose page shows, marked current; null for none. */
    current?: number | null
    /** The pointer is over a row (null: it left). */
    onhover?: (id: number | null) => void
    /** A row lit from elsewhere (its tile hovered), as if hovered. */
    lit?: number | null
    /** Watches where the rows are (a right side drawn row for row with them). */
    track?: Attachment<HTMLElement> | null
    /** The confirm tint's stamp on a row just changed, or null. */
    stamp?: (id: number) => number | null
    /** Rows just moved by a commit (a join, a sort): they glide to their places. */
    moving?: boolean
    /** A row's right-click menu: its page's links. Built only for the row pressed. */
    menuFor?: (id: number) => MenuItem[]
  }

  let { rows, label, row, size = 'regular', onopen, onreorder, grab: gesture, current = null, onhover, lit = null, track = null, stamp, moving = false, menuFor }: Props = $props()
  const noTrack: Attachment<HTMLElement> = () => {}
  const contextMenuAction = useContextMenuAction()
  const tooltipAction = useTooltipAction()
  /** The row last pressed or focused: its menu is built then, before the right-click, long press or menu key that may follow opens it. */
  let menuRow = $state<number | null>(null)

  let listEl = $state<HTMLElement | null>(null)
  const ids = $derived(rows.map(r => r.id))

  const focusRow = (id: number) => requestAnimationFrame(() => listEl?.querySelector<HTMLElement>(`[data-row="${id}"]`)?.focus())

  /** Up and Down move focus between rows; with Alt they move the row. Enter and Space open one (the button's own). */
  function rowKey(event: KeyboardEvent, id: number) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const by = event.key === 'ArrowUp' ? -1 : 1
    if (event.altKey) {
      if (!onreorder) return
      // Claimed: the dialog's own Alt+arrows (the stimulus) stay off while a row moves.
      event.preventDefault()
      const next = moveBy(ids, id, by)
      if (next.some((k, i) => k !== ids[i])) onreorder(next)
      focusRow(id)
      return
    }
    event.preventDefault()
    const next = ids[ids.indexOf(id) + by]
    if (next !== undefined) focusRow(next)
  }

  // ── Moving a row: it follows the pointer, the others make room ────────────

  /** A press that may become a drag: where it started, until it moves past the threshold. */
  let pending: { id: number; x: number; y: number; target: HTMLElement; pointer: number } | null = null
  let dragging = $state<number | null>(null)
  /** How far the lifted row sits from its slot, in px. */
  let lift = $state(0)
  /** The row just dropped, settling into its slot. */
  let settling = $state<number | null>(null)
  /** The order while a row is lifted; reported once, on the drop. */
  let draft = $state<number[] | null>(null)
  let grab = 0
  let pitch = 0
  let lastY = 0
  let scroller: HTMLElement | null = null
  let scrollFrame = 0
  let scrollBy = 0
  /** A drag just ended: the click it fires must not open the row. */
  let swallowClick = false
  /** Ends the drag's hold on Undo and Redo. */
  let release: (() => void) | null = null
  onDestroy(() => release?.())

  const shownRows = $derived.by(() => {
    if (!draft) return rows
    const byId = new Map(rows.map(r => [r.id, r] as const))
    return draft.flatMap(id => byId.get(id) ?? [])
  })

  /** The nearest box that scrolls the rows. */
  function scrollParent(node: HTMLElement | null): HTMLElement | null {
    for (let el = node?.parentElement ?? null; el; el = el.parentElement) {
      const y = getComputedStyle(el).overflowY
      if (y === 'auto' || y === 'scroll') return el
    }
    return null
  }

  function down(event: PointerEvent, id: number, onGrip: boolean) {
    // Touch and pen move a row by its grip only, so the rest of a row still scrolls the list.
    if (!onreorder || event.button !== 0 || (!onGrip && event.pointerType !== 'mouse')) return
    if (!(event.currentTarget instanceof HTMLElement)) return
    if (onGrip) event.preventDefault()
    pending = { id, x: event.clientX, y: event.clientY, target: event.currentTarget, pointer: event.pointerId }
    // By its grip a touch lifts at once; a mouse anywhere waits for the threshold.
    if (onGrip && event.pointerType !== 'mouse') start(event)
  }

  function start(event: PointerEvent) {
    if (!pending || !listEl) return
    const wrap = pending.target.closest<HTMLElement>('.row-wrap')
    if (!wrap) return
    pending.target.setPointerCapture(pending.pointer)
    release = gesture?.(() => end(false)) ?? null
    const box = wrap.getBoundingClientRect()
    grab = pending.y - box.top
    pitch = box.height
    lastY = event.clientY
    scroller = scrollParent(listEl)
    settling = null
    lift = 0
    draft = [...ids]
    dragging = pending.id
    pending = null
    follow(lastY)
  }

  /** Puts the lifted row where the pointer is: its slot, then its offset from it. */
  function follow(clientY: number) {
    if (dragging === null || !draft || !listEl || pitch === 0) return
    // The slots start at the list's content edge, which never moves: a row's box would carry its glide mid-way and flip the slot back.
    const origin = listEl.getBoundingClientRect().top + listEl.clientTop + parseFloat(getComputedStyle(listEl).paddingTop)
    const top = clientY - grab - origin
    const at = Math.max(0, Math.min(draft.length - 1, Math.round(top / pitch)))
    const from = draft.indexOf(dragging)
    lift = top - at * pitch
    if (at !== from) draft = moveTo(draft, dragging, at > from ? at + 1 : at)
  }

  function move(event: PointerEvent) {
    if (pending && dragging === null) {
      if (Math.hypot(event.clientX - pending.x, event.clientY - pending.y) < 5) return
      start(event)
    }
    if (dragging === null) return
    lastY = event.clientY
    follow(lastY)
    const box = scroller?.getBoundingClientRect()
    const next = box ? (lastY < box.top + 32 ? -8 : lastY > box.bottom - 32 ? 8 : 0) : 0
    if (next !== scrollBy) {
      scrollBy = next
      autoscroll()
    }
  }

  function autoscroll() {
    cancelAnimationFrame(scrollFrame)
    if (scrollBy === 0 || !scroller) return
    scroller.scrollTop += scrollBy
    follow(lastY)
    scrollFrame = requestAnimationFrame(autoscroll)
  }

  /** Ends a drag. A drop reports the new order; a cancel (pointercancel, Esc) puts the row back and reports nothing. */
  function end(drop: boolean) {
    pending = null
    scrollBy = 0
    cancelAnimationFrame(scrollFrame)
    release?.()
    release = null
    if (dragging === null) return
    const order = draft
    if (drop) settling = dragging
    dragging = null
    lift = 0
    draft = null
    swallowClick = true
    requestAnimationFrame(() => (swallowClick = false))
    if (drop && order && onreorder && order.some((k, i) => k !== ids[i])) onreorder(order)
  }

  function open(id: number) {
    if (swallowClick) return
    onopen(id)
  }

  /** Rows glide when a drag or a commit moved them (Find swaps at once); the lifted row follows the pointer instead. */
  function glide(node: Element, rects: { from: DOMRect; to: DOMRect }): AnimationConfig {
    if (node instanceof HTMLElement && node.dataset.id === String(dragging)) return { duration: 0 }
    return moving || draft !== null ? reorder(node, rects) : { duration: 0 }
  }
</script>

<ul class="rows" class:tall={size === 'tall'} class:dragging={dragging !== null} class:movable={onreorder !== undefined} bind:this={listEl} aria-label={label} class:followed={track !== null} {@attach track ?? noTrack}>
  {#each shownRows as item (item.id)}
    {@const on = item.id === current}
    {@const lifted = dragging === item.id}
    <li
      class="row-wrap"
      class:on
      class:lit={item.id === lit}
      class:lifted
      class:settling={settling === item.id}
      data-id={item.id}
      style:transform={lifted ? `translateY(${lift}px)` : null}
      animate:glide
      use:confirm={stamp?.(item.id) ?? null}
      use:contextMenuAction={{ items: menuFor && menuRow === item.id ? menuFor(item.id) : [], trigger: 'pointer', disabled: !menuFor || dragging !== null }}
      onpointerdowncapture={() => (menuRow = item.id)}
      onfocusin={() => (menuRow = item.id)}
      onpointerenter={() => onhover?.(item.id)}
      onpointerleave={() => onhover?.(null)}
      ontransitionend={() => settling === item.id && (settling = null)}
    >
      <button
        type="button"
        class="row"
        data-row={item.id}
        aria-current={on ? 'true' : undefined}
        aria-keyshortcuts={onreorder ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        onclick={() => open(item.id)}
        onkeydown={event => rowKey(event, item.id)}
        onpointerdown={event => down(event, item.id, false)}
        onpointermove={move}
        onpointerup={() => end(true)}
        onpointercancel={() => end(false)}
      >
        {@render row(item)}
        <ChevronRight class="chevron" size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {#if onreorder}
        <span class="grip" aria-hidden="true" use:tooltipAction={{ content: 'Drag to move', disabled: dragging !== null }} onpointerdown={event => down(event, item.id, true)} onpointermove={move} onpointerup={() => end(true)} onpointercancel={() => end(false)}>
          <GripVertical size={12} strokeWidth={1.75} />
        </span>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .rows {
    position: relative;
    margin: 0;
    padding: 4px 0 0;
    list-style: none;
  }
  /* A right side draws row for row with these: room at the end, so the last rows clear its axis and key. */
  .rows.followed {
    padding-bottom: 72px;
  }
  .rows.dragging {
    cursor: grabbing;
    user-select: none;
  }
  .row-wrap {
    position: relative;
    margin: 0 8px;
    border-radius: var(--rounded-field);
    background: var(--c-panel);
  }
  /* The row shown beside the list. */
  .row-wrap.on {
    background: color-mix(in srgb, var(--c-black) 6%, var(--c-panel));
  }
  /* A list row: 32 px on the list's surface (x8 to width minus 8), the content from --edge, the
     dialog title's edge; the chevron ends it 6 px short of the surface's edge. */
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    height: 32px;
    margin: 0;
    padding: 0 6px 0 calc(var(--edge) - 8px);
    border: 0;
    border-radius: var(--rounded-field);
    background: transparent;
    font: inherit;
    font-size: var(--text-md);
    text-align: left;
    color: var(--c-black);
    cursor: pointer;
    isolation: isolate;
    touch-action: pan-y;
  }
  .row::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }
  .row:hover::after,
  .lit .row::after {
    opacity: var(--state-hover);
  }
  .row:active::after {
    opacity: var(--state-pressed);
  }
  .row:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .row :global(.chevron) {
    flex: none;
    color: var(--c-faint);
  }
  /* A tall row: 56 px, two lines (a picture, the name over a second line). */
  .tall .row {
    height: 56px;
    gap: 12px;
  }
  /* The grip: centred in a movable row's own 20 px gutter on its surface, shown where the row can move and the pointer is on it. */
  .grip {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 20px;
    color: var(--c-darkgrey);
    cursor: grab;
    touch-action: none;
    opacity: 0;
  }
  .row-wrap:hover .grip,
  .lifted .grip {
    opacity: 1;
  }
  .movable .row:hover {
    cursor: grab;
  }
  /* A movable row leaves the grip its gutter, so the grip never touches the text; the name then starts at 56 px, where the panel's titles do. */
  .movable .row {
    padding-left: 24px;
  }
  /* Lifted: above the rest, a shadow, no transition, so it stays under the pointer. */
  .lifted {
    z-index: 2;
    box-shadow:
      0 1px 2px color-mix(in srgb, var(--c-black) 12%, transparent),
      0 8px 20px color-mix(in srgb, var(--c-black) 14%, transparent);
  }
  .lifted .row {
    cursor: grabbing;
  }
  .lifted .row::after {
    opacity: 0;
  }
  /* Dropped: it settles into its slot. */
  .settling {
    z-index: 1;
    transition: transform var(--motion-short, 150ms) var(--ease-standard);
  }
  @media (pointer: coarse) {
    .rows:not(.tall) .row {
      height: var(--hit-coarse);
    }
    .grip {
      opacity: 1;
      width: 20px;
      left: -6px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .settling {
      transition: none;
    }
  }
</style>
