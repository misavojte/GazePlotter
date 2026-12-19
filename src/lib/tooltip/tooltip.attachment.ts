import {
  estimateTooltipWidth,
  useTooltip,
  type TooltipRow,
  type TooltipState,
  type TooltipStateType,
} from './tooltipState.svelte'
import { TOOLTIP_DEFAULT_OFFSET, TOOLTIP_REST_DELAY, WIDTH_ESTIMATION } from './const'
import { untrack } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import {
  estimateTextWidth,
  SYSTEM_SANS_SERIF_SMALL_STACK,
} from '$lib/shared/textMeasure'
import { placeInViewport } from '$lib/shared/placement'
import type { Position, Alignment } from '$lib/shared/placement'
import type { GazePlotterSession } from '$lib/session/session'

export interface TooltipOptions {
  content: string | TooltipRow[]
  position?: Position
  width?: number
  offset?: number
  horizontalAlign?: Alignment
  verticalAlign?: Alignment
  disabled?: boolean
  /** Only while the node's own text is cut off (an ellipsed name): the
   *  tooltip then shows the whole of it. */
  whenClipped?: boolean
  /** A selector for an ancestor the tooltip stands outside of: on `position`'s
   *  axis it keeps its gap from that ancestor's edge, on the other it stays
   *  centred on the node. A panel's rows say what they do beside the panel,
   *  never over their neighbours. Without such an ancestor, the node alone. */
  beside?: string
}

const normalizeContent = (content: TooltipOptions['content']) =>
  typeof content === 'string' ? [{ key: '', value: content }] : content

/** Rough height estimate for the tooltip based on content row count AND
    line wrapping — a sentence capped at the max width wraps to several
    lines, and a top-positioned tooltip placed with a one-line estimate
    would extend down over the very element it explains. */
export const estimateTooltipHeight = (
  content: TooltipRow[],
  width: number
): number => {
  // One line is 11px over --leading-normal (15.4px); each item adds 3px of
  // padding top and bottom, and the box 2px of padding and a 1px border.
  // Exact, not rounded up: a tooltip above its trigger is placed by this
  // height, so any excess shows as a wider gap.
  const LINE_HEIGHT = WIDTH_ESTIMATION.FONT_SIZE * 1.4
  const ITEM_PADDING = 6
  const BOX_EDGES = 6
  const usable = Math.max(width - WIDTH_ESTIMATION.PADDING, 20)
  let lines = 0
  // A non-empty title is its own row at the value's size.
  for (const item of content) {
    for (const text of item.key === ''
      ? [item.value]
      : [item.key, item.value]) {
      const textWidth = estimateTextWidth(
        text,
        WIDTH_ESTIMATION.FONT_SIZE,
        SYSTEM_SANS_SERIF_SMALL_STACK
      )
      lines += Math.max(1, Math.ceil(textWidth / usable))
    }
  }
  return lines * LINE_HEIGHT + content.length * ITEM_PADDING + BOX_EDGES
}

/** Session-bound tooltip; resolve at init, use as `{@attach tooltip(options)}`. */
export function useTooltipAttachment(): (options: TooltipOptions) => Attachment<HTMLElement> {
  const state = useTooltip()
  return options => node => tooltipOn(() => state, node, options)
}

/** The same tooltip for host chrome outside the GazePlotter tree, resolved
 *  through the session on each hover (it may not exist yet at mount). */
export function hostTooltipAttachment(
  getSession: () => GazePlotterSession | undefined
): (options: TooltipOptions) => Attachment<HTMLElement> {
  const resolve = () => {
    const session = getSession()
    return session ? useTooltip(session) : undefined
  }
  return options => node => tooltipOn(resolve, node, options)
}

/** Where the tooltip for `anchor` stands, as the attachment places it: for a
 *  hover target that is a region of an element (a cell drawn on a canvas)
 *  rather than an element of its own. */
export const placeTooltip = (
  anchor: DOMRect,
  options: TooltipOptions
): TooltipStateType => {
  const content = normalizeContent(options.content)
  const width = options.width ?? estimateTooltipWidth(content)
  const height = estimateTooltipHeight(content, width)
  const position = options.position ?? 'top'
  const vAlign = options.verticalAlign ?? 'center'
  const { left, top } = placeInViewport(
    anchor,
    { width, height },
    {
      position,
      offset: options.offset ?? TOOLTIP_DEFAULT_OFFSET,
      hAlign: options.horizontalAlign ?? 'center',
      vAlign,
    }
  )
  // The height is an estimate until the box is drawn, so the box hangs
  // from the line the placement holds: its bottom above the anchor, its
  // middle beside it. A wrapped line then never moves it off its gap.
  const rise =
    position === 'top' ? 1
    : position === 'bottom' ? 0
    : vAlign === 'center' ? 0.5
    : vAlign === 'end' ? 1
    : 0
  return { content, x: left, y: top + rise * height, width, rise }
}

/** The node's box, or on `position`'s axis the box of the ancestor it stands beside. */
const anchorOf = (node: HTMLElement, options: TooltipOptions): DOMRect => {
  const own = node.getBoundingClientRect()
  const lane = options.beside ? node.closest(options.beside)?.getBoundingClientRect() : undefined
  if (!lane) return own
  return options.position === 'left' || options.position === 'right'
    ? new DOMRect(lane.left, own.top, lane.width, own.height)
    : new DOMRect(own.left, lane.top, own.width, lane.height)
}

/** The node's text is cut off: wider than its own box. */
const isClipped = (node: HTMLElement) => node.scrollWidth > node.clientWidth

/** Nodes hovered when their options changed: the re-run shows the new ones at once. */
const hovered = new WeakSet<HTMLElement>()

const tooltipOn = (
  tooltip: () => TooltipState | undefined,
  node: HTMLElement,
  options: TooltipOptions
) => {
  let isHovering = false

  // The node says what its tooltip reads, as a title would (the layout lint looks for it).
  node.dataset.tooltip = normalizeContent(options.content)
    .map(r => (r.key ? `${r.key}: ${r.value}` : r.value))
    .join(', ')

  const show = () => {
    isHovering = true
    if (options.disabled || (options.whenClipped && !isClipped(node))) {
      tooltip()?.update(null)
      return
    }
    const state = tooltip()
    state?.update(placeTooltip(anchorOf(node, options), options), state.current ? undefined : TOOLTIP_REST_DELAY)
  }

  const hide = () => {
    isHovering = false
    tooltip()?.update(null)
  }

  const hideImmediate = () => {
    isHovering = false
    tooltip()?.update(null, 0)
  }

  node.addEventListener('mouseenter', show)
  node.addEventListener('mouseleave', hide)
  node.addEventListener('pointerdown', hideImmediate)
  if (hovered.delete(node)) untrack(show)

  return () => {
    node.removeEventListener('mouseenter', show)
    node.removeEventListener('mouseleave', hide)
    node.removeEventListener('pointerdown', hideImmediate)
    delete node.dataset.tooltip
    if (!isHovering) return
    hovered.add(node)
    hide()
  }
}
