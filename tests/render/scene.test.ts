import { describe, expect, it } from 'vitest'
import { createSceneBuilder } from '../../src/lib/render/build/builder'
import { encodeScene, openScene, openStill, validateScene } from '../../src/lib/render/build/codec'
import type { Font, GlyphRun, Typesetter } from '../../src/lib/render/font'
import { createPlacement, markPoints, tickOf } from '../../src/lib/render/placement'
import {
  BOX_STRIDE, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, GRID_SMOOTH, HEAD, SPAN_WEIGHT_STEPS, SPANS_ROW_COUNT, SPANS_STYLE_BITS, HIT_F_STRIDE, MARK, MARK_F_STRIDE, MARK_GROW, MARK_I_STRIDE,
  MARK_ROUND_CAPS, MARK_SOFT_CLIP, MARK_TIMED, NONE32, NONE8, O0X, O0Y, O1X, O1Y, P0, P1, P2, ROLE, RUN_BYTES,
  RUN_FACE, RUN_FIRST_MARK, RUN_GLYPHS, RUN_ID, RUN_STRIDE, RUN_STRING, SCENE_MAGIC, SECTION_ALIGN, SECTION_ENTRY_BYTES,
  SCENE_HEADER_BYTES, SEM_BOX, SEM_FIRST_MARK, SEM_ID, SEM_MARKS, SEM_ROLE, SEM_RUN, SEMANTIC_STRIDE, STYLE, T0, T1,
  U0X, U0Y, U1X, U1Y, X0, X1, Y0, Y1, headBox, headClip, headFlags, headKind, packStyle, stylePalette, styleFade,
  styleTurn, type Scene, type SceneBuilder,
} from '../../src/lib/render/scene'

// Fake font: glyph index = code point (capped), advance 0.5 em for every glyph, 0.25 for a space.
// It normalises to NFC as a Typesetter must (font.ts).
const GLYPHS = 1024
function fakeTypesetter(): Typesetter {
  const bbox = new Float32Array(GLYPHS * 4)
  for (let g = 0; g < GLYPHS; g++) {
    if (g === 32) continue
    bbox[g * 4 + 2] = 0.4
    bbox[g * 4 + 3] = 0.7
  }
  const font: Font = {
    id: 0x1234abcd, faceCount: 1, glyphCount: GLYPHS, weights: new Int32Array([400]), metrics: new Float32Array(4),
    mapCodes: new Uint32Array(0), mapGlyphs: new Uint16Array(0), advance: new Float32Array(GLYPHS),
    kernStart: new Uint32Array(2), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0), bbox,
    bands: new Uint32Array(0), segments: new Float32Array(0), curveIndex: new Uint32Array(GLYPHS + 1), curves: new Float32Array(0),
  }
  const adv = (cp: number) => (cp === 32 ? 0.25 : 0.5)
  return {
    font,
    measure(text) {
      let w = 0
      for (const ch of text.normalize('NFC')) w += adv(ch.codePointAt(0) ?? 0)
      return w
    },
    shape(text, _face, run: GlyphRun) {
      let pen = 0
      let n = 0
      for (const ch of text.normalize('NFC')) {
        if (n >= run.glyphs.length) break
        const cp = ch.codePointAt(0) ?? 0
        run.glyphs[n] = Math.min(cp, GLYPHS - 1)
        run.pens[n] = pen
        pen += adv(cp)
        n++
      }
      run.count = n
      run.missing = 0
      return pen
    },
  }
}

const F = (s: Scene, m: number, k: number) => s.markF[m * MARK_F_STRIDE + k]
const W = SPAN_WEIGHT_STEPS
const I = (s: Scene, m: number, k: number) => s.markI[m * MARK_I_STRIDE + k]

/** A scene touching every section. */
function fullScene(): Scene {
  const b = createSceneBuilder(fakeTypesetter())
  b.scale(0, 1000, 4, 1000, 500)
  b.box(1, ROLE.DATA, 0, NONE8)
  const c = b.color(0.1, 0.2, 0.3, 1)
  b.colors(new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1]))
  const ramp = b.ramp(1, 3, 0, 10)
  const grid = b.grid(new Float32Array([1, 2, 3, 4, 5, 6]), 3, 2, ramp, GRID_SMOOTH)
  const span = b.spans({
    starts: new Uint32Array([0, 10, 30]), meta: new Uint32Array([(10 << 2) | 0, (5 << 2) | 1, (20 << 2) | 0]),
    cum: new Uint32Array(8), rows: new Uint32Array([0, 3, 0, 0, 2]), slotLists: new Uint32Array([0, 1]),
    styles: new Float32Array([0, 1, 1, 1, 0, 0, 1, W, 1, 0, 1, W]), styleCount: 2, slotCount: 2, styleBits: 2, cumStep: 8,
  }, 1)
  const slot = b.image(64, 32)
  b.begin(ROLE.PLOT, 7)
  b.rect(0, 0, 0, 1, 1, 0, 0, 0, 0, c)
  b.begin(ROLE.TICK, 8, 1250)
  b.label('Ab c', 0, 12, 0, 0.5, 1, 0, 4, c, 0.5)
  b.end()
  b.disc(1, 1100, 0.5, 0, 0, 3, c)
  b.gridMark(0, 0, 0, 1, 1, 0, 0, 0, 0, grid)
  b.spanRow(1, 0, 0, 1, 0.2, 0, 0, 0, 0, span, 0, 1000, 1030)
  b.picture(0, 0, 0, 1, 1, 0, 0, 0, 0, slot)
  b.end()
  b.region(ROLE.LEGEND_ENTRY, 3, 0, 0, 0, 0.5, 0.5, 1, 2, 3, 4)
  return b.finish()
}

describe('scene builder', () => {
  it('writes every field of each mark kind', () => {
    const b = createSceneBuilder(fakeTypesetter())
    const c = b.color(1, 1, 1, 1)
    const r = b.rect(2, 0.1, 0.2, 0.3, 0.4, 1, 2, 3, 4, c, 5, 6)
    const d = b.disc(2, 0.5, 0.6, 7, 8, 9, c, 1.5)
    const l = b.line(2, 0, 0, 1, 1, 1, 2, 3, 4, 2.5, c, 3, 2, true)
    const t = b.triangle(2, 0, 0, 1, 1, 0, 0, 0, 0, 3, c)
    const sh = b.shadow(2, 0, 0, 1, 1, 0, 0, 0, 0, 4.5, c)
    b.color(0, 0, 0, 1)
    const ramp = b.ramp(0, 2, 0, 1)
    const fi = b.grid(new Float32Array(4), 2, 2, ramp)
    const g = b.gridMark(2, 0, 0, 1, 1, 0, 0, 0, 0, fi)
    const slot = b.image(10, 10)
    const im = b.picture(2, 0, 0, 1, 1, 0, 0, 0, 0, slot)
    b.label('x', 0, 10, 2, 0.25, 0.75, 1, 2, c)
    const s = b.finish()
    expect([r, d, l, t, sh, g, im]).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(s.markCount).toBe(8)
    expect([F(s, r, U0X), F(s, r, U0Y), F(s, r, U1X), F(s, r, U1Y)]).toEqual([0.1, 0.2, 0.3, 0.4].map(Math.fround))
    expect([F(s, r, O0X), F(s, r, O0Y), F(s, r, O1X), F(s, r, O1Y), F(s, r, P0), F(s, r, P1)]).toEqual([1, 2, 3, 4, 5, 6])
    expect(headKind(I(s, r, HEAD))).toBe(MARK.RECT)
    expect(headBox(I(s, r, HEAD))).toBe(2)
    expect(headClip(I(s, r, HEAD))).toBe(NONE8)
    expect(I(s, r, STYLE)).toBe(packStyle(c, NONE8, NONE8))
    expect(headKind(I(s, d, HEAD))).toBe(MARK.DISC)
    expect([F(s, d, U0X), F(s, d, O0X), F(s, d, O0Y), F(s, d, P0), F(s, d, P1)]).toEqual([0.5, 7, 8, 9, 1.5])
    expect(headKind(I(s, l, HEAD))).toBe(MARK.LINE)
    expect(headFlags(I(s, l, HEAD))).toBe(MARK_ROUND_CAPS)
    expect([F(s, l, P0), F(s, l, P1), F(s, l, P2)]).toEqual([2.5, 3, 2])
    expect(headKind(I(s, t, HEAD))).toBe(MARK.TRIANGLE)
    expect(F(s, t, P0)).toBe(3)
    expect(headKind(I(s, sh, HEAD))).toBe(MARK.SHADOW)
    expect(F(s, sh, P0)).toBe(4.5)
    expect(headKind(I(s, g, HEAD))).toBe(MARK.FIELD)
    expect(F(s, g, P0)).toBe(fi)
    expect(s.fields[fi * FIELD_STRIDE]).toBe(FIELD_GRID)
    expect(headKind(I(s, im, HEAD))).toBe(MARK.IMAGE)
    expect(F(s, im, P0)).toBe(slot)
    expect(Array.from(s.images)).toEqual([10, 10])
    const gl = 7
    expect(headKind(I(s, gl, HEAD))).toBe(MARK.GLYPH)
    expect([F(s, gl, U0X), F(s, gl, U0Y), F(s, gl, O0X), F(s, gl, O0Y), F(s, gl, P0), F(s, gl, P1)]).toEqual([0.25, 0.75, 1, 2, 120, 10])
    expect(validateScene(s)).toEqual([])
  })

  it('stores ticks on scaled axes and places them exactly', () => {
    const b = createSceneBuilder(fakeTypesetter())
    b.scale(0, 1000, 16, 1000, 2000)
    b.scale(1, 0, 100, 100, -100)
    b.box(1, ROLE.DATA, 0, 1)
    const c = b.color(0, 0, 0, 1)
    b.rect(1, 1500.3, 25, 2500, 75, 1, 2, 3, 4, c)
    const s = b.finish()
    expect(I(s, 0, X0)).toBe(tickOf(s, 0, 1500.3))
    expect(I(s, 0, X1)).toBe(tickOf(s, 0, 2500))
    expect(I(s, 0, Y0)).toBe(tickOf(s, 1, 25))
    expect(F(s, 0, U0X)).toBe(0)
    const p = createPlacement(s)
    p.x = 10
    p.y = 20
    p.contentScale = 2
    p.boxes.set([5, 6, 400, 300], 1 * BOX_STRIDE)
    const out = new Float64Array(4)
    markPoints(s, p, 0, out)
    const tx = (v: number) => 15 + ((Math.round((v - 1000) * 16) / 16 + 1000 - 1000) / 2000) * 400
    expect(out[0]).toBeCloseTo(tx(1500.3) + 2, 9)
    expect(out[1]).toBeCloseTo(26 + ((25 - 100) / -100) * 300 + 4, 9)
    expect(out[2]).toBeCloseTo(tx(2500) + 6, 9)
    expect(out[3]).toBeCloseTo(26 + ((75 - 100) / -100) * 300 + 8, 9)
    // Pan by a fraction of a tick.
    p.view[0] = 1000 + 0.3 / 16
    markPoints(s, p, 0, out)
    const t0 = Math.round(500.3 * 16)
    expect(out[0]).toBeCloseTo(15 + ((t0 - 0.3) / (2000 * 16)) * 400 + 2, 9)
    expect(() => b.finish()).not.toThrow()
  })

  it('throws on ticks out of range or an undeclared scale', () => {
    const b = createSceneBuilder(fakeTypesetter())
    b.box(1, ROLE.DATA, 0, NONE8)
    expect(() => b.rect(1, 0, 0, 1, 1, 0, 0, 0, 0, 0)).toThrow(RangeError)
    b.scale(0, 100, 1, 0, 1)
    expect(() => b.rect(1, 50, 0, 1, 1, 0, 0, 0, 0, 0)).toThrow(RangeError)
    const b2 = createSceneBuilder(fakeTypesetter())
    expect(() => b2.spanRow(0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1)).toThrow(RangeError)
  })

  it('label writes inked glyphs, pens, alignment, turn and run', () => {
    for (const align of [0, 0.5, 1]) {
      const b = createSceneBuilder(fakeTypesetter())
      const w = b.label('ab cd', 0, 10, 0, 0, 0, 0, 0, 0, align)
      const s = b.finish()
      expect(s.markCount).toBe(4)
      expect(w).toBe((0.5 * 4 + 0.25) * 10)
      const pens = [0, 0.5, 1.25, 1.75]
      const widthEm = 2.25
      for (let k = 0; k < 4; k++) {
        expect(F(s, k, O1X)).toBeCloseTo((pens[k] - align * widthEm) * 10, 5)
        expect(F(s, k, O1Y)).toBe(0)
        expect(styleTurn(I(s, k, STYLE))).toBe(NONE8)
      }
      expect(s.runs[RUN_FIRST_MARK]).toBe(0)
      expect(s.runs[RUN_GLYPHS]).toBe(4)
    }
    const b = createSceneBuilder(fakeTypesetter())
    b.id(42)
    const nfd = 'Café ž'
    b.label(nfd, 0, 8, 0, 0, 0, 0, 0, 0, 0.5, 3)
    const s = b.finish()
    expect(styleTurn(I(s, 0, STYLE))).toBe(3)
    expect(F(s, 1, O1X)).toBeCloseTo(0.5 * 8, 5)
    expect(F(s, 1, O1Y)).toBeCloseTo(-0.5 * (5 * 0.5 + 0.25) * 8, 5)
    const str = new TextDecoder().decode(s.strings.subarray(s.runs[RUN_STRING], s.runs[RUN_STRING] + s.runs[RUN_BYTES]))
    // The run's text as the kit gave it; the typesetter normalised it for shaping.
    expect(str).toBe(nfd)
    expect(s.runs[RUN_ID]).toBe(42)
    expect(s.runs[RUN_FACE]).toBe(0)
    expect(s.runs.length).toBe(RUN_STRIDE)
    // Longer than the initial glyph run capacity.
    const b2 = createSceneBuilder(fakeTypesetter())
    const long = 'x'.repeat(500)
    expect(b2.label(long, 0, 1, 0, 0, 0, 0, 0, 0)).toBe(250)
    expect(b2.finish().markCount).toBe(500)
  })

  it('setters apply to exactly the following marks', () => {
    const b = createSceneBuilder(fakeTypesetter())
    b.rect(0, 0, 0, 1, 1, 0, 0, 0, 0, 0)
    b.fade(20)
    b.clip(3, true)
    b.id(9)
    b.during(100, 250.5, true)
    b.disc(0, 0, 0, 0, 0, 1, 0)
    b.plain()
    b.rect(0, 0, 0, 1, 1, 0, 0, 0, 0, 0)
    b.clip(4)
    b.rect(0, 0, 0, 1, 1, 0, 0, 0, 0, 0)
    const s = b.finish()
    expect(I(s, 0, STYLE)).toBe(packStyle(0, NONE8, NONE8))
    expect(headFlags(I(s, 0, HEAD))).toBe(0)
    expect(s.markId[0]).toBe(0)
    expect(styleFade(I(s, 1, STYLE))).toBe(20)
    expect(headClip(I(s, 1, HEAD))).toBe(3)
    expect(headFlags(I(s, 1, HEAD))).toBe(MARK_SOFT_CLIP | MARK_TIMED | MARK_GROW)
    expect(s.markId[1]).toBe(9)
    expect([I(s, 1, T0), I(s, 1, T1)]).toEqual([1600, Math.round(250.5 * 16)])
    expect(styleFade(I(s, 2, STYLE))).toBe(NONE8)
    expect(headClip(I(s, 2, HEAD))).toBe(NONE8)
    expect(headFlags(I(s, 2, HEAD))).toBe(0)
    expect([I(s, 2, T0), I(s, 2, T1), s.markId[2]]).toEqual([0, 0, 0])
    expect(headClip(I(s, 3, HEAD))).toBe(4)
    expect(headFlags(I(s, 3, HEAD))).toBe(0)
    expect(stylePalette(I(s, 3, STYLE))).toBe(0)
  })

  it('semantic nesting and regions', () => {
    const s = fullScene()
    const e = (k: number, f: number) => s.semantic[k * SEMANTIC_STRIDE + f]
    expect(s.semantic.length).toBe(2 * SEMANTIC_STRIDE)
    expect([e(0, SEM_ROLE), e(0, SEM_ID), e(0, SEM_FIRST_MARK), e(0, SEM_MARKS), e(0, SEM_RUN), e(0, SEM_BOX)]).toEqual([ROLE.PLOT, 7, 0, 8, 0, 0])
    expect([e(1, SEM_ROLE), e(1, SEM_ID), e(1, SEM_FIRST_MARK), e(1, SEM_MARKS), e(1, SEM_RUN), e(1, SEM_BOX)]).toEqual([ROLE.TICK, 8, 1, 3, 0, 0])
    expect(Number.isNaN(s.semanticValues[0])).toBe(true)
    expect(s.semanticValues[1]).toBe(1250)
    expect(Array.from(s.hitF)).toEqual([0, 0, 0.5, 0.5, 1, 2, 3, 4])
    expect(Array.from(s.hitI)).toEqual([3, 0, ROLE.LEGEND_ENTRY])
    expect(s.hitF.length).toBe(HIT_F_STRIDE)
    const b = createSceneBuilder(fakeTypesetter())
    b.begin(ROLE.AXIS_X)
    b.end()
    const empty = b.finish()
    expect(empty.semantic[SEM_RUN]).toBe(NONE32)
    expect(empty.semantic[SEM_MARKS]).toBe(0)
  })

  it('keeps blocks by identity', () => {
    const b = createSceneBuilder(fakeTypesetter())
    const values = new Float32Array(4)
    const r = b.ramp(0, 2, 0, 1)
    expect(b.block(values)).toBe(b.block(values))
    b.grid(values, 2, 2, r)
    const s = b.finish()
    expect(s.blocks.length).toBe(1)
    expect(s.blocks[0]).toBe(values)
  })

  it('span rows store tick intervals and the span field record', () => {
    const s = fullScene()
    const m = 6
    expect(headKind(I(s, m, HEAD))).toBe(MARK.FIELD)
    expect([I(s, m, X0), I(s, m, X1)]).toEqual([0, 120])
    expect(F(s, m, P1)).toBe(0)
    const f = F(s, m, P0) * FIELD_STRIDE
    expect(s.fields[f]).toBe(FIELD_SPANS)
    expect(s.fields[f + SPANS_ROW_COUNT]).toBe(1)
    expect(s.fields[f + SPANS_STYLE_BITS]).toBe(2)
    const empty = { starts: new Uint32Array(0), meta: new Uint32Array(0), cum: new Uint32Array(0), rows: new Uint32Array(0), slotLists: new Uint32Array(0), styles: new Float32Array(0), cumStep: 8 }
    // Looks and slots have no limit of their own: 300 looks in 9 style bits, 500 slots.
    expect(() => createSceneBuilder(fakeTypesetter()).spans({ ...empty, styleCount: 300, slotCount: 500, styleBits: 9 }, 0)).not.toThrow()
    // A look count needs its style bits.
    expect(() => createSceneBuilder(fakeTypesetter()).spans({ ...empty, styleCount: 300, slotCount: 1, styleBits: 8 }, 0)).toThrow(RangeError)
  })

  it('builds 100000 rects quickly', () => {
    const b: SceneBuilder = createSceneBuilder(fakeTypesetter())
    const c = b.color(0, 0, 0, 1)
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296)
    const t = performance.now()
    for (let k = 0; k < 100000; k++) b.rect(0, rnd(), rnd(), rnd(), rnd(), 0, 0, 0, 0, c)
    const s = b.finish()
    console.log(`100000 rects built in ${(performance.now() - t).toFixed(1)} ms`)
    expect(s.markCount).toBe(100000)
    expect(validateScene(s)).toEqual([])
  })
})

describe('scene codec', () => {
  function expectSame(a: Scene, b: Scene) {
    for (const key of ['boxes', 'scales', 'palette', 'ramps', 'markF', 'markI', 'markId', 'fields', 'images', 'runs', 'strings', 'semantic', 'semanticValues', 'hitF', 'hitI'] as const) {
      expect(Array.from(b[key]), key).toEqual(Array.from(a[key]))
    }
    expect(b.markCount).toBe(a.markCount)
    expect(b.blocks.length).toBe(a.blocks.length)
    a.blocks.forEach((blk, k) => {
      expect(b.blocks[k].constructor).toBe(blk.constructor)
      expect(Array.from(b.blocks[k])).toEqual(Array.from(blk))
    })
  }

  it('round-trips and writes the header exactly', () => {
    const scene = fullScene()
    expect(validateScene(scene)).toEqual([])
    const bytes = encodeScene(scene)
    const view = new DataView(bytes.buffer)
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('GPSC')
    expect(view.getUint32(0, true)).toBe(SCENE_MAGIC)
    expect(view.getUint32(4, true)).toBe(1)
    expect(view.getUint32(8, true)).toBe(bytes.byteLength)
    const count = view.getUint32(12, true)
    let last = 0
    for (let k = 0; k < count; k++) {
      const e = SCENE_HEADER_BYTES + k * SECTION_ENTRY_BYTES
      const kind = view.getUint32(e, true)
      expect(kind).toBeGreaterThan(last)
      last = kind
      expect(view.getUint32(e + 4, true) % SECTION_ALIGN).toBe(0)
    }
    const opened = openScene(bytes)
    expectSame(scene, opened)
    expect(opened.markF.buffer).toBe(bytes.buffer)
    expect(validateScene(opened)).toEqual([])
    for (const blk of opened.blocks) expect(blk.byteOffset % SECTION_ALIGN).toBe(0)
  })

  it('opens bytes at an odd offset by copying once', () => {
    const scene = fullScene()
    const bytes = encodeScene(scene)
    const big = new Uint8Array(bytes.length + 3)
    big.set(bytes, 3)
    const opened = openScene(big.subarray(3))
    expectSame(scene, opened)
    expect(opened.markF.buffer).not.toBe(big.buffer)
  })

  it('throws on bad magic and version', () => {
    const bytes = encodeScene(fullScene())
    const bad = bytes.slice()
    bad[0] = 0
    expect(() => openScene(bad)).toThrow(/magic/)
    const v = bytes.slice()
    new DataView(v.buffer).setUint32(4, 2, true)
    expect(() => openScene(v)).toThrow(/version/)
  })

  it('records the font identity and refuses flags it does not know', () => {
    const bytes = encodeScene(fullScene())
    const view = new DataView(bytes.buffer)
    expect(view.getUint32(16, true)).toBe(0)
    expect(view.getUint32(20, true)).toBe(0x1234abcd)
    expect(openScene(bytes).font).toBe(0x1234abcd)
    const flagged = bytes.slice()
    new DataView(flagged.buffer).setUint32(16, 0xff, true)
    expect(() => openScene(flagged)).toThrow(/flags ff/)
  })

  it('a still carries its placement, images included, and a scene without one is no still', () => {
    const scene = fullScene()
    const placement = createPlacement(scene)
    placement.x = 3.25
    placement.y = -1.5
    placement.width = 640.125
    placement.height = 200.5
    placement.contentScale = 1.75
    placement.opacity = 0.5
    placement.time = 1234.5
    placement.trail = Infinity
    placement.view[0] = 1010.25
    placement.view[1] = 37.5
    for (let k = 0; k < placement.boxes.length; k++) placement.boxes[k] = k * 0.37
    placement.channels[3] = 0.25
    placement.fades[5] = 0.75
    placement.palette[2] = 0.9
    placement.ramps[1] = 12
    placement.images[0] = { width: 2, height: 1, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }
    const bytes = encodeScene(scene, placement)
    const opened = openScene(bytes)
    expectSame(scene, opened)
    const back = openStill(bytes, opened)
    for (const key of ['x', 'y', 'width', 'height', 'contentScale', 'opacity', 'time', 'trail'] as const) expect(back[key], key).toBe(placement[key])
    for (const key of ['boxes', 'channels', 'fades', 'view', 'palette', 'ramps'] as const) expect(Array.from(back[key]), key).toEqual(Array.from(placement[key]))
    expect(back.images.length).toBe(1)
    expect(Array.from(back.images[0]?.data ?? [])).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(() => openStill(encodeScene(scene), opened)).toThrow(/not a still/)
    const wrong = createPlacement(scene)
    wrong.view = new Float64Array(4)
    expect(() => encodeScene(scene, wrong)).toThrow(/windows/)
  })

  it('names the fault of corrupted scenes', () => {
    const corrupt = (change: (s: Scene) => Scene, pattern: RegExp) => {
      const faults = validateScene(change(fullScene()))
      expect(faults.some((f) => pattern.test(f)), `${pattern} in ${faults.join('; ')}`).toBe(true)
    }
    const words = (s: Scene, m: number, k: number, v: number) => {
      const markI = s.markI.slice()
      markI[m * MARK_I_STRIDE + k] = v
      return { ...s, markI }
    }
    corrupt((s) => ({ ...s, markF: s.markF.subarray(0, s.markF.length - 1) }), /markF has/)
    corrupt((s) => ({ ...s, markId: s.markId.subarray(1) }), /mark planes disagree/)
    corrupt((s) => words(s, 0, HEAD, (I(s, 0, HEAD) & ~0xff00) | (20 << 8)), /names box 20/)
    corrupt((s) => words(s, 0, HEAD, (I(s, 0, HEAD) & ~0xff0000) | (30 << 16)), /clips to box 30/)
    corrupt((s) => words(s, 0, STYLE, packStyle(999, NONE8, NONE8)), /palette entry 999/)
    // Every fade channel below NONE8 exists (CHANNEL_COUNT is 255); a turn needs the next channel too.
    corrupt((s) => words(s, 0, STYLE, packStyle(0, NONE8, 254)), /turns by channel 254/)
    corrupt((s) => {
      const boxes = s.boxes.slice()
      boxes[1 * BOX_STRIDE] = 5
      return { ...s, boxes }
    }, /box 1 names scale 5/)
    corrupt((s) => {
      const markF = s.markF.slice()
      markF[0 * MARK_F_STRIDE + O0X] = NaN
      return { ...s, markF }
    }, /NaN/)
    corrupt((s) => {
      const runs = s.runs.slice()
      runs[RUN_FIRST_MARK] = 0
      return { ...s, runs }
    }, /not a glyph/)
    corrupt((s) => {
      const runs = s.runs.slice()
      runs[RUN_BYTES] = 999
      return { ...s, runs }
    }, /string range/)
    corrupt((s) => ({ ...s, blocks: [s.blocks[1], ...s.blocks.slice(1)] }), /grid field 0/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[1] = new Uint32Array([0, 5, 30])
      return { ...s, blocks }
    }, /not ascending or overlaps/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[2] = new Uint32Array([(10 << 2) | 3, (5 << 2) | 1, (20 << 2) | 0])
      return { ...s, blocks }
    }, /look 3 of 2/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[3] = new Uint32Array(1)
      return { ...s, blocks }
    }, /cumulative/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[4] = new Uint32Array(0)
      return { ...s, blocks }
    }, /rows table shorter/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[5] = new Float32Array([0, 1, 1, 1, 9, 0, 1, W, 1, 0, 1, W])
      return { ...s, blocks }
    }, /slot 9/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[5] = new Float32Array([0, 1, 1, 1, 0, 0, 1, W - 1, 1, 0, 1, W])
      return { ...s, blocks }
    }, /summing to 720719/)
    corrupt((s) => {
      const blocks = s.blocks.slice()
      blocks[6] = new Uint32Array([0])
      return { ...s, blocks }
    }, /slot list/)
    corrupt((s) => {
      const semantic = s.semantic.slice()
      semantic[SEM_MARKS] = 500
      return { ...s, semantic }
    }, /semantic entry 0/)
    corrupt((s) => {
      const hitI = s.hitI.slice()
      hitI[1] = 77
      return { ...s, hitI }
    }, /hit region 0/)
    corrupt((s) => {
      const markF = s.markF.slice()
      markF[7 * MARK_F_STRIDE + P0] = 9
      return { ...s, markF }
    }, /image slot 9/)
  })
})

void [O0Y, O1Y, U1X, U1Y, Y1]
