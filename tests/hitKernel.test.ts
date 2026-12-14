import { describe, expect, it } from 'vitest'
import { buildCellBlockInline, UNIT_MISSING, UNIT_ON_MEDIUM, UNIT_OUTSIDE, type CellBlock } from '$lib/data/hits/cellBlock'
import { buildPartGrid } from '$lib/data/hits/grid'
import {
  BRUTE_FORCE_MAX_PARTS,
  computeHits,
  sampleEnds,
} from '$lib/data/hits/kernel'
import { PartEvaluator, trackContainsAt } from '$lib/data/hits/track'
import {
  INTERPOLATION_LINEAR,
  INTERPOLATION_STEP,
  type FixationUnits,
  type MediumExtent,
  type FrameGridHitInput,
  type FrameTable,
  type HitBlock,
  type HitInput,
  type SampleUnits,
  type ShapeKind,
  type Track,
} from '$lib/data/hits/types'

// The AOI hit kernel (1.12.0, workspace v7, slice 6): which outline parts
// each gaze unit hits, as time intervals. Every accepted variant has its own
// test.

const ALWAYS = [-Infinity, Infinity]
const EXTENT = { width: 1000, height: 1000 }

interface Key {
  t: number
  g: number[]
  step?: boolean
}

function track(kind: ShapeKind, keys: Key[], visible = ALWAYS): Track {
  const offsets = [0]
  const geometry: number[] = []
  for (const key of keys) {
    geometry.push(...key.g)
    offsets.push(geometry.length)
  }
  return {
    kind,
    keyTimeUs: Float64Array.from(keys, k => k.t),
    keyOffsets: Uint32Array.from(offsets),
    geometry: Float32Array.from(geometry),
    flags: Uint8Array.from(keys, k =>
      k.step ? INTERPOLATION_STEP : INTERPOLATION_LINEAR
    ),
    source: new Uint8Array(keys.length),
    hidden: hiddenOf(visible),
  }
}

/** The complement of visible [start, end) pairs: the hidden spans the kernel reads. */
function hiddenOf(visible: readonly number[]): Float64Array {
  const out: number[] = []
  let from = -Infinity
  for (let i = 0; i < visible.length; i += 2) {
    if (visible[i] > from) out.push(from, visible[i])
    from = Math.max(from, visible[i + 1])
  }
  if (from < Infinity) out.push(from, Infinity)
  return Float64Array.from(out)
}

/** An upright box key's numbers (angle 0, left, top, right, bottom) from its centre and size. */
const boxKey = (cx: number, cy: number, w: number, h: number) => [0, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
/** A box's four corners, clockwise from top-left: eight numbers. */
const boxCorners = (l: number, t: number, r: number, b: number) => [l, t, r, t, r, b, l, b]
/** An ellipse key of this centre and size turned by `angle`: the angle, then its box along the turned axes. */
function ellipseKey(cx: number, cy: number, w: number, h: number, angle: number): number[] {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const u = cx * c + cy * s
  const v = cy * c - cx * s
  return [angle, u - w / 2, v - h / 2, u + w / 2, v + h / 2]
}
/** A box of this centre and size turned by `angle` (clockwise, y down), as its four corners. */
function turnedCorners(cx: number, cy: number, w: number, h: number, angle: number): number[] {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const out: number[] = []
  for (const [u, v] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) out.push(cx + u * c - v * s, cy + u * s + v * c)
  return out
}
const rect = (cx: number, cy: number, w: number, h: number) => track('box', [{ t: 0, g: boxKey(cx, cy, w, h) }])
const ellipse = (cx: number, cy: number, w: number, h: number, rotation = 0) =>
  track('ellipse', [{ t: 0, g: ellipseKey(cx, cy, w, h, rotation) }])
const polygon = (...xy: number[]) => track('polygon', [{ t: 0, g: [0, ...xy] }])

function fixations(rows: [number, number, number, number][]): FixationUnits {
  return {
    kind: 'fixation',
    t0: Float64Array.from(rows, r => r[0]),
    t1: Float64Array.from(rows, r => r[1]),
    x: Float32Array.from(rows, r => r[2]),
    y: Float32Array.from(rows, r => r[3]),
  }
}

/** One 1 ms fixation per point, in order. */
const atPoints = (points: [number, number][]): FixationUnits =>
  fixations(points.map(([x, y], i) => [i * 1000, i * 1000 + 1000, x, y]))

function samples(
  rows: [number, number, number][],
  maxGapUs = 1e9
): SampleUnits {
  return {
    kind: 'sample',
    timeUs: Float64Array.from(rows, r => r[0]),
    x: Float32Array.from(rows, r => r[1]),
    y: Float32Array.from(rows, r => r[2]),
    maxGapUs,
  }
}

const triplets = (values: Uint32Array): number[][] => {
  const out: number[][] = []
  for (let i = 0; i < values.length; i += 3) {
    out.push([values[i], values[i + 1], values[i + 2]])
  }
  return out
}

const runsOf = (block: HitBlock) => triplets(block.runs)
/** A cell block's row states as (row0, row1, state) runs over every row. */
function statesOf(block: CellBlock, rows: number): number[][] {
  const out: number[][] = []
  for (let r = 0; r < rows; ) {
    const code = block.state ? block.state[r] : UNIT_ON_MEDIUM
    let e = r + 1
    while (e < rows && (block.state ? block.state[e] : UNIT_ON_MEDIUM) === code) e++
    out.push([r, e, code])
    r = e
  }
  return out
}

/** One 1 ms row per point on a picture of `extent`, with `parts` as its outlines; medium pixels are gaze pixels. */
function cellBlockAt(points: [number, number][], extent: MediumExtent, parts: Track[]): CellBlock {
  return buildCellBlockInline({
    startMs: Float64Array.from(points, (_, i) => i),
    endMs: Float64Array.from(points, (_, i) => i + 1),
    x: Float32Array.from(points, p => p[0]),
    y: Float32Array.from(points, p => p[1]),
    given: [],
    outline: parts.length > 0 ? { parts, items: Uint32Array.from(parts, (_, i) => i), extent, frames: null } : null,
    extent,
    shownMs: null,
    toMediumX: x => x,
    toMediumY: y => y,
  })
}
const partialsOf = (block: HitBlock): number[][] =>
  Array.from(block.partialRow, (row, i) => [
    row,
    block.partialItem[i],
    block.partialT0[i],
    block.partialT1[i],
  ])

/** The items each row hits, from the whole-unit runs. */
function hitsPerRow(block: HitBlock, rows: number): number[][] {
  const hits: number[][] = Array.from({ length: rows }, () => [])
  for (const [row0, row1, item] of runsOf(block)) {
    for (let row = row0; row < row1; row++) hits[row].push(item)
  }
  for (const list of hits) list.sort((a, b) => a - b)
  return hits
}

function staticHits(parts: Track[], points: [number, number][]): number[][] {
  const block = computeHits({
    mode: 'static',
    units: atPoints(points),
    parts,
    extent: EXTENT,
  })
  return hitsPerRow(block, points.length)
}

/** Checks one part against points through the kernel and the reference. */
function expectInside(part: Track, cases: [number, number, boolean][]): void {
  const hits = staticHits(
    [part],
    cases.map(([x, y]) => [x, y])
  )
  cases.forEach(([x, y, inside], row) => {
    expect({ x, y, inside: hits[row].length === 1 }).toEqual({ x, y, inside })
    expect({ x, y, inside: trackContainsAt(part, 0, x, y) }).toEqual({
      x,
      y,
      inside,
    })
  })
}

/** A seeded generator (mulberry32), for reproducible random cases. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A float32 angle within 1e-8 of pi/2 (mod 2 pi): its sine is exactly 1 in
// float64, so points on the local edges stay exactly on them.
const QUARTER_TURN = Math.fround(Math.PI / 2 + 80 * Math.PI)

describe('half-open edges', () => {
  it('box key: left and top edges inside, right and bottom outside', () => {
    // x in [10, 20), y in [20, 30)
    expectInside(rect(15, 25, 10, 10), [
      [10, 25, true],
      [20, 25, false],
      [15, 20, true],
      [15, 30, false],
      [10, 20, true],
      [20, 30, false],
      [20, 20, false],
      [10, 30, false],
      [19.5, 29.5, true],
      [9.5, 25, false],
    ])
  })

  it('turned box as four corners: inside and outside by local offsets', () => {
    const angle = Math.fround(Math.PI / 6)
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const world = (lx: number, ly: number): [number, number] => [
      300 + lx * cos - ly * sin,
      200 + lx * sin + ly * cos,
    ]
    const cases: [number, number, boolean][] = []
    for (const [lx, ly, inside] of [
      [49.9, 0, true],
      [-49.9, 0, true],
      [50.1, 0, false],
      [-50.1, 0, false],
      [0, 9.9, true],
      [0, -9.9, true],
      [0, 10.1, false],
      [0, -10.1, false],
      [49, 9, true],
      [51, 11, false],
    ] as const) {
      cases.push([...world(lx, ly), inside])
    }
    expectInside(polygon(...turnedCorners(300, 200, 100, 20, angle)), cases)
  })

  it('ellipse: strictly inside, the boundary is outside', () => {
    // Semi-axes 10 and 5 about (50, 50).
    expectInside(ellipse(50, 50, 20, 10), [
      [60, 50, false],
      [40, 50, false],
      [50, 55, false],
      [50, 45, false],
      [59.9, 50, true],
      [50, 54.9, true],
      [50, 50, true],
      [57, 54, false],
    ])
  })

  it('rotated ellipse: strictly inside in its local frame', () => {
    expect(Math.sin(QUARTER_TURN)).toBe(1)
    // Turned by pi/2: the long axis runs down the screen.
    expectInside(ellipse(50, 50, 20, 10, QUARTER_TURN), [
      [50, 60, false],
      [50, 40, false],
      [50, 59, true],
      [55, 50, false],
      [54.9, 50, true],
      [59, 50, false],
    ])
  })

  it('polygon: lower and left edges inside, upper and right edges outside', () => {
    expectInside(polygon(0, 0, 10, 0, 10, 10, 0, 10), [
      [0, 5, true],
      [10, 5, false],
      [5, 0, true],
      [5, 10, false],
      [0, 0, true],
      [10, 0, false],
      [0, 10, false],
      [10, 10, false],
      [5, 5, true],
    ])
  })

  it('polygon: a concave outline by the crossing number', () => {
    // An "L": the notch at the top right is outside.
    expectInside(polygon(0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10), [
      [2, 8, true],
      [8, 8, false],
      [8, 2, true],
      [3.5, 6, true],
      [4, 6, false],
      [10, 2, false],
    ])
  })

  it('polygon: two triangles sharing a slanted edge never both claim a point', () => {
    const lower = polygon(0, 0, 10, 0, 0, 10)
    const upper = polygon(10, 0, 10, 10, 0, 10)
    const points: [number, number][] = []
    for (const t of [0.5, 1, 2.5, 3, 5, 7.25, 9.5]) points.push([10 - t, t])
    const random = seeded(7)
    for (let i = 0; i < 200; i++) {
      const t = 0.01 + random() * 9.98
      points.push([Math.fround(10 - t), Math.fround(t)])
    }
    const hits = staticHits([lower, upper], points)
    for (const list of hits) expect(list.length).toBe(1)
    // On the edge itself the triangle to the right of it counts.
    expect(hits.slice(0, 7).every(list => list[0] === 1)).toBe(true)
  })

  it('polygon tiling: a 2x2 grid covers every point once, shared edges and corner included', () => {
    const tiles = [
      polygon(0, 0, 10, 0, 10, 10, 0, 10),
      polygon(10, 0, 20, 0, 20, 10, 10, 10),
      polygon(0, 10, 10, 10, 10, 20, 0, 20),
      polygon(10, 10, 20, 10, 20, 20, 10, 20),
    ]
    const named: [number, number][] = [
      [10, 5],
      [5, 10],
      [10, 10],
      [10, 15],
      [15, 10],
      [10, 0],
      [0, 10],
    ]
    expect(staticHits(tiles, named)).toEqual([
      [1],
      [2],
      [3],
      [3],
      [3],
      [1],
      [2],
    ])

    const inside: [number, number][] = []
    const border: [number, number][] = []
    for (let x = 0; x <= 20; x += 2.5) {
      for (let y = 0; y <= 20; y += 2.5) {
        ;(x < 20 && y < 20 ? inside : border).push([x, y])
      }
    }
    for (const list of staticHits(tiles, inside)) expect(list.length).toBe(1)
    for (const list of staticHits(tiles, border)) expect(list).toEqual([])
  })

  it('box tiling: a 2x2 grid covers every point once, shared edges and corner included', () => {
    const tiles = [
      rect(5, 5, 10, 10),
      rect(15, 5, 10, 10),
      rect(5, 15, 10, 10),
      rect(15, 15, 10, 10),
    ]
    expect(
      staticHits(tiles, [
        [10, 5],
        [5, 10],
        [10, 10],
      ])
    ).toEqual([[1], [2], [3]])
    const points: [number, number][] = []
    for (let x = 0; x < 20; x += 2.5) {
      for (let y = 0; y < 20; y += 2.5) points.push([x, y])
    }
    for (const list of staticHits(tiles, points)) expect(list.length).toBe(1)
  })
})

describe('static mode', () => {
  it('lists every part a unit hits and coalesces consecutive rows', () => {
    const parts = [
      rect(50, 50, 100, 100),
      rect(100, 100, 100, 100),
      ellipse(500, 500, 100, 50),
    ]
    const block = computeHits({
      mode: 'static',
      units: atPoints([
        [10, 10],
        [20, 20],
        [60, 60],
        [300, 300],
        [NaN, 10],
        [500, 500],
      ]),
      parts,
      extent: EXTENT,
    })
    expect(runsOf(block)).toEqual([
      [0, 3, 0],
      [2, 3, 1],
      [5, 6, 2],
    ])
    expect(partialsOf(block)).toEqual([])
  })

  it('refuses a hidden part: a picture shows every outline', () => {
    const hidden = track('box', [{ t: 0, g: boxKey(50, 50, 100, 100) }], [])
    expect(() => staticHits([hidden, rect(50, 50, 100, 100)], [[10, 10]])).toThrow()
  })

  it('the CSR grid (more than 64 parts) gives the brute-force result on random points', () => {
    const random = seeded(2026)
    const parts: Track[] = []
    const kinds = ['box', 'turned', 'ellipse', 'polygon'] as const
    for (let i = 0; i < 100; i++) {
      const cx = random() * 1000
      const cy = random() * 800
      const w = 10 + random() * 140
      const h = 10 + random() * 140
      const kind = kinds[i % 4]
      if (kind === 'box') parts.push(rect(cx, cy, w, h))
      else if (kind === 'turned') {
        parts.push(polygon(...turnedCorners(cx, cy, w, h, random() * Math.PI * 2)))
      } else if (kind === 'ellipse') {
        parts.push(ellipse(cx, cy, w, h, random() * Math.PI))
      } else {
        const xy: number[] = []
        const corners = 3 + Math.floor(random() * 5)
        for (let k = 0; k < corners; k++) {
          const a = (k / corners) * Math.PI * 2
          const r = 0.3 + random() * 0.7
          xy.push(cx + Math.cos(a) * r * w, cy + Math.sin(a) * r * h)
        }
        parts.push(polygon(...xy))
      }
    }
    // Two parts large enough for the always-test list.
    parts.push(rect(500, 400, 900, 700))
    parts.push(ellipse(450, 350, 800, 600, 0.3))
    expect(parts.length).toBeGreaterThan(BRUTE_FORCE_MAX_PARTS)

    const points: [number, number][] = []
    for (let i = 0; i < 5000; i++) {
      points.push([
        Math.fround(-50 + random() * 1100),
        Math.fround(-50 + random() * 900),
      ])
    }
    points.push([NaN, 10], [10, NaN])

    const reference = new PartEvaluator(parts)
    const expected = points.map(([x, y]) => {
      const list: number[] = []
      // Only points on the medium are tested (NaN fails these too).
      if (!(x >= 0 && x < EXTENT.width && y >= 0 && y < EXTENT.height)) {
        return list
      }
      for (let p = 0; p < parts.length; p++) {
        if (reference.locateStill(p) && reference.contains(p, x, y)) {
          list.push(p)
        }
      }
      return list
    })
    const viaGrid = staticHits(parts, points)
    expect(viaGrid).toEqual(expected)
    expect(expected.some(list => list.length > 2)).toBe(true)

    // The same parts in two lists of at most 64 take the box-reject path.
    const head = staticHits(parts.slice(0, 64), points)
    const tail = staticHits(parts.slice(64), points)
    const split = head.map((list, row) => [
      ...list,
      ...tail[row].map(item => item + 64),
    ])
    expect(viaGrid).toEqual(split)
  })

  it('the grid lists a part covering more than a quarter of the cells as always tested', () => {
    const boxes = new Float64Array([
      0, 0, 10, 10, 990, 990, 1000, 1000, 0, 0, 1000, 1000, 400, 400, 410, 410,
    ])
    const grid = buildPartGrid(Uint32Array.from([0, 1, 2, 3]), boxes)
    expect(Array.from(grid.always)).toEqual([2])
    expect(Array.from(grid.cellItems).sort((a, b) => a - b)).toEqual([0, 1, 3])
    expect(grid.cellStart[grid.nx * grid.ny]).toBe(grid.cellItems.length)
  })
})

// Frames every 10 ms; a 100 px square whose centre moves right by 1 px per
// ms from x = 50. The point (155, 50) is inside while the centre is in
// (105, 205], that is from t = 55 ms through 155 ms: frames 6 to 15 show it
// there.
const FRAMES: FrameTable = {
  startUs: Float64Array.from({ length: 100 }, (_, i) => i * 10000),
  mediaEndUs: 1e6,
}
const movingSquare = (visible = ALWAYS) =>
  track(
    'box',
    [
      { t: 0, g: boxKey(50, 50, 100, 100) },
      { t: 1e6, g: boxKey(1050, 50, 100, 100) },
    ],
    visible
  )

function frameGrid(
  parts: Track[],
  rows: [number, number, number, number][]
): HitBlock {
  return computeHits({
    mode: 'frameGrid',
    units: fixations(rows),
    parts,
    extent: EXTENT,
    frames: FRAMES,
  })
}

describe('frame grid', () => {
  it('a fixation that starts inside and leaves mid-fixation gets the partial interval at frame resolution', () => {
    const block = frameGrid([movingSquare()], [[95000, 205000, 155, 50]])
    expect(runsOf(block)).toEqual([])
    expect(partialsOf(block)).toEqual([[0, 0, 95000, 160000]])
  })

  it('a fixation that starts outside and enters mid-fixation gets the partial interval from the first frame inside', () => {
    const block = frameGrid([movingSquare()], [[25000, 85000, 155, 50]])
    expect(runsOf(block)).toEqual([])
    expect(partialsOf(block)).toEqual([[0, 0, 60000, 85000]])
  })

  it("the shape is taken at the frame's start, not at the fixation's start", () => {
    // At 59 ms the square would hold the point, but frame 5 (50 ms) is
    // shown and does not.
    const block = frameGrid([movingSquare()], [[59000, 75000, 155, 50]])
    expect(runsOf(block)).toEqual([])
    expect(partialsOf(block)).toEqual([[0, 0, 60000, 75000]])
  })

  it('a fixation fully inside counts whole', () => {
    const block = frameGrid([movingSquare()], [[62000, 148000, 155, 50]])
    expect(runsOf(block)).toEqual([[0, 1, 0]])
    expect(partialsOf(block)).toEqual([])
  })

  it('visibility gaps cut the overlap', () => {
    const square = movingSquare([-Infinity, 100000, 120000, Infinity])
    const block = frameGrid([square], [[62000, 148000, 155, 50]])
    expect(runsOf(block)).toEqual([])
    expect(partialsOf(block)).toEqual([
      [0, 0, 62000, 100000],
      [0, 0, 120000, 148000],
    ])
  })

  it('visibility is taken at the start of each frame', () => {
    // Hidden from 105 ms to 115 ms: only frame 11 (110 ms) starts hidden.
    const square = movingSquare([-Infinity, 105000, 115000, Infinity])
    const block = frameGrid([square], [[62000, 148000, 155, 50]])
    expect(partialsOf(block)).toEqual([
      [0, 0, 62000, 110000],
      [0, 0, 120000, 148000],
    ])
  })

  it('time outside the frame table is never hit', () => {
    const block = computeHits({
      mode: 'frameGrid',
      units: fixations([[62000, 148000, 155, 50]]),
      parts: [movingSquare()],
      extent: EXTENT,
      frames: {
        startUs: Float64Array.from([70000, 80000, 90000]),
        mediaEndUs: 100000,
      },
    })
    expect(partialsOf(block)).toEqual([[0, 0, 70000, 100000]])
  })

  it('a zero-length fixation counts whole on the frame shown at its time', () => {
    const block = frameGrid(
      [movingSquare()],
      [
        [65000, 65000, 155, 50],
        [165000, 165000, 155, 50],
      ]
    )
    expect(runsOf(block)).toEqual([[0, 1, 0]])
    expect(partialsOf(block)).toEqual([])
  })

  it('consecutive whole fixations on one part coalesce into one run', () => {
    const block = frameGrid(
      [movingSquare()],
      [
        [62000, 80000, 155, 50],
        [80000, 100000, 155, 50],
        [100000, 148000, 155, 50],
      ]
    )
    expect(runsOf(block)).toEqual([[0, 3, 0]])
  })
})

// Keys at 0 and 100 ms: x in [0, 100) then x in [200, 300). Fixations
// inside frame 5 (50 ms) see the part as it is at 50 ms.
const twoKeys = (step: boolean, firstKeyUs = 0) =>
  track('box', [
    { t: firstKeyUs, g: boxKey(50, 50, 100, 100), step },
    { t: 100000, g: boxKey(250, 50, 100, 100) },
  ])

describe('interpolation', () => {
  it('linear: every number lerps to the next key', () => {
    const block = frameGrid(
      [twoKeys(false)],
      [
        [52000, 58000, 150, 50],
        [52000, 58000, 50, 50],
      ]
    )
    expect(runsOf(block)).toEqual([[0, 1, 0]])
  })

  it('step: the key holds until the next key', () => {
    const block = frameGrid(
      [twoKeys(true)],
      [
        [52000, 58000, 150, 50],
        [52000, 58000, 50, 50],
      ]
    )
    expect(runsOf(block)).toEqual([[1, 2, 0]])
  })

  it('before the first key its geometry holds; visibility alone says when', () => {
    const block = frameGrid(
      [twoKeys(true, 50000)],
      [
        [20000, 30000, 50, 50],
        [20000, 30000, 150, 50],
        [45000, 55000, 50, 50],
      ]
    )
    expect(runsOf(block)).toEqual([
      [0, 1, 0],
      [2, 3, 0],
    ])
    expect(partialsOf(block)).toEqual([])
  })

  it('after the last key its geometry holds', () => {
    const block = frameGrid([twoKeys(false)], [[500000, 510000, 250, 50]])
    expect(runsOf(block)).toEqual([[0, 1, 0]])
  })

  it('the stored angle difference is the turn: unwrapped, never the shorter way', () => {
    // A bar from 0 to -0.4: on frame 2 (20 ms, a fifth of the way) it is at
    // -0.08 rad, nearly level. From 0 to 2 pi - 0.4 it turns the long way
    // round and is at 1.18 rad, nearly upright.
    const bar = (to: number) =>
      track('ellipse', [
        { t: 0, g: ellipseKey(500, 500, 200, 10, 0) },
        { t: 100000, g: ellipseKey(500, 500, 200, 10, to) },
      ])
    const points: [number, number, number, number][] = [
      [25000, 26000, 590, 491],
      [25000, 26000, 531, 574],
    ]
    expect(runsOf(frameGrid([bar(-0.4)], points))).toEqual([[0, 1, 0]])
    expect(runsOf(frameGrid([bar(Math.PI * 2 - 0.4)], points))).toEqual([[1, 2, 0]])
  })

  it('polygon: vertices lerp when the counts match', () => {
    const moving = track('polygon', [
      { t: 0, g: [0, 0, 0, 100, 0, 100, 100, 0, 100] },
      { t: 100000, g: [0, 200, 0, 300, 0, 300, 100, 200, 100] },
    ])
    const block = frameGrid(
      [moving],
      [
        [52000, 58000, 150, 50],
        [52000, 58000, 50, 50],
      ]
    )
    expect(runsOf(block)).toEqual([[0, 1, 0]])
  })

  it('polygon: the corner count changes after a step key, which holds', () => {
    const changing = track('polygon', [
      { t: 0, g: [0, 0, 0, 100, 0, 100, 100, 0, 100], step: true },
      { t: 100000, g: [0, 200, 0, 300, 0, 250, 100] },
    ])
    const block = frameGrid(
      [changing],
      [
        [52000, 58000, 150, 50],
        [52000, 58000, 50, 50],
        [152000, 158000, 250, 50],
      ]
    )
    // Row 1 is in the square held at 50 ms, row 2 in the triangle.
    expect(runsOf(block)).toEqual([[1, 3, 0]])
  })
})

function sampleBlock(parts: Track[], units: SampleUnits): HitBlock {
  return computeHits({
    mode: 'samples',
    units,
    parts,
    extent: EXTENT,
    frames: FRAMES,
  })
}

describe('samples', () => {
  it('consecutive hit samples on one part coalesce into one run', () => {
    const block = sampleBlock(
      [rect(50, 50, 100, 100)],
      samples([
        [0, 50, 50],
        [4000, 50, 50],
        [8000, 50, 50],
        [12000, 50, 50],
        [16000, 50, 50],
        [20000, 150, 50],
        [24000, 50, 50],
        [28000, 50, 50],
      ])
    )
    expect(runsOf(block)).toEqual([
      [0, 5, 0],
      [6, 8, 0],
    ])
    expect(partialsOf(block)).toEqual([])
  })

  it('each sample is tested against the frame shown at its time', () => {
    // At 59 ms the square would hold the point, but frame 5 (50 ms) is
    // shown and does not; at 61 ms frame 6 is shown and does.
    const block = sampleBlock(
      [movingSquare()],
      samples([
        [59000, 155, 50],
        [61000, 155, 50],
      ])
    )
    expect(runsOf(block)).toEqual([[1, 2, 0]])
  })

  it('a sample interval runs to the next sample, capped by the maximum gap', () => {
    const block = sampleBlock(
      [rect(50, 50, 100, 100)],
      samples(
        [
          [0, 50, 50],
          [4000, 50, 50],
          [8000, 50, 50],
          [100000, 50, 50],
          [104000, 50, 50],
        ],
        10000
      )
    )
    expect(Array.from(sampleEnds(Float64Array.from([0, 4000, 8000, 100000, 104000]), 10000))).toEqual([
      4000, 8000, 18000, 104000, 108000,
    ])
    // Rows stay one run; the gap is left out by each row's own interval.
    expect(runsOf(block)).toEqual([[0, 5, 0]])
  })

  it('the last sample gets the median sample interval', () => {
    // Steps 1, 2, 4 and 8 ms: the median is 3 ms.
    const ends = sampleEnds(
      Float64Array.from([0, 1000, 3000, 7000, 15000]),
      1e9
    )
    expect(Array.from(ends)).toEqual([1000, 3000, 7000, 15000, 18000])
  })

  it("the last sample's median interval is capped by the maximum gap", () => {
    const ends = sampleEnds(Float64Array.from([0, 50000, 100000]), 10000)
    expect(Array.from(ends)).toEqual([10000, 60000, 110000])
  })

  it('a lone sample gets a zero-length interval', () => {
    expect(Array.from(sampleEnds(Float64Array.from([5000]), 10000))).toEqual([
      5000,
    ])
  })

  it('NaN samples are missing: no hit, and they break the run', () => {
    const block = sampleBlock(
      [rect(50, 50, 100, 100)],
      samples([
        [0, 50, 50],
        [4000, 50, 50],
        [8000, NaN, 50],
        [12000, 50, NaN],
        [16000, 50, 50],
      ])
    )
    expect(runsOf(block)).toEqual([
      [0, 2, 0],
      [4, 5, 0],
    ])
  })

  it('samples outside the frame table are never hit', () => {
    const block = computeHits({
      mode: 'samples',
      units: samples([
        [0, 50, 50],
        [15000, 50, 50],
        [30000, 50, 50],
      ]),
      parts: [rect(50, 50, 100, 100)],
      extent: EXTENT,
      frames: { startUs: Float64Array.from([10000, 20000]), mediaEndUs: 30000 },
    })
    expect(runsOf(block)).toEqual([[1, 2, 0]])
  })
})

describe('Outside wins over an outline past the edge', () => {
  // A 100 x 80 medium; the outline covers [-50, 150) x [-60, 140), past
  // every edge. Rows 0 to 3 are just inside each edge, rows 4 to 7 just
  // outside it.
  const extent = { width: 100, height: 80 }
  const overhanging = rect(50, 40, 200, 200)
  const points: [number, number][] = [
    [0, 40],
    [99.5, 40],
    [50, 0],
    [50, 79.5],
    [-0.5, 40],
    [100, 40],
    [50, -0.5],
    [50, 80],
  ]
  const still: FrameTable = { startUs: Float64Array.from([0]), mediaEndUs: 1e6 }

  it.each<[string, () => HitInput]>([
    [
      'static',
      () => ({
        mode: 'static',
        units: atPoints(points),
        parts: [overhanging],
        extent,
      }),
    ],
    [
      'frameGrid',
      () => ({
        mode: 'frameGrid',
        units: atPoints(points),
        parts: [overhanging],
        extent,
        frames: still,
      }),
    ],
    [
      'samples',
      () => ({
        mode: 'samples',
        units: samples(points.map(([x, y], i) => [i * 1000, x, y])),
        parts: [overhanging],
        extent,
        frames: still,
      }),
    ],
  ])(
    '%s: a point just inside the extent hits, one just outside is Outside and hits nothing',
    (_, input) => {
      const block = computeHits(input())
      expect(runsOf(block)).toEqual([[0, 4, 0]])
      expect(partialsOf(block)).toEqual([])
      // The outline itself does contain the outside points.
      for (const [x, y] of points) {
        expect(trackContainsAt(overhanging, 0, x, y)).toBe(true)
      }
    }
  )

  it('the cell block marks the points just outside as Outside', () => {
    const block = cellBlockAt(points, extent, [overhanging])
    expect(statesOf(block, points.length)).toEqual([
      [0, 4, UNIT_ON_MEDIUM],
      [4, 8, UNIT_OUTSIDE],
    ])
  })
})

describe('unit states', () => {
  const points: [number, number][] = [
    [0, 0],
    [99.5, 79.5],
    [100, 10],
    [10, 80],
    [-0.5, 10],
    [NaN, 10],
    [10, NaN],
    [50, 50],
  ]
  const extent = { width: 100, height: 80 }

  it('on the medium, Outside and missing, over every row', () => {
    const block = cellBlockAt(points, extent, [rect(50, 40, 10, 10)])
    expect(statesOf(block, points.length)).toEqual([
      [0, 2, UNIT_ON_MEDIUM],
      [2, 5, UNIT_OUTSIDE],
      [5, 7, UNIT_MISSING],
      [7, 8, UNIT_ON_MEDIUM],
    ])
  })

  it('a missing point counts as on the medium where the stimulus has no outlines', () => {
    const block = cellBlockAt(points, extent, [])
    expect(statesOf(block, points.length)).toEqual([
      [0, 2, UNIT_ON_MEDIUM],
      [2, 5, UNIT_OUTSIDE],
      [5, 8, UNIT_ON_MEDIUM],
    ])
  })

  it('no units give empty arrays', () => {
    const block = computeHits({
      mode: 'static',
      units: atPoints([]),
      parts: [rect(50, 50, 100, 100)],
      extent: EXTENT,
    })
    expect(block.runs.length).toBe(0)
    expect(block.partialRow.length).toBe(0)
    expect(cellBlockAt([], EXTENT, [rect(50, 50, 100, 100)]).state).toBeNull()
  })
})

describe('input contract', () => {
  const good = (): FrameGridHitInput => ({
    mode: 'frameGrid',
    units: fixations([[0, 1000, 10, 10]]),
    parts: [movingSquare()],
    extent: EXTENT,
    frames: FRAMES,
  })

  it('accepts a well-formed input', () => {
    expect(() => computeHits(good())).not.toThrow()
  })

  it('accepts a corner count change after a step key', () => {
    const changing = track('polygon', [
      { t: 0, g: [0, ...boxCorners(0, 0, 10, 10)], step: true },
      { t: 100000, g: [0, 0, 0, 10, 0, 5, 8] },
      { t: 200000, g: [0, 0, 0, 12, 0, 5, 9], step: true },
      { t: 300000, g: [0.5, ...boxCorners(0, 0, 10, 10)] },
      { t: 400000, g: [0.5, 0, 0, 10, 0, 10, 10, 0, 12] },
    ])
    expect(() => computeHits({ ...good(), parts: [changing] })).not.toThrow()
  })

  it.each<[string, (input: FrameGridHitInput) => HitInput]>([
    ['static mode with a moving part', input => ({ ...input, mode: 'static' })],
    [
      'static mode with a hidden span',
      input => ({
        ...input,
        mode: 'static',
        parts: [track('box', [{ t: 0, g: boxKey(5, 5, 10, 10) }], [0, 10])],
      }),
    ],
    [
      'fixations out of order',
      input => ({
        ...input,
        units: fixations([
          [5000, 6000, 1, 1],
          [0, 1000, 1, 1],
        ]),
      }),
    ],
    [
      'a fixation ending before it starts',
      input => ({ ...input, units: fixations([[5000, 4000, 1, 1]]) }),
    ],
    [
      'key times not ascending',
      input => ({
        ...input,
        parts: [
          track('box', [
            { t: 10, g: boxKey(5, 5, 10, 10) },
            { t: 10, g: boxKey(5, 5, 10, 10) },
          ]),
        ],
      }),
    ],
    [
      'a polygon key with an odd count',
      input => ({ ...input, parts: [polygon(0, 0, 10, 0, 10)] }),
    ],
    [
      'an ellipse key with four numbers',
      input => ({
        ...input,
        parts: [track('ellipse', [{ t: 0, g: [5, 5, 10, 10] }])],
      }),
    ],
    [
      'a box key without width',
      input => ({ ...input, parts: [track('box', [{ t: 0, g: [0, 5, 5, 5, 10] }])] }),
    ],
    [
      'a box key without height',
      input => ({ ...input, parts: [track('box', [{ t: 0, g: [0, 5, 10, 8, 10] }])] }),
    ],
    [
      'a polygon key of two corners as six numbers',
      input => ({ ...input, parts: [polygon(0, 0, 10, 0)] }),
    ],
    [
      'a corner count change across a linear key',
      input => ({
        ...input,
        parts: [
          track('polygon', [
            { t: 0, g: [0, ...boxCorners(0, 0, 10, 10)] },
            { t: 100000, g: [0, 0, 0, 10, 0, 5, 8] },
          ]),
        ],
      }),
    ],
    [
      'overlapping hidden spans',
      input => ({ ...input, parts: [{ ...movingSquare(), hidden: Float64Array.of(0, 10, 5, 20) }] }),
    ],
    [
      'frames not ascending',
      input => ({
        ...input,
        mode: 'frameGrid',
        units: fixations([[0, 1000, 10, 10]]),
        frames: { startUs: Float64Array.from([0, 0]), mediaEndUs: 10 },
      }),
    ],
    [
      'a media end before the last frame',
      input => ({
        ...input,
        mode: 'frameGrid',
        units: fixations([[0, 1000, 10, 10]]),
        frames: { startUs: Float64Array.from([0, 100]), mediaEndUs: 50 },
      }),
    ],
  ])('rejects %s', (_, change) => {
    expect(() => computeHits(change(good()))).toThrow()
  })

  it('rejects samples with no positive maximum gap', () => {
    expect(() =>
      computeHits({
        mode: 'samples',
        units: samples([[0, 1, 1]], 0),
        parts: [],
        extent: EXTENT,
        frames: FRAMES,
      })
    ).toThrow()
  })
})

describe('a box counts like the polygon of its corners at its angle', () => {
  // Every point of a 2.5 px grid over [0, 100], so each upright box edge and corner below lies on it.
  const grid: [number, number][] = []
  for (let x = 0; x <= 100; x += 2.5) for (let y = 0; y <= 100; y += 2.5) grid.push([x, y])
  const times = [0, 12500, 25000, 50000, 75000, 100000, 150000]

  /** Whether two parts contain exactly the same grid points at each time. */
  function expectSame(asBox: Track, asCorners: Track) {
    for (const t of times) {
      for (const [x, y] of grid) {
        expect({ t, x, y, inside: trackContainsAt(asBox, t, x, y) }).toEqual({ t, x, y, inside: trackContainsAt(asCorners, t, x, y) })
      }
    }
  }
  const corners = (g: number[]) => [g[0], ...boxCorners(g[1], g[2], g[3], g[4])]

  it.each<[string, Key[]]>([
    ['a held box', [{ t: 0, g: [0, 10, 20, 30, 40] }]],
    ['a box gliding to a box', [{ t: 0, g: [0, 10, 20, 30, 40] }, { t: 100000, g: [0, 50, 20, 90, 60] }]],
    ['a box held by a step key', [{ t: 0, g: [0, 10, 20, 30, 40], step: true }, { t: 100000, g: [0, 50, 20, 90, 60] }]],
    ['a turned box gliding at its angle', [{ t: 0, g: [0.3, 10, 20, 30, 40] }, { t: 100000, g: [0.3, 50, 20, 90, 60] }]],
    ['a box turning', [{ t: 0, g: [0, 10, 20, 30, 40] }, { t: 100000, g: [1.2, 50, 20, 90, 60] }]],
  ])('%s', (_, box) => {
    expectSame(track('box', box), track('polygon', box.map(k => ({ ...k, g: corners(k.g) }))))
  })

  it('the kernel counts an upright box and its corners alike, edges and corners included', () => {
    const points = grid.filter(([x, y]) => x >= 5 && x <= 35 && y >= 15 && y <= 45)
    const asBox = staticHits([track('box', [{ t: 0, g: [0, 10, 20, 30, 40] }])], points)
    expect(asBox).toEqual(staticHits([polygon(...boxCorners(10, 20, 30, 40))], points))
    expect(asBox.filter(list => list.length > 0).length).toBe(8 * 8)
  })
})
