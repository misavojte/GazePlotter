import { describe, expect, it } from 'vitest'
import { createBackend } from '../../src/lib/render/gl/backend'
import { GLC, type GL } from '../../src/lib/render/gl/resources'
import { FRAGMENT_SHADER } from '../../src/lib/render/gl/shaders/fragment'
import { ROW_TEXELS, UNIT } from '../../src/lib/render/gl/shaders/layout'
import { VERTEX_SHADER } from '../../src/lib/render/gl/shaders/vertex'
import { createPlacement, type PlotPlacement } from '../../src/lib/render/placement'
import {
  BOX_LIMIT, BOX_STRIDE, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, MARK, MARK_F_STRIDE, MARK_I_STRIDE, NONE8,
  SPAN_CUM_STEP, packHead, packStyle, type Scene, type SceneBlock,
} from '../../src/lib/render/scene'
import type { Font } from '../../src/lib/render/font'

// ---------------------------------------------------------------------------------------------
// A recording WebGL2 context: counts objects per kind, upload bytes per texture unit, draw calls.
// ---------------------------------------------------------------------------------------------

type Kind = 'texture' | 'shader' | 'program' | 'vertexArray'

function texelBytes(format: number, type: number): number {
  const components = format === GLC.RGBA || format === GLC.RGBA_INTEGER ? 4 : 1
  return components * (type === GLC.UNSIGNED_BYTE ? 1 : 4)
}

interface FakeOptions {
  /** MAX_TEXTURE_SIZE and MAX_VIEWPORT_DIMS of the fake context. */
  maxTexture?: number
  /** The largest buffer side the fake context gives, below what it is asked for. */
  bufferLimit?: number
}

function fakeGL(width = 96, height = 64, options: FakeOptions = {}) {
  const maxTexture = options.maxTexture ?? 16384
  const bufferLimit = options.bufferLimit ?? Infinity
  const created: Record<Kind, number> = { texture: 0, shader: 0, program: 0, vertexArray: 0 }
  const deleted: Record<Kind, number> = { texture: 0, shader: 0, program: 0, vertexArray: 0 }
  const live = new Map<object, Kind>()
  let doubleDeletes = 0
  let unit = 0
  let contextLost = false
  const canvas = { width, height }
  const log = {
    created, deleted, live, canvas,
    get doubleDeletes() { return doubleDeletes },
    /** Bytes uploaded per texture unit since the last reset. */
    uploads: new Map<number, number>(),
    /** texSubImage2D calls per texture unit since the last reset. */
    uploadCalls: new Map<number, number>(),
    /** Textures made: unit, width, height. */
    storage: [] as [number, number, number][],
    lose(value: boolean) {
      contextLost = value
    },
    /** Loses the context inside the next compileShader, after the backend's first check. */
    loseOnCompile: false,
    /** Per draw: first mark, mark count. */
    draws: [] as [number, number][],
    viewports: [] as number[][],
    reset() {
      this.uploads.clear()
      this.uploadCalls.clear()
      this.draws.length = 0
    },
    uploaded(units?: number[]): number {
      let sum = 0
      for (const [u, b] of this.uploads) if (!units || units.includes(u)) sum += b
      return sum
    },
  }
  const make = (kind: Kind): object => {
    const handle = {}
    created[kind]++
    live.set(handle, kind)
    return handle
  }
  const drop = (kind: Kind, handle: object | null): void => {
    if (!handle) return
    if (live.get(handle) !== kind) doubleDeletes++
    live.delete(handle)
    deleted[kind]++
  }
  const record = (bytes: number): void => {
    log.uploads.set(unit, (log.uploads.get(unit) ?? 0) + bytes)
    log.uploadCalls.set(unit, (log.uploadCalls.get(unit) ?? 0) + 1)
  }
  /** The run start the backend set last: a draw's first mark. */
  let markStart = 0
  const gl: GL = {
    canvas,
    get drawingBufferWidth() { return Math.min(canvas.width, bufferLimit) },
    get drawingBufferHeight() { return Math.min(canvas.height, bufferLimit) },
    isContextLost: () => contextLost,
    getParameter: (name: number) => name === GLC.MAX_TEXTURE_SIZE ? maxTexture : name === GLC.MAX_VIEWPORT_DIMS ? new Int32Array([maxTexture, maxTexture]) : null,
    createTexture: () => make('texture'),
    deleteTexture: (t) => drop('texture', t),
    bindTexture: () => {},
    activeTexture: (u) => {
      unit = u - GLC.TEXTURE0
    },
    texStorage2D: (_target, _levels, _format, w, h) => {
      log.storage.push([unit, w, h])
    },
    texImage2D: () => {},
    texSubImage2D: (...args: unknown[]) => {
      if (args.length >= 9) {
        const [, , , , w, h, format, type] = args
        if (typeof w === 'number' && typeof h === 'number' && typeof format === 'number' && typeof type === 'number') record(w * h * texelBytes(format, type))
      }
    },
    texParameteri: () => {},
    pixelStorei: () => {},
    createShader: () => make('shader'),
    shaderSource: () => {},
    compileShader: () => {
      if (log.loseOnCompile) contextLost = true
    },
    getShaderParameter: () => !contextLost,
    getShaderInfoLog: () => '',
    deleteShader: (s) => drop('shader', s),
    createProgram: () => make('program'),
    attachShader: () => {},
    detachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => !contextLost,
    getProgramInfoLog: () => '',
    deleteProgram: (p) => drop('program', p),
    useProgram: () => {},
    getUniformLocation: (_program, name) => ({ name }),
    uniform1i: (location, value) => {
      if ((location as { name?: string } | null)?.name === 'uMarkStart') markStart = value
    },
    uniform1f: () => {},
    uniform2f: () => {},
    uniform2i: () => {},
    createVertexArray: () => make('vertexArray'),
    deleteVertexArray: (v) => drop('vertexArray', v),
    bindVertexArray: () => {},
    viewport: (...args: number[]) => {
      log.viewports.push(args)
    },
    clearColor: () => {},
    clear: () => {},
    enable: () => {},
    disable: () => {},
    blendFunc: () => {},
    drawArraysInstanced: (_mode, _first, _vertices, marks) => {
      log.draws.push([markStart, marks])
    },
    readPixels: () => {},
  }
  return { gl, log }
}

// ---------------------------------------------------------------------------------------------
// Scenes written by hand from the layouts in scene.ts.
// ---------------------------------------------------------------------------------------------

function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

interface SceneParts {
  marks: number
  fields?: Uint32Array
  blocks?: SceneBlock[]
}

function makeScene({ marks, fields = new Uint32Array(0), blocks = [] }: SceneParts): Scene {
  const boxes = new Uint8Array(BOX_LIMIT * BOX_STRIDE).fill(0)
  for (let b = 0; b < BOX_LIMIT; b++) {
    boxes[b * BOX_STRIDE] = NONE8
    boxes[b * BOX_STRIDE + 1] = NONE8
  }
  const markF = new Float32Array(marks * MARK_F_STRIDE)
  const markI = new Uint32Array(marks * MARK_I_STRIDE)
  for (let m = 0; m < marks; m++) {
    markF.set([0.1, 0.1, 0.5, 0.5], m * MARK_F_STRIDE)
    markI[m * MARK_I_STRIDE] = packHead(MARK.RECT, 0, NONE8, 0)
    markI[m * MARK_I_STRIDE + 1] = packStyle(0, NONE8, NONE8)
  }
  return {
    boxes,
    scales: new Float64Array(0),
    palette: new Float32Array([0.2, 0.4, 0.6, 1, 1, 0, 0, 1]),
    ramps: new Float32Array([0, 2, -1, -1, 0, 0, 0, 1]),
    markF, markI, markId: new Uint32Array(marks), markCount: marks,
    fields, blocks, font: 0,
    images: new Uint32Array(0),
    runs: new Uint32Array(0),
    strings: new Uint8Array(0),
    semantic: new Uint32Array(0),
    semanticValues: new Float64Array(0),
    hitF: new Float32Array(0),
    hitI: new Uint32Array(0),
  }
}

/** Arrays of a small span field and a grid, by reference, as a kit hands them over. */
function fieldArrays(seed: number) {
  const random = seeded(seed)
  const n = 40
  const starts = new Uint32Array(n)
  const meta = new Uint32Array(n)
  let t = 0
  for (let j = 0; j < n; j++) {
    starts[j] = t
    const d = 1 + Math.floor(random() * 50)
    meta[j] = (d << 8) | (j % 2)
    t += d
  }
  return {
    starts, meta,
    cum: new Uint32Array((Math.ceil(n / SPAN_CUM_STEP) + 1) * 2),
    rows: new Uint32Array([0, n, 0]),
    styles: new Float32Array([0, 1, 1, 1, 0, 0, 1, 60, 1, 0, 1, 60]),
    grid: new Float32Array([0, 0.5, 1, 0.25]),
  }
}

function fieldScene(arrays: ReturnType<typeof fieldArrays>, marks: number): Scene {
  const blocks: SceneBlock[] = [arrays.grid, arrays.starts, arrays.meta, arrays.cum, arrays.rows, arrays.styles]
  const fields = new Uint32Array(2 * FIELD_STRIDE)
  fields.set([FIELD_GRID, 0, 0, 2, 2, 0], 0)
  fields.set([FIELD_SPANS, 0, 1, 2, 3, 4, 5, 2, 2, SPAN_CUM_STEP, 0, 1], FIELD_STRIDE)
  const scene = makeScene({ marks, fields, blocks })
  scene.markI[MARK_I_STRIDE] = packHead(MARK.FIELD, 0, NONE8, 0)
  return scene
}

function placed(scene: Scene, x: number): PlotPlacement {
  const p = createPlacement(scene)
  p.x = x
  p.width = 80
  p.height = 40
  p.boxes.set([0, 0, 80, 40], 0)
  return p
}

const font: Font = {
  id: 0, faceCount: 1, glyphCount: 1,
  weights: new Int32Array([400]),
  metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
  mapCodes: new Uint32Array([65]), mapGlyphs: new Uint16Array([0]),
  advance: new Float32Array([0.6]),
  kernStart: new Uint32Array([0, 0]), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
  bbox: new Float32Array([0.1, 0, 0.6, 0.5]),
  bands: new Uint32Array(16),
  segments: new Float32Array(0),
  curveIndex: new Uint32Array([0, 0]), curves: new Float32Array(0),
}

const ROW_BYTES = ROW_TEXELS * 16
const ROW_UNITS: number[] = [UNIT.ROW_F, UNIT.ROW_I]
const BLOCK_UNITS: number[] = [UNIT.BLOCK_U, UNIT.BLOCK_F]

describe('WebGL backend ownership', () => {
  it('returns to the same bytes and objects over 1000 plot lives, and dispose deletes everything once', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    backend.setFont(font)
    const order = new Int32Array([0])
    const cycle = (k: number): void => {
      const arrays = fieldArrays(k)
      const scene = fieldScene(arrays, 30 + (k % 7))
      const slot = backend.createPlot()
      backend.setScene(slot, 0, scene)
      backend.setPlacement(slot, placed(scene, k % 13))
      order[0] = slot
      backend.draw(order, 1, k, [1, 1, 1, 1])
      backend.destroyPlot(slot)
    }
    cycle(0)
    const baseline = backend.stats()
    for (let k = 1; k <= 1000; k++) cycle(k)
    const after = backend.stats()
    expect(after.bytes).toBe(baseline.bytes)
    expect(after.textures).toBe(baseline.textures)
    expect(after.buffers).toBe(baseline.buffers)
    expect(after.programs).toBe(1)
    backend.dispose()
    for (const kind of ['texture', 'shader', 'program', 'vertexArray'] as const) {
      expect(log.created[kind] - log.deleted[kind], kind).toBe(0)
    }
    expect(log.doubleDeletes).toBe(0)
    expect(log.live.size).toBe(0)
  })

  it('grows the mark arena and keeps every plot drawable, then frees it all', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    const small = backend.createPlot()
    const big = backend.createPlot()
    const a = makeScene({ marks: 100 })
    const b = makeScene({ marks: 5000 })
    backend.setScene(small, 0, a)
    backend.setPlacement(small, placed(a, 0))
    backend.setScene(big, 0, b)
    backend.setPlacement(big, placed(b, 0))
    log.reset()
    backend.draw(new Int32Array([small, big]), 2, 0, [0, 0, 0, 0])
    expect(log.draws).toEqual([[0, 5100]])
    backend.destroyPlot(small)
    backend.destroyPlot(big)
    backend.dispose()
    expect(log.live.size).toBe(0)
    expect(log.doubleDeletes).toBe(0)
  })
})

describe('WebGL backend blocks', () => {
  it('uploads a block named by two scenes once and frees it when both are gone', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    const arrays = fieldArrays(7)
    const blockBytes = (arrays.starts.length + arrays.meta.length + arrays.cum.length + arrays.rows.length + arrays.styles.length + arrays.grid.length) * 4
    const one = backend.createPlot()
    const two = backend.createPlot()
    log.reset()
    backend.setScene(one, 0, fieldScene(arrays, 3))
    expect(log.uploaded(BLOCK_UNITS)).toBe(blockBytes)
    log.reset()
    backend.setScene(two, 0, fieldScene(arrays, 5))
    expect(log.uploaded(BLOCK_UNITS)).toBe(0)

    // A re-emit that passes the same arrays uploads no block.
    log.reset()
    backend.setScene(one, 0, fieldScene(arrays, 4))
    expect(log.uploaded(BLOCK_UNITS)).toBe(0)

    // Still held by the second plot.
    backend.destroyPlot(one)
    const three = backend.createPlot()
    log.reset()
    backend.setScene(three, 0, fieldScene(arrays, 2))
    expect(log.uploaded(BLOCK_UNITS)).toBe(0)

    // Gone with the last scene: the next use uploads again.
    backend.destroyPlot(two)
    backend.destroyPlot(three)
    const four = backend.createPlot()
    log.reset()
    backend.setScene(four, 0, fieldScene(arrays, 2))
    expect(log.uploaded(BLOCK_UNITS)).toBe(blockBytes)
    backend.dispose()
  })
})

describe('WebGL backend frames', () => {
  it('a placement frame uploads only parameter rows and three plots draw in one call', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    const scenes = [makeScene({ marks: 12 }), makeScene({ marks: 30 }), makeScene({ marks: 7 })]
    const slots = scenes.map((scene) => {
      const slot = backend.createPlot()
      backend.setScene(slot, 0, scene)
      return slot
    })
    const placements = scenes.map((scene, k) => placed(scene, k * 20))
    slots.forEach((slot, k) => backend.setPlacement(slot, placements[k]))
    const order = new Int32Array(slots)
    backend.draw(order, 3, 0, [1, 1, 1, 1])

    // A pan: the origins change, nothing else. Uploaded at the draw: one span of float rows over
    // the three main rows (0, 2, 4), no integer row, no overlay row past the last plot.
    log.reset()
    slots.forEach((slot, k) => {
      placements[k].x += 0.37
      backend.setOrigin(slot, placements[k].x, placements[k].y)
    })
    expect(log.uploaded()).toBe(0)
    backend.draw(order, 3, 16, [1, 1, 1, 1])
    const panBytes = 5 * ROW_BYTES
    expect(log.uploaded()).toBe(log.uploaded([UNIT.ROW_F]))
    expect(log.uploaded()).toBe(panBytes)
    expect(log.uploadCalls.get(UNIT.ROW_F)).toBe(1)
    expect(backend.stats().uploaded).toBe(panBytes)
    expect(log.draws).toEqual([[0, 49]])
    expect(backend.stats().drawCalls).toBe(1)

    // A zoom: whole placements, still only the float rows, in one call; integers did not change.
    log.reset()
    slots.forEach((slot, k) => {
      placements[k].contentScale = 0.9
      backend.setPlacement(slot, placements[k])
    })
    backend.draw(order, 3, 24, [1, 1, 1, 1])
    expect(log.uploaded()).toBe(log.uploaded(ROW_UNITS))
    expect(log.uploaded(ROW_UNITS)).toBe(panBytes)
    expect(log.uploadCalls.get(UNIT.ROW_F)).toBe(1)
    expect(log.uploadCalls.get(UNIT.ROW_I) ?? 0).toBe(0)
    // A running fade: a later clock, no upload.
    log.reset()
    backend.draw(order, 3, 32, [1, 1, 1, 1])
    expect(log.uploaded()).toBe(0)
    console.log(`pan frame of 3 plots: ${panBytes} bytes in 1 upload, 1 draw call`)
    backend.dispose()
  })

  it('splits runs where ranges are not consecutive and draws overlays after their main layer', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    const a = backend.createPlot()
    const b = backend.createPlot()
    const sa = makeScene({ marks: 10 })
    const sb = makeScene({ marks: 5 })
    const so = makeScene({ marks: 3 })
    backend.setScene(a, 0, sa)
    backend.setScene(b, 0, sb)
    backend.setScene(a, 1, so)
    log.reset()
    backend.draw(new Int32Array([a, b]), 2, 0, [0, 0, 0, 0])
    // a main [0,10), a overlay [15,18), b main [10,15).
    expect(log.draws).toEqual([[0, 10], [15, 3], [10, 5]])
    log.reset()
    backend.draw(new Int32Array([b, a]), 2, 0, [0, 0, 0, 0])
    expect(log.draws).toEqual([[10, 5], [0, 10], [15, 3]])
    backend.dispose()
  })

  it('sizes the canvas, keeps it within maxSize and reports the buffer the context gave', () => {
    const { gl, log } = fakeGL(96, 64, { maxTexture: 6000, bufferLimit: 150 })
    const backend = createBackend(gl)
    expect(backend.maxSize).toBe(6000)
    const out = new Int32Array(2)
    backend.resize(200, 100, out)
    expect([gl.canvas.width, gl.canvas.height]).toEqual([200, 100])
    expect(Array.from(out)).toEqual([150, 100])
    expect(log.viewports.at(-1)).toEqual([0, 0, 150, 100])
    backend.resize(9000, 120.4, out)
    expect([gl.canvas.width, gl.canvas.height]).toEqual([6000, 120])
    backend.dispose()
    const wide = createBackend(fakeGL(96, 64, { maxTexture: 32768 }).gl)
    expect(wide.maxSize).toBe(8192)
    wide.dispose()
  })
})

describe('WebGL backend limits', () => {
  it('refuses a GPU whose textures are narrower than the arenas', () => {
    expect(() => createBackend(fakeGL(96, 64, { maxTexture: 2048 }).gl)).toThrow(/4096/)
  })

  it('fails with a RangeError naming what is past MAX_TEXTURE_SIZE, and stays usable', () => {
    const { gl } = fakeGL(96, 64, { maxTexture: 4096 })
    const backend = createBackend(gl)
    // Two rows per slot: 2048 slots fill 4096 rows.
    for (let k = 0; k < 2048; k++) backend.createPlot()
    expect(() => backend.createPlot()).toThrow(RangeError)
    expect(() => backend.createPlot()).toThrow(/plot parameter rows.*4096/)
    const scene = makeScene({ marks: 4 })
    backend.setScene(5, 0, scene)
    expect(() => backend.setImage(5, 0, { width: 5000, height: 1, data: new Uint8Array(5000 * 4) })).toThrow(/image.*5000 by 1/)
    backend.setImage(5, 0, { width: 4, height: 4, data: new Uint8Array(64) })
    backend.setPlacement(5, placed(scene, 0))
    backend.draw(new Int32Array([5]), 1, 0, [0, 0, 0, 0])
    expect(backend.stats().drawCalls).toBe(1)
    backend.dispose()
  })
})

describe('WebGL backend arenas', () => {
  it('shrink back to the baseline once a large scene and many plots are gone', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    backend.setFont(font)
    const small = makeScene({ marks: 30 })
    const keep = backend.createPlot()
    backend.setScene(keep, 0, small)
    backend.setPlacement(keep, placed(small, 0))
    backend.draw(new Int32Array([keep]), 1, 0, [0, 0, 0, 0])
    const baseline = backend.stats()

    const arrays = fieldArrays(9)
    arrays.grid = new Float32Array(70_000).fill(0.5)
    const big: Scene = { ...fieldScene(arrays, 20_000), palette: new Float32Array(6000 * 4).fill(1) }
    const others = Array.from({ length: 40 }, () => backend.createPlot())
    const slot = others[others.length - 1]
    backend.setScene(slot, 0, big)
    backend.setPlacement(slot, placed(big, 0))
    log.reset()
    backend.draw(new Int32Array([keep, slot]), 2, 0, [0, 0, 0, 0])
    // Packed after the growth: the kept plot first, then the large one, in one call.
    expect(log.draws).toEqual([[0, 20_030]])
    const peak = backend.stats()
    expect(peak.bytes).toBeGreaterThan(baseline.bytes * 4)

    backend.setScene(slot, 0, null)
    for (const s of others) backend.destroyPlot(s)
    const after = backend.stats()
    expect(after.bytes).toBe(baseline.bytes)
    expect(after.textures).toBe(baseline.textures)
    log.reset()
    backend.draw(new Int32Array([keep]), 1, 0, [0, 0, 0, 0])
    expect(log.draws).toEqual([[0, 30]])
    console.log(`arenas: baseline ${baseline.bytes} bytes, peak ${peak.bytes}, after ${after.bytes}`)
    backend.dispose()
    expect(log.live.size).toBe(0)
    expect(log.doubleDeletes).toBe(0)
  })
})

describe('WebGL backend context loss', () => {
  it('is lost, not broken, when the context is lost before or while it builds', () => {
    const before = fakeGL()
    before.log.lose(true)
    const early = createBackend(before.gl)
    expect(early.lost).toBe(true)
    expect(before.log.created.program).toBe(0)
    before.log.lose(false)
    early.contextRestored()
    expect(early.lost).toBe(false)
    expect(early.stats().programs).toBe(1)
    early.dispose()

    const during = fakeGL()
    during.log.loseOnCompile = true
    const backend = createBackend(during.gl)
    expect(backend.lost).toBe(true)
    expect(backend.stats().textures).toBe(0)
    // Lost again during a restore: still lost, no throw.
    expect(() => backend.contextRestored()).not.toThrow()
    expect(backend.lost).toBe(true)
    during.log.loseOnCompile = false
    during.log.lose(false)
    backend.contextRestored()
    expect(backend.lost).toBe(false)
    backend.dispose()
  })

  it('forgets without deleting, does nothing while lost and builds everything again on restore', () => {
    const { gl, log } = fakeGL()
    const backend = createBackend(gl)
    backend.setFont(font)
    const arrays = fieldArrays(3)
    const scene = fieldScene(arrays, 20)
    const slot = backend.createPlot()
    backend.setScene(slot, 0, scene)
    backend.setPlacement(slot, placed(scene, 2))
    backend.draw(new Int32Array([slot]), 1, 0, [0, 0, 0, 0])
    const before = backend.stats()
    const deletes = { ...log.deleted }
    const programs = log.created.program

    backend.contextLost()
    expect(backend.lost).toBe(true)
    expect(log.deleted).toEqual(deletes)
    log.reset()
    backend.setScene(slot, 0, scene)
    backend.draw(new Int32Array([slot]), 1, 0, [0, 0, 0, 0])
    expect(log.draws).toEqual([])
    expect(log.uploaded()).toBe(0)
    expect(backend.stats().textures).toBe(0)

    backend.contextRestored()
    expect(backend.lost).toBe(false)
    expect(log.created.program).toBe(programs + 1)
    backend.setFont(font)
    backend.setScene(slot, 0, scene)
    backend.setPlacement(slot, placed(scene, 2))
    log.reset()
    backend.draw(new Int32Array([slot]), 1, 0, [0, 0, 0, 0])
    expect(log.draws).toEqual([[0, 20]])
    const after = backend.stats()
    expect(after.bytes).toBe(before.bytes)
    expect(after.textures).toBe(before.textures)
    expect(after.programs).toBe(1)
    // Handles of the lost context are never deleted; the restored ones are, once.
    backend.dispose()
    expect(log.doubleDeletes).toBe(0)
  })
})

describe('WebGL shaders', () => {
  it('compute positions without rounding', () => {
    // The vertex shader's own code computes every position; it uses none of these at all. The
    // header it shares with the fragment shader is held to the fragment rule below.
    const shared = new Set(FRAGMENT_SHADER.split('\n'))
    for (const line of VERTEX_SHADER.split('\n')) {
      if (!shared.has(line)) expect(line, line).not.toMatch(/\b(floor|round|roundEven|ceil|fract|trunc|mod)\s*\(/)
    }
    // The fragment shader floors only band, cell, dash, ramp, segment and angle arithmetic, never a pixel coordinate.
    for (const line of FRAGMENT_SHADER.split('\n')) {
      if (!/\b(floor|round|roundEven|ceil|fract|trunc)\s*\(/.test(line)) continue
      expect(line, line).not.toMatch(/\b(round|roundEven|ceil|fract|trunc)\s*\(/)
      expect(line, line).not.toMatch(/floor\s*\(\s*(px|py|gl_FragCoord|vRect|pos)\b/)
    }
    expect(FRAGMENT_SHADER).toContain('gl_FragCoord.x')
  })
})
