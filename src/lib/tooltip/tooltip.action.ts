import {
  estimateTooltipWidth,
  useTooltip,
  type TooltipRow,
  type TooltipState,
  type TooltipStateType,
} from './tooltipState.svelte'
import { TOOLTIP_DEFAULT_OFFSET, WIDTH_ESTIMATION } from './const'
import type { Action } from 'svelte/action'
import {
  estimateTextWidth,
  SYSTEM_SANS_SERIF_SMALL_STACK,
} from '$lib/shared/textMeasure'
import { placeInViewport } from '$lib/shared/placement'
import type { Position, Alignment } from '$lib/shared/placement'
import type { GazePlotterSession } from '$lib/session/session'

export interface TooltipActionOptions {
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
}

const normalizeContent = (content: TooltipActionOptions['content']) =>
  typeof content === 'string' ? [{ key: '', value: content }] : content

/** Rough height estimate for the tooltip based on content row count AND
    line wrapping — a sentence capped at the max width wraps to several
    lines, and a top-positioned tooltip placed with a one-line estimate
    would extend down over the very element it explains. */
const estimateTooltipHeight = (
  content: TooltipRow[],
  width: number
): number => {
  // One line is 11px over --leading-normal (15.4px); each item adds 3px of
  // padding top and bottom, and the box 2px of padding and a 1px border.
  // Rounded up, since a short estimate is what lets the box cover its own
  // trigger.
  const LINE_HEIGHT = 16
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

/** Session-bound action; resolve at init, use as `use:tooltipAction`. */
export function useTooltipAction(): Action<HTMLElement, TooltipActionOptions> {
  const tooltip = useTooltip()
  return (node, options) => tooltipAction(() => tooltip, node, options)
}

/** The same tooltip for host chrome outside the GazePlotter tree, resolved
 *  through the session on each hover (it may not exist yet at mount). */
export function hostTooltipAction(
  getSession: () => GazePlotterSession | undefined
): Action<HTMLElement, TooltipActionOptions> {
  const resolve = () => {
    const session = getSession()
    return session ? useTooltip(session) : undefined
  }
  return (node, options) => tooltipAction(resolve, node, options)
}

/** Where the tooltip for `anchor` stands, as the action places it: for a
 *  hover target that is a region of an element (a cell drawn on a canvas)
 *  rather than an element of its own. */
export const placeTooltip = (
  anchor: DOMRect,
  options: TooltipActionOptions
): TooltipStateType => {
  const content = normalizeContent(options.content)
  const width = options.width ?? estimateTooltipWidth(content)
  const { left, top } = placeInViewport(
    anchor,
    { width, height: estimateTooltipHeight(content, width) },
    {
      position: options.position ?? 'top',
      offset: options.offset ?? TOOLTIP_DEFAULT_OFFSET,
      hAlign: options.horizontalAlign ?? 'center',
      vAlign: options.verticalAlign ?? 'center',
    }
  )
  return { content, x: left, y: top, width }
}

/** The node's text is cut off: wider than its own box. */
const isClipped = (node: HTMLElement) => node.scrollWidth > node.clientWidth

const tooltipAction = (
  tooltip: () => TooltipState | undefined,
  node: HTMLElement,
  initial: TooltipActionOptions
) => {
  let isHovering = false
  let options = initial

  /** The node says what its tooltip reads, as a title would (the layout lint looks for it). */
  const mark = () => {
    node.dataset.tooltip = normalizeContent(options.content)
      .map(r => (r.key ? `${r.key}: ${r.value}` : r.value))
      .join(', ')
  }
  mark()

  const show = () => {
    isHovering = true
    if (options.disabled || (options.whenClipped && !isClipped(node))) {
      tooltip()?.update(null)
      return
    }
    tooltip()?.update(placeTooltip(node.getBoundingClientRect(), options))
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

  return {
    update(next: TooltipActionOptions) {
      options = next
      mark()
      if (isHovering) show()
    },
    destroy() {
      node.removeEventListener('mouseenter', show)
      node.removeEventListener('mouseleave', hide)
      node.removeEventListener('pointerdown', hideImmediate)
      delete node.dataset.tooltip
      if (isHovering) hide()
    },
  }
}
