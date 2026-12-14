// Scenes from the builder, painted by the software painter (the reference): pooled grids, bands,
// image adjustments, value spans, soft clips on four edges, playback time and growing discs.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createSceneBuilder } from '$lib/render/build/builder'
import { levelOffset, levelSize } from '$lib/render/build/pyramid'
import { SOFT_CLIP } from '$lib/render/coverage'
import { packValueSpans } from '$lib/render/kit/spans'
import { paint } from '$lib/render/paint/painter'
import { createPlacement, overlayPlacement, PARKED, type PlotPlacement } from '$lib/render/placement'
import type { Raster } from '$lib/render/render'
import { GRID_POOL, RAMP_CLAMP, ROLE, type SceneBuilder, type Scene } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)

function build(emit: (b: SceneBuilder) => void): Scene {
  const b = createSceneBuilder(text)
  b.box(0, ROLE.PLOT)
  emit(b)
  return b.finish()
}

function placed(scene: Scene, width: number, height: number, edit?: (p: PlotPlacement) => void): PlotPlacement {
  const p = createPlacement(scene)
  p.width = width
  p.height = height
  p.boxes.set([0, 0, width, height], 0)
  edit?.(p)
  return p
}

function painted(scene: Scene, placement: PlotPlacement): Raster {
  const r = { width: placement.width, height: placement.height, data: new Float32Array(placement.width * placement.height * 4) }
  paint(scene, placement, font, r)
  return r
}

const at = (r: Raster, x: number, y: number): number[] => Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4))

function close(got: number[], want: number[], tolerance = 1e-6): void {
  got.forEach((v, k) => expect(Math.abs(v - want[k]), `${got.join(', ')} against ${want.join(', ')}`).toBeLessThan(tolerance))
}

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

describe('pooled grid (GRID_POOL)', () => {
  // 2000 by 2000 cells in 200 by 200 px: ten cells per pixel on each axis. 2000 isolated cells are
  // marked, 1 or 2; the rest are missing. A hard grid weighs one cell at 1 percent of a pixel.
  const N = 2000
  const values = new Float32Array(N * N).fill(Number.NaN)
  const random = seeded(17)
  const marked: [number, number, number][] = []
  for (let k = 0; k < 2000; k++) {
    const c = Math.floor(random() * N), r = Math.floor(random() * N)
    const v = random() < 0.2 ? 2 : 1
    if (values[r * N + c] === values[r * N + c]) continue
    values[r * N + c] = v
    marked.push([c, r, v])
  }
  const RED = [1, 0, 0, 1], BLUE = [0, 0, 1, 1]
  const scene = build((b) => {
    const first = b.colors(Float32Array.of(...RED, ...BLUE))
    const ramp = b.ramp(first, 2, 1, 2, RAMP_CLAMP, RAMP_CLAMP, RAMP_CLAMP, true)
    const field = b.grid(values, N, N, ramp, GRID_POOL)
    b.gridMark(0, 0, 0, 1, 1, 0, 0, 0, 0, field)
  })
  const r = painted(scene, placed(scene, 200, 200))

  it('leaves every marked cell its colour, at full strength', () => {
    for (const [c, row, v] of marked) {
      const px = at(r, Math.floor(c / 10), Math.floor(row / 10))
      expect(px[3]).toBe(1)
      if (v === 2) close(px, BLUE)
    }
  })

  it('inks exactly the pixels whose level-2 footprint holds a marked cell, with the larger value', () => {
    // Ten cells per pixel: poolLevel(10) is 2, cells of 4 by 4. A pixel reads the level-2 cells i
    // with 4i < 10 (x + 1) and 4 (i + 1) > 10 x.
    const best = new Float64Array(200 * 200).fill(Number.NaN)
    for (const [c, row, v] of marked) {
      const i = Math.floor(c / 4), j = Math.floor(row / 4)
      for (let y = Math.floor((4 * j) / 10); y < 200 && 10 * y < 4 * (j + 1); y++) {
        if (!(4 * j < 10 * (y + 1))) continue
        for (let x = Math.floor((4 * i) / 10); x < 200 && 10 * x < 4 * (i + 1); x++) {
          if (!(4 * i < 10 * (x + 1))) continue
          const o = y * 200 + x
          if (!(best[o] >= v)) best[o] = v
        }
      }
    }
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 200; x++) {
        const v = best[y * 200 + x]
        const want = v === 2 ? BLUE : v === 1 ? RED : [0, 0, 0, 0]
        close(at(r, x, y), want)
      }
    }
  })

  it('stores the pyramid as the NaN-aware maximum of 2 by 2 children', () => {
    const pyramid = scene.blocks[scene.fields[6]]
    expect(pyramid).toBeInstanceOf(Float32Array)
    const c1 = levelSize(N, 1)
    const o1 = levelOffset(N, N, 1)
    for (const [c, row, v] of marked.slice(0, 50)) {
      expect(pyramid[o1 + Math.floor(row / 2) * c1 + Math.floor(c / 2)]).toBeGreaterThanOrEqual(v)
    }
  })
})

describe('bands', () => {
  const POINTS = 40
  const xs = Float32Array.from({ length: POINTS }, (_, i) => i / (POINTS - 1))
  const random = seeded(4)
  // Line 0 at 0.1, line 1 wandering between, line 2 at 0.9; two layers.
  const ys = new Float32Array(3 * POINTS)
  for (let i = 0; i < POINTS; i++) {
    ys[i] = 0.1
    ys[POINTS + i] = 0.15 + 0.7 * random()
    ys[2 * POINTS + i] = 0.9
  }
  const rect = [3.3, 2.7, 63.6, 42.2]
  const scene = build((b) => {
    const base = b.colors(Float32Array.of(1, 0, 0, 1, 0, 0, 1, 1))
    const field = b.bands(xs, ys, 3, base)
    b.bandMark(0, 0, 0, 0, 0, rect[0], rect[1], rect[2], rect[3], field, 0, 2)
  })
  const r = painted(scene, placed(scene, 70, 48))

  it('fills between the outer lines without a seam where the layers meet', () => {
    const y0 = rect[1] + 0.1 * (rect[3] - rect[1]), y1 = rect[1] + 0.9 * (rect[3] - rect[1])
    let checked = 0
    for (let y = Math.ceil(y0); y + 1 <= y1; y++) {
      for (let x = Math.ceil(rect[0]); x + 1 <= rect[2]; x++) {
        expect(at(r, x, y)[3]).toBeCloseTo(1, 9)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(1000)
  })

  it('gives each layer its exact area', () => {
    const w = rect[2] - rect[0], h = rect[3] - rect[1]
    let red = 0, blue = 0
    for (let i = 0; i + 3 < r.data.length; i += 4) {
      red += r.data[i]
      blue += r.data[i + 2]
    }
    let lower = 0, upper = 0
    for (let i = 0; i + 1 < POINTS; i++) {
      const dx = (xs[i + 1] - xs[i]) * w
      lower += 0.5 * ((ys[POINTS + i] - ys[i]) + (ys[POINTS + i + 1] - ys[i + 1])) * h * dx
      upper += 0.5 * ((ys[2 * POINTS + i] - ys[POINTS + i]) + (ys[2 * POINTS + i + 1] - ys[POINTS + i + 1])) * h * dx
    }
    expect(Math.abs(red - lower) / lower).toBeLessThan(1e-6)
    expect(Math.abs(blue - upper) / upper).toBeLessThan(1e-6)
  })
})

describe('image adjustments', () => {
  it('greys by Rec. 709 weights, then dims toward the palette colour, alpha kept', () => {
    const scene = build((b) => {
      const white = b.color(1, 1, 1, 1)
      const slot = b.image(1, 1)
      b.picture(0, 0, 0, 1, 1, 0, 0, 0, 0, slot, 1, 0.5, white)
    })
    const p = placed(scene, 8, 8)
    p.images[0] = { width: 1, height: 1, data: Uint8Array.of(255, 0, 0, 255) }
    close(at(painted(scene, p), 4, 4), [0.6063, 0.6063, 0.6063, 1])
    const half = build((b) => {
      const black = b.color(0, 0, 0, 1)
      const slot = b.image(1, 1)
      b.picture(0, 0, 0, 1, 1, 0, 0, 0, 0, slot, 0, 0.25, black)
    })
    const q = placed(half, 8, 8)
    q.images[0] = { width: 1, height: 1, data: Uint8Array.of(255, 0, 0, 128) }
    const a = 128 / 255
    close(at(painted(half, q), 4, 4), [0.75 * a, 0, 0, a])
  })
})

describe('value spans', () => {
  // Values 0 over [0, 100), 1 over [100, 200), missing over [200, 300): 10 ticks per pixel, the
  // rect starting half a pixel in, so pixels 10 and 20 straddle a boundary.
  const rows = packValueSpans({
    rowStart: Uint32Array.of(0, 3), start: Float64Array.of(0, 100, 200), end: Float64Array.of(100, 200, 300),
    value: Float64Array.of(0, 1, Number.NaN), base: 0, ticksPerUnit: 1,
  })

  it('draws the time-weighted mean through the ramp, and missing time in the missing colour', () => {
    const scene = build((b) => {
      b.scale(0, 0, 1, 0, 300)
      const first = b.colors(Float32Array.of(0, 0, 1, 1, 1, 0, 0, 1))
      const green = b.color(0, 1, 0, 1)
      const ramp = b.ramp(first, 2, 0, 1, RAMP_CLAMP, RAMP_CLAMP, green)
      const field = b.valueSpans(rows, ramp)
      b.spanRow(0, 0, 0, 0, 1, 0.5, 0, 30.5, 0, field, 0, 0, 300, 0)
    })
    const r = painted(scene, placed(scene, 32, 6))
    close(at(r, 5, 3), [0, 0, 1, 1])
    close(at(r, 10, 3), [0.5, 0, 0.5, 1])
    close(at(r, 15, 3), [1, 0, 0, 1])
    close(at(r, 20, 3), [0.5, 0.5, 0, 1])
    close(at(r, 25, 3), [0, 1, 0, 1])
  })

  it('reads a ramp of 256 stops', () => {
    const grey = new Float32Array(256 * 4)
    for (let i = 0; i < 256; i++) grey.set([i / 255, i / 255, i / 255, 1], i * 4)
    const field = packValueSpans({
      rowStart: Uint32Array.of(0, 2), start: Float64Array.of(0, 150), end: Float64Array.of(150, 300),
      value: Float64Array.of(0.3, 0.77), base: 0, ticksPerUnit: 1,
    })
    const scene = build((b) => {
      b.scale(0, 0, 1, 0, 300)
      const ramp = b.ramp(b.colors(grey), 256, 0, 1)
      b.spanRow(0, 0, 0, 1, 1, 0, 0, 0, 0, b.valueSpans(field, ramp), 0, 0, 300, 0)
    })
    const r = painted(scene, placed(scene, 30, 4))
    const v1 = Math.fround(0.3), v2 = Math.fround(0.77)
    close(at(r, 5, 2), [v1, v1, v1, 1], 1e-5)
    close(at(r, 25, 2), [v2, v2, v2, 1], 1e-5)
  })
})

describe('soft clip', () => {
  function edgeRow(r: Raster, y: number, from: number, to: number): number[] {
    const out: number[] = []
    for (let x = from; x < to; x++) out.push(at(r, x, y)[3])
    return out
  }

  it('fades over SOFT_CLIP pixels on all four edges where a mark overhangs by more', () => {
    const scene = build((b) => {
      b.box(1, ROLE.DATA)
      const ink = b.color(0, 0, 0, 1)
      b.clip(1, true)
      b.rect(1, 0, 0, 1, 1, -30, -30, 30, 30, ink)
    })
    const r = painted(scene, placed(scene, 100, 100, (p) => p.boxes.set([20, 20, 60, 60], 4)))
    const ramp = Array.from({ length: 12 }, (_, i) => Math.min((i + 0.5) / SOFT_CLIP, 1))
    edgeRow(r, 50, 20, 32).forEach((a, i) => expect(a).toBeCloseTo(ramp[i], 6))
    edgeRow(r, 50, 68, 80).forEach((a, i) => expect(a).toBeCloseTo(ramp[11 - i], 6))
    for (let i = 0; i < 12; i++) {
      expect(at(r, 50, 20 + i)[3]).toBeCloseTo(ramp[i], 6)
      expect(at(r, 50, 79 - i)[3]).toBeCloseTo(ramp[i], 6)
    }
    expect(at(r, 19, 50)[3]).toBe(0)
    expect(at(r, 50, 80)[3]).toBe(0)
  })

  it('fades only over the overhang, and a mark inside its box is not faded', () => {
    const scene = build((b) => {
      b.box(1, ROLE.DATA)
      const ink = b.color(0, 0, 0, 1)
      b.clip(1, true)
      b.rect(1, 0, 0, 1, 0.25, 0, 0, 2, 0, ink)
      b.rect(1, 0, 0.5, 1, 1, 0, 0, 0, 0, ink)
    })
    const r = painted(scene, placed(scene, 100, 100, (p) => p.boxes.set([20, 20, 60, 60], 4)))
    // The first rect overhangs the right edge by 2 px: a ramp over 2 px; its left edge is the box's.
    expect(at(r, 79, 27)[3]).toBeCloseTo(0.25, 6)
    expect(at(r, 78, 27)[3]).toBeCloseTo(0.75, 6)
    expect(at(r, 77, 27)[3]).toBeCloseTo(1, 6)
    expect(at(r, 20, 27)[3]).toBeCloseTo(1, 6)
    // The second does not overhang: full ink up to the box edge.
    expect(at(r, 79, 60)[3]).toBeCloseTo(1, 6)
    expect(at(r, 20, 60)[3]).toBeCloseTo(1, 6)
    expect(at(r, 50, 79)[3]).toBeCloseTo(1, 6)
  })
})

describe('playback time', () => {
  it('shows timed marks whole and hides marks that follow the time while parked', () => {
    const scene = build((b) => {
      b.scale(0, 0, 1, 0, 1000)
      b.box(1, ROLE.DATA, 0)
      const ink = b.color(0, 0, 0, 1)
      b.during(500, 600)
      b.rect(0, 0, 0, 0.5, 1, 0, 0, 0, 0, ink)
      b.plain()
      b.now(true, true)
      b.line(1, 0, 0, 0, 1, 0, 0, 0, 0, 2, ink)
    })
    const p = placed(scene, 100, 20, (q) => q.boxes.set([0, 0, 100, 20], 4))
    expect(Number.isNaN(p.time)).toBe(true)
    expect(p.time).toBe(PARKED)
    let r = painted(scene, p)
    expect(at(r, 10, 10)[3]).toBe(1)
    for (let x = 50; x < 100; x++) expect(at(r, x, 10)[3]).toBe(0)

    p.time = 250
    r = painted(scene, p)
    expect(at(r, 10, 10)[3]).toBe(0)
    // The line follows the time: x = 250 / 1000 * 100 = 25, 2 px wide.
    expect(at(r, 24, 10)[3]).toBeCloseTo(1, 6)
    expect(at(r, 25, 10)[3]).toBeCloseTo(1, 6)
    expect(at(r, 23, 10)[3]).toBe(0)
    expect(at(r, 26, 10)[3]).toBe(0)

    p.time = 735
    r = painted(scene, p)
    expect(at(r, 72, 10)[3]).toBeCloseTo(0.5, 6)
    expect(at(r, 73, 10)[3]).toBeCloseTo(1, 6)
    expect(at(r, 74, 10)[3]).toBeCloseTo(0.5, 6)
  })

  it('grows a disc from its start radius by the square root of its progress, and scales it by its size channel', () => {
    const scene = build((b) => {
      const ink = b.color(0, 0, 0, 1)
      b.during(0, 100, true)
      b.disc(0, 0.5, 0.5, 0, 0, 20, ink, 0, 8, 3)
    })
    const ink = (time: number, size: number): number => {
      const p = placed(scene, 64, 64, (q) => {
        q.time = time
        q.channels[3] = size
      })
      const r = painted(scene, p)
      let sum = 0
      for (let i = 3; i < r.data.length; i += 4) sum += r.data[i]
      return sum
    }
    const area = (radius: number) => Math.PI * radius * radius
    expect(Math.abs(ink(PARKED, 1) - area(20)) / area(20)).toBeLessThan(0.005)
    expect(Math.abs(ink(0, 1) - area(8)) / area(8)).toBeLessThan(0.01)
    expect(Math.abs(ink(25, 1) - area(14)) / area(14)).toBeLessThan(0.005)
    expect(Math.abs(ink(100, 0.5) - area(10)) / area(10)).toBeLessThan(0.01)
  })
})

describe('shared ramps', () => {
  it('an overlay ramp marked shared takes the main scene\'s live domain, others keep their own', () => {
    const main = build((b) => {
      b.ramp(b.colors(Float32Array.of(0, 0, 0, 1, 1, 1, 1, 1)), 2, 0, 10)
    })
    const overlay = build((b) => {
      const first = b.colors(Float32Array.of(0, 0, 0, 1, 1, 1, 1, 1))
      b.ramp(first, 2, 0, 1, RAMP_CLAMP, RAMP_CLAMP, RAMP_CLAMP, false, true)
      b.ramp(first, 2, 5, 6)
    })
    const p = placed(main, 10, 10)
    p.ramps.set([2, 3], 0)
    const o = overlayPlacement(p, overlay)
    expect(Array.from(o.ramps)).toEqual([2, 3, 5, 6])
  })
})
