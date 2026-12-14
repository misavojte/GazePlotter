// The WebGL backend against coverage.ts, pixel by pixel, in headless Chrome (the installed Google
// Chrome through playwright, no dev server). The backend is bundled with esbuild and the scenes
// are passed as plain arrays. Without a browser or WebGL2 the suite is skipped with a note.
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright'
import {
  cov1, discCoverage, glyphCoverage, lineCoverage, rectCoverage, rectStrokeCoverage, roundRectCoverage, smoothstep,
} from '../../src/lib/render/coverage'
import { createSceneBuilder } from '../../src/lib/render/build/builder'
import type { Font } from '../../src/lib/render/font'
import { packSpans, packValueSpans } from '../../src/lib/render/kit/spans'
import { createTypesetter } from '../../src/lib/render/text/font'
import { paint } from '../../src/lib/render/paint/painter'
import {
  FADE_MS, FADE_STRIDE, PARKED, channelValue, createPlacement, markPoints, timedAlpha, type ImagePixels, type PlotPlacement,
} from '../../src/lib/render/placement'
import {
  BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, GRID_POOL, GRID_SMOOTH, MARK, RAMP_CLAMP, ROLE, type SceneBuilder, MARK_F_STRIDE, MARK_I_STRIDE,
  MARK_ROUND_CAPS, MARK_SOFT_CLIP, MARK_TIMED, NONE8, PLACE_CHANNELS, RAMP_STEPPED, RAMP_STRIDE, SPAN_CUM_STEP,
  SPAN_WEIGHT_STEPS, TIME_TICKS_PER_MS, spanWeight, headFlags, headKind, packHead, packStyle, styleFade,
  stylePalette, type Scene, type SceneBlock,
} from '../../src/lib/render/scene'

const W = 96
const H = 64
// vitest runs from the repository root.
const REPO = process.cwd()

// ---------------------------------------------------------------------------------------------
// Scenes by hand
// ---------------------------------------------------------------------------------------------

interface MarkSpec {
  kind: number
  box?: number
  clip?: number
  turn?: number
  flags?: number
  color?: number
  fade?: number
  u?: number[]
  o?: number[]
  p?: number[]
  t?: number[]
  ticks?: number[]
}

interface SceneSpec {
  marks: MarkSpec[]
  palette: number[]
  scales?: number[]
  /** Scale on the x axis of box 0. */
  xScale?: number
  ramps?: number[]
  fields?: number[]
  blocks?: SceneBlock[]
  /** Natural width and height per image slot. */
  images?: number[]
}

function makeScene(spec: SceneSpec): Scene {
  const boxes = new Uint8Array(BOX_LIMIT * BOX_STRIDE)
  for (let b = 0; b < BOX_LIMIT; b++) {
    boxes[b * BOX_STRIDE] = NONE8
    boxes[b * BOX_STRIDE + 1] = NONE8
  }
  if (spec.xScale !== undefined) boxes[0] = spec.xScale
  const n = spec.marks.length
  const markF = new Float32Array(n * MARK_F_STRIDE)
  const markI = new Uint32Array(n * MARK_I_STRIDE)
  spec.marks.forEach((m, k) => {
    markF.set([...(m.u ?? [0, 0, 0, 0]), ...(m.o ?? [0, 0, 0, 0]), ...(m.p ?? [0, 0, 0, 0])], k * MARK_F_STRIDE)
    markI.set([
      packHead(m.kind, m.box ?? 0, m.clip ?? NONE8, m.flags ?? 0), packStyle(m.color ?? 0, m.fade ?? NONE8, m.turn ?? NONE8),
      ...(m.t ?? [0, 0]), ...(m.ticks ?? [0, 0, 0, 0]),
    ], k * MARK_I_STRIDE)
  })
  return {
    boxes,
    scales: new Float64Array(spec.scales ?? []),
    palette: new Float32Array(spec.palette),
    ramps: new Float32Array(spec.ramps ?? []),
    markF, markI, markId: new Uint32Array(n), markCount: n, font: 0,
    fields: new Uint32Array(spec.fields ?? []),
    blocks: spec.blocks ?? [],
    images: new Uint32Array(spec.images ?? []),
    runs: new Uint32Array(0),
    strings: new Uint8Array(0),
    semantic: new Uint32Array(0),
    semanticValues: new Float64Array(0),
    hitF: new Float32Array(0),
    hitI: new Uint32Array(0),
  }
}

function place(scene: Scene, edit?: (p: PlotPlacement) => void): PlotPlacement {
  const p = createPlacement(scene)
  p.width = W
  p.height = H
  p.boxes.set([0, 0, W, H], 0)
  edit?.(p)
  return p
}

function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** One square glyph, 0.1 to 0.6 em wide and 0 to 0.5 em high, its two vertical edges in every band. */
const squareFont: Font = {
  id: 0, faceCount: 1, glyphCount: 1,
  weights: new Int32Array([400]),
  metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
  mapCodes: new Uint32Array([65]), mapGlyphs: new Uint16Array([0]),
  advance: new Float32Array([0.7]),
  kernStart: new Uint32Array([0, 0]), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
  bbox: new Float32Array([0.1, 0, 0.6, 0.5]),
  bands: new Uint32Array([0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2]),
  segments: new Float32Array([0.6, 0, 0.6, 0.5, 0.1, 0.5, 0.1, 0]),
  curveIndex: new Uint32Array([0, 0]), curves: new Float32Array(0),
}

interface Part { slot: number; y0: number; y1: number }
interface SpanData {
  starts: Uint32Array
  meta: Uint32Array
  cum: Uint32Array
  rows: Uint32Array
  slotLists: Uint32Array
  styles: Float32Array
  styleCount: number
  slotCount: number
  parts: Part[][]
}

const STYLE_BITS = 8

/** A one-row span field from segments (start, duration, style), with its cumulative table; the row lists every slot. */
function spanData(segments: [number, number, number][], styles: Part[][], slotCount: number): SpanData {
  const n = segments.length
  const starts = new Uint32Array(n)
  const meta = new Uint32Array(n)
  segments.forEach(([s, d, st], j) => {
    starts[j] = s
    meta[j] = d * 2 ** STYLE_BITS + st
  })
  const partCount = styles.reduce((a, s) => a + s.length, 0)
  const styleWords = new Float32Array(styles.length * 2 + partCount * 4)
  let part = 0
  styles.forEach((parts, s) => {
    styleWords[s * 2] = part
    styleWords[s * 2 + 1] = parts.length
    parts.forEach((q, j) => {
      styleWords.set([q.slot, q.y0, q.y1, spanWeight(j, parts.length)], styles.length * 2 + part * 4)
      part++
    })
  })
  const entries = Math.ceil(n / SPAN_CUM_STEP) + 1
  const cum = new Uint32Array(entries * slotCount * 2)
  const sums = new Array<number>(slotCount).fill(0)
  for (let e = 0; e < entries; e++) {
    sums.forEach((v, k) => cum.set([v % 4294967296, Math.floor(v / 4294967296)], (e * slotCount + k) * 2))
    for (let j = e * SPAN_CUM_STEP; j < Math.min((e + 1) * SPAN_CUM_STEP, n); j++) {
      const [, d, st] = segments[j]
      styles[st].forEach((q, p) => { sums[q.slot] += d * spanWeight(p, styles[st].length) })
    }
  }
  const slotLists = Uint32Array.from({ length: slotCount }, (_, k) => k)
  return { starts, meta, cum, rows: new Uint32Array([0, n, 0, 0, slotCount]), slotLists, styles: styleWords, styleCount: styles.length, slotCount, parts: styles }
}

function spanScene(data: SpanData, slotColors: number[], rect: [number, number, number, number], from: number, to: number): Scene {
  return makeScene({
    palette: slotColors,
    fields: [FIELD_SPANS, 0, 0, 1, 2, 3, 4, data.styleCount, data.slotCount, SPAN_CUM_STEP, 0, 1, STYLE_BITS, 5, 0, 0],
    blocks: [data.starts, data.meta, data.cum, data.rows, data.styles, data.slotLists],
    marks: [{ kind: MARK.FIELD, o: rect, p: [0, 0, 0, 0], ticks: [from, to, 0, 0] }],
  })
}

// ---------------------------------------------------------------------------------------------
// The reference: coverage.ts per pixel, composited in mark order.
// ---------------------------------------------------------------------------------------------

function paletteColor(palette: Float32Array, index: number): number[] {
  const a = palette[index * 4 + 3]
  return [palette[index * 4] * a, palette[index * 4 + 1] * a, palette[index * 4 + 2] * a, a]
}

function rampColor(scene: Scene, palette: Float32Array, ramp: number, v: number): number[] {
  const r = scene.ramps.subarray(ramp * RAMP_STRIDE, ramp * RAMP_STRIDE + RAMP_STRIDE)
  const [first, count, below, above, missing, flags, lo, hi] = r
  if (Number.isNaN(v)) return missing < 0 ? [0, 0, 0, 0] : paletteColor(palette, missing)
  const t = hi === lo ? (v < lo ? -1 : v > hi ? 2 : 0) : (v - lo) / (hi - lo)
  if (t < 0) return paletteColor(palette, below < 0 ? first : below)
  if (t > 1) return paletteColor(palette, above < 0 ? first + count - 1 : above)
  if (flags & 1) return paletteColor(palette, first + Math.min(Math.floor(t * count), count - 1))
  const s = t * (count - 1)
  const i = Math.min(Math.floor(s), count - 2)
  const c = [0, 1, 2, 3].map((k) => palette[(first + i) * 4 + k] + (palette[(first + i + 1) * 4 + k] - palette[(first + i) * 4 + k]) * (s - i))
  return [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]]
}

/** The dwell shares of a span row inside a pixel by brute force over every segment. */
function spanReference(scene: Scene, data: SpanData, palette: Float32Array, pts: Float64Array, from: number, to: number, px: number, py: number): number[] {
  const rx0 = Math.min(pts[0], pts[2]), rx1 = Math.max(pts[0], pts[2])
  const ry0 = Math.min(pts[1], pts[3]), ry1 = Math.max(pts[1], pts[3])
  const rh = ry1 - ry0
  const T = (x: number): number => from + (x - pts[0]) / (pts[2] - pts[0]) * (to - from)
  const tA = Math.min(Math.max(Math.min(T(px - 0.5), T(px + 0.5)), from), to)
  const tB = Math.min(Math.max(Math.max(T(px - 0.5), T(px + 0.5)), from), to)
  if (!(tB > tA)) return [0, 0, 0, 0]
  const n = data.starts.length
  const shares = new Array<number>(data.slotCount).fill(0)
  const sparse = [0, 0, 0, 0]
  for (let j = 0; j < n; j++) {
    const s = data.starts[j]
    const d = Math.floor(data.meta[j] / 2 ** STYLE_BITS)
    const o = Math.max(Math.min(s + d, tB) - Math.max(s, tA), 0)
    if (o <= 0) continue
    const parts = data.parts[data.meta[j] & 255]
    for (const [p, q] of parts.entries()) {
      shares[q.slot] += o * spanWeight(p, parts.length) / SPAN_WEIGHT_STEPS
      const c = paletteColor(palette, q.slot)
      const cy = cov1(ry0 + q.y0 * rh, ry0 + q.y1 * rh, py)
      for (let k = 0; k < 4; k++) sparse[k] += c[k] * cy * o
    }
  }
  const pos = (t: number): number => {
    let j = -1
    for (let i = 0; i < n; i++) if (data.starts[i] <= t) j = i
    if (j < 0) return 0
    const rs = data.starts[j]
    const re = j + 1 < n ? data.starts[j + 1] : rs + Math.floor(data.meta[j] / 2 ** STYLE_BITS)
    return j + (re > rs ? Math.min(Math.max((t - rs) / (re - rs), 0), 1) : 1)
  }
  const w = smoothstep(1.5, 5, pos(tB) - pos(tA))
  const span = tB - tA
  const dense = [0, 0, 0, 0]
  let c = 0
  for (let k = 0; k < data.slotCount; k++) {
    const s = shares[k] / span
    const col = paletteColor(palette, k)
    const cy = cov1(ry0 + c * rh, ry0 + (c + s) * rh, py)
    for (let i = 0; i < 4; i++) dense[i] += col[i] * cy
    c += s
  }
  const cx = cov1(rx0, rx1, px)
  return [0, 1, 2, 3].map((k) => (sparse[k] / span + (dense[k] - sparse[k] / span) * w) * cx)
}

function reference(scene: Scene, p: PlotPlacement, clock: number, font: Font | null, span: SpanData | null): Float64Array {
  const out = new Float64Array(W * H * 4)
  const pts = new Float64Array(4)
  const cs = p.contentScale
  for (let m = 0; m < scene.markCount; m++) {
    const head = scene.markI[m * MARK_I_STRIDE]
    const style = scene.markI[m * MARK_I_STRIDE + 1]
    const kind = headKind(head)
    const flags = headFlags(head)
    const P = (k: number): number => scene.markF[m * MARK_F_STRIDE + 8 + k]
    markPoints(scene, p, m, pts)
    let alpha = p.opacity * channelValue(p, styleFade(style), clock)
    if (flags & MARK_TIMED) alpha *= timedAlpha(scene.markI[m * MARK_I_STRIDE + 2], scene.markI[m * MARK_I_STRIDE + 3], p.time, p.trail)
    const color = paletteColor(p.palette, stylePalette(style))
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const px = x + 0.5, py = y + 0.5
        let src: number[]
        if (kind === MARK.FIELD) {
          const fieldWords = scene.fields.subarray(P(0) * FIELD_STRIDE, P(0) * FIELD_STRIDE + FIELD_STRIDE)
          if (fieldWords[0] === FIELD_GRID) {
            const values = scene.blocks[fieldWords[2]]
            const cols = fieldWords[3], rows = fieldWords[4]
            const x0 = Math.min(pts[0], pts[2]), x1 = Math.max(pts[0], pts[2])
            const y0 = Math.min(pts[1], pts[3]), y1 = Math.max(pts[1], pts[3])
            const cw = (x1 - x0) / cols, ch = (y1 - y0) / rows
            src = [0, 0, 0, 0]
            for (let j = 0; j < rows; j++) {
              for (let i = 0; i < cols; i++) {
                const area = rectCoverage(x0 + i * cw, y0 + j * ch, x0 + (i + 1) * cw, y0 + (j + 1) * ch, px, py)
                const c = rampColor(scene, p.palette, fieldWords[5], values[j * cols + i])
                for (let k = 0; k < 4; k++) src[k] += c[k] * area
              }
            }
          } else {
            src = spanReference(scene, span ?? spanData([], [], 1), p.palette, pts, scene.markI[m * MARK_I_STRIDE + 4], scene.markI[m * MARK_I_STRIDE + 5], px, py)
          }
          src = src.map((v) => v * alpha)
        } else {
          let cov = 0
          if (kind === MARK.RECT) {
            cov = P(1) > 0 ? rectStrokeCoverage(pts[0], pts[1], pts[2], pts[3], P(0) * cs, P(1) * cs, px, py) : roundRectCoverage(pts[0], pts[1], pts[2], pts[3], P(0) * cs, px, py)
          } else if (kind === MARK.DISC) {
            cov = discCoverage(pts[0], pts[1], P(0) * cs, px, py)
          } else if (kind === MARK.LINE) {
            cov = lineCoverage(pts[0], pts[1], pts[2], pts[3], P(0) * cs, P(1) * cs, P(2) * cs, (flags & MARK_ROUND_CAPS) !== 0, px, py)
          } else if (kind === MARK.GLYPH && font) {
            const s = P(1) * cs
            const o1x = scene.markF[m * MARK_F_STRIDE + 6], o1y = scene.markF[m * MARK_F_STRIDE + 7]
            cov = glyphCoverage(font, P(0), (px - pts[0] - (o1x + o1y) * cs) / s, -(py - pts[1]) / s, 1 / s)
          }
          src = color.map((v) => v * alpha * cov)
        }
        const at = (y * W + x) * 4
        const keep = 1 - src[3]
        for (let k = 0; k < 4; k++) out[at + k] = src[k] + out[at + k] * keep
      }
    }
  }
  return out
}

function worst(actual: number[], expected: ArrayLike<number>): { diff: number; at: string } {
  let diff = 0
  let at = ''
  for (let i = 0; i < expected.length; i++) {
    const want = Math.round(Math.min(Math.max(expected[i], 0), 1) * 255)
    const d = Math.abs(actual[i] - want)
    if (d > diff) {
      diff = d
      const pixel = (i - (i % 4)) / 4
      at = `pixel ${pixel % W},${(pixel - (pixel % W)) / W} channel ${i % 4}: got ${actual[i]}, want ${want}`
    }
  }
  return { diff, at }
}

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------

const SCENE_ARRAYS = [
  'boxes', 'scales', 'palette', 'ramps', 'markF', 'markI', 'markId', 'fields', 'images', 'runs', 'strings', 'semantic',
  'semanticValues', 'hitF', 'hitI',
] as const
const PLACEMENT_ARRAYS = ['boxes', 'channels', 'fades', 'view', 'palette', 'ramps'] as const
const FONT_ARRAYS = [
  'weights', 'metrics', 'mapCodes', 'mapGlyphs', 'advance', 'kernStart', 'kernKeys', 'kernValues', 'bbox', 'bands',
  'segments', 'curveIndex', 'curves',
] as const

interface Packed { t: string; d: number[] }
function pack(v: { constructor: { name: string } } & ArrayLike<number>): Packed {
  return { t: v.constructor.name, d: Array.from(v) }
}
function packScene(s: Scene) {
  return {
    markCount: s.markCount,
    font: s.font,
    blocks: s.blocks.map(pack),
    arrays: Object.fromEntries(SCENE_ARRAYS.map((k) => [k, pack(s[k])])),
  }
}
function packPlacement(p: PlotPlacement) {
  return {
    numbers: { x: p.x, y: p.y, width: p.width, height: p.height, contentScale: p.contentScale, opacity: p.opacity, time: p.time, trail: p.trail },
    arrays: Object.fromEntries(PLACEMENT_ARRAYS.map((k) => [k, pack(p[k])])),
  }
}
function packFont(f: Font) {
  return { id: f.id, faceCount: f.faceCount, glyphCount: f.glyphCount, arrays: Object.fromEntries(FONT_ARRAYS.map((k) => [k, pack(f[k])])) }
}

const PAGE_SCRIPT = `
(() => {
  const canvas = document.querySelector('canvas')
  let gl
  try { gl = GLB.openWebGLContext(canvas) } catch { return }
  window.__gl = gl
  const unpack = (p) => new globalThis[p.t](p.d)
  const unpackAll = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, unpack(v)]))
  const scene = (s) => ({ ...unpackAll(s.arrays), markCount: s.markCount, font: s.font, blocks: s.blocks.map(unpack) })
  const placement = (p) => ({ ...p.numbers, ...unpackAll(p.arrays), images: [] })
  const font = (f) => ({ id: f.id, faceCount: f.faceCount, glyphCount: f.glyphCount, ...unpackAll(f.arrays) })
  const backend = GLB.createWebGLBackend(gl)
  window.__backend = backend
  const read = () => {
    const out = new Uint8Array(${W * H * 4})
    backend.readPixels(0, 0, ${W}, ${H}, out)
    return Array.from(out)
  }
  // An image as a TexImageSource: a canvas of the page or an ImageBitmap, from straight-alpha bytes.
  const imageSource = async (image) => {
    const data = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height)
    if (image.source === 'bitmap') return createImageBitmap(data, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    const c = document.createElement('canvas')
    c.width = image.width
    c.height = image.height
    c.getContext('2d').putImageData(data, 0, 0)
    return c
  }
  const setAll = (spec, sources) => {
    const size = new Int32Array(2)
    backend.resize(${W}, ${H}, size)
    if (spec.font) backend.setFont(font(spec.font))
    return spec.plots.map((p, k) => {
      const slot = backend.createPlot()
      backend.setScene(slot, 0, scene(p.scene))
      backend.setPlacement(slot, placement(p.placement))
      ;(sources?.[k] ?? []).forEach((source, image) => backend.setImage(slot, image, source))
      return slot
    })
  }
  const draw = (slots, spec) => backend.draw(new Int32Array(slots), slots.length, spec.clock, [0, 0, 0, 0])
  window.__render = async (spec) => {
    const sources = await Promise.all(spec.plots.map((p) => Promise.all((p.images ?? []).map(imageSource))))
    const slots = setAll(spec, sources)
    draw(slots, spec)
    const pixels = read()
    const stats = backend.stats()
    slots.forEach((s) => backend.destroyPlot(s))
    return { pixels, drawCalls: stats.drawCalls }
  }
  window.__compile = () => {
    const logs = []
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, GLB.VERTEX_SHADER], [gl.FRAGMENT_SHADER, GLB.FRAGMENT_SHADER]]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      logs.push({ ok: !!gl.getShaderParameter(shader, gl.COMPILE_STATUS), log: gl.getShaderInfoLog(shader) || '' })
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    logs.push({ ok: !!gl.getProgramParameter(program, gl.LINK_STATUS), log: gl.getProgramInfoLog(program) || '' })
    gl.deleteProgram(program)
    return logs
  }
  window.__loseAndRestore = async (spec) => {
    const ext = gl.getExtension('WEBGL_lose_context')
    if (!ext) return null
    let slots = setAll(spec)
    draw(slots, spec)
    const before = read()
    const lost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); resolve() }, { once: true }))
    ext.loseContext()
    await lost
    // Restoring is allowed only once the lost event's dispatch has finished.
    await new Promise((resolve) => setTimeout(resolve, 0))
    backend.contextLost()
    const restored = new Promise((resolve) => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }))
    ext.restoreContext()
    await restored
    backend.contextRestored()
    slots.forEach((s) => backend.destroyPlot(s))
    slots = setAll(spec)
    draw(slots, spec)
    const after = read()
    slots.forEach((s) => backend.destroyPlot(s))
    return { before, after }
  }
})()
`

let browser: Browser | null = null
let page: Page | null = null
let unavailable = ''

beforeAll(async () => {
  try {
    const bundle = await build({
      stdin: {
        contents: "export * from './src/lib/render/gl/backend'; export { VERTEX_SHADER } from './src/lib/render/gl/shaders/vertex'; export { FRAGMENT_SHADER } from './src/lib/render/gl/shaders/fragment'",
        resolveDir: REPO,
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'GLB',
    })
    const code = bundle.outputFiles[0].text
    for (const args of [[], ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']]) {
      browser = await chromium.launch({ channel: 'chrome', headless: true, args })
      page = await browser.newPage()
      page.on('console', (message) => console.log(`page: ${message.text()}`))
      page.on('pageerror', (error) => console.log(`page error: ${error.message}`))
      await page.setContent(`<canvas width="${W}" height="${H}"></canvas>`)
      await page.addScriptTag({ content: code })
      await page.addScriptTag({ content: PAGE_SCRIPT })
      if (await page.evaluate(() => Boolean(Reflect.get(globalThis, '__backend')))) return
      await browser.close()
      browser = null
      page = null
    }
    unavailable = 'Chrome gave no WebGL2 context'
  } catch (error) {
    unavailable = `no browser: ${String(error).split('\n')[0]}`
    page = null
  }
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

function ready(ctx: TestContext): Page {
  if (!page) {
    console.warn(`glPixels skipped: ${unavailable}`)
    ctx.skip()
  }
  if (!page) throw new Error(unavailable)
  return page
}

/** An image for a plot: the painter reads the bytes from the placement, the page uploads them as a canvas or an ImageBitmap. */
interface PageImage { width: number; height: number; data: number[]; source: 'canvas' | 'bitmap' }
interface Plot { scene: Scene; placement: PlotPlacement; images?: PageImage[] }

async function render(p: Page, plots: Plot[], clock = 0, font: Font | null = null): Promise<{ pixels: number[]; drawCalls: number }> {
  const spec = {
    clock,
    font: font ? packFont(font) : null,
    plots: plots.map((plot) => ({ scene: packScene(plot.scene), placement: packPlacement(plot.placement), images: plot.images ?? [] })),
  }
  return p.evaluate((s) => Reflect.get(globalThis, '__render')(s), spec)
}

async function agrees(p: Page, scene: Scene, placement: PlotPlacement, options: { clock?: number; font?: Font; span?: SpanData } = {}): Promise<number[]> {
  const { pixels } = await render(p, [{ scene, placement }], options.clock ?? 0, options.font ?? null)
  const expected = reference(scene, placement, options.clock ?? 0, options.font ?? null, options.span ?? null)
  const { diff, at } = worst(pixels, expected)
  expect(diff, at).toBeLessThanOrEqual(2)
  return pixels
}

/**
 * The backend against the software painter (float64) on the same scene, within the same
 * tolerance. Images go to the painter through the placement and to the page as TexImageSources.
 */
async function agreesWithPainter(p: Page, scene: Scene, placement: PlotPlacement, options: { clock?: number; font?: Font; images?: PageImage[] } = {}): Promise<number[]> {
  const images = options.images ?? []
  placement.images = images.map((image): ImagePixels => ({ width: image.width, height: image.height, data: new Uint8Array(image.data) }))
  const { pixels } = await render(p, [{ scene, placement, images }], options.clock ?? 0, options.font ?? null)
  const raster = { width: W, height: H, data: new Float32Array(W * H * 4) }
  paint(scene, placement, options.font ?? squareFont, raster, options.clock ?? 0)
  const { diff, at } = worst(pixels, raster.data)
  expect(diff, at).toBeLessThanOrEqual(2)
  expect(pixels.some((v) => v > 0)).toBe(true)
  return pixels
}

/** A scene from the builder, box 0 the plot. */
function built(emit: (b: SceneBuilder) => void): Scene {
  const b = createSceneBuilder(createTypesetter(squareFont))
  b.box(0, ROLE.PLOT)
  emit(b)
  return b.finish()
}

/** The words of a grid field over block `values`, padded to FIELD_STRIDE. */
function gridWords(flags: number, values: number, cols: number, rows: number, ramp: number): number[] {
  const words = new Array<number>(FIELD_STRIDE).fill(0)
  words.splice(0, 6, FIELD_GRID, flags, values, cols, rows, ramp)
  return words
}

function pixelAt(pixels: number[], x: number, y: number): number[] {
  return pixels.slice((y * W + x) * 4, (y * W + x) * 4 + 4)
}

/** A premultiplied 8-bit pixel against an opaque colour, within one step. */
function near(got: number[], want: number[]): void {
  got.forEach((v, k) => expect(Math.abs(v - Math.round((k < 3 ? want[k] : 1) * 255)), `channel ${k}: ${got.join(',')}`).toBeLessThanOrEqual(1))
}

const BLUE = [0.15, 0.35, 0.85, 1]
const RED = [0.9, 0.2, 0.1, 1]
const GREEN = [0.1, 0.7, 0.3, 1]
const GOLD = [0.95, 0.75, 0.1, 1]

describe('WebGL backend pixels', () => {
  it('compiles and links both shaders with empty logs', async (ctx) => {
    const p = ready(ctx)
    const logs: { ok: boolean; log: string }[] = await p.evaluate(() => Reflect.get(globalThis, '__compile')())
    for (const entry of logs) {
      expect(entry.ok).toBe(true)
      expect(entry.log.trim()).toBe('')
    }
  })

  it('draws a rect with fractional edges', async (ctx) => {
    const scene = makeScene({ palette: [...BLUE, ...RED], marks: [{ kind: MARK.RECT, o: [10.3, 7.6, 61.85, 40.2] }] })
    await agrees(ready(ctx), scene, place(scene))
  })

  it('draws a stroked rounded rect', async (ctx) => {
    const scene = makeScene({ palette: [...RED], marks: [{ kind: MARK.RECT, o: [12.4, 9.7, 80.2, 55.1], p: [8.5, 2.3, 0, 0] }] })
    await agrees(ready(ctx), scene, place(scene, (pl) => { pl.contentScale = 1.25 }))
  })

  it('draws a disc and a dashed line', async (ctx) => {
    const scene = makeScene({
      palette: [...GREEN, ...BLUE],
      marks: [
        { kind: MARK.DISC, o: [30.37, 28.81, 0, 0], p: [11.3, 0, 0, 0] },
        { kind: MARK.LINE, color: 1, o: [8.2, 50.3, 88.7, 44.1], p: [2.6, 6.5, 3.25, 0] },
      ],
    })
    await agrees(ready(ctx), scene, place(scene))
  })

  it('draws steep and 45 degree lines of several widths, square and round capped, across the view edge', async (ctx) => {
    const scene = makeScene({
      palette: [...GREEN, ...BLUE],
      marks: [
        { kind: MARK.LINE, o: [-12.4, -9.7, 70.3, 80.9], p: [7.3, 0, 0, 0] },
        { kind: MARK.LINE, color: 1, flags: MARK_ROUND_CAPS, o: [20.6, 70.2, 95.1, -6.3], p: [4.1, 0, 0, 0] },
        { kind: MARK.LINE, o: [48.2, 3.3, 47.6, 60.9], p: [1.3, 0, 0, 0] },
        { kind: MARK.LINE, color: 1, o: [5.5, 5.5, 5.5, 5.5], p: [3, 0, 0, 0] },
      ],
    })
    await agrees(ready(ctx), scene, place(scene))
  })

  it('draws a glyph at a fractional anchor', async (ctx) => {
    const scene = makeScene({ palette: [0.1, 0.1, 0.12, 1], marks: [{ kind: MARK.GLYPH, o: [30.37, 40.61, 0.15, 0], p: [0, 23.3, 0, 0] }] })
    await agrees(ready(ctx), scene, place(scene), { font: squareFont })
  })

  it('draws a rect in a scaled box before and after a pan by a fraction of a tick', async (ctx) => {
    const p = ready(ctx)
    // Scale 0: base 0, one tick per unit, window 0 to 10, so a tick is 9.6 px. The rect spans ticks 2 to 6.
    const scene = makeScene({
      palette: [...BLUE],
      scales: [0, 1, 0, 10],
      xScale: 0,
      marks: [{ kind: MARK.RECT, u: [0, 0.2, 0, 0.8], ticks: [2, 6, 0, 0] }],
    })
    const before = await agrees(p, scene, place(scene))
    // A pan by 0.37 of a tick: the window origin's fraction carries it, the whole ticks stay 0.
    const after = await agrees(p, scene, place(scene, (pl) => { pl.view[0] = 0.37 }))
    expect(after).not.toEqual(before)
  })

  it('draws a span row of three segments with exact colours and the exact mix at a boundary', async (ctx) => {
    const p = ready(ctx)
    const data = spanData([[0, 300, 0], [300, 500, 1], [800, 200, 2]], [[{ slot: 0, y0: 0, y1: 1 }], [{ slot: 1, y0: 0, y1: 1 }], [{ slot: 2, y0: 0, y1: 1 }]], 3)
    const scene = spanScene(data, [...BLUE, ...RED, ...GREEN], [8.3, 20, 88.3, 30], 0, 1000)
    const pixels = await agrees(p, scene, place(scene), { span: data })
    const pixel = (x: number, y: number): number[] => pixels.slice((y * W + x) * 4, (y * W + x) * 4 + 4)
    // Inside a segment, its colour.
    near(pixel(20, 25), BLUE)
    near(pixel(50, 25), RED)
    // Pixel 32 spans 32 to 33; the boundary at 8.3 + 300 * 0.08 = 32.3 leaves 0.3 of it blue, 0.7 red.
    const mixed = BLUE.map((v, k) => Math.round((0.3 * v + 0.7 * RED[k]) * 255))
    pixel(32, 25).forEach((v, k) => expect(Math.abs(v - mixed[k])).toBeLessThanOrEqual(1))
  })

  it('draws a dense span row as exact dwell shares', async (ctx) => {
    const random = seeded(20261212)
    const segments: [number, number, number][] = []
    let t = 0
    for (let j = 0; j < 4000; j++) {
      const d = 1 + Math.floor(random() * 120)
      segments.push([t, d, Math.floor(random() * 3)])
      t += d + (random() < 0.2 ? Math.floor(random() * 40) : 0)
    }
    const styles: Part[][] = [
      [{ slot: 0, y0: 0, y1: 1 }],
      [{ slot: 1, y0: 0, y1: 1 }],
      [{ slot: 2, y0: 0, y1: 0.5 }, { slot: 3, y0: 0.5, y1: 1 }],
    ]
    const data = spanData(segments, styles, 4)
    const scene = spanScene(data, [...BLUE, ...RED, ...GREEN, ...GOLD], [6.7, 10.2, 90.45, 55.6], 0, t)
    await agrees(ready(ctx), scene, place(scene), { span: data })
  })

  it('draws a 2 by 2 hard grid at a fractional rect', async (ctx) => {
    const values = new Float32Array([0, 0.5, 1, 0.25])
    const scene = makeScene({
      palette: [...BLUE, ...GOLD],
      ramps: [0, 2, -1, -1, -1, 0, 0, 1],
      fields: gridWords(0, 0, 2, 2, 0),
      blocks: [values],
      marks: [{ kind: MARK.FIELD, o: [10.4, 6.3, 70.85, 50.7], p: [0, 0, 0, 0] }],
    })
    await agrees(ready(ctx), scene, place(scene))
  })

  it('moves ink with the continuous position in steps of 0.05 px, never back', async (ctx) => {
    const p = ready(ctx)
    const scene = makeScene({ palette: [1, 1, 1, 1], marks: [{ kind: MARK.RECT, o: [20, 10, 30.3, 30] }] })
    let previous = -Infinity
    let deviation = 0
    for (let k = 0; k <= 40; k++) {
      const shift = k * 0.05
      const { pixels } = await render(p, [{ scene, placement: place(scene, (pl) => { pl.x = shift }) }])
      let sum = 0
      let moment = 0
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const a = pixels[(y * W + x) * 4 + 3]
          sum += a
          moment += a * (x + 0.5)
        }
      }
      const centroid = moment / sum
      deviation = Math.max(deviation, Math.abs(centroid - (25.15 + shift)))
      expect(centroid).toBeGreaterThan(previous)
      previous = centroid
    }
    console.log(`motion sweep: largest deviation of the ink centroid ${deviation.toFixed(4)} px`)
    expect(deviation).toBeLessThanOrEqual(0.05)
  }, 30_000)

  it('gives half alpha halfway through a fade and 0, 1 and the trail value for a timed mark', async (ctx) => {
    const p = ready(ctx)
    const faded = makeScene({ palette: [1, 1, 1, 1], marks: [{ kind: MARK.RECT, fade: PLACE_CHANNELS, o: [10, 10, 40, 40] }] })
    const fadePlacement = place(faded, (pl) => { pl.fades.set([0, 1, 1000], 0) })
    const half = await render(p, [{ scene: faded, placement: fadePlacement }], 1000 + FADE_MS / 2)
    expect(Math.abs(half.pixels[(20 * W + 20) * 4 + 3] - 127.5)).toBeLessThanOrEqual(1)

    const timed = makeScene({
      palette: [1, 1, 1, 1],
      marks: [{ kind: MARK.RECT, flags: MARK_TIMED, t: [100 * TIME_TICKS_PER_MS, 200 * TIME_TICKS_PER_MS], o: [10, 10, 40, 40] }],
    })
    const at = async (time: number): Promise<number> => {
      const { pixels } = await render(p, [{ scene: timed, placement: place(timed, (pl) => { pl.time = time; pl.trail = 100 }) }])
      return pixels[(20 * W + 20) * 4 + 3]
    }
    expect(await at(50)).toBe(0)
    expect(await at(150)).toBe(255)
    expect(Math.abs((await at(250)) - 127.5)).toBeLessThanOrEqual(1)
  })

  it('draws three consecutive plots in one call', async (ctx) => {
    const p = ready(ctx)
    const plots = [0, 1, 2].map((k) => {
      const scene = makeScene({ palette: [...BLUE], marks: [{ kind: MARK.RECT, o: [5 + k * 30, 5, 25 + k * 30, 25] }] })
      return { scene, placement: place(scene) }
    })
    const { drawCalls } = await render(p, plots)
    expect(drawCalls).toBe(1)
  })

  it('ramp: a degenerate domain gives the first stop at lo and the below and above entries elsewhere', async (ctx) => {
    // Stops blue and gold, below red, above green; the domain is 0.4 to 0.4.
    const scene = makeScene({
      palette: [...BLUE, ...GOLD, ...RED, ...GREEN],
      ramps: [0, 2, 2, 3, -1, 0, 0.4, 0.4],
      fields: gridWords(0, 0, 2, 2, 0),
      blocks: [new Float32Array([0.3, 0.4, 0.5, 0.4])],
      marks: [{ kind: MARK.FIELD, o: [10.4, 6.3, 70.85, 50.7] }],
    })
    const pixels = await agreesWithPainter(ready(ctx), scene, place(scene))
    near(pixelAt(pixels, 55, 15), BLUE)
    near(pixelAt(pixels, 25, 15), RED)
    near(pixelAt(pixels, 25, 40), GREEN)
    near(pixelAt(pixels, 55, 40), BLUE)
  })

  it('ramp: missing, below, above, interpolated and stepped colours', async (ctx) => {
    const values = new Float32Array([NaN, -1, 2, 0.1, 0.5, 0.9, 0.3, 0.7])
    const scene = makeScene({
      // Stops 0 to 2, below 3, above 4, missing 5.
      palette: [...BLUE, ...GOLD, ...GREEN, ...RED, 0.5, 0.1, 0.6, 1, 0.3, 0.3, 0.3, 0.6],
      ramps: [0, 3, 3, 4, 5, 0, 0, 1, 0, 3, -1, -1, -1, RAMP_STEPPED, 0, 1],
      fields: [...gridWords(0, 0, 4, 2, 0), ...gridWords(0, 0, 4, 2, 1)],
      blocks: [values],
      marks: [
        { kind: MARK.FIELD, o: [4.3, 3.6, 91.2, 30.15], p: [0, 0, 0, 0] },
        { kind: MARK.FIELD, o: [4.3, 33.4, 91.2, 61.85], p: [1, 0, 0, 0] },
      ],
    })
    await agreesWithPainter(ready(ctx), scene, place(scene))
  })

  it('draws a smooth grid, and a missing value beside a border cell leaves the outer half of that cell its own colour', async (ctx) => {
    const p = ready(ctx)
    const random = seeded(7)
    const smooth = makeScene({
      palette: [...BLUE, ...GOLD, ...RED],
      ramps: [0, 3, -1, -1, -1, 0, 0, 1],
      fields: gridWords(GRID_SMOOTH, 0, 5, 4, 0),
      blocks: [Float32Array.from({ length: 20 }, () => random())],
      marks: [{ kind: MARK.FIELD, o: [7.2, 5.9, 88.65, 58.3] }],
    })
    await agreesWithPainter(p, smooth, place(smooth))
    // 4 by 3 cells of 20 by 16 px from (8, 8); the value at column 1, row 1 is missing (green).
    const values = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, NaN, 0.7, 0.8, 0.9, 0.6, 0.3, 0.2])
    const missing = makeScene({
      palette: [...BLUE, ...GOLD, ...GREEN],
      ramps: [0, 2, -1, -1, 2, 0, 0, 1],
      fields: gridWords(GRID_SMOOTH, 0, 4, 3, 0),
      blocks: [values],
      marks: [{ kind: MARK.FIELD, o: [8, 8, 88, 56] }],
    })
    const pixels = await agreesWithPainter(p, missing, place(missing))
    // Column 0, row 1, outer half (x 8 to 18): held at the border, about its own value 0.5, not the missing green.
    const red = pixelAt(pixels, 10, 32)[0]
    expect(Math.abs(red - 255 * (BLUE[0] + GOLD[0]) / 2)).toBeLessThanOrEqual(4)
  })

  it('draws lines and a rounded rect whose far ends lie 1e8 px outside the view, as the float64 painter does', async (ctx) => {
    const scene = makeScene({
      palette: [...BLUE, ...RED, ...GREEN, ...GOLD],
      marks: [
        { kind: MARK.LINE, o: [-1e8, 6.3, 60.4, 6.3], p: [2.5, 0, 0, 0] },
        { kind: MARK.LINE, color: 1, flags: MARK_ROUND_CAPS, o: [30.2, 14.6, 1e8, 14.6], p: [3, 0, 0, 0] },
        { kind: MARK.LINE, color: 3, o: [-1e8, -1e6, 80.3, 25.2], p: [1.7, 0, 0, 0] },
        // A dash pattern counts from the first point: its phase holds to float32 of the distance, so 1e4 px here.
        { kind: MARK.LINE, color: 3, o: [-1e4 + 0.37, 31.6, 70.2, 31.6], p: [2, 5.5, 3.25, 0] },
        { kind: MARK.RECT, color: 2, o: [-1e8, 36.2, 70.7, 60.9], p: [6.5, 0, 0, 0] },
      ],
    })
    const pixels = await agreesWithPainter(ready(ctx), scene, place(scene))
    near(pixelAt(pixels, 30, 6), BLUE)
    near(pixelAt(pixels, 60, 14), RED)
    near(pixelAt(pixels, 40, 50), GREEN)
  })

  it('draws triangles in four directions, a shadow, a ring and a line with round caps', async (ctx) => {
    const scene = makeScene({
      palette: [...BLUE, ...RED, ...GREEN, ...GOLD, 0, 0, 0, 0.6],
      marks: [
        { kind: MARK.SHADOW, color: 4, o: [52.3, 30.6, 80.85, 50.2], p: [3.2, 0, 0, 0] },
        { kind: MARK.TRIANGLE, o: [4.3, 3.7, 20.8, 17.1], p: [0, 0, 0, 0] },
        { kind: MARK.TRIANGLE, color: 1, o: [24.6, 3.2, 41.15, 18.9], p: [1, 0, 0, 0] },
        { kind: MARK.TRIANGLE, color: 2, o: [44.1, 4.4, 59.7, 17.35], p: [2, 0, 0, 0] },
        { kind: MARK.TRIANGLE, color: 3, o: [63.5, 2.9, 80.2, 19.6], p: [3, 0, 0, 0] },
        { kind: MARK.DISC, color: 2, o: [22.37, 42.81, 0, 0], p: [11.3, 2.4, 0, 0] },
        { kind: MARK.LINE, color: 1, flags: MARK_ROUND_CAPS, o: [40.2, 56.3, 88.7, 36.1], p: [5.2, 0, 0, 0] },
      ],
    })
    await agreesWithPainter(ready(ctx), scene, place(scene, (pl) => { pl.contentScale = 1.1 }))
  })

  it('draws an image from a canvas and from an ImageBitmap', async (ctx) => {
    const p = ready(ctx)
    const random = seeded(31)
    const bytes = (alpha: boolean): number[] => Array.from({ length: 3 * 2 * 4 }, (_, i) => (i % 4 === 3 ? (alpha ? 64 + Math.floor(random() * 192) : 255) : Math.floor(random() * 256)))
    const scene = makeScene({ palette: [], images: [3, 2], marks: [{ kind: MARK.IMAGE, o: [10.3, 8.7, 80.6, 55.2], p: [0, 0, 0, 0] }] })
    await agreesWithPainter(p, scene, place(scene), { images: [{ width: 3, height: 2, data: bytes(false), source: 'canvas' }] })
    await agreesWithPainter(p, scene, place(scene), { images: [{ width: 3, height: 2, data: bytes(true), source: 'bitmap' }] })
  })

  it('draws turned glyphs at a quarter turn and at 0.7 rad', async (ctx) => {
    const scene = makeScene({
      palette: [0.1, 0.1, 0.12, 1],
      marks: [
        { kind: MARK.GLYPH, turn: 0, o: [20.37, 50.61, 0.15, -0.2], p: [0, 23.3, 0, 0] },
        { kind: MARK.GLYPH, turn: 2, o: [52.6, 20.3, 0.1, 0], p: [0, 27.1, 0, 0] },
      ],
    })
    const placement = place(scene, (pl) => { pl.channels.set([-Math.PI / 2, 1, 0.7, 0.5], 0) })
    await agreesWithPainter(ready(ctx), scene, placement, { font: squareFont })
  })

  it('clips to a box, and fades over a soft clip for a rect and a turned glyph', async (ctx) => {
    const scene = makeScene({
      palette: [...BLUE, ...RED, 0.1, 0.1, 0.12, 1],
      marks: [
        { kind: MARK.RECT, clip: 1, o: [4.2, 3.1, 40.7, 60.3] },
        { kind: MARK.RECT, color: 1, clip: 1, flags: MARK_SOFT_CLIP, o: [30.6, 30.4, 92.3, 44.9] },
        { kind: MARK.GLYPH, color: 2, clip: 1, turn: 0, flags: MARK_SOFT_CLIP, o: [60.4, 30.2, 0, 0], p: [0, 30.3, 0, 0] },
      ],
    })
    const placement = place(scene, (pl) => {
      pl.boxes.set([20.3, 10.7, 50.45, 40.2], BOX_STRIDE)
      pl.channels.set([-0.4, 1], 0)
      pl.contentScale = 1.3
    })
    await agreesWithPainter(ready(ctx), scene, placement, { font: squareFont })
  })

  it('draws a pooled grid as the painter does, from hard cells through the blend to the pyramid', async (ctx) => {
    const p = ready(ctx)
    for (const [cols, rows] of [[150, 100], [600, 400], [1200, 800]]) {
      const values = new Float32Array(cols * rows).fill(Number.NaN)
      const random = seeded(cols)
      for (let k = 0; k < 400; k++) values[Math.floor(random() * rows) * cols + Math.floor(random() * cols)] = random() < 0.3 ? 2 : 1
      const scene = built((b) => {
        const ramp = b.ramp(b.colors(Float32Array.of(...RED, ...BLUE)), 2, 1, 2, RAMP_CLAMP, RAMP_CLAMP, RAMP_CLAMP, true)
        b.gridMark(0, 0, 0, 0, 0, 3.3, 2.1, 90.7, 61.4, b.grid(values, cols, rows, ramp, GRID_POOL))
      })
      await agreesWithPainter(p, scene, place(scene))
    }
  }, 60_000)

  it('draws bands whose layers meet without a seam', async (ctx) => {
    const n = 30
    const random = seeded(8)
    const xs = Float32Array.from({ length: n }, (_, i) => (i / (n - 1)) ** 1.3)
    const ys = new Float32Array(4 * n)
    for (let i = 0; i < n; i++) {
      const a = 0.05 + 0.3 * random(), b = a + 0.3 * random(), c = 0.95 - 0.2 * random()
      ys[i] = a
      ys[n + i] = b
      ys[2 * n + i] = Math.min(c, b + 0.4 * random())
      ys[3 * n + i] = c
    }
    const scene = built((b) => {
      const base = b.colors(Float32Array.of(...BLUE, ...RED, ...GREEN))
      b.bandMark(0, 0, 0, 0, 0, 4.6, 3.2, 91.3, 60.9, b.bands(xs, ys, 4, base), 0, 3)
    })
    await agreesWithPainter(ready(ctx), scene, place(scene))
  })

  it('draws an image greyed and dimmed toward a palette colour', async (ctx) => {
    const random = seeded(12)
    const data = Array.from({ length: 3 * 2 * 4 }, (_, i) => (i % 4 === 3 ? 96 + Math.floor(random() * 160) : Math.floor(random() * 256)))
    const scene = built((b) => {
      const tint = b.color(0.2, 0.3, 0.5, 1)
      b.picture(0, 0, 0, 0, 0, 10.3, 8.7, 80.6, 55.2, b.image(3, 2), 0.6, 0.35, tint)
    })
    await agreesWithPainter(ready(ctx), scene, place(scene), { images: [{ width: 3, height: 2, data, source: 'canvas' }] })
  })

  it('draws a value span row through a ramp of 256 stops, sparse and dense', async (ctx) => {
    const p = ready(ctx)
    const stops = new Float32Array(256 * 4)
    for (let i = 0; i < 256; i++) stops.set([i / 255, (i * 7 % 256) / 255, 1 - i / 255, 1], i * 4)
    for (const count of [12, 4000]) {
      const random = seeded(count)
      const start = new Float64Array(count), end = new Float64Array(count), value = new Float64Array(count)
      let t = 0
      for (let j = 0; j < count; j++) {
        start[j] = t
        end[j] = t + 1 + Math.floor(random() * 40)
        value[j] = random() < 0.1 ? Number.NaN : random()
        t = end[j] + (random() < 0.2 ? 3 : 0)
      }
      const field = packValueSpans({ rowStart: Uint32Array.of(0, count), start, end, value, base: 0, ticksPerUnit: 1 })
      const scene = built((b) => {
        b.scale(0, 0, 1, 0, t)
        const missing = b.color(0.5, 0.5, 0.5, 0.5)
        const ramp = b.ramp(b.colors(stops), 256, 0, 1, RAMP_CLAMP, RAMP_CLAMP, missing)
        b.spanRow(0, 0, 0, 0, 0, 5.3, 10.2, 88.6, 50.7, b.valueSpans(field, ramp), 0, 0, t, 0)
      })
      await agreesWithPainter(p, scene, place(scene))
    }
  })

  it('draws a dense span row of 40 slots in passes, with any number of looks', async (ctx) => {
    const slotCount = 40
    const looks: number[] = []
    const parts: number[] = []
    for (let s = 0; s < 300; s++) {
      const n = 1 + (s % 3)
      looks.push(parts.length / 4, n)
      for (let j = 0; j < n; j++) parts.push((s * 7 + j * 13) % slotCount, j / n, (j + 1) / n, spanWeight(j, n))
    }
    const styles = Float32Array.from([...looks, ...parts])
    const count = 6000
    const random = seeded(40)
    const start = new Float64Array(count), end = new Float64Array(count), style = new Uint16Array(count)
    let t = 0
    for (let j = 0; j < count; j++) {
      start[j] = t
      end[j] = t + Math.floor(random() * 30)
      style[j] = Math.floor(random() * 300)
      t = end[j] + (random() < 0.1 ? 5 : 0)
    }
    const field = packSpans({ rowStart: Uint32Array.of(0, count), start, end, style, styles, styleCount: 300, slotCount, base: 0, ticksPerUnit: 1 })
    const colors = new Float32Array(slotCount * 4)
    for (let k = 0; k < slotCount; k++) colors.set([(k * 37 % 64) / 63, (k * 11 % 40) / 39, (k * 23 % 50) / 49, 1], k * 4)
    const scene = built((b) => {
      b.scale(0, 0, 1, 0, t)
      b.spanRow(0, 0, 0, 0, 0, 2.4, 6.6, 93.1, 58.3, b.spans(field, b.colors(colors)), 0, 0, t, 0)
    })
    await agreesWithPainter(ready(ctx), scene, place(scene))
  })

  it('multiplies by fade channels past the first sixteen, up to the last', async (ctx) => {
    const scene = built((b) => {
      const ink = b.color(0.15, 0.35, 0.85, 1)
      for (const [k, channel] of [17, 200, FADE_CHANNELS - 1].entries()) {
        b.fade(PLACE_CHANNELS + channel)
        b.rect(0, 0, 0, 0, 0, 5 + 30 * k, 5, 30 + 30 * k, 50, ink)
      }
    })
    const placement = place(scene, (pl) => {
      for (const [channel, v] of [[17, 0.3], [200, 0.55], [FADE_CHANNELS - 1, 0.8]]) pl.fades.set([v, v], channel * FADE_STRIDE)
    })
    const pixels = await agreesWithPainter(ready(ctx), scene, placement)
    expect(pixelAt(pixels, 17, 20)[3]).toBe(Math.round(0.3 * 255))
    expect(pixelAt(pixels, 77, 20)[3]).toBe(Math.round(0.8 * 255))
  })

  it('fades a soft clip on all four edges by the overhang, for a rect, a disc and a line', async (ctx) => {
    const scene = built((b) => {
      b.box(1, ROLE.DATA)
      const [blue, red, green] = [b.color(0.15, 0.35, 0.85, 1), b.color(0.9, 0.2, 0.1, 1), b.color(0.1, 0.7, 0.3, 1)]
      b.clip(1, true)
      b.rect(1, 0, 0, 1, 1, -25.3, -3.1, 6.7, 40.2, blue)
      b.disc(1, 1, 1, -2.2, -1.7, 9.4, red)
      b.line(1, 0, 0.3, 1, 0.8, -12.5, 0, 4.4, 0, 3.2, green)
    })
    const placement = place(scene, (pl) => {
      pl.boxes.set([14.3, 9.7, 62.45, 41.2], BOX_STRIDE)
      pl.contentScale = 1.3
    })
    await agreesWithPainter(ready(ctx), scene, placement)
  })

  it('follows the playback time: a playhead, a growing disc with a size channel, and no playhead while parked', async (ctx) => {
    const p = ready(ctx)
    const scene = built((b) => {
      b.scale(0, 0, 1, 100, 1000)
      b.box(1, ROLE.DATA, 0)
      const [blue, red] = [b.color(0.15, 0.35, 0.85, 1), b.color(0.9, 0.2, 0.1, 1)]
      b.during(200, 800, true)
      b.disc(1, 0.5, 0.5, 0, 0, 20, red, 0, 4, 3)
      b.plain()
      b.now(true, true)
      b.line(1, 0, 0, 0, 1, 0, 2, 0, -2, 1.7, blue)
      b.now(true, false)
      b.rect(1, 0, 0.8, 0.25, 1, -3, 0, 0, 0, blue)
    })
    for (const time of [PARKED, 350.37, 799.9, 1050]) {
      const placement = place(scene, (pl) => {
        pl.boxes.set([6.2, 4.4, 84.1, 55.3], BOX_STRIDE)
        pl.time = time
        pl.channels[3] = 0.8
      })
      await agreesWithPainter(p, scene, placement)
    }
  })

  it('draws the same pixels after a context loss and restore', async (ctx) => {
    const p = ready(ctx)
    const scene = makeScene({
      palette: [...BLUE, ...RED],
      marks: [
        { kind: MARK.RECT, o: [10.3, 7.6, 61.85, 40.2] },
        { kind: MARK.DISC, color: 1, o: [60.2, 40.7, 0, 0], p: [9.4, 0, 0, 0] },
        { kind: MARK.GLYPH, o: [20.6, 55.3, 0, 0], p: [0, 18.2, 0, 0] },
      ],
    })
    const spec = { clock: 0, font: packFont(squareFont), plots: [{ scene: packScene(scene), placement: packPlacement(place(scene)) }] }
    const result: { before: number[]; after: number[] } | null = await p.evaluate((s) => Reflect.get(globalThis, '__loseAndRestore')(s), spec)
    if (!result) {
      console.warn('glPixels: no WEBGL_lose_context, context loss not exercised')
      ctx.skip()
      return
    }
    expect(result.after.some((v) => v > 0)).toBe(true)
    expect(result.after).toEqual(result.before)
  }, 30_000)
})
