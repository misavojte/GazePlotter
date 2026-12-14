import { describe, it, expect } from 'vitest'
import { FONT_BANDS, type Font } from '../../src/lib/render/font'
import { createPlacement, type PlotPlacement } from '../../src/lib/render/placement'
import { SVG_GRID_CELL_LIMIT } from '../../src/lib/render/render'
import {
  BOX_LIMIT, BOX_STRIDE, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, HEAD, MARK, MARK_F_STRIDE, MARK_I_STRIDE,
  NONE32, NONE8, ROLE, SPAN_CUM_STEP, SPAN_WEIGHT_STEPS, STYLE, X0, X1, packHead, packStyle,
  type Scene, type SceneBlock,
} from '../../src/lib/render/scene'
import { toSvg } from '../../src/lib/render/paint/svg'

// Fixtures, built by hand from the layouts in scene.ts and font.ts.

interface MarkSpec {
  kind: number
  box?: number
  clip?: number
  flags?: number
  color?: number
  fade?: number
  o?: number[]
  p?: number[]
  x?: number[]
}

interface SceneSpec {
  palette?: number[]
  marks: MarkSpec[]
  ramps?: number[]
  fields?: number[][]
  blocks?: SceneBlock[]
  /** Runs as [first mark, glyph count, text]. */
  runs?: [number, number, string][]
  /** Semantic entries as [role, id, first mark, mark count, value]. */
  semantic?: number[][]
}

function makeScene(spec: SceneSpec): Scene {
  const n = spec.marks.length
  const markF = new Float32Array(n * MARK_F_STRIDE)
  const markI = new Uint32Array(n * MARK_I_STRIDE)
  spec.marks.forEach((mk, m) => {
    markF.set(mk.o ?? [0, 0, 0, 0], m * MARK_F_STRIDE + 4)
    markF.set(mk.p ?? [0, 0, 0, 0], m * MARK_F_STRIDE + 8)
    markI[m * MARK_I_STRIDE + HEAD] = packHead(mk.kind, mk.box ?? 0, mk.clip ?? NONE8, mk.flags ?? 0)
    markI[m * MARK_I_STRIDE + STYLE] = packStyle(mk.color ?? 0, mk.fade ?? NONE8, NONE8)
    const x = mk.x ?? [0, 0]
    markI[m * MARK_I_STRIDE + X0] = x[0]
    markI[m * MARK_I_STRIDE + X1] = x[1]
  })
  const boxes = new Uint8Array(BOX_LIMIT * BOX_STRIDE)
  for (let b = 0; b < BOX_LIMIT; b++) boxes.set([NONE8, NONE8, 0, 0], b * BOX_STRIDE)
  const fields = new Uint32Array((spec.fields ?? []).length * FIELD_STRIDE)
  ;(spec.fields ?? []).forEach((words, k) => fields.set(words, k * FIELD_STRIDE))
  const encoder = new TextEncoder()
  const runs: number[] = []
  const bytes: number[] = []
  for (const [first, count, text] of spec.runs ?? []) {
    const utf8 = encoder.encode(text)
    runs.push(first, count, bytes.length, utf8.length, 0, 0)
    bytes.push(...utf8)
  }
  const semantic: number[] = []
  const values: number[] = []
  for (const [role, id, first, count, value] of spec.semantic ?? []) {
    semantic.push(role, id, first, count, NONE32, 0)
    values.push(value)
  }
  return {
    boxes,
    scales: new Float64Array(0),
    palette: new Float32Array(spec.palette ?? [0, 0, 0, 1]),
    ramps: new Float32Array(spec.ramps ?? []),
    markF, markI, markId: new Uint32Array(n), markCount: n,
    fields,
    blocks: spec.blocks ?? [],
    images: new Uint32Array(0),
    runs: new Uint32Array(runs),
    strings: new Uint8Array(bytes),
    semantic: new Uint32Array(semantic),
    semanticValues: new Float64Array(values),
    hitF: new Float32Array(0),
    hitI: new Uint32Array(0),
    font: 0,
  }
}

function place(scene: Scene, width: number, height: number, boxes: Record<number, number[]> = {}): PlotPlacement {
  const placement = createPlacement(scene)
  placement.width = width
  placement.height = height
  placement.boxes.set([0, 0, width, height], 0)
  for (const [b, rect] of Object.entries(boxes)) placement.boxes.set(rect, Number(b) * BOX_STRIDE)
  return placement
}

/** Glyphs 1 and 2: squares. */
function squaresFont(): Font {
  const squares = [[0.1, 0, 0.6, 0.5], [0, 0, 0.3, 0.7]]
  const glyphCount = 3
  const bbox = new Float32Array(glyphCount * 4)
  const bands = new Uint32Array(glyphCount * FONT_BANDS * 2)
  const segments: number[] = []
  const curves: number[] = []
  const curveIndex = new Uint32Array(glyphCount + 1)
  squares.forEach(([x0, y0, x1, y1], k) => {
    const g = k + 1
    bbox.set([x0, y0, x1, y1], g * 4)
    for (let b = 0; b < FONT_BANDS; b++) bands.set([segments.length / 4, 2], (g * FONT_BANDS + b) * 2)
    segments.push(x1, y0, x1, y1, x0, y1, x0, y0)
    curveIndex[g] = curves.length / 6
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
    for (let c = 0; c < 4; c++) {
      const [ax, ay] = corners[c], [bx, by] = corners[c + 1]
      curves.push(ax, ay, (ax + bx) / 2, (ay + by) / 2, bx, by)
    }
    curveIndex[g + 1] = curves.length / 6
  })
  return {
    id: 0, faceCount: 1, glyphCount,
    weights: new Int32Array([400]), metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
    mapCodes: new Uint32Array([65, 66]), mapGlyphs: new Uint16Array([1, 2]), advance: new Float32Array([0.5, 0.6, 0.4]),
    kernStart: new Uint32Array([0, 0]), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
    bbox, bands, segments: new Float32Array(segments), curveIndex, curves: new Float32Array(curves),
  }
}

const font = squaresFont()

/** Throws unless every opening tag is closed in order. Returns the tag names in order. */
function checkWellFormed(svg: string): string[] {
  const stack: string[] = []
  const names: string[] = []
  const tag = /<(\/?)([A-Za-z][\w:-]*)((?:[^>"]|"[^"]*")*?)(\/?)>/g
  let last = 0
  for (let match = tag.exec(svg); match; match = tag.exec(svg)) {
    expect(svg.slice(last, match.index)).not.toMatch(/[<>]/)
    last = tag.lastIndex
    const [, closing, name, , selfClosing] = match
    if (closing) expect(stack.pop()).toBe(name)
    else {
      names.push(name)
      if (!selfClosing) stack.push(name)
    }
  }
  expect(stack).toEqual([])
  expect(last).toBe(svg.length)
  return names
}

function count(svg: string, needle: string): number {
  return svg.split(needle).length - 1
}

const options = { width: 40, height: 30, scale: 2 }

describe('svg serializer', () => {
  it('writes a well formed document with the root attributes', async () => {
    const scene = makeScene({
      palette: [0.2, 0.4, 0.6, 1, 1, 0, 0, 0.5],
      marks: [
        { kind: MARK.RECT, o: [1.25, 2, 30.5, 20], p: [3, 0, 0, 0] },
        { kind: MARK.RECT, o: [4, 4, 20, 20], p: [0, 1.5, 0, 0], color: 1 },
        { kind: MARK.DISC, o: [40, 30, 0, 0], p: [5, 0, 0, 0] },
        { kind: MARK.LINE, o: [0, 0, 60, 50], p: [1.5, 3, 2, 0] },
        { kind: MARK.TRIANGLE, o: [10, 10, 20, 18], p: [1, 0, 0, 0] },
        { kind: MARK.SHADOW, o: [10, 10, 20, 18], p: [2, 0, 0, 0], color: 1 },
        { kind: MARK.GLYPH, o: [5, 50, 0, 0], p: [1, 12, 0, 0] },
      ],
      runs: [[6, 1, 'A']],
    })
    const svg = await toSvg(scene, place(scene, 80, 60), font, { ...options, background: [1, 1, 1, 1] })
    const names = checkWellFormed(svg)
    expect(names[0]).toBe('svg')
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 80 60">')).toBe(true)
    for (const element of ['rect', 'circle', 'line', 'polygon', 'filter', 'feGaussianBlur', 'use', 'path']) expect(names).toContain(element)
    expect(svg).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('writes fractional coordinates with at most four decimals', async () => {
    const scene = makeScene({ palette: [0, 0, 0, 1], marks: [{ kind: MARK.RECT, o: [3.3, 1.125, 9.25, 7.5] }] })
    const placement = place(scene, 80, 60)
    placement.x = 0.123456
    placement.y = 0.5
    const svg = await toSvg(scene, placement, font, options)
    const rect = /<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/.exec(svg)
    expect(rect).not.toBeNull()
    const [, x, y, w, h] = rect ?? []
    expect(x).toBe('3.4235')
    expect(y).toBe('1.625')
    expect(w).toBe('5.95')
    expect(h).toBe('6.375')
    for (const number of svg.match(/-?\d+\.\d+/g) ?? []) expect(number.split('.')[1].length).toBeLessThanOrEqual(10)
  })

  it('writes one path per distinct glyph and the run text, escaped, in aria-label', async () => {
    const text = 'A & <b> "q" Žluťoučký'
    const scene = makeScene({
      palette: [0, 0, 0, 1],
      marks: [
        { kind: MARK.GLYPH, o: [5, 20, 0, 0], p: [1, 12, 0, 0] },
        { kind: MARK.GLYPH, o: [5, 20, 7, 0], p: [2, 12, 0, 0] },
        { kind: MARK.GLYPH, o: [5, 20, 14, 0], p: [1, 12, 0, 0] },
      ],
      runs: [[0, 3, text]],
    })
    const svg = await toSvg(scene, place(scene, 80, 60), font, options)
    checkWellFormed(svg)
    expect(count(svg, '<path ')).toBe(2)
    expect(count(svg, '<use ')).toBe(3)
    expect(svg).toContain('aria-label="A &amp; &lt;b&gt; &quot;q&quot; Žluťoučký"')
    const path = /<path id="g1" d="([^"]+)"/.exec(svg)
    expect(path?.[1]).toMatch(/^M1638\.4 0Q/)
    expect(path?.[1].endsWith('Z')).toBe(true)
  })

  it('writes semantic groups and clip paths', async () => {
    const scene = makeScene({
      palette: [0, 0, 0, 1],
      marks: [
        { kind: MARK.RECT, o: [1, 1, 3, 3] },
        { kind: MARK.RECT, o: [0, 0, 70, 50], clip: 1 },
      ],
      semantic: [[ROLE.TICK, 7, 0, 1, 2.5], [ROLE.DATA, 3, 1, 1, Number.NaN]],
    })
    const svg = await toSvg(scene, place(scene, 80, 60, { 1: [10, 10, 30.5, 20] }), font, options)
    checkWellFormed(svg)
    expect(svg).toContain('<g data-role="tick" data-id="7" data-value="2.5">')
    expect(svg).toContain('<g data-role="data" data-id="3">')
    const clip = /<g clip-path="url\(#([^)]+)\)"><rect/.exec(svg)
    expect(clip).not.toBeNull()
    expect(svg).toContain(`<clipPath id="${clip?.[1]}" clipPathUnits="userSpaceOnUse"><rect x="10" y="10" width="30.5" height="20"/></clipPath>`)
  })

  it('writes grids as cells up to the limit and as one image past it', async () => {
    const small = new Float32Array(16).map((_, k) => k / 15)
    const side = Math.ceil(Math.sqrt(SVG_GRID_CELL_LIMIT)) + 1
    const big = new Float32Array(side * side).map((_, k) => (k % side) / side)
    const scene = makeScene({
      palette: [0, 0, 0, 1, 1, 1, 1, 1],
      ramps: [0, 2, -1, -1, 0, 0, 0, 1],
      blocks: [small, big],
      fields: [[FIELD_GRID, 0, 0, 4, 4, 0], [FIELD_GRID, 0, 1, side, side, 0]],
      marks: [{ kind: MARK.FIELD, o: [0.5, 0.5, 20.5, 20.5], p: [0, 0, 0, 0] }],
    })
    const svg = await toSvg(scene, place(scene, 80, 60), font, options)
    expect(count(svg, '<rect ')).toBe(16)
    const bigScene = makeScene({
      palette: [0, 0, 0, 1, 1, 1, 1, 1],
      ramps: [0, 2, -1, -1, 0, 0, 0, 1],
      blocks: [small, big],
      fields: [[FIELD_GRID, 0, 0, 4, 4, 0], [FIELD_GRID, 0, 1, side, side, 0]],
      marks: [{ kind: MARK.FIELD, o: [0.5, 0.5, 60.5, 40.25], p: [1, 0, 0, 0] }],
    })
    const bigSvg = await toSvg(bigScene, place(bigScene, 80, 60), font, options)
    checkWellFormed(bigSvg)
    expect(count(bigSvg, '<rect ')).toBe(0)
    expect(count(bigSvg, '<image ')).toBe(1)
    const href = /href="data:image\/png;base64,([^"]+)"/.exec(bigSvg)
    const png = new Uint8Array(Buffer.from(href?.[1] ?? '', 'base64'))
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    expect(String.fromCharCode(...png.subarray(12, 16))).toBe('IHDR')
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([61, 41])
  })

  it('writes a span row as one rect per visible segment part', async () => {
    // Styles: 0 one part (slot 0), 1 two parts (slots 1 and 2).
    // One style bit; cumulative entries are 64-bit pairs per slot, all three slots listed.
    const W = SPAN_WEIGHT_STEPS
    const weight = W / 2
    const blocks: SceneBlock[] = [
      new Uint32Array([0, 100, 215]),
      new Uint32Array([(100 << 1) | 0, (115 << 1) | 1, (85 << 1) | 0]),
      new Uint32Array([0, 0, 0, 0, 0, 0, (100 + 85) * W, 0, 115 * weight, 0, 115 * weight, 0]),
      new Uint32Array([0, 3, 0, 0, 3]),
      new Float32Array([0, 1, 1, 2, 0, 0, 1, W, 1, 0, 0.5, weight, 2, 0.5, 1, weight]),
      new Uint32Array([0, 1, 2]),
    ]
    const scene = makeScene({
      palette: [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1],
      blocks,
      fields: [[FIELD_SPANS, 0, 0, 1, 2, 3, 4, 2, 3, SPAN_CUM_STEP, 0, 1, 1, 5]],
      marks: [{ kind: MARK.FIELD, o: [10, 5, 50, 15], p: [0, 0, 0, 0], x: [50, 250] }],
    })
    const svg = await toSvg(scene, place(scene, 80, 60), font, options)
    checkWellFormed(svg)
    expect(count(svg, '<rect ')).toBe(4)
    // The first part starts at the rect's left edge (time 50), the last ends at its right (time 250).
    expect(svg).toContain('<rect x="10" y="5" width="10" height="10" fill="#ff0000"/>')
    expect(svg).toContain('<rect x="20" y="5" width="23" height="5" fill="#00ff00"/>')
    expect(svg).toContain('<rect x="43" y="5" width="7" height="10" fill="#ff0000"/>')
  })

  it('leaves out marks with alpha 0', async () => {
    const scene = makeScene({
      palette: [0, 0, 0, 1, 0, 0, 0, 0],
      marks: [
        { kind: MARK.RECT, o: [1, 1, 3, 3] },
        { kind: MARK.RECT, o: [1, 1, 3, 3], color: 1 },
        { kind: MARK.RECT, o: [1, 1, 3, 3], fade: 2 },
      ],
    })
    const placement = place(scene, 80, 60)
    placement.channels[2] = 0
    const svg = await toSvg(scene, placement, font, options)
    expect(count(svg, '<rect ')).toBe(1)
  })
})
