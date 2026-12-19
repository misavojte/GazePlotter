import { sessionScoped } from '$lib/session/context'
import { useTooltip, type TooltipState } from '$lib/tooltip'
import { isOwnedContextMenuState } from './behavior'
import type { OpenContextMenu } from './types'

/** Per-session context-menu state (`useContextMenu`). */
export class ContextMenuState {
  current = $state<OpenContextMenu | null>(null)

  constructor(private readonly tooltip: TooltipState) {}

  /** Set, or map the current menu to the next; runs the outgoing cleanup. */
  update(
    next:
      | OpenContextMenu
      | null
      | ((curr: OpenContextMenu | null) => OpenContextMenu | null)
  ): void {
    const previous = this.current
    const incoming = typeof next === 'function' ? next(previous) : next
    if (previous && previous.cleanup && previous.ownerId !== incoming?.ownerId) {
      previous.cleanup()
    }
    this.current = incoming
    // An open menu covers what a tooltip said.
    if (incoming) this.tooltip.update(null, 0)
  }

  /** Clear the current menu state. */
  reset(): void {
    this.update(null)
  }

  /** Clear only when `ownerId` owns the open menu. */
  clearOwned(ownerId: symbol): void {
    this.update(curr => (isOwnedContextMenuState(ownerId, curr) ? null : curr))
  }
}

/** This session's context menu; resolve at component init. */
export const useContextMenu = sessionScoped(session => new ContextMenuState(useTooltip(session)))
