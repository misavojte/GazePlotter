import { describe, it, expect } from 'vitest'
import { checkKit } from '$lib/render/kit/rules'
import type { Decision, KitRule, PlotKit } from '$lib/render/kit'
import type { Font, GlyphRun, Typesetter } from '$lib/render/font'
import { glyphOf } from '$lib/render/text/font'
import { FADE_CHANNELS, PLACE_CHANNELS, ROLE, type SceneBuilder } from '$lib/render/scene'

/** A typesetter with a fixed advance of 0.5 em per character and no ink; it has glyphs for printable ASCII only. */
function fakeText(): Typesetter {
  const codes = Uint32Array.from({ length: 95 }, (_, k) => 32 + k)
  const font: Font = {
    id: 0, faceCount: 2, glyphCount: 2, weights: Int32Array.of(400, 600), metrics: new Float32Array(8),
    mapCodes: codes, mapGlyphs: new Uint16Array(codes.length).fill(1), advance: Float32Array.of(0.5, 0.5, 0.5, 0.5),
    kernStart: new Uint32Array(5), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
    bbox: new Float32Array(16), bands: new Uint32Array(64), segments: new Float32Array(0),
    curveIndex: new Uint32Array(5), curves: new Float32Array(0),
  }
  return {
    font,
    measure: (text) => text.length * 0.5,
    shape(text: string, face: number, run: GlyphRun) {
      const n = Math.min(text.length, run.glyphs.length)
      run.missing = 0
      for (let k = 0; k < n; k++) {
        run.glyphs[k] = glyphOf(font, face, text.charCodeAt(k))
        run.pens[k] = k * 0.5
        if (run.glyphs[k] % font.glyphCount === 0) run.missing++
      }
      run.count = n
      return n * 0.5
    },
  }
}

interface Small extends Decision {
  labelWidth: number
}

const PAD = 10

function decideSmall(_input: number, frame: { width: number; text: Typesetter }): Small {
  const labelWidth = frame.text.measure('Label', 0) * 11
  const fades = new Float32Array(FADE_CHANNELS)
  fades[0] = frame.width > 200 ? 1 : 0
  return { emitKey: 'small', fades, labelWidth }
}

function placeSmall(d: Small, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  boxes[0] = 0
  boxes[1] = 0
  boxes[2] = width
  boxes[3] = height
  const left = (PAD + d.labelWidth) * cs
  boxes[4] = left
  boxes[5] = PAD * cs
  // The right margin equals the left one: a well-behaved plot's ink is centred in its area.
  boxes[6] = Math.max(width - 2 * left, 0)
  boxes[7] = Math.max(height - 2 * PAD * cs, 0)
  channels[0] = 1
}

function emitSmall(_input: number, _d: Small, b: SceneBuilder): void {
  b.box(0, ROLE.PLOT)
  b.box(1, ROLE.DATA)
  const ink = b.color(0.1, 0.1, 0.2, 1)
  const fill = b.color(0.4, 0.6, 0.8, 1)
  b.rect(1, 0, 0, 1, 1, 0, 0, 0, 0, fill)
  // Three abutting rects: within the limit.
  for (let k = 0; k < 3; k++) b.rect(1, k / 3, 0.5, (k + 1) / 3, 0.6, 0, 0, 0, 0, ink)
  b.fade(PLACE_CHANNELS)
  b.label('Label', 0, 11, 0, 0, 0.5, PAD, 4, ink)
  b.plain()
  b.line(1, 0, 1, 1, 1, 0, 0, 0, 0, 1, ink)
}

const good: PlotKit<number, Small> = { name: 'small', decide: decideSmall, place: placeSmall, emit: emitSmall }

function variant(over: Partial<PlotKit<number, Small>>): PlotKit<number, Small> {
  return { ...good, ...over }
}

function snap(v: number): number {
  return Math.round(v)
}

function dropFraction(v: number): number {
  return v - v % 1
}

function truncate(v: number): number {
  return ~~v
}

let maxWidthSeen = 0
let decideCalls = 0
let emitCalls = 0

interface Cols extends Small {
  cols: number
}

// Each kit breaks one rule; the list names the rules checkKit must report for it, and no others.
const bad: [KitRule[], string, PlotKit<number, Small>][] = [
  [['place-continuous', 'still-centred'], 'rounds through a helper', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[4] = snap(boxes[4] + 0.37 * width)
    },
  })],
  [['place-continuous', 'still-centred'], 'rounds a slowly moving quantity through a helper (rows of whole-pixel height)', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[7] = snap(boxes[7] / 30) * 30
    },
  })],
  [['place-continuous'], 'snaps edges to a 1/16 px grid through a helper', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[4] = snap(boxes[4] * 16) / 16
      boxes[6] = snap(boxes[6] * 16) / 16
    },
  })],
  [['place-continuous', 'still-centred'], 'floors by x - x % 1 in a helper', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[7] = dropFraction(boxes[7] / 30) * 30
    },
  })],
  [['place-continuous'], 'truncates by ~~ in a helper', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[6] = truncate(boxes[6] * 4) / 4
    },
  })],
  [['place-arithmetic-only', 'place-continuous', 'still-centred'], 'floors by x - x % 1 in its own source', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      const rows = boxes[7] / 30
      boxes[7] = (rows - rows % 1) * 30
    },
  })],
  [['place-arithmetic-only', 'place-continuous'], 'truncates by ~~ in its own source', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[6] = ~~(boxes[6] * 4) / 4
    },
  })],
  // A new decision may move a box (the board morphs it), but half of DATA's width stands off centre.
  [['still-centred'], 'divides by a count decide takes from the stepped size', {
    ...good,
    decide(input, frame): Cols {
      return { ...decideSmall(input, frame), cols: frame.width >= 480 ? 2 : 1 }
    },
    place(d: Cols, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[6] = boxes[6] / d.cols
    },
  } satisfies PlotKit<number, Cols>],
  [['place-arithmetic-only'], 'holds Math.floor in its source', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[5] = boxes[5] * Math.floor(1.5)
    },
  })],
  [['place-arithmetic-only'], 'allocates', variant({
    place(d, width, height, cs, boxes, channels) {
      const scratch = new Float64Array(2)
      scratch[0] = width
      placeSmall(d, scratch[0], height, cs, boxes, channels)
    },
  })],
  [['place-stateless', 'still-centred'], 'keeps state between calls', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      maxWidthSeen = Math.max(maxWidthSeen, width)
      boxes[5] = boxes[5] + 0.01 * maxWidthSeen
    },
  })],
  [['place-box-zero'], 'box 0 is not the plot', variant({
    place(d, width, height, cs, boxes, channels) {
      placeSmall(d, width, height, cs, boxes, channels)
      boxes[3] = height - 1
    },
  })],
  [['decide-deterministic'], 'decide depends on a counter', variant({
    decide(input, frame) {
      decideCalls++
      return { ...decideSmall(input, frame), emitKey: `small ${decideCalls}` }
    },
  })],
  [['emit-deterministic'], 'emit depends on a counter', variant({
    emit(input, d, b) {
      emitCalls++
      emitSmall(input, d, b)
      b.rect(1, 0.1, 0.1, 0.2, 0.2, 0, 0, 0, emitCalls % 7, 0)
    },
  })],
  [['emit-valid'], 'emit uses a box place never writes', variant({
    emit(input, d, b) {
      emitSmall(input, d, b)
      b.rect(5, 0, 0, 1, 1, 0, 0, 0, 0, 0)
    },
  })],
  [['emit-glyphs'], 'writes a character the font has no glyph for', variant({
    emit(input, d, b) {
      emitSmall(input, d, b)
      b.label('r = 0.5 \u03c1', 0, 10, 1, 0.5, 0.5, 0, 0, 0)
    },
  })],
  [['no-abutting-rects'], 'emit tiles a box with twelve rects', variant({
    emit(input, d, b) {
      emitSmall(input, d, b)
      for (let k = 0; k < 12; k++) b.rect(1, k / 12, 0, (k + 1) / 12, 0.4, 0, 0, 0, 0, k % 2)
    },
  })],
]

describe('checkKit', () => {
  const text = fakeText()

  it('reports nothing for a well-behaved kit', () => {
    expect(checkKit(good, 0, text)).toEqual([])
  })

  for (const [rules, what, kit] of bad) {
    it(`reports ${rules.join(' and ')} and nothing else for a kit that ${what}`, () => {
      const found = new Set(checkKit(kit, 0, text).map(v => v.rule))
      expect([...found].sort()).toEqual([...rules].sort())
    })
  }
})
