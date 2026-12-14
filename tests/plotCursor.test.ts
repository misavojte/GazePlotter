/**
 * PLOT CURSOR contract: both channels' scope/ownership algebra, the scarf's
 * mode gate, and export inertness.
 * Not covered (node suite, nothing mounts): the host's `overlay.key` repaint and
 * the port's `onDestroy` retraction.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlotCursorState, createPlotCursorPort } from '$lib/plots/shared/plotCursor.svelte'
import { absoluteTimeScope } from '$lib/plots/scarf/core/view'
import type { ScarfPlotSettings } from '$lib/plots/scarf/types'

// One cursor per session (one pointer exists) — retract between cases.
const cursorState = new PlotCursorState()
const a = createPlotCursorPort(cursorState, 1, () => 7, null, { stimulus: () => 7 })
const b = createPlotCursorPort(cursorState, 2, () => 7, null, { stimulus: () => 7 })
const otherStimulus = createPlotCursorPort(cursorState, 3, () => 9, null, { stimulus: () => 9 })
/** An ordinal scarf: no time scope, still on stimulus 7. */
const notAbsolute = createPlotCursorPort(cursorState, 4, () => null, null, { stimulus: () => 7 })
/** A metric matrix: no time axis, spans stimuli. */
const spanning = createPlotCursorPort(cursorState, 5)
/** A heatmap on stimulus 7: its sets are "who looked here". */
const heatmap = createPlotCursorPort(cursorState, 6, undefined, null, { stimulus: () => 7, publishes: 'stimulus' })
afterEach(() => {
  a.publish(null)
  b.publish(null)
  otherStimulus.publish(null)
  notAbsolute.publish(null)
  spanning.publish(null)
  heatmap.publish(null)
})

describe('times channel', () => {
  it('marks siblings on the same stimulus and never the publisher itself', () => {
    a.publish({ times: () => [500] })
    expect(b.times).toEqual([500])
    expect(a.times).toEqual([])
  })

  it('does not cross stimuli', () => {
    a.publish({ times: () => [500] })
    expect(otherStimulus.times).toEqual([])
  })

  it('treats 0 ms as a real position', () => {
    a.publish({ times: () => [0] })
    expect(b.times).toEqual([0])
  })

  it('neither publishes nor marks without a scope (ordinal / relative axes)', () => {
    notAbsolute.publish({ times: () => [500] })
    expect(b.times).toEqual([])
    // READING is gated too, which is the trap: a plot that only wants to RECEIVE a
    // time still has to declare a scope. Recurrence draws fixation indices, not ms,
    // and was silently deaf until its recipe passed one.
    a.publish({ times: () => [500] })
    expect(notAbsolute.times).toEqual([])
  })

  it('is absent when the publisher has no time axis', () => {
    a.publish({ participants: () => [12] })
    expect(b.times).toEqual([])
  })

  it('re-reads the publisher live, so losing its scope drops the mark', () => {
    // An undo switching a scarf to 'ordinal' under a resting pointer: no pointer
    // event fires, so a snapshot would strand the mark on every sibling.
    let mode: 'absolute' | 'ordinal' = 'absolute'
    const scarf = createPlotCursorPort(cursorState, 5, () => (mode === 'absolute' ? 7 : null))
    scarf.publish({ times: () => [500] })
    expect(b.times).toEqual([500])
    mode = 'ordinal'
    expect(b.times).toEqual([])
    scarf.publish(null)
  })

  it('re-reads the published time live, so a pan moves the mark', () => {
    let ms = 500
    const scarf = createPlotCursorPort(cursorState, 6, () => 7)
    scarf.publish({ times: () => [ms] })
    expect(b.times).toEqual([500])
    ms = 1800
    expect(b.times).toEqual([1800])
    scarf.publish(null)
  })
})

describe('participants channel', () => {
  it('marks the same participant ACROSS stimuli — deliberately unscoped', () => {
    // One person's row on another stimulus is the point of the channel; only the
    // time channel is stimulus-gated.
    a.publish({ times: () => [500], participants: () => [12] })
    expect(otherStimulus.participants).toEqual([12])
    expect(otherStimulus.times).toEqual([])
  })

  it('carries a PAIR, so a similarity cell marks both people', () => {
    a.publish({ participants: () => [12, 34] })
    expect(b.participants).toEqual([12, 34])
  })

  it('marks siblings but never the publisher itself', () => {
    a.publish({ participants: () => [12] })
    expect(b.participants).toEqual([12])
    expect(a.participants).toEqual([])
  })

  it('is empty when the publisher has no participant under the pointer', () => {
    a.publish({ times: () => [500] })
    expect(b.participants).toEqual([])
  })

  it('survives a publisher with no time scope (a matrix spanning stimuli)', () => {
    notAbsolute.publish({ participants: () => [12] })
    expect(b.participants).toEqual([12])
    expect(b.times).toEqual([])
  })

  it('re-reads the published set live', () => {
    let ids = [12]
    a.publish({ participants: () => ids })
    expect(b.participants).toEqual([12])
    ids = [34, 56]
    expect(b.participants).toEqual([34, 56])
  })

  it('retracts both channels at once, publisher-scoped', () => {
    a.publish({ times: () => [500], participants: () => [12] })
    b.publish(null)
    expect(b.times).toEqual([500])
    expect(b.participants).toEqual([12])
    a.publish(null)
    expect(b.times).toEqual([])
    expect(b.participants).toEqual([])
  })

  it('hands ownership to the last publisher', () => {
    a.publish({ participants: () => [12] })
    b.publish({ participants: () => [34] })
    expect(a.participants).toEqual([34])
    expect(b.participants).toEqual([])
  })

  it('reads a cursor-less empty set as one shared array, never a fresh one', () => {
    expect(b.participants).toBe(b.participants)
  })

  it("keeps a 'stimulus' set (a heatmap cell: who looked here) on its own stimulus", () => {
    heatmap.publish({ participants: () => [12, 34] })
    expect(a.participants).toEqual([12, 34])
    expect(notAbsolute.participants).toEqual([12, 34])
    expect(otherStimulus.participants).toEqual([])
    expect(spanning.participants).toEqual([])
  })

  it('still lets an identity set reach a plot spanning stimuli', () => {
    otherStimulus.publish({ participants: () => [12] })
    expect(spanning.participants).toEqual([12])
  })

  it("fails closed for a 'stimulus' publisher that has lost its stimulus", () => {
    const lost = createPlotCursorPort(cursorState, 7, undefined, null, { stimulus: () => null, publishes: 'stimulus' })
    lost.publish({ participants: () => [12] })
    expect(a.participants).toEqual([])
    lost.publish(null)
  })
})

// PARITY: nothing in a mark encodes WHO designated it. A plot's own CROSSHAIR and
// the PLOT CURSOR hand the SAME helper their rects, so they differ only in which
// rects they pass: one tonal fill pass over the union, no outline. Shapes with no
// local mark at all (a node, a SPLOM dot, a whole panel) use the dashed outline
// forms, which are then the only mark those shapes have.
describe('scarf timeline-mode gate', () => {
  const settings = (timeline: ScarfPlotSettings['timeline']) =>
    ({ timeline, stimulusId: 7 }) as ScarfPlotSettings

  it('scopes an absolute scarf to its stimulus', () => {
    expect(absoluteTimeScope(settings('absolute'))).toBe(7)
  })

  it('refuses ordinal (a segment index) and relative (a percent)', () => {
    expect(absoluteTimeScope(settings('ordinal'))).toBeNull()
    expect(absoluteTimeScope(settings('relative'))).toBeNull()
  })
})

// Export safety: the export derivation never builds a screen recipe, so no port
// ever reaches an exported figure.
vi.mock('$lib/plots/registry', () => ({
  resolvePlotRuntime: () => ({
    view: { deriveView: () => ({ kit: null, input: { data: 'view-only' } }) },
    get sync() {
      throw new Error('export never syncs')
    },
    get cursor() {
      throw new Error('export never builds a plot cursor')
    },
  }),
}))

describe('export inertness', () => {
  it('derives export views without reading the screen-only declarations', async () => {
    const { deriveItemView } = await import(
      '$lib/modals/export/export-figures/view'
    )
    const item = { type: 'evolvingMetrics', settings: { stimulusId: 7 }, w: 12, h: 12 }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const view = deriveItemView({} as any, item as any)
    expect(view?.input).toEqual({ data: 'view-only' })
    expect(view?.input).not.toHaveProperty('plotCursor')
  })
})
