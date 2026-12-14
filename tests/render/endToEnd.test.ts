// The engine end to end in Node: the reference kit builds a scene from seeded input, the bytes are
// read back, placement runs at several sizes and content scales, the painter and the serializer
// render. Positions are followed from placement into pixels.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createSceneBuilder } from '$lib/render/build/builder'
import { encodeScene, openScene, validateScene } from '$lib/render/build/codec'
import { render } from '$lib/render/kit/render'
import { plotStill } from '$lib/render/kit/still'
import { BOX_AXIS, BOX_NAMES, BOX_ROWS, scarfRowsKit, type ScarfRowsInput } from '$lib/render/kits/scarfRows'
import { markOpacity, paint } from '$lib/render/paint/painter'
import { createPlacement, markPoints, steppedSize, type PlotPlacement } from '$lib/render/placement'
import {
  BOX_STRIDE, FIELD_SPANS, FIELD_STRIDE, HEAD, MARK, MARK_F_STRIDE, MARK_I_STRIDE, P0, P1, PALETTE_STRIDE, ROLE,
  RUN_FIRST_MARK, RUN_GLYPHS, RUN_STRIDE, SEM_ROLE, SEMANTIC_STRIDE, SPAN_PART_STRIDE, SPAN_ROW_STRIDE,
  SPANS_STYLE_BITS, SPANS_META, SPANS_PALETTE_BASE, SPANS_ROWS, SPANS_STARTS, SPANS_STYLE_COUNT, SPANS_STYLES, STYLE,
  X0, X1, headKind, stylePalette, type Scene,
} from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { AOI_COLORS, FIX, PER_ROW, ROWS, SACCADE, SACCADE_STYLE, buildInput, rng } from '../helpers/scarfRowsInput'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const

/** Content sizes and content scales every render check runs at. */
const SIZES: readonly (readonly [number, number])[] = [[320, 220], [640, 420], [1100, 700]]
const SCALES: readonly number[] = [1, 1.5]

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function u32(scene: Scene, block: number): Uint32Array {
  const b = scene.blocks[block]
  if (!(b instanceof Uint32Array)) throw new Error(`block ${block} is not Uint32`)
  return b
}

function f32(scene: Scene, block: number): Float32Array {
  const b = scene.blocks[block]
  if (!(b instanceof Float32Array)) throw new Error(`block ${block} is not Float32`)
  return b
}

/** The FIELD mark of a span row. */
function rowMark(scene: Scene, row: number): number {
  for (let m = 0; m < scene.markCount; m++) {
    if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) !== MARK.FIELD) continue
    const field = scene.markF[m * MARK_F_STRIDE + P0]
    if (scene.fields[field * FIELD_STRIDE] === FIELD_SPANS && scene.markF[m * MARK_F_STRIDE + P1] === row) return m
  }
  throw new Error(`no span row ${row}`)
}

/** Start and duration in ticks of the longest segment of a row mark, and of the gap before it. */
function longestSegment(scene: Scene, m: number): { start: number; duration: number; gapBefore: number; gapAfter: number } {
  const at = scene.markF[m * MARK_F_STRIDE + P0] * FIELD_STRIDE
  const row = scene.markF[m * MARK_F_STRIDE + P1]
  const starts = u32(scene, scene.fields[at + SPANS_STARTS])
  const meta = u32(scene, scene.fields[at + SPANS_META])
  const rows = u32(scene, scene.fields[at + SPANS_ROWS])
  const first = rows[row * SPAN_ROW_STRIDE]
  const count = rows[row * SPAN_ROW_STRIDE + 1]
  const dur = (j: number): number => Math.floor(meta[j] / 2 ** scene.fields[at + SPANS_STYLE_BITS])
  let best = first
  for (let j = first; j < first + count; j++) if (dur(j) > dur(best)) best = j
  const duration = dur(best)
  return {
    start: starts[best],
    duration,
    gapBefore: starts[best] - (starts[best - 1] + dur(best - 1)),
    gapAfter: starts[best + 1] - (starts[best] + duration),
  }
}

/** What the serializer must write for a scene, counted from the scene itself. */
function expectedElements(scene: Scene, placement: PlotPlacement): { use: number; line: number; rect: number; circle: number; polygon: number; labels: number } {
  const out = { use: 0, line: 0, rect: 0, circle: 0, polygon: 0, labels: 0 }
  const shown = (m: number): boolean => {
    const palette = stylePalette(scene.markI[m * MARK_I_STRIDE + STYLE])
    return markOpacity(scene, placement, m, undefined) * placement.palette[palette * PALETTE_STRIDE + 3] > 0
  }
  for (let m = 0; m < scene.markCount; m++) {
    const kind = headKind(scene.markI[m * MARK_I_STRIDE + HEAD])
    if (kind === MARK.FIELD) {
      // One rect per part of every segment inside the row's interval.
      const at = scene.markF[m * MARK_F_STRIDE + P0] * FIELD_STRIDE
      const row = scene.markF[m * MARK_F_STRIDE + P1]
      const starts = u32(scene, scene.fields[at + SPANS_STARTS])
      const meta = u32(scene, scene.fields[at + SPANS_META])
      const rows = u32(scene, scene.fields[at + SPANS_ROWS])
      const styles = f32(scene, scene.fields[at + SPANS_STYLES])
      const partBase = scene.fields[at + SPANS_STYLE_COUNT] * 2
      const t0 = scene.markI[m * MARK_I_STRIDE + X0]
      const t1 = scene.markI[m * MARK_I_STRIDE + X1]
      const first = rows[row * SPAN_ROW_STRIDE]
      const bits = 2 ** scene.fields[at + SPANS_STYLE_BITS]
      for (let j = first; j < first + rows[row * SPAN_ROW_STRIDE + 1]; j++) {
        if (!(Math.min(starts[j] + Math.floor(meta[j] / bits), t1) > Math.max(starts[j], t0))) continue
        const style = meta[j] % bits
        for (let p = 0; p < styles[style * 2 + 1]; p++) {
          const slot = styles[partBase + (styles[style * 2] + p) * SPAN_PART_STRIDE]
          if (placement.palette[(scene.fields[at + SPANS_PALETTE_BASE] + slot) * PALETTE_STRIDE + 3] > 0) out.rect++
        }
      }
      continue
    }
    if (!shown(m)) continue
    if (kind === MARK.GLYPH) out.use++
    else if (kind === MARK.LINE) out.line++
    else if (kind === MARK.RECT || kind === MARK.SHADOW) out.rect++
    else if (kind === MARK.DISC) out.circle++
    else if (kind === MARK.TRIANGLE) out.polygon++
  }
  for (let r = 0; r < scene.runs.length / RUN_STRIDE; r++) {
    const first = scene.runs[r * RUN_STRIDE + RUN_FIRST_MARK]
    let any = false
    for (let m = first; m < first + scene.runs[r * RUN_STRIDE + RUN_GLYPHS]; m++) any = any || shown(m)
    if (any) out.labels++
  }
  return out
}

/** Checks that every tag closes in order and returns the count of each element name outside <defs>. */
function parseSvg(svg: string): Map<string, number> {
  const counts = new Map<string, number>()
  const stack: string[] = []
  const tag = /<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z][A-Za-z0-9:-]*="[^"<]*")*)\s*(\/?)>/y
  let at = 0
  let inDefs = 0
  while (at < svg.length) {
    tag.lastIndex = at
    const m = tag.exec(svg)
    if (m === null) throw new Error(`not a tag at ${at}: ${svg.slice(at, at + 60)}`)
    at = tag.lastIndex
    const [, closing, name, , selfClosing] = m
    if (closing === '/') {
      const open = stack.pop()
      if (open !== name) throw new Error(`</${name}> closes <${open}>`)
      if (name === 'defs') inDefs--
      continue
    }
    if (inDefs === 0) counts.set(name, (counts.get(name) ?? 0) + 1)
    if (selfClosing === '/') continue
    stack.push(name)
    if (name === 'defs') inDefs++
  }
  if (stack.length > 0) throw new Error(`unclosed <${stack[stack.length - 1]}>`)
  return counts
}

function count(text: string, piece: string): number {
  return text.split(piece).length - 1
}

describe('engine end to end', () => {
  const input = buildInput(20261212)

  it('round-trips the scene bytes and renders the same PNG twice from the seed', async () => {
    for (const [w, h] of SIZES) {
      for (const scale of SCALES) {
        const still = plotStill(scarfRowsKit, input, text, w, h, scale)
        const bytes = encodeScene(still.scene)
        const back = openScene(bytes)
        expect(validateScene(back)).toEqual([])
        expect(sameBytes(encodeScene(back), bytes)).toBe(true)
        const options = { format: 'png' as const, width: w, height: h, scale, font, background: WHITE }
        const first = await render(encodeScene(still.scene, still.placement), options)
        // The second run starts again from the seed: new input, new scene, new placement.
        const again = plotStill(scarfRowsKit, buildInput(20261212), text, w, h, scale)
        const second = await render(encodeScene(again.scene, again.placement), options)
        expect(first.length).toBeGreaterThan(1000)
        expect(sameBytes(first, second), `PNG bytes at ${w} by ${h}, scale ${scale}`).toBe(true)
      }
    }
  })

  it('measures and labels the same text for composed and decomposed names', () => {
    const composed = 'Příliš žluťoučký kůň'
    const decomposed = composed.normalize('NFD')
    expect(decomposed).not.toBe(composed)
    for (const name of [composed, decomposed]) {
      const b = createSceneBuilder(text)
      const drawn = b.label(name, 0, 12, 0, 0, 0, 0, 0, 0)
      expect(text.measure(name, 0) * 12).toBe(drawn)
      expect(drawn).toBe(text.measure(composed, 0) * 12)
    }
  })

  it('a still renders from its bytes alone, and render refuses other font tables and unsound bytes', async () => {
    const still = plotStill(scarfRowsKit, input, text, 320, 220, 1)
    const bytes = encodeScene(still.scene, still.placement)
    const options = { format: 'png' as const, width: 320, height: 220, scale: 1, font, background: WHITE }
    expect((await render(bytes, options)).length).toBeGreaterThan(1000)
    await expect(render(encodeScene(still.scene), options)).rejects.toThrow(/not a still/)
    await expect(render(bytes, { ...options, font: { ...font, id: (font.id + 1) >>> 0 } })).rejects.toThrow(/font tables/)
    const broken = { ...still.scene, markId: still.scene.markId.subarray(1) }
    await expect(render(encodeScene(broken, still.placement), options)).rejects.toThrow(/not sound/)
  })

  it('serializes an SVG that parses and holds one element per shown mark', async () => {
    for (const [w, h] of SIZES) {
      for (const scale of SCALES) {
        const still = plotStill(scarfRowsKit, input, text, w, h, scale)
        const scene = openScene(encodeScene(still.scene))
        const svg = new TextDecoder().decode(await render(encodeScene(still.scene, still.placement), { format: 'svg', width: w, height: h, scale, font, background: WHITE }))
        const counts = parseSvg(svg)
        const expected = expectedElements(scene, still.placement)
        const where = `${w} by ${h}, scale ${scale}`
        expect(expected.use, where).toBeGreaterThan(50)
        expect(expected.rect, where).toBeGreaterThanOrEqual(ROWS * PER_ROW)
        expect(counts.get('svg'), where).toBe(1)
        expect(counts.get('use') ?? 0, where).toBe(expected.use)
        expect(counts.get('line') ?? 0, where).toBe(expected.line)
        // The background is one more rect.
        expect(counts.get('rect') ?? 0, where).toBe(expected.rect + 1)
        expect(counts.get('circle') ?? 0, where).toBe(expected.circle)
        expect(counts.get('polygon') ?? 0, where).toBe(expected.polygon)
        expect(counts.get('image') ?? 0, where).toBe(0)
        expect(count(svg, '<g aria-label="'), where).toBe(expected.labels)
        for (let p = 0; p < ROWS; p++) expect(count(svg, `aria-label="Participant ${p + 1}"`), where).toBe(1)
        let axes = 0
        for (let e = 0; e < scene.semantic.length / SEMANTIC_STRIDE; e++) if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === ROLE.AXIS_X) axes++
        expect(count(svg, 'data-role="axis-x"'), where).toBe(axes)
      }
    }
  })

  // A sweep of 200 sizes in steps that are no whole number of pixels. Box edges come from the whole
  // pipeline at every size (decide at the stepped size, emit, place), mark points from one scene
  // placed at every size, as the surface does between two decisions.
  const SWEEP_STEPS = 200
  const SWEEP_STEP = 0.11
  /** Float32 boxes at these sizes hold positions to about 1e-4. */
  const NOISE = 1e-3
  /** A layout is piecewise linear in the size: second differences are storage noise except at a kink. */
  const SECOND_DIFFERENCE_LIMIT = 0.05
  const KINKS_PER_EDGE = 2

  interface Series {
    name: string
    values: Float64Array
  }

  function sweepSeries(axis: 'width' | 'height', scale: number): Series[] {
    const w0 = 300.137
    const h0 = 200.293
    const series: Series[] = []
    const add = (name: string): Float64Array => {
      const values = new Float64Array(SWEEP_STEPS)
      series.push({ name, values })
      return values
    }
    const boxIds = [0, BOX_NAMES, BOX_ROWS, BOX_AXIS]
    const boxEdges = boxIds.map((b) => ['left', 'top', 'right', 'bottom'].map((e) => add(`box ${b} ${e}`)))

    const decision = scarfRowsKit.decide(input, { width: steppedSize(w0), height: steppedSize(h0), text })
    const builder = createSceneBuilder(text)
    scarfRowsKit.emit(input, decision, builder)
    const scene = openScene(encodeScene(builder.finish()))
    const placement = createPlacement(scene)
    placement.contentScale = scale
    const tracked: number[] = [rowMark(scene, 2), rowMark(scene, ROWS - 1)]
    for (const kind of [MARK.LINE, MARK.GLYPH]) {
      let last = -1
      for (let m = 0; m < scene.markCount; m++) if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === kind) last = m
      if (last >= 0) tracked.push(last)
    }
    const markSeries = tracked.map((m) => {
      const glyph = headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === MARK.GLYPH
      return (glyph ? ['x0', 'y0'] : ['x0', 'y0', 'x1', 'y1']).map((c) => add(`mark ${m} ${c}`))
    })

    const points = new Float64Array(4)
    for (let k = 0; k < SWEEP_STEPS; k++) {
      const w = axis === 'width' ? w0 + k * SWEEP_STEP : w0
      const h = axis === 'height' ? h0 + k * SWEEP_STEP : h0
      const still = plotStill(scarfRowsKit, input, text, w, h, scale)
      boxIds.forEach((b, i) => {
        const o = b * BOX_STRIDE
        const B = still.placement.boxes
        boxEdges[i][0][k] = B[o]
        boxEdges[i][1][k] = B[o + 1]
        boxEdges[i][2][k] = B[o] + B[o + 2]
        boxEdges[i][3][k] = B[o + 1] + B[o + 3]
      })
      placement.width = w * scale
      placement.height = h * scale
      scarfRowsKit.place(decision, placement.width, placement.height, scale, placement.boxes, placement.channels)
      tracked.forEach((m, i) => {
        markPoints(scene, placement, m, points)
        markSeries[i].forEach((values, c) => { values[k] = points[c] })
      })
    }
    return series
  }

  it('moves every tracked edge continuously and one way over a sweep of 200 sizes', () => {
    let moving = 0
    for (const axis of ['width', 'height'] as const) {
      for (const scale of SCALES) {
        for (const { name, values } of sweepSeries(axis, scale)) {
          const where = `${name}, ${axis} sweep at scale ${scale}`
          let lo = Infinity
          let hi = -Infinity
          let up = 0
          let down = 0
          let worst = 0
          let kinks = 0
          let whole = 0
          for (let k = 0; k < SWEEP_STEPS; k++) {
            const v = values[k]
            expect(Number.isFinite(v), where).toBe(true)
            lo = Math.min(lo, v)
            hi = Math.max(hi, v)
            if (v === Math.round(v)) whole++
            if (k > 0) {
              if (v - values[k - 1] > NOISE) up++
              if (v - values[k - 1] < -NOISE) down++
            }
            if (k > 1) {
              const second = Math.abs(v - 2 * values[k - 1] + values[k - 2])
              worst = Math.max(worst, second)
              if (second > 2 * NOISE) kinks++
            }
          }
          expect(worst, `second difference of ${where}`).toBeLessThan(SECOND_DIFFERENCE_LIMIT)
          // One kink shows in two neighbouring second differences at most.
          expect(kinks, `kinks of ${where}`).toBeLessThanOrEqual(KINKS_PER_EDGE * 2)
          expect(Math.min(up, down), `reversals of ${where}`).toBe(0)
          // An edge that moves has no reason to sit on a whole pixel: one sample in 200 may by chance.
          if (hi - lo > 1) {
            moving++
            expect(whole, `whole-pixel values of ${where}`).toBeLessThanOrEqual(1)
          }
        }
      }
    }
    expect(moving).toBeGreaterThan(20)
  })

  it('paints the edges of a segment where placement puts them, within 0.05 px', () => {
    const points = new Float64Array(4)
    let worst = 0
    for (const [w, h] of SIZES) {
      for (const scale of SCALES) {
        const still = plotStill(scarfRowsKit, input, text, w, h, scale)
        const scene = openScene(encodeScene(still.scene))
        const width = Math.ceil(w * scale)
        const height = Math.ceil(h * scale)
        const raster = { width, height, data: new Float32Array(width * height * 4) }
        paint(scene, still.placement, font, raster)
        // On a transparent raster the alpha of an opaque colour is the coverage.
        const alpha = (x: number, y: number): number => raster.data[(y * width + x) * 4 + 3]
        for (const row of [1, 2, ROWS - 2]) {
          const where = `row ${row} at ${w} by ${h}, scale ${scale}`
          const m = rowMark(scene, row)
          markPoints(scene, still.placement, m, points)
          const [x0, y0, x1, y1] = points
          const t0 = scene.markI[m * MARK_I_STRIDE + X0]
          const t1 = scene.markI[m * MARK_I_STRIDE + X1]
          const perTick = (x1 - x0) / (t1 - t0)
          const seg = longestSegment(scene, m)
          const left = x0 + (seg.start - t0) * perTick
          const right = x0 + (seg.start + seg.duration - t0) * perTick
          expect(left % 1, where).not.toBe(0)

          // Along a pixel row in the upper part of the bar, from the empty time before the segment
          // to the empty time after it.
          const py = Math.floor(y0 + 0.3 * (y1 - y0))
          expect(py - 0.5, where).toBeGreaterThan(y0)
          const inside = Math.floor(0.5 * (left + right))
          const before = Math.floor(left - 0.5 * seg.gapBefore * perTick)
          const after = Math.floor(right + 0.5 * seg.gapAfter * perTick)
          expect(left - before, where).toBeGreaterThan(2)
          expect(after - right, where).toBeGreaterThan(2)
          expect(alpha(before, py), where).toBe(0)
          expect(alpha(after, py), where).toBe(0)
          expect(alpha(inside, py), where).toBeCloseTo(1, 5)
          let ink = 0
          for (let x = before; x < inside; x++) ink += alpha(x, py)
          const paintedLeft = inside - ink
          ink = 0
          for (let x = inside; x <= after; x++) ink += alpha(x, py)
          const paintedRight = inside + ink

          // Down the middle column of the segment, from above the bar to inside it and out below.
          const middle = Math.floor(0.5 * (y0 + y1))
          const above = Math.floor(y0) - 2
          const below = Math.ceil(y1) + 1
          expect(alpha(inside, above), where).toBe(0)
          expect(alpha(inside, below), where).toBe(0)
          ink = 0
          for (let y = above; y < middle; y++) ink += alpha(inside, y)
          const paintedTop = middle - ink
          ink = 0
          for (let y = middle; y <= below; y++) ink += alpha(inside, y)
          const paintedBottom = middle + ink

          const errors = [paintedLeft - left, paintedRight - right, paintedTop - y0, paintedBottom - y1]
          for (const e of errors) worst = Math.max(worst, Math.abs(e))
          expect(Math.abs(errors[0]), `left edge of ${where}: painted ${paintedLeft}, placed ${left}`).toBeLessThan(0.05)
          expect(Math.abs(errors[1]), `right edge of ${where}: painted ${paintedRight}, placed ${right}`).toBeLessThan(0.05)
          expect(Math.abs(errors[2]), `top edge of ${where}: painted ${paintedTop}, placed ${y0}`).toBeLessThan(0.05)
          expect(Math.abs(errors[3]), `bottom edge of ${where}: painted ${paintedBottom}, placed ${y1}`).toBeLessThan(0.05)
        }
      }
    }
    console.log(`end to end: largest distance of a painted edge from its placement ${worst.toExponential(2)} px`)
  })
})
