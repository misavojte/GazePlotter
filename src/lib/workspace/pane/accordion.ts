/**
 * Shared section open/collapse state for a single Pane. `Pane.svelte` creates
 * one of these as a `$state` proxy and provides it to descendants via context;
 * each `PaneSection` reads/writes its own entry in `openStates` (keyed by a
 * stable id derived from the section title). Sections expand and collapse
 * independently — multiple can be open at once.
 *
 * Every section starts open (plot settings are changed often; a collapsed
 * default would charge a click each time). What someone collapses is
 * remembered per section name, across plots and, in this browser, across
 * reloads: the default serves the first visit, memory every one after.
 */

export interface PaneAccordion {
  openStates: Record<string, boolean>
}

export const PANE_ACCORDION_KEY = Symbol('paneAccordion')

const STORAGE_KEY = 'gazeplotter.paneSections'

type AccordionStorage = Pick<Storage, 'getItem' | 'setItem'>

function browserStorage(): AccordionStorage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** The remembered open states; blocked or corrupt storage remembers nothing. */
export function readOpenStates(
  storage: AccordionStorage | null = browserStorage()
): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(([, open]) => typeof open === 'boolean')
    ) as Record<string, boolean>
  } catch {
    return {}
  }
}

export function rememberOpenStates(
  openStates: Record<string, boolean>,
  storage: AccordionStorage | null = browserStorage()
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(openStates))
  } catch {
    // Full or blocked storage: the pane still works, it just forgets.
  }
}
