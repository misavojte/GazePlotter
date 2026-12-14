import { getContext, onDestroy, setContext } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'

/**
 * A pane stage (Data, Method, Visualization) collects the resets of the
 * sections under it, so its heading offers one ↺ for the whole stage while
 * anything in it differs from the plot's default. Sections register a getter,
 * so the heading reads each section's current reset (or none) reactively.
 */
type ResetGetter = () => (() => void) | undefined

const STAGE_KEY = Symbol('paneStage')

export function createStageResets(): { readonly current: (() => void)[] } {
  const getters = new SvelteSet<ResetGetter>()
  setContext(STAGE_KEY, getters)
  return {
    get current() {
      return [...getters].map(get => get()).filter(reset => reset !== undefined)
    },
  }
}

/** Outside a stage (a library page) a section's reset has no heading to sit on. */
export function registerStageReset(get: ResetGetter): void {
  const getters = getContext<SvelteSet<ResetGetter> | undefined>(STAGE_KEY)
  if (!getters) return
  getters.add(get)
  onDestroy(() => getters.delete(get))
}
