import { describe, expect, it } from 'vitest'
import { createSurface } from '../../src/lib/render/board/surface'
import { createClock } from '../../src/lib/render/board/clock'
import type { Font, GlyphRun, Typesetter } from '../../src/lib/render/font'
import type { Decision, PlotKit } from '../../src/lib/render/kit'
import { contentScaleAt, decideSize, DECIDE_STEP, FADE_MS, FADE_STRIDE, type PlotPlacement } from '../../src/lib/render/placement'
import { FADE_CHANNELS, PLACE_CHANNELS, ROLE, type Scene } from '../../src/lib/render/scene'
import type { Backend, BackendStats, ImageSource, Schedule, SurfaceOptions } from '../../src/lib/render/surface'

// ---------------------------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------------------------

interface Call {
  name: string
  slot: number
  size?: number[]
  layer?: number
  scene?: Scene | null
  placement?: PlotPlacement
  order?: number[]
  clock?: number
}

class RecordingBackend implements Backend {
  calls: Call[] = []
  lost = false
  maxSize = 8192
  /** The largest buffer side the fake context gives. */
  bufferLimit = Infinity
  /** Throws from draw while set. */
  drawError: Error | null = null
  private next = 0
  resize(width: number, height: number, out: Int32Array): void {
    if (this.lost) return
    this.calls.push({ name: 'resize', slot: -1, size: [width, height] })
    out[0] = Math.min(width, this.bufferLimit)
    out[1] = Math.min(height, this.bufferLimit)
  }
  setFont(): void {
    this.calls.push({ name: 'setFont', slot: -1 })
  }
  createPlot(): number {
    const slot = this.next++
    this.calls.push({ name: 'createPlot', slot })
    return slot
  }
  destroyPlot(slot: number): void {
    this.calls.push({ name: 'destroyPlot', slot })
  }
  setScene(slot: number, layer: number, scene: Scene | null): void {
    this.calls.push({ name: 'setScene', slot, layer, scene })
  }
  setPlacement(slot: number, placement: PlotPlacement): void {
    this.calls.push({ name: 'setPlacement', slot, placement })
  }
  setOrigin(slot: number): void {
    this.calls.push({ name: 'setOrigin', slot })
  }
  setImage(slot: number): void {
    this.calls.push({ name: 'setImage', slot })
  }
  draw(order: Int32Array, count: number, clock: number): void {
    if (this.drawError) throw this.drawError
    this.calls.push({ name: 'draw', slot: -1, order: Array.from(order.subarray(0, count)), clock })
  }
  contextLost(): void {
    this.lost = true
    this.calls.push({ name: 'contextLost', slot: -1 })
  }
  contextRestored(): void {
    this.lost = false
    this.calls.push({ name: 'contextRestored', slot: -1 })
  }
  readPixels(): void {}
  stats(): BackendStats {
    return { bytes: 0, textures: 0, buffers: 0, programs: 0, drawCalls: 0, uploaded: 0 }
  }
  dispose(): void {
    this.calls.push({ name: 'dispose', slot: -1 })
  }
  count(name: string, slot?: number, layer?: number): number {
    return this.calls.filter((c) => c.name === name && (slot === undefined || c.slot === slot) && (layer === undefined || c.layer === layer)).length
  }
  clear(): void {
    this.calls = []
  }
}

/** A manual frame queue: run() hands each scheduled callback the next time. */
function manualSchedule(step = 16) {
  const queue: ((now: number) => void)[] = []
  const state = { now: 1000, frames: 0 }
  const schedule: Schedule = (callback) => {
    queue.push(callback)
  }
  /** Runs scheduled frames until none is left, at most `limit`. */
  function run(limit = 1000): number {
    let ran = 0
    while (queue.length > 0 && ran < limit) {
      state.now += step
      const callbacks = queue.splice(0)
      for (const callback of callbacks) callback(state.now)
      ran++
    }
    state.frames += ran
    return ran
  }
  return { queue, schedule, run, state }
}

/** Glyph 0 has no ink, glyph 1 has; every character maps to glyph 1 with a fixed advance. */
function fakeText(): Typesetter {
  const font: Font = {
    id: 0, faceCount: 1, glyphCount: 2, weights: new Int32Array([400]), metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
    mapCodes: new Uint32Array(0), mapGlyphs: new Uint16Array(0), advance: new Float32Array([0.5, 0.5]),
    kernStart: new Uint32Array(2), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
    bbox: new Float32Array([0, 0, 0, 0, 0.05, 0, 0.45, 0.7]), bands: new Uint32Array(2 * 8 * 2),
    segments: new Float32Array(0), curveIndex: new Uint32Array(3), curves: new Float32Array(0),
  }
  return {
    font,
    measure: (text) => text.length * 0.5,
    shape(text: string, _face: number, run: GlyphRun) {
      const count = Math.min(text.length, run.glyphs.length)
      for (let k = 0; k < count; k++) {
        run.glyphs[k] = 1
        run.pens[k] = k * 0.5
      }
      run.count = count
      run.missing = 0
      return count * 0.5
    },
  }
}

interface Counts {
  decide: number
  place: number
  emit: number
  overlay: number
  tint: number
  widths: number[]
}

interface TileInput {
  title: string
}
interface TileDecision extends Decision {
  readonly width: number
}
interface TileHit {
  x: number
  y: number
}

/**
 * Box 0 the plot, box 1 the data area inset by 10 content px, box 2 a band with scale 0 on x.
 * Fade 0 shows the label at 480 content px and wider; emitKey changes at 800.
 */
function tileKit(counts: Counts, hits: TileHit[] = []): PlotKit<TileInput, TileDecision, TileHit, number> {
  return {
    name: 'tile',
    decide(_input, frame) {
      counts.decide++
      counts.widths.push(frame.width)
      const fades = new Float32Array(FADE_CHANNELS).fill(1)
      fades[0] = frame.width >= 480 ? 1 : 0
      return { emitKey: frame.width >= 800 ? 'wide' : 'narrow', fades, width: frame.width }
    },
    place(_decision, width, height, contentScale, boxes, channels) {
      counts.place++
      boxes[0] = 0
      boxes[1] = 0
      boxes[2] = width
      boxes[3] = height
      boxes[4] = 10 * contentScale
      boxes[5] = 10 * contentScale
      boxes[6] = width - 20 * contentScale
      boxes[7] = height - 20 * contentScale
      boxes[8] = 0
      boxes[9] = height - 30 * contentScale
      boxes[10] = width
      boxes[11] = 30 * contentScale
      channels[0] = width / (width + 100)
    },
    emit(input, decision, scene) {
      counts.emit++
      scene.box(0, ROLE.PLOT)
      scene.box(1, ROLE.DATA)
      scene.scale(0, 0, 16, 0, 1000)
      scene.box(2, ROLE.AXIS_X, 0)
      const ink = scene.color(0.1, 0.2, 0.3, 1)
      const accent = scene.color(0.9, 0.2, 0.1, 1)
      scene.ramp(ink, 2, 0, 100)
      scene.image(4, 4)
      scene.rect(1, 0, 0, 1, 1, 0, 0, 0, 0, ink)
      scene.rect(2, 100, 0, 500, 1, 0, 0, 0, 0, accent)
      scene.fade(PLACE_CHANNELS)
      scene.label(`${input.title} ${decision.emitKey}`, 0, 12, 0, 0, 0, 4, 14, ink)
      scene.plain()
      scene.region(ROLE.LEGEND_ENTRY, 42, 0, 0, 0, 0, 0, 0, 0, 40, 20)
    },
    overlay(_input, _decision, state, scene) {
      counts.overlay++
      const c = scene.color(1, 1, 1, 1)
      scene.rect(1, 0, 0, state / 10, 1, 0, 0, 0, 0, c)
    },
    tint(_input, _decision, state, palette) {
      counts.tint++
      palette[3] = state / 10
    },
    hit(_input, _decision, probe) {
      hits.push({ x: probe.x, y: probe.y })
      return { x: probe.x, y: probe.y }
    },
  }
}

/** The tile kit, but emit throws for the title 'bad'. */
function failingKit(k: Counts): PlotKit<TileInput, TileDecision, TileHit, number> {
  const kit = tileKit(k)
  return {
    ...kit,
    emit(input, decision, scene) {
      if (input.title === 'bad') throw new Error('bad input')
      kit.emit(input, decision, scene)
    },
  }
}

function counts(): Counts {
  return { decide: 0, place: 0, emit: 0, overlay: 0, tint: 0, widths: [] }
}

function setup(options?: SurfaceOptions) {
  const backend = new RecordingBackend()
  const clock = manualSchedule()
  const surface = createSurface(backend, fakeText(), clock.schedule, options)
  surface.resize(1000, 800, 1)
  return { backend, clock, surface }
}

function fadeTriple(placement: PlotPlacement, c: number): number[] {
  return Array.from(placement.fades.subarray(c * FADE_STRIDE, c * FADE_STRIDE + 3))
}

// ---------------------------------------------------------------------------------------------

describe('clock', () => {
  it('coalesces requests, repeats while frame asks, and stops', () => {
    const s = manualSchedule()
    let wanted = 3
    let frames = 0
    const clock = createClock(s.schedule, () => {
      frames++
      return --wanted > 0
    })
    clock.request()
    clock.request()
    expect(s.queue.length).toBe(1)
    expect(clock.pending).toBe(true)
    s.run()
    expect(frames).toBe(3)
    expect(clock.pending).toBe(false)
    clock.request()
    clock.stop()
    s.run()
    expect(frames).toBe(3)
    clock.request()
    expect(s.queue.length).toBe(0)
  })
})

describe('surface', () => {
  it('schedules nothing at rest, one frame per setter, and resolves whenIdle', async () => {
    const { clock, surface } = setup()
    const k = counts()
    const plot = surface.add(tileKit(k), { title: 'A' }, 0, 0, 400, 300)
    expect(surface.idle).toBe(false)
    clock.run()
    expect(clock.queue.length).toBe(0)
    expect(surface.idle).toBe(true)
    await surface.whenIdle()

    const setters: (() => void)[] = [
      () => plot.setRect(1, 2, 400, 300),
      () => plot.setTime(50, 10),
      () => plot.setOpacity(0.5),
      () => plot.setDomain(0, 1, 50),
      () => plot.setState(3),
      () => plot.setInput({ title: 'B' }),
      () => surface.setCamera(5, 5, 1),
      () => plot.raise(),
    ]
    for (const setter of setters) {
      setter()
      setter()
      expect(clock.queue.length).toBe(1)
      const idle = surface.whenIdle()
      let resolved = false
      void idle.then(() => {
        resolved = true
      })
      clock.run()
      await idle
      expect(resolved).toBe(true)
      expect(clock.queue.length).toBe(0)
      expect(surface.idle).toBe(true)
    }
  })

  it('places statelessly: zoom A, B, A gives the same bytes, and nothing moves after the last input', () => {
    const { clock, surface } = setup()
    const k = counts()
    const plot = surface.add(tileKit(k), { title: 'A' }, 30.5, 20.25, 400, 300)
    const take = () => {
      const p = plot.snapshot().placement
      return { boxes: new Uint8Array(p.boxes.slice().buffer), x: p.x, y: p.y, cs: p.contentScale, w: p.width }
    }
    surface.setCamera(3.3, -7.1, 1.37)
    clock.run()
    const a = take()
    surface.setCamera(3.3, -7.1, 0.61)
    clock.run()
    const b = take()
    expect(b.x).not.toBe(a.x)
    surface.setCamera(3.3, -7.1, 1.37)
    clock.run()
    const again = take()
    expect(again).toEqual(a)

    // A zoom that crosses a fade threshold keeps frames running; no box or origin moves in them.
    surface.setCamera(3.3, -7.1, 0.6)
    clock.run(1)
    const last = take()
    expect(clock.queue.length).toBe(1)
    clock.run()
    expect(take()).toEqual(last)
  })

  it('decides once inside one DECIDE_STEP and places on every dirty frame', () => {
    const { clock, surface } = setup()
    const k = counts()
    surface.add(tileKit(k), { title: 'A' }, 0, 0, 400, 300)
    clock.run()
    expect(k.decide).toBe(1)
    expect(k.emit).toBe(1)
    const placeBefore = k.place
    for (let i = 1; i <= 100; i++) {
      surface.setCamera(0, 0, 1 + i * 0.0001)
      clock.run()
    }
    expect(400 * 1.01 / contentScaleAt(1.01)).toBeLessThan(400 + DECIDE_STEP)
    expect(k.decide).toBe(1)
    expect(k.place - placeBefore).toBe(100)
    surface.setCamera(0, 0, 1.02)
    clock.run()
    expect(k.decide).toBe(2)
    expect(k.widths[1]).toBe(decideSize(400, 300, 1.02).width)
  })

  it('keeps the shape of a plot in what decide is given at every zoom, and steps only the side that is drawn', () => {
    const ratio = 400 / 304
    for (let zoom = 0.25; zoom <= 1.5; zoom += 0.003) {
      const size = decideSize(405, 309, zoom)
      const content = zoom / contentScaleAt(zoom)
      expect(size.width / size.height).toBeCloseTo(ratio, 9)
      expect(size.width).toBeLessThanOrEqual(405 * content)
      expect(size.width).toBeGreaterThan(400 * content * 0.989)
      expect(decideSize(485, 309, zoom).height).toBe(size.height)
    }
    expect(decideSize(400, 304, 1)).toEqual({ width: 400, height: 304 })
  })

  it('emits and sets scenes only on a new input or emitKey; state, time, domain and opacity do less', () => {
    const { backend, clock, surface } = setup()
    const k = counts()
    const plot = surface.add(tileKit(k), { title: 'A' }, 0, 0, 400, 300)
    clock.run()
    expect(k.emit).toBe(1)
    expect(backend.count('setScene', 0, 0)).toBe(1)

    backend.clear()
    surface.setCamera(0, 0, 1.5)
    clock.run()
    expect(k.emit).toBe(1)
    expect(backend.count('setScene')).toBe(0)

    // 400 * 2.2 = 880 content px: the emitKey turns to 'wide'.
    surface.setCamera(0, 0, 2.2)
    clock.run()
    expect(k.emit).toBe(2)
    expect(backend.count('setScene', 0, 0)).toBe(1)

    backend.clear()
    plot.setInput({ title: 'B' })
    clock.run()
    expect(k.emit).toBe(3)
    expect(backend.count('setScene', 0, 0)).toBe(1)

    backend.clear()
    const emits = k.emit
    plot.setState(4)
    clock.run()
    expect(k.emit).toBe(emits)
    expect(k.overlay).toBe(1)
    expect(k.tint).toBe(1)
    expect(backend.count('setScene', 0, 0)).toBe(0)
    expect(backend.count('setScene', 0, 1)).toBe(1)
    expect(plot.snapshot().placement.palette[3]).toBeCloseTo(0.4, 6)
    expect(plot.snapshot().overlay).not.toBeNull()

    for (const setter of [
      () => plot.setTime(1234.5, 200),
      () => plot.setDomain(0, 5, 60),
    ]) {
      backend.clear()
      const decides = k.decide
      setter()
      clock.run()
      expect(backend.count('setPlacement', 0)).toBe(1)
      expect(backend.count('setScene')).toBe(0)
      expect(k.emit).toBe(emits)
      expect(k.decide).toBe(decides)
    }
    const p = plot.snapshot().placement
    expect(p.time).toBe(1234.5)
    expect(p.trail).toBe(200)
    expect(Array.from(p.ramps)).toEqual([5, 60])

    // Opacity fades over FADE_MS: placed each frame until it lands, never emitted again.
    backend.clear()
    const decides = k.decide
    plot.setOpacity(0.25)
    clock.run()
    expect(backend.count('setPlacement', 0)).toBeGreaterThan(1)
    expect(backend.count('setScene')).toBe(0)
    expect(k.emit).toBe(emits)
    expect(k.decide).toBe(decides)
    expect(plot.snapshot().placement.opacity).toBe(0.25)
  })

  it('fades with one setPlacement, sleeps after FADE_MS, and restarts the clock at 0', () => {
    const { backend, clock, surface } = setup()
    const k = counts()
    // 500 content px at zoom 1: the label shows (fade 0 at 1), settled on the first decision.
    const plot = surface.add(tileKit(k), { title: 'A' }, 0, 0, 500, 300)
    clock.run()
    expect(fadeTriple(plot.snapshot().placement, 0)).toEqual([1, 1, 0])

    backend.clear()
    // 500 board px at zoom 0.9 are about 462 content px: the label leaves.
    surface.setCamera(0, 0, 0.9)
    expect(500 * 0.9 / contentScaleAt(0.9)).toBeLessThan(480)
    clock.run(1)
    expect(fadeTriple(plot.snapshot().placement, 0)).toEqual([1, 0, 0])
    expect(backend.count('setPlacement', 0)).toBe(1)
    const frames = 1 + clock.run()
    // Settled at its target once the clock passed its end, and sent again before the clock restarts
    // at 0: the backend would otherwise read the ended fade at a clock before its start, its old value.
    expect(fadeTriple(plot.snapshot().placement, 0).slice(0, 2)).toEqual([0, 0])
    expect(backend.count('setPlacement', 0)).toBe(2)
    const resent = backend.calls.findLastIndex((c) => c.name === 'setPlacement')
    const restarted = backend.calls.findLastIndex((c) => c.name === 'draw')
    expect(resent).toBeLessThan(restarted)
    expect(backend.calls[restarted].clock).toBe(0)
    // Frames 16 ms apart run until the clock passes start + FADE_MS.
    expect(frames).toBe(Math.ceil(FADE_MS / 16) + 1)
    const draws = backend.calls.filter((c) => c.name === 'draw')
    expect(draws[0].clock).toBe(0)
    // Clock 0, 16, 32 ... while the fade runs; the frame that finds it ended moves the epoch to its own time.
    for (let f = 0; f < draws.length - 1; f++) expect(draws[f].clock).toBe(f * 16)
    expect(draws[draws.length - 2].clock).toBeLessThan(FADE_MS)
    expect((draws.length - 1) * 16).toBeGreaterThanOrEqual(FADE_MS)
    expect(draws[draws.length - 1].clock).toBe(0)
    expect(surface.idle).toBe(true)

    backend.clear()
    surface.setCamera(0, 0, 1)
    clock.run(1)
    const draws2 = backend.calls.filter((c) => c.name === 'draw')
    expect(draws2[0].clock).toBe(0)
    expect(fadeTriple(plot.snapshot().placement, 0)).toEqual([0, 1, 0])
    clock.run()
    expect(surface.idle).toBe(true)
  })

  it('settles fades at once under reduced motion', () => {
    const { backend, clock, surface } = setup({ reducedMotion: true })
    const k = counts()
    const plot = surface.add(tileKit(k), { title: 'A' }, 0, 0, 500, 300)
    clock.run()
    backend.clear()
    surface.setCamera(0, 0, 0.9)
    expect(clock.run()).toBe(1)
    expect(fadeTriple(plot.snapshot().placement, 0).slice(0, 2)).toEqual([0, 0])
    expect(backend.count('setPlacement', 0)).toBe(1)
  })

  it('computes the origin in float64 far from the board origin', () => {
    const { clock, surface } = setup()
    surface.resize(1000, 800, 2)
    const plot = surface.add(tileKit(counts()), { title: 'A' }, 10_000_000.3, 0, 400, 300)
    surface.setCamera(10_000_000, 0, 1)
    clock.run()
    const x = plot.snapshot().placement.x
    // 10,000,000.3 itself is stored 0.75e-9 off; the surface adds no error of its own.
    expect(x).toBe((10_000_000.3 - 10_000_000) * 2)
    expect(Math.abs(x - 0.6)).toBeLessThan(2e-9)
  })

  it('leaves off-screen plots alone until the camera brings them in', () => {
    const { backend, clock, surface } = setup()
    const near = counts()
    const far = counts()
    surface.add(tileKit(near), { title: 'near' }, 0, 0, 400, 300)
    const plot = surface.add(tileKit(far), { title: 'far' }, 5000, 0, 400, 300)
    clock.run()
    expect(near.decide).toBe(1)
    expect(far.decide).toBe(0)
    expect(far.emit).toBe(0)
    expect(backend.count('setScene', 1)).toBe(0)
    expect(() => plot.snapshot()).toThrow()
    surface.setCamera(4800, 0, 1)
    clock.run()
    expect(far.decide).toBe(1)
    expect(far.emit).toBe(1)
    const draw = backend.calls.filter((c) => c.name === 'draw').pop()
    expect(draw?.order).toEqual([1])
  })

  it('paints in order, raises, and hits the topmost plot, its regions and boxes', () => {
    const { backend, clock, surface } = setup()
    const hits: TileHit[] = []
    const a = surface.add(tileKit(counts(), hits), { title: 'a' }, 0, 0, 400, 300)
    const b = surface.add(tileKit(counts(), hits), { title: 'b' }, 200, 100, 400, 300)
    clock.run()
    expect(backend.calls.filter((c) => c.name === 'draw').pop()?.order).toEqual([0, 1])
    expect(surface.hit(300, 200)?.plot).toBe(b.id)
    a.raise()
    clock.run()
    expect(backend.calls.filter((c) => c.name === 'draw').pop()?.order).toEqual([1, 0])
    expect(surface.hit(300, 200)?.plot).toBe(a.id)
    expect(surface.hit(700, 700)).toBeNull()

    // The region: 40 by 20 content px at the top left of box 0.
    expect(surface.hit(5, 5)).toEqual({ plot: a.id, region: 42, role: ROLE.LEGEND_ENTRY, box: 0 })
    // Inside box 1 (the data area), outside the region.
    expect(surface.hit(100, 100)).toEqual({ plot: a.id, region: 0, role: ROLE.DATA, box: 1 })
    // Box 2, the band at the bottom, lies over box 1 and has the higher index.
    expect(surface.hit(100, 285)).toEqual({ plot: a.id, region: 0, role: ROLE.AXIS_X, box: 2 })
    // The margin of box 0 only.
    expect(surface.hit(395, 5)).toEqual({ plot: a.id, region: 0, role: ROLE.PLOT, box: 0 })

    // The kit's hit at zoom 1.5 and ratio 2: device pixels relative to the plot origin.
    surface.resize(1000, 800, 2)
    surface.setCamera(-10, -20, 1.5)
    clock.run()
    const result = a.hit(50, 60)
    expect(result).not.toBeNull()
    expect(result?.x).toBeCloseTo(50 * 2 - (0 + 10) * 1.5 * 2, 9)
    expect(result?.y).toBeCloseTo(60 * 2 - (0 + 20) * 1.5 * 2, 9)
    expect(a.hit(-50, 0)).toBeNull()
  })

  it('stops drawing on context loss and gives everything back on restore', () => {
    const { backend, clock, surface } = setup()
    const plots = [
      surface.add(tileKit(counts()), { title: 'a' }, 0, 0, 400, 300),
      surface.add(tileKit(counts()), { title: 'b' }, 450, 0, 400, 300),
    ]
    plots[0].setState(2)
    plots[1].setImage(0, { width: 4, height: 4, data: new Uint8Array(64) })
    clock.run()
    expect(backend.count('setImage', 1)).toBe(1)

    surface.contextLost()
    backend.clear()
    surface.setCamera(1, 1, 1)
    clock.run()
    expect(backend.count('draw')).toBe(0)
    expect(backend.count('setPlacement')).toBe(0)

    backend.clear()
    surface.contextRestored()
    clock.run()
    expect(backend.count('contextRestored')).toBe(1)
    expect(backend.count('setFont')).toBe(1)
    expect(backend.count('setScene', 0, 0)).toBe(1)
    expect(backend.count('setScene', 0, 1)).toBe(1)
    expect(backend.count('setScene', 1, 0)).toBe(1)
    expect(backend.count('setPlacement', 0)).toBeGreaterThanOrEqual(1)
    expect(backend.count('setPlacement', 1)).toBeGreaterThanOrEqual(1)
    expect(backend.count('setImage', 1)).toBe(1)
    expect(backend.count('draw')).toBe(1)
    const names = backend.calls.map((c) => c.name)
    expect(names.indexOf('contextRestored')).toBeLessThan(names.indexOf('setFont'))
    expect(names.indexOf('setFont')).toBeLessThan(names.indexOf('setScene'))
  })

  it('passes images through and keeps pixel images in the placement', () => {
    const { backend, clock, surface } = setup()
    const plot = surface.add(tileKit(counts()), { title: 'a' }, 0, 0, 400, 300)
    const pixels: ImageSource = { width: 4, height: 4, data: new Uint8Array(64) }
    plot.setImage(0, pixels)
    plot.setImage(3, pixels) // a slot the scene does not declare: held back
    clock.run()
    expect(backend.count('setImage', 0)).toBe(1)
    expect(plot.snapshot().placement.images).toEqual([pixels])
  })

  it('remove frees the slot; dispose frees the backend and stops scheduling', () => {
    const { backend, clock, surface } = setup()
    const a = surface.add(tileKit(counts()), { title: 'a' }, 0, 0, 400, 300)
    surface.add(tileKit(counts()), { title: 'b' }, 0, 0, 400, 300)
    clock.run()
    a.remove()
    expect(backend.count('destroyPlot', 0)).toBe(1)
    clock.run()
    expect(backend.calls.filter((c) => c.name === 'draw').pop()?.order).toEqual([1])
    surface.dispose()
    expect(backend.count('destroyPlot', 1)).toBe(1)
    expect(backend.count('dispose')).toBe(1)
    surface.setCamera(1, 2, 3)
    expect(clock.queue.length).toBe(0)
    expect(surface.idle).toBe(true)
  })

  it('caps the buffer at maxSize and lowers the ratio when the context gives less', () => {
    const { backend, clock, surface } = setup()
    const plot = surface.add(tileKit(counts()), { title: 'A' }, 10, 0, 400, 300)
    backend.maxSize = 1000
    surface.resize(800, 400, 2)
    clock.run()
    // 1600 by 800 asked; the ratio drops to 1000 / 800 on both axes.
    expect(backend.calls.filter((c) => c.name === 'resize').pop()?.size).toEqual([1000, 500])
    expect(plot.snapshot().placement.contentScale).toBeCloseTo(1.25, 12)
    expect(plot.snapshot().placement.x).toBeCloseTo(12.5, 12)

    backend.bufferLimit = 600
    surface.resize(800, 400, 1)
    clock.run()
    // 800 by 400 asked, 600 by 400 given: laid out at 0.75 in a buffer of 600 by 300.
    expect(backend.calls.filter((c) => c.name === 'resize').map((c) => c.size).slice(-2)).toEqual([[800, 400], [600, 300]])
    expect(plot.snapshot().placement.contentScale).toBeCloseTo(0.75, 12)
    expect(surface.hit(10 + 399, 1)?.plot).toBe(plot.id)
  })

  it('sizes the buffer again on restore after a resize while the context was lost', () => {
    const { backend, clock, surface } = setup()
    const plot = surface.add(tileKit(counts()), { title: 'A' }, 10, 0, 400, 300)
    clock.run()
    surface.contextLost()
    backend.clear()
    surface.resize(500, 400, 2)
    clock.run()
    expect(backend.count('resize')).toBe(0)
    surface.contextRestored()
    clock.run()
    const names = backend.calls.map((c) => c.name)
    expect(backend.calls.find((c) => c.name === 'resize')?.size).toEqual([1000, 800])
    expect(names.indexOf('resize')).toBeLessThan(names.indexOf('setPlacement'))
    const p = plot.snapshot().placement
    expect(p.x).toBe(20)
    expect(p.contentScale).toBe(2)
    expect(p.width).toBe(800)
  })

  it('reports a throwing plot, draws the others, and keeps the clock and whenIdle going', async () => {
    const errors: [string, number | null][] = []
    const { backend, clock, surface } = setup({ onError: (error, plot) => errors.push([String(error), plot]) })
    const good = surface.add(tileKit(counts()), { title: 'good' }, 0, 0, 400, 300)
    const bad = surface.add(failingKit(counts()), { title: 'bad' }, 450, 0, 400, 300)
    const idle = surface.whenIdle()
    clock.run()
    await idle
    expect(errors).toEqual([['Error: bad input', bad.id]])
    expect(backend.calls.filter((c) => c.name === 'draw').pop()?.order).toEqual([0])
    expect(surface.idle).toBe(true)

    // A pan does not try it again; its own setter does.
    surface.setCamera(1, 0, 1)
    clock.run()
    expect(errors.length).toBe(1)
    bad.setInput({ title: 'fixed' })
    clock.run()
    expect(errors.length).toBe(1)
    expect(backend.calls.filter((c) => c.name === 'draw').pop()?.order).toEqual([0, 1])
    expect(bad.snapshot().scene.markCount).toBeGreaterThan(0)

    // A throwing draw is reported with no plot, and whenIdle still resolves.
    backend.drawError = new Error('draw failed')
    good.setOpacity(0.5)
    const after = surface.whenIdle()
    clock.run()
    await after
    expect(errors.at(-1)).toEqual(['Error: draw failed', null])
    backend.drawError = null
    good.setOpacity(0.6)
    clock.run()
    expect(backend.count('draw')).toBeGreaterThan(0)
  })

  it('moves only the origin on a pan: no place, no setPlacement', () => {
    const { backend, clock, surface } = setup()
    const k = counts()
    const plot = surface.add(tileKit(k), { title: 'A' }, 0, 0, 400, 300)
    surface.add(tileKit(counts()), { title: 'B' }, 450, 0, 400, 300)
    surface.setCamera(0, 0, 1.3)
    clock.run()
    const places = k.place
    backend.clear()
    surface.setCamera(-7.25, 3, 1.3)
    clock.run()
    expect(k.place).toBe(places)
    expect(backend.count('setPlacement')).toBe(0)
    expect(backend.count('setOrigin')).toBe(2)
    expect(plot.snapshot().placement.x).toBe(7.25 * 1.3)
    expect(plot.snapshot().placement.y).toBe(-3 * 1.3)
    // A zoom places again, and with a new decision places the old one once more at the new size,
    // where its morph starts.
    surface.setCamera(-7.25, 3, 1.4)
    clock.run()
    expect(k.place).toBe(places + 2)
  })

  it('brings a plot into view with the fades of its current decision settled', () => {
    const { clock, surface } = setup()
    const plot = surface.add(tileKit(counts()), { title: 'far' }, 5000, 0, 500, 300)
    surface.setCamera(4800, 0, 1)
    clock.run()
    expect(fadeTriple(plot.snapshot().placement, 0)).toEqual([1, 1, 0])
    // Away, a zoom that hides the label (500 board px at 0.9 is under 480 content px), then back.
    surface.setCamera(0, 0, 1)
    clock.run()
    surface.setCamera(0, 0, 0.9)
    clock.run()
    surface.setCamera(4800, 0, 0.9)
    clock.run(1)
    const fades = plot.snapshot().placement.fades
    expect(fadeTriple(plot.snapshot().placement, 0).slice(0, 2)).toEqual([0, 0])
    // As a plot added in that view shows it on its first frame.
    const fresh = surface.add(tileKit(counts()), { title: 'far' }, 5000, 0, 500, 300)
    clock.run()
    expect(Array.from(fresh.snapshot().placement.fades.subarray(0, 2))).toEqual(Array.from(fades.subarray(0, 2)))
    expect(surface.idle).toBe(true)
  })

  it('inherits evicted box opacity when a new scene drops an active channel, and settles markless channels', () => {
    interface LevelDecision extends Decision {
      level: number
    }
    const levelKit: PlotKit<TileInput, LevelDecision, TileHit, number> = {
      name: 'level',
      decide(_input, frame) {
        const level = frame.width >= 360 ? 2 : 0
        const fades = new Float32Array(FADE_CHANNELS)
        fades[level] = 1
        return { emitKey: `L${level}`, fades, level }
      },
      place(_d, width, height, _cs, boxes) {
        boxes[0] = 0
        boxes[1] = 0
        boxes[2] = width
        boxes[3] = height
      },
      emit(_input, d, scene) {
        scene.box(0, ROLE.PLOT)
        const ink = scene.color(0.1, 0.2, 0.3, 1)
        scene.fade(PLACE_CHANNELS + d.level)
        scene.rect(0, 0, 0, 1, 1, 0, 0, 0, 0, ink)
        scene.plain()
      },
    }

    const { clock, surface } = setup()
    const plot = surface.add(levelKit, { title: 'L' }, 0, 0, 400, 300)
    clock.run()
    expect(fadeTriple(plot.snapshot().placement, 2)).toEqual([1, 1, 0])

    // Jump straight from level 2 to level 0 (evicting channel 2's marks from box 0).
    // Channel 0 must inherit channel 2's visible opacity (1) instead of flashing from 0 -> 1,
    // and markless channel 2 must settle immediately at 0.
    surface.setCamera(0, 0, 0.5)
    clock.run(1)
    expect(fadeTriple(plot.snapshot().placement, 0).slice(0, 2)).toEqual([1, 1])
    expect(fadeTriple(plot.snapshot().placement, 2)).toEqual([0, 0, 0])
  })

  it('does not reset morphStart across DECIDE_STEP crossings that do not move boxes or channels', () => {
    const morphKit: PlotKit<TileInput, TileDecision, TileHit, number> = {
      name: 'morph',
      decide(_input, frame) {
        const fades = new Float32Array(FADE_CHANNELS).fill(1)
        return { emitKey: frame.width >= 350 ? 'wide' : 'narrow', fades, width: frame.width }
      },
      place(d, width, height, _cs, boxes) {
        boxes[0] = 0
        boxes[1] = 0
        boxes[2] = width
        boxes[3] = height
        // Only shifts between narrow and wide decisions; steady within each regime.
        boxes[4] = d.width >= 350 ? 40 : 10
        boxes[5] = 0
        boxes[6] = Math.max(width - boxes[4], 0)
        boxes[7] = height
      },
      emit(_input, _d, scene) {
        scene.box(0, ROLE.PLOT)
        scene.box(1, ROLE.DATA)
        const ink = scene.color(0.1, 0.2, 0.3, 1)
        scene.rect(1, 0, 0, 1, 1, 0, 0, 0, 0, ink)
      },
    }

    const { clock, surface } = setup()
    const plot = surface.add(morphKit, { title: 'M' }, 0, 0, 400, 300)
    clock.run()
    expect(plot.snapshot().placement.boxes[4]).toBe(40)

    // Cross from wide to narrow: starts a 180 ms morph from 40 toward 10.
    surface.setCamera(0, 0, 0.8)
    clock.run(1)
    expect(plot.snapshot().placement.boxes[4]).toBeGreaterThan(10)

    // Cross several more DECIDE_STEPs inside narrow (boxes do not move across these steps):
    // the morph must finish by MORPH_MS without being extended.
    for (let i = 0; i < 6; i++) {
      surface.setCamera(0, 0, 0.78 - i * 0.03)
      clock.run(1)
    }
    // 7 * 16 = 112 ms elapsed so far; advance past 180 ms total.
    clock.run(6)
    expect(plot.snapshot().placement.boxes[4]).toBe(10)
    expect(surface.idle).toBe(true)
  })

  it('clamps non-monotonic frame timestamps so clockMs never steps backward', () => {
    const { backend, clock, surface } = setup()
    const plot = surface.add(tileKit(counts()), { title: 'A' }, 0, 0, 500, 300)
    clock.run()
    backend.clear()

    surface.setCamera(0, 0, 0.9)
    // First frame at t = 2000 starts the fade at clockMs = 0.
    surface.frame(2000)
    // Synchronous frame with an earlier timestamp t = 1990 must clamp to 2000 (clockMs = 0), never negative.
    surface.frame(1990)
    // Later frame at t = 2060 advances cleanly to clockMs = 60.
    surface.frame(2060)
    const draws = backend.calls.filter((c) => c.name === 'draw')
    expect(draws.map((c) => c.clock)).toEqual([0, 0, 60])
    expect(fadeTriple(plot.snapshot().placement, 0)[1]).toBe(0)
  })
})
