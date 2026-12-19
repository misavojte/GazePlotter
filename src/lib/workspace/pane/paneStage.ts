import { createContext, onDestroy } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'

/**
 * A pane stage (Data, Method, Visualization) collects the resets of the
 * sections under it, so its heading offers one ↺ for the whole stage while
 * anything in it differs from the plot's default. Sections register a getter,
 * so the heading reads each section's current reset (or none) reactively.
 */
type ResetGetter = () => (() => void) | undefined

const [stageContext, setStageContext, hasStage] = createContext<SvelteSet<ResetGetter>>()

export function createStageResets(): { readonly current: (() => void)[] } {
  const getters = setStageContext(new SvelteSet<ResetGetter>())
  return {
    get current() {
      return [...getters].map(get => get()).filter(reset => reset !== undefined)
    },
  }
}

/** Outside a stage (a library page) a section's reset has no heading to sit on. */
export function registerStageReset(get: ResetGetter): void {
  if (!hasStage()) return
  const getters = stageContext()
  getters.add(get)
  onDestroy(() => getters.delete(get))
}
