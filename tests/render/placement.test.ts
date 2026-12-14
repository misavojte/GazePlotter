import { describe, expect, it } from 'vitest'
import {
  adoptScene, axisUnit, contentScaleAt, createPlacement, dataAt, FADE_MS, FADE_STRIDE, fadesRunning, fadeValue,
  ladderRung, markPoints, settleFades, setFadeTarget, timedAlpha, timedProgress, unitAt, windowTicks,
} from '../../src/lib/render/placement'
import {
  BOX_STRIDE, FADE_CHANNELS, HEAD, MARK, MARK_F_STRIDE, MARK_I_STRIDE, NONE8, O0X, O0Y, O1X, O1Y, PLACE_CHANNELS,
  RAMP_STRIDE, SCALE_STRIDE, TIME_TICKS_PER_MS, U0X, U0Y, U1X, U1Y, X0, X1, packHead, type Scene,
} from '../../src/lib/render/scene'

/** A scene written by hand: the helpers under test read nothing but these arrays. */
function sceneOf(parts: Partial<Scene>): Scene {
  const boxes = new Uint8Array(16 * BOX_STRIDE)
  for (let b = 0; b < 16; b++) {
    boxes[b * BOX_STRIDE] = NONE8
    boxes[b * BOX_STRIDE + 1] = NONE8
  }
  return {
    font: 0, boxes, scales: new Float64Array(0), palette: new Float32Array(0), ramps: new Float32Array(0),
    markF: new Float32Array(0), markI: new Uint32Array(0), markId: new Uint32Array(0), markCount: 0,
    fields: new Uint32Array(0), blocks: [], images: new Uint32Array(0), runs: new Uint32Array(0),
    strings: new Uint8Array(0), semantic: new Uint32Array(0), semanticValues: new Float64Array(0),
    hitF: new Float32Array(0), hitI: new Uint32Array(0), ...parts,
  }
}

describe('ladderRung', () => {
  const next = (v: number) => {
    const b = new DataView(new ArrayBuffer(8))
    b.setFloat64(0, v)
    b.setBigUint64(0, b.getBigUint64(0) + 1n)
    return b.getFloat64(0)
  }
  const previous = (v: number) => {
    const b = new DataView(new ArrayBuffer(8))
    b.setFloat64(0, v)
    b.setBigUint64(0, b.getBigUint64(0) - 1n)
    return b.getFloat64(0)
  }
  it('steps every power of two to itself, and the numbers one ulp below to the rung under it', () => {
    for (let k = -1060; k <= 1023; k++) {
      const p = 2 ** k
      expect(ladderRung(p)).toBe(p)
      expect(ladderRung(next(p))).toBe(p)
      if (k > -1074) {
        const below = previous(p)
        expect(ladderRung(below)).toBeLessThan(p)
        expect(ladderRung(below)).toBe(k > -1022 ? (p / 2) * Math.SQRT2 : ladderRung(below))
      }
    }
  })
  it('steps 2^k * SQRT2 to itself and the number one ulp below it to 2^k', () => {
    for (let k = -1000; k <= 1000; k++) {
      const rung = 2 ** k * Math.SQRT2
      expect(ladderRung(rung)).toBe(rung)
      expect(ladderRung(previous(rung))).toBe(2 ** k)
    }
  })
  it('never steps above the length and always within a factor SQRT2 of it', () => {
    let seed = 20261212
    for (let i = 0; i < 10000; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      const value = 2 ** ((seed / 2147483648) * 80 - 40)
      const rung = ladderRung(value)
      expect(rung).toBeLessThanOrEqual(value)
      expect(rung * Math.SQRT2).toBeGreaterThan(value)
    }
  })
})

describe('contentScaleAt', () => {
  it('is 1 at zoom 1 and above', () => {
    for (const zoom of [1, 1.0001, 2, 16, 1e6]) expect(contentScaleAt(zoom)).toBe(1)
  })
  it('is 0.5 ** 0.26 at and below 0.5', () => {
    for (const zoom of [0.5, 0.4999, 0.1, 0.02, 0]) expect(contentScaleAt(zoom)).toBe(Math.pow(0.5, 0.26))
  })
  it('is continuous between', () => {
    let last = contentScaleAt(0.5)
    for (let zoom = 0.5; zoom <= 1.0000001; zoom += 0.0001) {
      const value = contentScaleAt(zoom)
      expect(Math.abs(value - last)).toBeLessThan(1e-4)
      expect(value).toBeGreaterThanOrEqual(last)
      last = value
    }
    expect(Math.abs(contentScaleAt(0.5 + 1e-12) - contentScaleAt(0.5))).toBeLessThan(1e-11)
    expect(Math.abs(contentScaleAt(1 - 1e-12) - 1)).toBeLessThan(1e-11)
  })
})

describe('fades', () => {
  const fresh = (): Float32Array => {
    const fades = new Float32Array(FADE_CHANNELS * FADE_STRIDE)
    for (let c = 0; c < FADE_CHANNELS; c++) {
      fades[c * FADE_STRIDE] = 1
      fades[c * FADE_STRIDE + 1] = 1
    }
    return fades
  }

  it('evaluates from, to and start against the clock', () => {
    const fades = fresh()
    expect(setFadeTarget(fades, 3, 0, 100)).toBe(true)
    expect(fadeValue(fades, 3, 50)).toBe(1)
    expect(fadeValue(fades, 3, 100)).toBe(1)
    expect(fadeValue(fades, 3, 100 + FADE_MS / 4)).toBeCloseTo(0.75, 6)
    expect(fadeValue(fades, 3, 100 + FADE_MS)).toBe(0)
    expect(fadeValue(fades, 3, 1e6)).toBe(0)
    expect(fadeValue(fades, 2, 130)).toBe(1)
  })

  it('does nothing when the target is unchanged', () => {
    const fades = fresh()
    expect(setFadeTarget(fades, 0, 1, 10)).toBe(false)
    expect(Array.from(fades.subarray(0, 3))).toEqual([1, 1, 0])
  })

  it('retargets mid-fade from the current value', () => {
    const fades = fresh()
    setFadeTarget(fades, 0, 0, 0)
    const middle = fadeValue(fades, 0, FADE_MS / 2)
    expect(middle).toBeCloseTo(0.5, 6)
    expect(setFadeTarget(fades, 0, 1, FADE_MS / 2)).toBe(true)
    expect(fades[0]).toBeCloseTo(middle, 6)
    expect(fades[1]).toBe(1)
    expect(fades[2]).toBe(FADE_MS / 2)
    // No jump at the retarget, then a steady climb to the new target.
    expect(fadeValue(fades, 0, FADE_MS / 2)).toBeCloseTo(middle, 6)
    expect(fadeValue(fades, 0, FADE_MS)).toBeCloseTo(0.75, 6)
    expect(fadeValue(fades, 0, FADE_MS * 1.5)).toBe(1)
  })

  it('settles every fade at its target', () => {
    const fades = fresh()
    setFadeTarget(fades, 1, 0, 0)
    setFadeTarget(fades, 5, 0, 0)
    settleFades(fades)
    expect(fadeValue(fades, 1, 0)).toBe(0)
    expect(fadeValue(fades, 5, 0)).toBe(0)
    expect(fadesRunning(fades, 0)).toBe(false)
  })

  it('reports running before start + FADE_MS and settles the triple after', () => {
    const fades = fresh()
    setFadeTarget(fades, 7, 0, 40)
    expect(fadesRunning(fades, 40)).toBe(true)
    expect(fadesRunning(fades, 40 + FADE_MS - 0.001)).toBe(true)
    expect(fades[7 * FADE_STRIDE]).toBe(1)
    expect(fadesRunning(fades, 40 + FADE_MS)).toBe(false)
    expect(fades[7 * FADE_STRIDE]).toBe(0)
    expect(fades[7 * FADE_STRIDE + 1]).toBe(0)
    expect(fadesRunning(fades, 0)).toBe(false)
  })
})

describe('timedAlpha and timedProgress', () => {
  const t0 = 1600
  const t1 = 3200

  it('covers before, inside, the end, the trail and after', () => {
    expect(timedAlpha(t0, t1, 99.99, 100)).toBe(0)
    expect(timedAlpha(t0, t1, 100, 100)).toBe(1)
    expect(timedAlpha(t0, t1, 150, 100)).toBe(1)
    expect(timedAlpha(t0, t1, 200, 100)).toBe(1)
    expect(timedAlpha(t0, t1, 225, 100)).toBeCloseTo(0.75, 12)
    expect(timedAlpha(t0, t1, 300, 100)).toBe(0)
    expect(timedAlpha(t0, t1, 400, 100)).toBe(0)

    expect(timedProgress(t0, t1, 50)).toBe(0)
    expect(timedProgress(t0, t1, 100)).toBe(0)
    expect(timedProgress(t0, t1, 125)).toBeCloseTo(0.25, 12)
    expect(timedProgress(t0, t1, 200)).toBe(1)
    expect(timedProgress(t0, t1, 400)).toBe(1)
    expect(timedProgress(t0, t0, 99)).toBe(0)
    expect(timedProgress(t0, t0, 100)).toBe(1)
  })

  it('hides at once with trail 0 and keeps with trail Infinity', () => {
    expect(timedAlpha(t0, t1, 200, 0)).toBe(1)
    expect(timedAlpha(t0, t1, 200.001, 0)).toBe(0)
    expect(timedAlpha(t0, t1, 200.001, Infinity)).toBe(1)
    expect(timedAlpha(t0, t1, 1e7, Infinity)).toBe(1)
    expect(timedAlpha(t0, t1, 99, Infinity)).toBe(0)
  })

  it('is exact 20 hours in, past 2^24 ticks, in sub-millisecond steps', () => {
    const startMs = 20 * 3600 * 1000
    const s0 = startMs * TIME_TICKS_PER_MS
    expect(s0).toBeGreaterThan(2 ** 24)
    const s1 = s0 + 1000 * TIME_TICKS_PER_MS
    const trail = 100
    // Offsets from the mark's start in milliseconds; each a multiple of 1/64 ms.
    for (let k = -64; k <= 1300 * 64; k += 37) {
      const offset = k / 64
      const time = startMs + offset
      const alpha = timedAlpha(s0, s1, time, trail)
      const sinceEnd = offset - 1000
      const expected = offset < 0 ? 0 : sinceEnd <= 0 ? 1 : 1 - Math.min(sinceEnd / trail, 1)
      expect(Math.abs(alpha - expected)).toBeLessThan(1e-9)
      const progress = timedProgress(s0, s1, time)
      expect(Math.abs(progress - Math.min(Math.max(offset / 1000, 0), 1))).toBeLessThan(1e-9)
    }
  })
})

describe('positions', () => {
  // Scale 0: base 0, 16 ticks a unit, window origin 36,000,000.03, length 2000. Box 1 has it on x.
  const origin = 36_000_000.03
  const scales = new Float64Array([0, 16, origin, 2000])
  function scaledScene(): Scene {
    const scene = sceneOf({ scales })
    scene.boxes[1 * BOX_STRIDE] = 0
    return scene
  }

  it('reads the stored unit on an unscaled axis', () => {
    const scene = sceneOf({})
    const placement = createPlacement(scene)
    expect(axisUnit(scene, placement, 0, 0, 0.37, 999)).toBe(0.37)
    expect(axisUnit(scene, placement, 0, 1, -2.5, 0)).toBe(-2.5)
  })

  it('subtracts the window origin as integers on a scaled axis', () => {
    const scene = scaledScene()
    const placement = createPlacement(scene)
    const originTicks = origin * 16
    for (const offset of [-5000, -1, 0, 1, 17, 1000, 16000, 31999, 32000, 40000]) {
      const tick = Math.floor(originTicks) + offset
      const expected = (tick - originTicks) / (2000 * 16)
      expect(Math.abs(axisUnit(scene, placement, 1, 0, 0, tick) - expected)).toBeLessThan(1e-9)
    }
  })

  it('flips the axis with a negative length', () => {
    const scene = scaledScene()
    const placement = createPlacement(scene)
    const tick = Math.floor(origin * 16) + 12345
    const up = axisUnit(scene, placement, 1, 0, 0, tick)
    placement.view[1] = -2000
    expect(axisUnit(scene, placement, 1, 0, 0, tick)).toBeCloseTo(-up, 12)
  })

  it('splits the window into ticks that recombine to the origin', () => {
    const scene = scaledScene()
    const placement = createPlacement(scene)
    const out = new Float64Array(3)
    windowTicks(scene, placement, 0, out)
    expect(Number.isInteger(out[0])).toBe(true)
    expect(out[1]).toBeGreaterThanOrEqual(0)
    expect(out[1]).toBeLessThan(1)
    expect(Math.abs(out[0] + out[1] - origin * 16)).toBeLessThan(1e-6)
    expect(out[2]).toBe(32000)
  })

  it('places mark points by the formula, and unitAt and dataAt invert them', () => {
    const scene0 = scaledScene()
    const markF = new Float32Array(MARK_F_STRIDE)
    const markI = new Uint32Array(MARK_I_STRIDE)
    markI[HEAD] = packHead(MARK.RECT, 1, NONE8, 0)
    const tickA = Math.floor(origin * 16) + 4000
    const tickB = Math.floor(origin * 16) + 20000
    markI[X0] = tickA
    markI[X1] = tickB
    markF[U0Y] = 0.25
    markF[U1Y] = 0.75
    markF[U0X] = 0.9 // ignored on the scaled axis
    markF[U1X] = 0.9
    markF[O0X] = 2
    markF[O0Y] = -3
    markF[O1X] = 0
    markF[O1Y] = 0
    const scene = { ...scene0, markF, markI, markId: new Uint32Array(1), markCount: 1 }
    const placement = createPlacement(scene)
    placement.x = 1000.25
    placement.y = -20.5
    placement.contentScale = 1.5
    placement.boxes.set([40, 30, 800, 200], 1 * 4)
    const out = new Float64Array(4)
    markPoints(scene, placement, 0, out)
    const unitA = (tickA - origin * 16) / 32000
    const unitB = (tickB - origin * 16) / 32000
    expect(Math.abs(out[0] - (1000.25 + 40 + unitA * 800 + 2 * 1.5))).toBeLessThan(1e-9)
    expect(Math.abs(out[1] - (-20.5 + 30 + 0.25 * 200 - 3 * 1.5))).toBeLessThan(1e-9)
    expect(Math.abs(out[2] - (1000.25 + 40 + unitB * 800))).toBeLessThan(1e-9)
    expect(Math.abs(out[3] - (-20.5 + 30 + 0.75 * 200))).toBeLessThan(1e-9)

    const dataB = dataAt(scene, placement, 1, 0, out[2] - placement.x)
    expect(Math.abs(dataB - tickB / 16)).toBeLessThan(1e-6)
    expect(Math.abs(unitAt(placement, 1, 0, out[2] - placement.x) - unitB)).toBeLessThan(1e-9)
    expect(Math.abs(unitAt(placement, 1, 1, out[3] - placement.y) - 0.75)).toBeLessThan(1e-9)
    expect(Math.abs(dataAt(scene, placement, 1, 1, out[3] - placement.y) - 0.75)).toBeLessThan(1e-9)
    expect(U1X).toBe(2)
    expect(U1Y).toBe(3)
    expect(O1X).toBe(6)
    expect(O1Y).toBe(7)
  })
})

describe('createPlacement and adoptScene', () => {
  const first = sceneOf({
    scales: new Float64Array([0, 16, 100, 50, 10, 1, -5, -20]),
    palette: new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0.5]),
    ramps: new Float32Array([0, 3, -1, -1, 2, 0, 0.25, 9]),
    images: new Uint32Array([640, 480, 32, 32]),
  })

  it('copies windows, palette, domains and image slots, with channels at 1 and fades settled at 1', () => {
    const placement = createPlacement(first)
    expect(Array.from(placement.view)).toEqual([100, 50, -5, -20])
    expect(Array.from(placement.palette)).toEqual(Array.from(first.palette))
    expect(placement.palette).not.toBe(first.palette)
    expect(Array.from(placement.ramps)).toEqual([0.25, 9])
    expect(placement.images).toEqual([null, null])
    expect(placement.channels.length).toBe(PLACE_CHANNELS)
    expect(Array.from(placement.channels).every((v) => v === 1)).toBe(true)
    for (let c = 0; c < FADE_CHANNELS; c++) expect(fadeValue(placement.fades, c, 0)).toBe(1)
    expect(fadesRunning(placement.fades, 0)).toBe(false)
    expect(first.ramps.length / RAMP_STRIDE).toBe(1)
    expect(first.scales.length / SCALE_STRIDE).toBe(2)
  })

  it('takes a new scene and keeps fades, channels, boxes and time', () => {
    const placement = createPlacement(first)
    placement.channels[3] = 0.4
    placement.boxes[5] = 12.5
    placement.time = 777
    setFadeTarget(placement.fades, 2, 0, 10)
    const pixels = { width: 1, height: 1, data: new Uint8Array(4) }
    placement.images[0] = pixels
    const fadesBefore = placement.fades.slice()
    const second = sceneOf({
      scales: new Float64Array([0, 8, 3, 4]),
      palette: new Float32Array([0.5, 0.5, 0.5, 1]),
      images: new Uint32Array([2, 2]),
    })
    adoptScene(placement, second)
    expect(Array.from(placement.view)).toEqual([3, 4])
    expect(Array.from(placement.palette)).toEqual([0.5, 0.5, 0.5, 1])
    expect(placement.ramps.length).toBe(0)
    expect(placement.images).toEqual([pixels])
    expect(placement.channels[3]).toBeCloseTo(0.4, 6)
    expect(placement.boxes[5]).toBe(12.5)
    expect(placement.time).toBe(777)
    expect(Array.from(placement.fades)).toEqual(Array.from(fadesBefore))
  })
})
