import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
import { NO_SCREEN, type ScreenChange, type ScreenValues, type Trial } from '$lib/data/media/screenChange'
import type { SurfaceGroup } from '$lib/data/library/surfaces'

/**
 * Some were on another screen, the Stimuli library's own task: of the
 * trials a study holds on one screen (`trials`), which stimuli or which
 * people were on another, and which screen that was: one the study already
 * has, a new one by its size, or none anybody knows, as behind worn glasses. Nothing changes before the commit.
 */
export class AnotherScreenTask {
  readonly kind = 'another-screen'
  readonly place = new StepPlace()
  by = $state<'stimuli' | 'people'>('stimuli')
  /** Stimulus items or participant items, as `by` says. */
  picked = $state.raw<readonly number[]>([])
  /** The key of a screen the study already has; null: the one typed; `unknown` for none anybody knows. */
  to = $state<string | null>(null)
  typed = $state.raw<ScreenValues>(NO_SCREEN)

  constructor(readonly trials: readonly Trial[]) {}

  readonly moving = $derived.by((): readonly Trial[] => {
    const on = new Set(this.picked)
    return this.trials.filter(([s, p]) => on.has(this.by === 'stimuli' ? s : p))
  })

  /** The change the commit makes; null while the other screen has no size. `groups` are the study's surfaces. */
  change(groups: readonly SurfaceGroup[]): ScreenChange | null {
    if (this.moving.length === 0) return null
    if (this.to === 'unknown') return { trials: this.moving, values: null, as: 'unknown' }
    const there = groups.find(g => g.key === this.to)
    // Only a distance typed for all of them is that screen's; the eyes a tracker measured were those people's.
    const eye = there?.distanceFrom.every(from => from === 'typed') && there.distance?.least === there.distance?.most ? there.distance?.median : undefined
    const values: ScreenValues = there
      ? { widthPx: there.px?.width ?? Number.NaN, heightPx: there.px?.height ?? Number.NaN, widthMm: there.mm?.width ?? Number.NaN, heightMm: there.mm?.height ?? Number.NaN, distanceMm: eye ?? Number.NaN }
      : this.typed
    if (!(values.widthPx > 0)) return null
    // People's own recordings were on it, with all they saw there.
    return { trials: this.moving, values, as: this.by === 'stimuli' ? 'another' : 'here' }
  }
}
