/**
 * One label per fixation (design-notes/audit-2026-12-08/outside-build-plan.md,
 * rule (a)4): an AOI slot, No AOI, Outside the stimulus or Missing. Outside
 * takes the rest of a fixation off the picture, and the gate says where it
 * can occur at all.
 */
import { describe, expect, it } from 'vitest'
import { UNIT_MISSING, UNIT_ON_MEDIUM, UNIT_OUTSIDE, type CellBlock } from '$lib/data/hits/cellBlock'
import { itemSlotsOf, MISSING, NO_AOI, OUTSIDE, RowHits } from '$lib/data/hits/rowHits'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { US_PER_MS } from '$lib/data/evidence/store'
import { buildAoiSlots, CellHitReader } from '$lib/metrics/core/aoiSlots'
import type { FixationEvent } from '$lib/metrics/core/dsl'
import { bitOf } from '$lib/data/capabilities'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { mediaTable } from './helpers/media'

/** A one-row block in `state` holding item 0 over [t0, t1), or nothing. */
function block(state: number, hit: { t0: number; t1: number } | null): CellBlock {
  return {
    rowOffsets: new Uint32Array([0, hit ? 1 : 0]),
    entryItem: Uint32Array.from(hit ? [0] : []),
    entryT0: Float64Array.from(hit ? [hit.t0] : []),
    entryT1: Float64Array.from(hit ? [hit.t1] : []),
    state: Uint8Array.of(state),
  }
}

function read(state: number, hit: { t0: number; t1: number } | null, judgesPoints = true): RowHits {
  const rh = new RowHits()
  rh.resolve(block(state, hit), 0, itemSlotsOf(Int32Array.of(0), null, judgesPoints), 0, 100, 0, 100)
  return rh
}

describe('the label codes', () => {
  it('an AOI slot, No AOI, Outside and Missing; the rest is the time in no slot in every state', () => {
    const inAoi = read(UNIT_ON_MEDIUM, { t0: 0, t1: 70 })
    expect([inAoi.label, inAoi.restMs]).toEqual([0, 30])
    const noAoi = read(UNIT_ON_MEDIUM, null)
    expect([noAoi.label, noAoi.restMs]).toEqual([NO_AOI, 100])
    const outside = read(UNIT_OUTSIDE, null)
    expect([outside.label, outside.restMs]).toEqual([OUTSIDE, 100])
    const missing = read(UNIT_MISSING, null)
    expect([missing.label, missing.restMs]).toEqual([MISSING, 100])
    expect([NO_AOI, OUTSIDE, MISSING]).toEqual([-1, -2, -3])
  })

  it('a rest that outweighs the AOI is No AOI on the medium and Outside off it', () => {
    expect(read(UNIT_ON_MEDIUM, { t0: 0, t1: 20 }).label).toBe(NO_AOI)
    const off = read(UNIT_OUTSIDE, { t0: 0, t1: 20 })
    expect([off.label, off.count, off.restMs]).toEqual([OUTSIDE, 1, 80])
    // The AOI held longest wins off the picture too.
    expect(read(UNIT_OUTSIDE, { t0: 0, t1: 60 }).label).toBe(0)
  })

  it('a missing point where no outline judges it is No AOI', () => {
    const rh = read(UNIT_MISSING, null, false)
    expect([rh.label, rh.restMs]).toEqual([NO_AOI, 100])
  })
})

describe('fixations off a picture, through the reader', () => {
  // A 400 x 200 picture at the gaze origin; the file says AOI A. Rows of
  // 100 ms: on the picture in A; off it, wholly in A; off it, in A for 20
  // ms; off it in no AOI; without a gaze position.
  const OFF = [900, 50]
  function engineWith(points: boolean): DataEngine {
    const rows = [[0, 100, 0, 0], [100, 200, 0, 0], [200, 300, 0, 0], [300, 400, 0], [400, 500, 0]]
    const evidence = evidenceOf([[rows]], points ? [[[[50, 50], OFF, OFF, OFF, null]]] : null)
    // The file's span of the third row covers only its first 20 ms.
    const { given } = evidence
    given.endUs[2] = given.startUs[2] + 20 * US_PER_MS
    const engine = new DataEngine()
    engine.loadDataset(
      makeDataType([], {
        stimuli: tableOfRows([['S0', 'S0']]),
        participants: tableOfRows([['P0', 'P0']]),
        ...aoisFromRows([[['A', 'A', '#ff0000']]], [], evidence),
        events: EventStore.empty(),
        media: mediaTable([{ stimulus: 0, name: 'scene.png', width: 400, height: 200 }]),
      })
    )
    return engine
  }

  it('a file hit labels the AOI; an outweighing rest is Outside and its time goes to the outside slot', () => {
    const engine = engineWith(true)
    const slots = buildAoiSlots(engine, 0)
    const cells = engine.cells
    if (!slots || !cells) throw new Error('no slots')
    expect(slots.entries).toEqual([slots.noAoiSlot, slots.outsideSlot])
    const hitSlots: number[] = []
    const hitMs: number[] = []
    const reader = new CellHitReader(slots, 0, 0, hitSlots, hitMs)
    const frame = { windowStart: 0, windowEnd: Number.POSITIVE_INFINITY, start: 0, end: 0, duration: 0, span: 0 }
    const fix: FixationEvent = { start: 0, duration: 0, frame, slots: hitSlots, hitMs, restMs: 0, label: -1, index: 0, axisSlot: -1 }
    const r0 = cells.rowStart(0, 0)
    const at = (k: number) => {
      const row = r0 + k
      expect(reader.read(fix, row, cells.startMs[row], cells.endMs[row])).toBe(true)
      return { slots: [...hitSlots], hitMs: [...hitMs], restMs: fix.restMs, label: fix.label }
    }
    const { noAoiSlot, outsideSlot } = slots
    expect(at(0)).toEqual({ slots: [0], hitMs: [100], restMs: 0, label: 0 })
    // Off the picture but wholly in A: A only, nothing in Outside.
    expect(at(1)).toEqual({ slots: [0], hitMs: [100], restMs: 0, label: 0 })
    expect(at(2)).toEqual({ slots: [0, outsideSlot], hitMs: [20, 80], restMs: 0, label: outsideSlot })
    expect(at(3)).toEqual({ slots: [outsideSlot], hitMs: [100], restMs: 0, label: outsideSlot })
    // No point, and the file's AOIs do not judge points: No AOI.
    expect(at(4)).toEqual({ slots: [], hitMs: [], restMs: 100, label: noAoiSlot })
  })

  it('the gate holds with gaze positions, and not on a picture of known size without them', () => {
    const withPoints = engineWith(true)
    const without = engineWith(false)
    expect(withPoints.hits?.outsideKnown(0)).toBe(true)
    expect(withPoints.hits?.outsideKnown(0, 0)).toBe(true)
    expect(without.hits?.outsideKnown(0)).toBe(false)
    expect(without.hits?.outsideKnown(0, 0)).toBe(false)
    expect(withPoints.bitsOver([0]) & bitOf('stimulusSize')).toBe(bitOf('stimulusSize'))
    expect(without.bitsOver([0]) & bitOf('stimulusSize')).toBe(0)
    expect(withPoints.bitsOf(0, 0) & bitOf('gazePositions')).toBe(bitOf('gazePositions'))
    expect(without.bitsOf(0, 0) & bitOf('gazePositions')).toBe(0)
    const slots = buildAoiSlots(without, 0)
    expect(slots?.entries).toEqual([slots?.noAoiSlot])
  })
})
