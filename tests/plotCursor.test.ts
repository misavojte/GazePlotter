/**
 * PLOT CURSOR contract: both channels' scope/ownership algebra, the time
 * projection pair, the guide mark, the scarf's mode gate, and export inertness.
 * Not covered (node suite, nothing mounts): the host's `overlay.key` repaint and
 * the port's `onDestroy` retraction.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlotCursorState, createPlotCursorPort } from '$lib/plots/shared/plotCursor.svelte'
import {
  cursorRows,
  drawTimeGuides,
  timeAtX,
  timeCursor,
  timeGuideX,
  timeGuideXs,
  type CursorPosition,
  type TimeAxis,
} from '$lib/plots/shared/cursorMarks'
import { absoluteTimeScope } from '$lib/plots/scarf/core/view'
import {
  CROSSHAIR_COLOR,
  CROSSHAIR_DASH,
  markCrosshairNode,
  markCrosshairStrip,
  strokeCrosshairRect,
  strokeCrosshairRing,
} from '$lib/plots/shared/canvasUtils'
import {
  drawMatrixCrosshair,
  drawMatrixParticipantStrips,
  matrixCellParticipants,
} from '$lib/plots/shared/matrixRenderer'
import type { ScarfPlotSettings } from '$lib/plots/scarf/types'
import { canvasRecorder as recorder } from './helpers/canvasRecorder'

const BAND = { x: 100, y: 50, width: 400, height: 200 }
const TIMELINE = { minValue: 0, maxValue: 1000 }
/** A panned window: pins the `minValue` offset both maps must carry. */
const WINDOW = { minValue: 1000, maxValue: 3000 }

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

describe('cursorRows', () => {
  const ids = [5, 12, 34]

  it('maps the cursor set onto this plot own row order, ascending', () => {
    expect(cursorRows(ids, [12])).toEqual([1])
    expect(cursorRows(ids, [34, 5])).toEqual([0, 2])
  })

  it('is empty for no cursor and for participants this plot does not show', () => {
    expect(cursorRows(ids, [])).toEqual([])
    expect(cursorRows(ids, [99])).toEqual([])
    expect(cursorRows([], [12])).toEqual([])
  })

  it('marks only the ones it has, when the cursor pair is half-known', () => {
    expect(cursorRows(ids, [12, 99])).toEqual([1])
  })
})

describe('time projection', () => {
  it('maps a time to a pixel-centre-aligned x across the band', () => {
    expect(timeGuideX(BAND, TIMELINE, 0)).toBe(100.5)
    expect(timeGuideX(BAND, TIMELINE, 500)).toBe(300.5)
    expect(timeGuideX(BAND, TIMELINE, 1000)).toBe(500.5)
  })

  it('inverts timeAtX (before the pixel-centre alignment)', () => {
    expect(timeAtX(BAND, TIMELINE, 300)).toBe(500)
    expect(timeAtX(BAND, TIMELINE, 100)).toBe(0)
    const t = timeAtX(BAND, TIMELINE, 337)
    expect(timeGuideX(BAND, TIMELINE, t)).toBe(337.5)
  })

  it('carries the window offset in both directions', () => {
    expect(timeAtX(BAND, WINDOW, 300)).toBe(2000)
    expect(timeGuideX(BAND, WINDOW, timeAtX(BAND, WINDOW, 337))).toBe(337.5)
  })

  it('gives no pixel outside the visible window, so no plot ever clamps', () => {
    expect(timeGuideX(BAND, WINDOW, 999)).toBeNull()
    expect(timeGuideX(BAND, WINDOW, 3001)).toBeNull()
    expect(timeGuideX(BAND, WINDOW, 1000)).toBe(100.5)
  })

  it('gives no pixel for a degenerate window, a missing cursor or NaN', () => {
    expect(timeGuideX(BAND, { minValue: 5, maxValue: 5 }, 5)).toBeNull()
    expect(timeGuideX(BAND, TIMELINE, null)).toBeNull()
    expect(timeGuideX(BAND, TIMELINE, NaN)).toBeNull()
  })
})

describe('time guide mark', () => {
  it('strokes one full-height guide per instant, clipped to the band', () => {
    const { points, rects, ctx } = recorder()
    drawTimeGuides(ctx, BAND, [300.5])
    expect(points).toEqual([300.5, 50, 300.5, 250])
    expect(rects).toEqual([100, 50, 400, 200])
  })

  it('strokes BOTH moments of a recurrence pair in one batch', () => {
    const { points, dashes, ctx } = recorder()
    drawTimeGuides(ctx, BAND, [180.5, 420.5])
    expect(points).toEqual([180.5, 50, 180.5, 250, 420.5, 50, 420.5, 250])
    // One dash setup for the batch: the guides cannot drift apart in style.
    expect(dashes).toEqual([CROSSHAIR_DASH])
  })

  it('is the shared dashed CROSSHAIR guide, not a bespoke stroke', () => {
    const { dashes, ctx } = recorder()
    drawTimeGuides(ctx, BAND, [300.5])
    expect(dashes).toEqual([CROSSHAIR_DASH])
    expect(ctx.strokeStyle).toBe(CROSSHAIR_COLOR)
  })

  it('draws nothing for an empty set', () => {
    const { points, rects, ctx } = recorder()
    drawTimeGuides(ctx, BAND, [])
    expect(points).toEqual([])
    expect(rects).toEqual([])
  })

  it('maps a set of instants, dropping the ones outside the window', () => {
    // A recurrence pair whose second moment the receiving plot has panned past.
    expect(timeGuideXs(BAND, WINDOW, [1000, 2000, 4000])).toEqual([100.5, 300.5])
    expect(timeGuideXs(BAND, WINDOW, [])).toEqual([])
  })
})

describe('time-axis cursor', () => {
  const axis = (over: Partial<TimeAxis> = {}): { timeAxis: TimeAxis } => ({
    timeAxis: { band: BAND, timeline: TIMELINE, rowIds: [11, 22, 33], ...over },
  })

  it('keys on guide pixels and marked rows, and draws the guides', () => {
    // One pixel column and an unknown id: the same marks, the same key.
    expect(timeCursor.key(axis(), { times: [500.01], participants: [33, 99] })).toBe('300.5:2')
    const { points, ctx } = recorder()
    expect(timeCursor.draw(ctx, axis(), { times: [500], participants: [22] })).toEqual([1])
    expect(points).toEqual([300.5, 50, 300.5, 250])
  })

  it('gates time off without a band, keeping the rows', () => {
    const gated = axis({ band: null })
    expect(timeCursor.key(gated, { times: [500], participants: [11] })).toBe(':0')
    const { points, ctx } = recorder()
    timeCursor.draw(ctx, gated, { times: [500], participants: [] })
    expect(points).toEqual([])
  })

  it('publishes live reads of the current axis, and retracts on null', () => {
    const published: (CursorPosition | null)[] = []
    let scene: { timeAxis: TimeAxis } | null = axis()
    const act = { scene: () => scene, publish: (at: CursorPosition | null) => published.push(at) }
    timeCursor.publish(act, 300, 2)
    const at = published[0]!
    expect(at.times!()).toEqual([500])
    expect(at.participants!()).toEqual([33])
    // A narrower set of rows, or no scene at all, reads back empty.
    scene = axis({ rowIds: [11] })
    expect(at.participants!()).toEqual([])
    scene = null
    expect(at.times!()).toEqual([])
    // No row: no participant channel at all.
    timeCursor.publish(act, 300)
    expect(published[1]!.participants).toBeUndefined()
    timeCursor.publish(act, null)
    expect(published[2]).toBeNull()
  })
})

// PARITY: nothing in a mark encodes WHO designated it. A plot's own CROSSHAIR and
// the PLOT CURSOR hand the SAME helper their rects, so they differ only in which
// rects they pass: one tonal fill pass over the union, no outline. Shapes with no
// local mark at all (a node, a SPLOM dot, a whole panel) use the dashed outline
// forms, which are then the only mark those shapes have.
describe('mark parity', () => {
  it('marks a strip as one tonal band, with no outline', () => {
    const row = recorder()
    markCrosshairStrip(row.ctx, 100, 50, 400, 20, 0.2)
    // The band is a filled subpath, not a bare fillRect: strips that meet share the
    // one pass, so their overlap cannot stack alpha and read as its own weight.
    expect(row.rects).toEqual([100, 50, 400, 20])
    expect(row.fills).toHaveLength(1)
    expect(row.ctx.fillStyle).toBe(CROSSHAIR_COLOR)
    expect(row.points).toEqual([])
    expect(row.strokes).toHaveLength(0)

    const col = recorder()
    markCrosshairStrip(col.ctx, 100, 50, 20, 400, 0.2)
    expect(col.rects).toEqual([100, 50, 20, 400])
    expect(col.strokes).toHaveLength(0)
  })

  it('draws one strip as save, alpha, path, rounded rect, fill, restore', () => {
    const calls: unknown[][] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k in t ? t[k as string] : (...a: unknown[]) => calls.push([String(k), ...a])),
      set: (t, k, v) => ((t[k as string] = v), calls.push([`set ${String(k)}`, v]), true),
    }) as unknown as CanvasRenderingContext2D
    markCrosshairStrip(ctx, 1, 2, 40, 20, 0.15)
    markCrosshairStrip(ctx, 1, 2, 4, 20, 0.08) // narrower than 2 × 3px: radius clamps to half the width
    markCrosshairStrip(ctx, 1, 2, 0, 20, 0.08) // degenerate: radius never negative
    expect(calls).toEqual([
      ['save'],
      ['set globalAlpha', 0.15],
      ['set fillStyle', CROSSHAIR_COLOR],
      ['beginPath'],
      ['roundRect', 1, 2, 40, 20, 3],
      ['fill'],
      ['restore'],
      ['save'],
      ['set globalAlpha', 0.08],
      ['set fillStyle', CROSSHAIR_COLOR],
      ['beginPath'],
      ['roundRect', 1, 2, 4, 20, 2],
      ['fill'],
      ['restore'],
      ['save'],
      ['set globalAlpha', 0.08],
      ['set fillStyle', CROSSHAIR_COLOR],
      ['beginPath'],
      ['roundRect', 1, 2, 0, 20, 0],
      ['fill'],
      ['restore'],
    ])
  })

  it('gives the local crosshair and the cursor the same strip, less the crossing', () => {
    // THE parity pin: a matrix cursor marking row 1 and the row half of the local
    // crosshair over a cell in row 1 are one mark. Only where the crosshair's own
    // column crosses the row edge does that edge turn interior and drop out.
    const geom = { xOffset: 10, yOffset: 20, cellWidth: 30, cellHeight: 30, gridWidth: 90, gridHeight: 60 }
    const cursor = recorder()
    drawMatrixParticipantStrips(cursor.ctx, geom, { rows: [1], cols: [] })
    expect(cursor.rects).toEqual([10, 50, 90, 30])
    expect(cursor.fills).toHaveLength(1)

    const local = recorder()
    drawMatrixCrosshair(local.ctx, geom, { row: 1, col: 2 })
    // Both strips in ONE fill pass, so the crossed cell is no darker than the rest.
    expect(local.rects).toEqual([70, 20, 30, 60, 10, 50, 90, 30])
    expect(local.fills).toHaveLength(1)
    // The row strip is the cursor's strip exactly; no outline on either.
    expect(local.rects.slice(4)).toEqual(cursor.rects)
    expect(local.strokes).toHaveLength(0)
  })

  it('closes the outline only where the region is not a strip', () => {
    const { points, dashes, ctx } = recorder()
    strokeCrosshairRect(ctx, 100, 50, 400, 20)
    // Co-directional edges, not a perimeter walk: canvas restarts the dash phase
    // per subpath, so two abutting outlines must not oppose each other.
    expect(points).toEqual([
      100.5, 50.5, 500.5, 50.5,
      100.5, 70.5, 500.5, 70.5,
      100.5, 50.5, 100.5, 70.5,
      500.5, 50.5, 500.5, 70.5,
    ])
    expect(dashes).toEqual([CROSSHAIR_DASH])
    expect(ctx.strokeStyle).toBe(CROSSHAIR_COLOR)
  })

  it('drops only the halo for the weaker "adjacent" tier', () => {
    // A graph's neighbour ring: same colour, same dash, same radius, NO fill — so
    // "adjacent to the designated node" cannot be misread as designated.
    const { arcs, dashes, fills, ctx } = recorder()
    strokeCrosshairRing(ctx, 40, 60, 8)
    expect(arcs).toEqual([{ cx: 40, cy: 60, r: 8 }])
    expect(fills).toHaveLength(0)
    expect(dashes).toEqual([CROSSHAIR_DASH])
    expect(ctx.strokeStyle).toBe(CROSSHAIR_COLOR)
  })

  it('marks a point with a halo plus its dashed ring, one arc for both', () => {
    // The strip mark's sibling for a round thing (a scangraph node, a SPLOM dot):
    // a 1px dashed ring alone is not enough to find, so it is filled too.
    const { arcs, dashes, fills, ctx } = recorder()
    markCrosshairNode(ctx, 40, 60, 8)
    expect(arcs).toEqual([{ cx: 40, cy: 60, r: 8 }])
    expect(fills).toHaveLength(1)
    expect(dashes).toEqual([CROSSHAIR_DASH])
    expect(ctx.strokeStyle).toBe(CROSSHAIR_COLOR)
    expect(ctx.fillStyle).toBe(CROSSHAIR_COLOR)
  })

  it('marks every strip the cursor set occupies, on either axis', () => {
    // Square, so the pair below has a row AND a column for both participants.
    const geom = { xOffset: 10, yOffset: 20, cellWidth: 30, cellHeight: 30, gridWidth: 90, gridHeight: 90 }
    const rowOnly = recorder()
    drawMatrixParticipantStrips(rowOnly.ctx, geom, { rows: [1], cols: [] })
    // Geometry, not just arity: a row strip is full grid WIDTH, one cell tall, at
    // the row's y, so a row/col or cellHeight/gridHeight swap cannot pass.
    expect(rowOnly.rects).toEqual([10, 50, 90, 30])

    // A PAIR on a participant x participant matrix: two rows and two columns,
    // all in ONE fill pass, so the crossings are no darker than the strips.
    const pair = recorder()
    drawMatrixParticipantStrips(pair.ctx, geom, { rows: [0, 2], cols: [0, 2] })
    expect(pair.fills).toHaveLength(1)
    expect(pair.rects).toEqual(expect.arrayContaining([10, 20, 90, 30, 10, 80, 90, 30]))
    expect(pair.rects).toHaveLength(16)
    expect(pair.strokes).toHaveLength(0)

    const neither = recorder()
    drawMatrixParticipantStrips(neither.ctx, geom, { rows: [], cols: [] })
    expect(neither.rects).toEqual([])
  })

  it('composes a cell into the participants it designates', () => {
    const rows = [11, 22, 33]
    // A participant x participant cell is a PAIR, sorted because it is a set.
    expect(matrixCellParticipants(rows, rows, { row: 2, col: 0 })).toEqual([11, 33])
    expect(matrixCellParticipants(rows, rows, { row: 0, col: 2 })).toEqual([11, 33])
    // The diagonal is one person, not a phantom pair.
    expect(matrixCellParticipants(rows, rows, { row: 1, col: 1 })).toEqual([22])
    // A stimulus / AOI / metric axis contributes nothing.
    expect(matrixCellParticipants(rows, undefined, { row: 1, col: 5 })).toEqual([22])
    expect(matrixCellParticipants(undefined, undefined, { row: 1, col: 5 })).toEqual([])
  })
})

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
