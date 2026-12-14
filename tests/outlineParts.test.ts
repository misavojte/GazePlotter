import { describe, expect, it } from 'vitest'
import type { OutlineShape } from '$lib/data/types'
import { FRAME_KEY_LENGTH, type Track } from '$lib/data/hits/types'
import {
  addKey,
  applyChange,
  cornerRunKeys,
  changeOf,
  composeChanges,
  hideFrom,
  inverseChange,
  isShownAt,
  isStill,
  keyIndexAt,
  keyShape,
  moveKey,
  removeKey,
  setHold,
  setShapeAt,
  shapeAt,
  showFrom,
  shownSpans,
  stillTrack,
  trackOf,
  trackProblem,
  trimmedSpans,
  UNTIL_END_US,
  type TrackChange,
} from '$lib/data/aois/outlines'
import { packRows, packTracks, sortedRows, unpackRows, unpackTracks } from '$lib/data/aois/tracks'
import { box as boxShape, edit, key, keysOf, plain, polygon as poly } from './helpers/outlines'

// Outlines as pure functions: still and moving, keys say where, hidden
// spans say when. Times are µs of medium time.

const box = (cx: number, width = 10): OutlineShape => boxShape(cx, 0, width, 10)

/** A moving outline with keys at 0 and 100 ms: cx 0 then cx 100. */
const moving = (): Track => {
  const one = edit(stillTrack(box(0)), addKey(stillTrack(box(0)), 0))
  return edit(one, setShapeAt(one, 100000, box(100)))
}

const times = (t: Track) => Array.from(t.keyTimeUs)
const shapeOfKeyAt = (t: Track, us: number) => {
  const k = keyIndexAt(t, us)
  return k < 0 ? null : keyShape(t, k)
}

describe('still and moving', () => {
  it('an outline with one timeless key is still; an edit moves it everywhere', () => {
    const part = stillTrack(box(0))
    expect(isStill(part)).toBe(true)
    expect(keyIndexAt(part, 0)).toBe(-1)
    const edited = edit(part, setShapeAt(part, 500000, box(30)))
    expect(isStill(edited)).toBe(true)
    expect(edited.keyTimeUs).toHaveLength(1)
    expect(shapeAt(edited, 0)).toEqual(box(30))
    expect(shapeAt(edited, 9e9)).toEqual(box(30))
    // The input is left as it was.
    expect(shapeAt(part, 0)).toEqual(box(0))
  })

  it('addKey makes it moving: the timeless key takes the time', () => {
    const part = edit(stillTrack(box(0)), addKey(stillTrack(box(0)), 40000))
    expect(isStill(part)).toBe(false)
    expect(times(part)).toEqual([40000])
    expect(shapeOfKeyAt(part, 40000)).toEqual(box(0))
  })

  it('an edit at a keyless frame of a moving outline adds a key there', () => {
    const one = edit(stillTrack(box(0)), addKey(stillTrack(box(0)), 0))
    const part = edit(one, setShapeAt(one, 100000, box(100)))
    expect(times(part)).toEqual([0, 100000])
    // An edit at a key replaces it.
    const again = edit(part, setShapeAt(part, 100000, box(80)))
    expect(times(again)).toEqual([0, 100000])
    expect(shapeOfKeyAt(again, 100000)).toEqual(box(80))
  })

  it('a moving outline keeps its shape kind', () => {
    expect(() => setShapeAt(moving(), 50000, { kind: 'ellipse', angle: 0, u0: 0, v0: 0, u1: 1, v1: 1 })).toThrow()
    // A still outline may change kind.
    const polygon: OutlineShape = poly([0, 0, 1, 0, 1, 1])
    const still = stillTrack(box(0))
    expect(shapeAt(edit(still, setShapeAt(still, 0, polygon)), 0)).toEqual(polygon)
  })

  it('removing the last timed key makes the outline still, its shape kept', () => {
    const one = edit(moving(), removeKey(moving(), 0))
    expect(times(one)).toEqual([100000])
    const still = edit(one, removeKey(one, 100000))
    expect(isStill(still)).toBe(true)
    expect(shapeAt(still, 0)).toEqual(box(100))
    expect(removeKey(still, 0)).toBeNull()
  })

  it('null is allowed only as the single key', () => {
    const part = moving()
    expect(trackProblem(part)).toBeNull()
    const keys = keysOf(part)
    expect(trackProblem(trackOf([{ ...keys[0], timeUs: null }, keys[1]]))).not.toBeNull()
    expect(trackProblem(trackOf([]))).not.toBeNull()
  })
})

describe('keys say where', () => {
  it('between keys each number interpolates; a hold keeps the shape until the next key', () => {
    expect(shapeAt(moving(), 25000)).toEqual(box(25))
    const held = edit(moving(), setHold(moving(), 0, true))
    expect(shapeAt(held, 99000)).toEqual(box(0))
    expect(shapeAt(held, 100000)).toEqual(box(100))
    expect(shapeAt(edit(held, setHold(held, 0, false)), 50000)).toEqual(box(50))
    // A new key between holds like the key before it.
    expect(keysOf(edit(held, setShapeAt(held, 50000, box(10)))).map(k => k.interpolation)).toEqual(['step', 'step', 'linear'])
  })

  it('before the first key the first key holds; after the last, the last', () => {
    const part = edit(moving(), moveKey(moving(), 0, 20000))
    expect(shapeAt(part, 0)).toEqual(box(0))
    expect(shapeAt(part, 5e6)).toEqual(box(100))
  })

  it('key times compare within 1 µs', () => {
    expect(shapeOfKeyAt(moving(), 100000.8)).toEqual(box(100))
    expect(keyIndexAt(moving(), 100002)).toBe(-1)
    expect(addKey(moving(), 99999.5)).toBeNull()
  })

  it('moveKey refuses to reach or pass a neighbour', () => {
    const part = edit(moving(), setShapeAt(moving(), 50000, box(50)))
    expect(times(edit(part, moveKey(part, 50000, 60000)))).toEqual([0, 60000, 100000])
    expect(moveKey(part, 50000, 100000)).toBeNull()
    expect(moveKey(part, 50000, 120000)).toBeNull()
    expect(moveKey(part, 50000, 0.5)).toBeNull()
    expect(moveKey(part, 51000, 60000)).toBeNull()
  })

  it('addKey on a key already there changes nothing; elsewhere it keys the current shape', () => {
    const part = moving()
    expect(addKey(part, 0)).toBeNull()
    const keyed = edit(part, addKey(part, 25000))
    expect(shapeOfKeyAt(keyed, 25000)).toEqual(box(25))
    expect(shapeAt(keyed, 60000)).toEqual(shapeAt(part, 60000))
  })
})

describe('hidden spans say when', () => {
  it('hideFrom at a key and between keys hides to the end; keys stay', () => {
    const atKey = edit(moving(), hideFrom(moving(), 100000))
    expect(Array.from(atKey.hidden)).toEqual([100000, UNTIL_END_US])
    expect(keysOf(atKey)).toEqual(keysOf(moving()))
    expect(isShownAt(atKey.hidden, 99999)).toBe(true)
    expect(isShownAt(atKey.hidden, 100000)).toBe(false)
    const between = edit(moving(), hideFrom(moving(), 50000))
    expect(Array.from(between.hidden)).toEqual([50000, UNTIL_END_US])
    expect(hideFrom(between, 60000)).toBeNull()
  })

  it('showFrom at a key and between keys shows until the next hidden span', () => {
    const still = stillTrack(box(0))
    const hidden = edit(still, hideFrom(still, 50000))
    const between = edit(hidden, showFrom(hidden, 70000))
    expect(Array.from(between.hidden)).toEqual([50000, 70000])
    const hiddenAll = edit(moving(), hideFrom(moving(), 0))
    const atKey = edit(hiddenAll, showFrom(hiddenAll, 100000))
    expect(Array.from(atKey.hidden)).toEqual([0, 100000])
    expect(isShownAt(atKey.hidden, 100000)).toBe(true)
    expect(showFrom(between, 80000)).toBeNull()
  })

  const gap = (): Track => {
    const still = stillTrack(box(0))
    const hidden = edit(still, hideFrom(still, 50000))
    return edit(hidden, showFrom(hidden, 150000))
  }

  it('hideFrom inside a shown span stops at the next hidden span and keeps it its own', () => {
    const part = gap()
    expect(Array.from(part.hidden)).toEqual([50000, 150000])
    const early = edit(part, hideFrom(part, 20000))
    expect(Array.from(early.hidden)).toEqual([20000, 50000, 50000, 150000])
    // A later Show inside the new span leaves the old one hidden.
    expect(Array.from(edit(early, showFrom(early, 30000)).hidden)).toEqual([20000, 30000, 50000, 150000])
    expect(Array.from(edit(part, hideFrom(part, 200000)).hidden)).toEqual([50000, 150000, 200000, UNTIL_END_US])
  })

  it('shownSpans lists the shown spans from 0', () => {
    expect(shownSpans(gap().hidden)).toEqual([0, 50000, 150000, UNTIL_END_US])
    const still = stillTrack(box(0))
    expect(shownSpans(edit(still, hideFrom(still, 0)).hidden)).toEqual([])
  })

  it('trimmedSpans drags an edge, never past the other one, and joins over a hidden span', () => {
    const { hidden } = gap()
    expect(trimmedSpans(hidden, 0, 'end', 30000)).toEqual([30000, 150000])
    expect(trimmedSpans(hidden, 0, 'end', 80000)).toEqual([80000, 150000])
    expect(trimmedSpans(hidden, 1, 'start', 100000)).toEqual([50000, 100000])
    expect(trimmedSpans(hidden, 1, 'start', 200000)).toEqual([50000, 200000])
    // Dragged over the hidden span, the two shown spans become one.
    expect(trimmedSpans(hidden, 0, 'end', 160000)).toEqual([])
    // An edge stops at the other edge of its span.
    expect(trimmedSpans(hidden, 0, 'start', 90000)).toEqual([0, 150000])
    expect(trimmedSpans(hidden, 5, 'start', 0)).toBeNull()
  })
})

describe('changes', () => {
  /** Applying the change and then its inverse gives the outline back. */
  const roundTrips = (t: Track, change: TrackChange | null) => {
    expect(change).not.toBeNull()
    if (!change) return
    const after = applyChange(t, change)
    expect(plain(after)).not.toEqual(plain(t))
    expect(plain(applyChange(after, inverseChange(t, change)))).toEqual(plain(t))
  }

  it('every edit is taken back by its inverse', () => {
    const part = moving()
    roundTrips(part, setShapeAt(part, 50000, box(50)))
    roundTrips(part, setShapeAt(part, 100000, box(70)))
    roundTrips(part, removeKey(part, 0))
    roundTrips(part, moveKey(part, 0, 30000))
    roundTrips(part, setHold(part, 0, true))
    roundTrips(part, hideFrom(part, 40000))
    const still = stillTrack(box(0))
    roundTrips(still, addKey(still, 40000))
    roundTrips(still, setShapeAt(still, 0, box(20)))
    const one = edit(part, removeKey(part, 0))
    roundTrips(one, removeKey(one, 100000))
  })

  it('an inverse holds only the keys the change touched', () => {
    const part = edit(moving(), setShapeAt(moving(), 50000, box(50)))
    const change = setShapeAt(part, 50000, box(60))
    const back = inverseChange(part, change)
    expect(back).toHaveLength(1)
    const [step] = back
    expect('keys' in step && step.keys.put.map(k => k.timeUs)).toEqual([50000])
  })

  it('composeChanges is the same as applying both in order', () => {
    const part = moving()
    const pairs: ((t: Track) => TrackChange | null)[][] = [
      [t => setShapeAt(t, 50000, box(50)), t => moveKey(t, 50000, 60000)],
      [t => moveKey(t, 0, 20000), t => setShapeAt(t, 20000, box(5))],
      [t => setShapeAt(t, 100000, box(80)), t => removeKey(t, 100000)],
      [t => hideFrom(t, 30000), t => setHold(t, 0, true)],
      [t => removeKey(t, 0), t => removeKey(t, 100000)],
    ]
    for (const [first, second] of pairs) {
      const a = first(part)
      expect(a).not.toBeNull()
      if (!a) continue
      const mid = applyChange(part, a)
      const b = second(mid)
      expect(b).not.toBeNull()
      if (!b) continue
      expect(plain(applyChange(part, composeChanges(a, b)))).toEqual(plain(applyChange(mid, b)))
    }
  })

  it('a change leaves the outline it applies to as it was', () => {
    const part = moving()
    const before = plain(part)
    applyChange(part, [{ keys: { remove: [0], put: [] } }, { hidden: [0, 10] }])
    expect(plain(part)).toEqual(before)
  })
})

describe('packed outlines', () => {
  const rows = () =>
    sortedRows([
      { medium: 1, part: 0, outline: stillTrack(box(5)) },
      { medium: 0, part: 2, outline: trackOf([key(0, box(0)), key(100000, box(10), 'step')], [50000, 60000]) },
      { medium: 0, part: 2, outline: stillTrack(poly([0, 0, 4, 0, 4, 4]), 1) },
    ])
  const view = (table: ReturnType<typeof rows>) => table.map(r => [r.medium, r.part, plain(r.outline)])

  it('packRows and unpackRows round-trip; unpacked outlines are views into the packed columns', () => {
    const packed = packRows(rows(), part => part, medium => medium)
    const back = unpackRows(packed)
    expect(view(back)).toEqual(view(rows()))
    for (const { outline } of back) {
      expect(outline.keyTimeUs.buffer).toBe(packed.timeUs.buffer)
      expect(outline.keyOffsets.buffer).toBe(packed.geomStart.buffer)
      expect(outline.geometry.buffer).toBe(packed.geometry.buffer)
      expect(outline.flags.buffer).toBe(packed.flags.buffer)
      expect(outline.source.buffer).toBe(packed.source.buffer)
      expect(outline.hidden.buffer).toBe(packed.hidden.buffer)
      expect(trackProblem(outline)).toBeNull()
    }
    // Views pack again to the same columns.
    expect(packRows(back, part => part, medium => medium)).toEqual(packed)
  })

  it('packRows renumbers parts and leaves out rows given a negative part', () => {
    const packed = packRows(rows(), part => (part === 2 ? -1 : 7), medium => medium)
    expect(Array.from(packed.part)).toEqual([7])
    expect(view(unpackRows(packed))).toEqual([[1, 7, plain(stillTrack(box(5)))]])
  })

  it('the file bytes read back as the same columns', async () => {
    const packed = packRows(rows(), part => part, medium => medium)
    const { descriptor, bytes } = packTracks(packed)
    expect(unpackTracks(descriptor, await bytes.arrayBuffer())).toEqual(packed)
  })

  it('unpackRows refuses offsets that cannot be read', () => {
    const packed = packRows(rows(), part => part, medium => medium)
    expect(() => unpackRows({ ...packed, keyStart: Uint32Array.of(0, 2, 1, 4) })).toThrow(/Invalid workspace file/)
  })
})

// ── Kinds, layouts and corners ──────────────────────────────────────────────

/** An outline's stored columns as plain arrays: equal only when stored alike. */
const stored = (t: Track) => ({
  kind: t.kind,
  times: Array.from(t.keyTimeUs),
  offsets: Array.from(t.keyOffsets),
  geometry: Array.from(t.geometry),
  flags: Array.from(t.flags),
  source: Array.from(t.source),
  hidden: Array.from(t.hidden),
})

const raw = (kind: Track['kind'], numbers: number[], source = 0): Track => ({
  kind,
  keyTimeUs: Float64Array.of(Number.NaN),
  keyOffsets: Uint32Array.of(0, numbers.length),
  geometry: Float32Array.from(numbers),
  flags: new Uint8Array(1),
  source: Uint8Array.of(source),
  hidden: new Float64Array(0),
})

/** A square polygon at angle 0 centred on (cx, 0), 10 wide. */
const square = (cx: number): OutlineShape => poly([cx - 5, -5, cx + 5, -5, cx + 5, 5, cx - 5, 5])

describe('a key is its angle, then its numbers along its axes', () => {
  it('a box and an ellipse store five numbers; a polygon its angle and its corners', () => {
    const t = stillTrack(boxShape(15, 25, 10, 30))
    expect(Array.from(t.keyOffsets)).toEqual([0, FRAME_KEY_LENGTH])
    expect(Array.from(t.geometry)).toEqual([0, 10, 10, 20, 40])
    expect(keyShape(t, 0)).toEqual(boxShape(15, 25, 10, 30))
    const p = stillTrack({ kind: 'polygon', angle: 0.5, points: [0, 0, 4, 0, 4, 4] })
    expect(Array.from(p.geometry)).toEqual([0.5, 0, 0, 4, 0, 4, 4].map(Math.fround))
    expect(trackProblem(t)).toBeNull()
    expect(trackProblem(p)).toBeNull()
  })

  it('trackProblem refuses wrong lengths, a box without size, unknown sources', () => {
    expect(trackProblem(raw('box', [0, 10, 10, 20, 40]))).toBeNull()
    expect(trackProblem(raw('box', [0, 10, 10, 10, 40]))).not.toBeNull()
    expect(trackProblem(raw('box', [0, 20, 10, 10, 40]))).not.toBeNull()
    expect(trackProblem(raw('box', [10, 10, 20, 40]))).not.toBeNull()
    expect(trackProblem(raw('ellipse', [0, 0, 0, 0, 0]))).toBeNull()
    expect(trackProblem(raw('polygon', [0, 0, 0, 1, 0]))).not.toBeNull()
    expect(trackProblem(raw('polygon', [0, 0, 0, 1, 0, 1, 1]))).toBeNull()
    expect(trackProblem(raw('polygon', [0, 0, 0, 1, 0, 1, 1], 9))).not.toBeNull()
  })

  it('a source byte goes in and comes back out with the key', () => {
    const t = trackOf([{ ...key(0, square(0)), source: 1 }, key(100, square(10))])
    expect(Array.from(t.source)).toEqual([1, 0])
    expect(keysOf(t).map(k => k.source)).toEqual([1, 0])
    // An edit by hand marks the key it changes as drawn; the others keep theirs.
    const edited = edit(t, setShapeAt(t, 100, square(20)))
    expect(Array.from(edited.source)).toEqual([1, 0])
    const redrawn = edit(t, setShapeAt(t, 0, square(5)))
    expect(Array.from(redrawn.source)).toEqual([0, 0])
  })

  it('the corner count changes only after a held keyframe', () => {
    const pentagon = poly([0, 0, 10, 0, 12, 8, 5, 12, -2, 8])
    expect(trackProblem(trackOf([key(0, square(0)), key(100, pentagon)]))).not.toBeNull()
    expect(trackProblem(trackOf([key(0, square(0), 'step'), key(100, pentagon)]))).toBeNull()
  })
})

describe('kind changes', () => {
  const turnedBox: OutlineShape = { kind: 'box', angle: 0.4, u0: 10, v0: 20, u1: 50, v1: 40 }

  it('box to polygon is its four corners at its angle, and back is the same box', () => {
    const t = stillTrack(turnedBox)
    const asPolygon = edit(t, changeOf(t, { kind: 'kind', to: 'polygon' }))
    expect(keyShape(asPolygon, 0)).toEqual({ kind: 'polygon', angle: Math.fround(0.4), points: [10, 20, 50, 20, 50, 40, 10, 40] })
    const back = edit(asPolygon, changeOf(asPolygon, { kind: 'kind', to: 'box' }))
    expect(stored(back)).toEqual(stored(t))
  })

  it('polygon to box encloses it in its own axes: never smaller', () => {
    const t = stillTrack({ kind: 'polygon', angle: 0.3, points: [0, 0, 10, 2, 8, 12, -3, 9] })
    const b = keyShape(edit(t, changeOf(t, { kind: 'kind', to: 'box' })), 0)
    expect(b).toEqual({ kind: 'box', angle: Math.fround(0.3), u0: -3, v0: 0, u1: 10, v1: 12 })
  })

  it('box to ellipse keeps the frame; every key changes, times, holds and sources kept; undo restores it', () => {
    const t = trackOf([{ ...key(0, turnedBox, 'step'), source: 1 }, key(100, { ...turnedBox, u1: 60 })], [50, 60])
    const change = changeOf(t, { kind: 'kind', to: 'ellipse' })
    const after = edit(t, change)
    expect(after.kind).toBe('ellipse')
    expect(keysOf(after).map(k => [k.timeUs, k.interpolation, k.source])).toEqual([
      [0, 'step', 1],
      [100, 'linear', 0],
    ])
    expect(Array.from(after.geometry)).toEqual(Array.from(t.geometry))
    expect(Array.from(after.hidden)).toEqual([50, 60])
    if (change) expect(stored(applyChange(after, inverseChange(t, change)))).toEqual(stored(t))
    expect(changeOf(t, { kind: 'kind', to: 'box' })).toBeNull()
  })
})

describe('a whole outline put in one step', () => {
  it('replaces every key and the hidden spans, of any kind; its inverse puts the old one back', () => {
    const t = moving()
    const keys = [{ ...key(0, square(0), 'step'), source: 1 }, { ...key(40, poly([0, 0, 9, 0, 9, 9, 3, 12, 0, 9])), source: 1 }]
    const change = changeOf(t, { kind: 'outline', keys, hidden: [10, 20] })
    const after = edit(t, change)
    expect(plain(after)).toEqual({ keys: keysOf(trackOf(keys)), hidden: [10, 20] })
    expect(trackProblem(after)).toBeNull()
    if (change) expect(stored(applyChange(after, inverseChange(t, change)))).toEqual(stored(t))
  })
})

describe('corners change in every keyframe the shape glides through', () => {
  const pentagon = (dx: number): OutlineShape => poly([dx, 0, dx + 10, 0, dx + 12, 8, dx + 5, 12, dx - 2, 8])
  /** Two runs: squares at 0 and 100 ms (the second holds), then pentagons at 200 and 300 ms. */
  const runs = (): Track => trackOf([key(0, square(0)), key(100000, square(100), 'step'), key(200000, pentagon(0)), key(300000, pentagon(50))])
  const corners = (t: Track, k: number) => {
    const s = keyShape(t, k)
    return s.kind === 'polygon' ? s.points.length / 2 : 0
  }
  const roundTrip = (t: Track, change: ReturnType<typeof changeOf>) => {
    expect(change).not.toBeNull()
    if (!change) return t
    const after = applyChange(t, change)
    expect(trackProblem(after)).toBeNull()
    expect(stored(applyChange(after, inverseChange(t, change)))).toEqual(stored(t))
    return after
  }

  it('adding a corner changes only the run at the time, at the middle of its edge', () => {
    const t = runs()
    const after = roundTrip(t, changeOf(t, { kind: 'add-corner', timeUs: 50000, index: 1, along: 0.5, shape: null }))
    expect([0, 1, 2, 3].map(k => corners(after, k))).toEqual([5, 5, 5, 5])
    expect(keyShape(after, 0)).toEqual(poly([-5, -5, 0, -5, 5, -5, 5, 5, -5, 5]))
    // The other run is stored as it was.
    expect(Array.from(after.geometry.subarray(after.keyOffsets[2]))).toEqual(Array.from(t.geometry.subarray(t.keyOffsets[2])))
  })

  it('a corner added at the end goes on the closing edge', () => {
    const t = stillTrack(square(0))
    const after = roundTrip(t, changeOf(t, { kind: 'add-corner', timeUs: 0, index: 4, along: 0.25, shape: null }))
    expect(keyShape(after, 0)).toEqual(poly([-5, -5, 5, -5, 5, 5, -5, 5, -5, 2.5]))
  })

  it('removing a corner and taking it back restores every key exactly; cornerRunKeys counts the keys it touches', () => {
    const t = runs()
    expect(cornerRunKeys(t, 250000)).toBe(2)
    expect(cornerRunKeys(t, 50000)).toBe(2)
    expect(cornerRunKeys(stillTrack(square(0)), 0)).toBe(1)
    const after = roundTrip(t, changeOf(t, { kind: 'remove-corner', timeUs: 250000, index: 0 }))
    expect([0, 1, 2, 3].map(k => corners(after, k))).toEqual([4, 4, 4, 4])
    expect(Array.from(after.geometry.subarray(0, after.keyOffsets[2]))).toEqual(Array.from(t.geometry.subarray(0, t.keyOffsets[2])))
  })

  it('three corners are the least; a box and an ellipse have none; an index past the corners is refused', () => {
    const triangle = stillTrack(poly([0, 0, 10, 0, 5, 8]))
    expect(changeOf(triangle, { kind: 'remove-corner', timeUs: 0, index: 0 })).toBeNull()
    const oval = stillTrack({ kind: 'ellipse', angle: 0, u0: -2, v0: -1, u1: 2, v1: 1 })
    expect(changeOf(oval, { kind: 'add-corner', timeUs: 0, index: 0, along: 0.5, shape: null })).toBeNull()
    expect(changeOf(stillTrack(box(0)), { kind: 'add-corner', timeUs: 0, index: 0, along: 0.5, shape: null })).toBeNull()
    expect(changeOf(triangle, { kind: 'add-corner', timeUs: 0, index: 4, along: 0.5, shape: null })).toBeNull()
    expect(changeOf(triangle, { kind: 'remove-corner', timeUs: 0, index: 3 })).toBeNull()
  })

  it('a dragged-out corner is added everywhere and placed at the frame: on a key, or as a new key between', () => {
    const t = runs()
    const dragged = poly([-5, -5, 0, -20, 5, -5, 5, 5, -5, 5])
    const atKey = roundTrip(t, changeOf(t, { kind: 'add-corner', timeUs: 0, index: 1, along: 0.5, shape: dragged }))
    expect(keyShape(atKey, 0)).toEqual(dragged)
    expect(keyShape(atKey, 1)).toEqual(poly([95, -5, 100, -5, 105, -5, 105, 5, 95, 5]))
    const between = roundTrip(t, changeOf(t, { kind: 'add-corner', timeUs: 50000, index: 1, along: 0.5, shape: dragged }))
    expect(times(between)).toEqual([0, 50000, 100000, 200000, 300000])
    expect(keyShape(between, 1)).toEqual(dragged)
  })

  it('composeChanges with corner steps between key steps is the same as applying them in order', () => {
    const t = runs()
    const a = setShapeAt(t, 50000, square(40))
    const mid = applyChange(t, a)
    const b = changeOf(mid, { kind: 'add-corner', timeUs: 50000, index: 2, along: 0.5, shape: null })
    expect(b).not.toBeNull()
    if (!b) return
    const mid2 = applyChange(mid, b)
    const c = setShapeAt(mid2, 100000, poly([90, -5, 110, -5, 110, 0, 110, 5, 90, 5]))
    const d = changeOf(applyChange(mid2, c), { kind: 'remove-corner', timeUs: 250000, index: 4 })
    expect(d).not.toBeNull()
    if (!d) return
    const sequential = applyChange(applyChange(mid2, c), d)
    const composed = composeChanges(composeChanges(composeChanges(a, b), c), d)
    expect(stored(applyChange(t, composed))).toEqual(stored(sequential))
    expect(stored(applyChange(sequential, inverseChange(t, composed)))).toEqual(stored(t))
  })
})
