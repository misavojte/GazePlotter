// The scene builder: a kit's calls become the planes and tables of scene.ts. Positions are stored
// as given; the one rounding is a data value on a scale to its tick.
import type { GlyphRun, Typesetter } from '../font'
import {
  BANDS_LINES, BANDS_PALETTE_BASE, BANDS_POINTS, BANDS_XS, BANDS_YS, BOX_LIMIT, BOX_STRIDE, FIELD_BANDS, FIELD_GRID,
  FIELD_LIMIT, FIELD_SPANS, FIELD_STRIDE, GRID_COLS, GRID_POOL, GRID_PYRAMID, GRID_RAMP, GRID_ROWS, GRID_SMOOTH, GRID_VALUES,
  HEAD, HIT_F_STRIDE, HIT_I_STRIDE, IMAGE_LIMIT, IMAGE_STRIDE, MARK, MARK_F_STRIDE, MARK_GROW, MARK_I_STRIDE, MARK_NOW_X0,
  MARK_KEEP_INSIDE, MARK_NOW_X1, MARK_ROUND_CAPS, MARK_SOFT_CLIP, MARK_TIMED, NONE32, NONE8, O0X, O0Y, O1X, O1Y, P0, P1, P2, P3,
  PALETTE_STRIDE, RAMP_CLAMP, RAMP_LIMIT, RAMP_SHARED, RAMP_STEPPED, RAMP_STRIDE, RUN_STRIDE, SCALE_BASE, SCALE_LENGTH,
  SCALE_LIMIT, SCALE_ORIGIN, SCALE_STRIDE, SCALE_TICKS_PER_UNIT, SEMANTIC_STRIDE, SPAN_ROW_STRIDE, SPAN_STYLE_BITS_LIMIT,
  SPANS_CUM, SPANS_CUM_STEP, SPANS_META, SPANS_PALETTE_BASE, SPANS_ROW_COUNT, SPANS_ROWS, SPANS_SLOT_COUNT,
  SPANS_SLOT_LISTS, SPANS_STARTS, SPANS_STYLE_BITS, SPANS_STYLE_COUNT, SPANS_STYLES, SPANS_VALUES, STYLE, T0, T1,
  TIME_TICKS_PER_MS, U0X, U0Y, U1X, U1Y, X0, X1, Y0, Y1, headBox, packHead, packStyle, type CreateSceneBuilder,
  type Scene, type SceneBlock, type SceneBuilder, type SpanField, type ValueSpanField,
} from '../scene'
import { glyphOf } from '../text/font'
import { gridPyramid } from './pyramid'

class F32 {
  a: Float32Array
  n = 0
  constructor(capacity: number) {
    this.a = new Float32Array(capacity)
  }
  reserve(count: number): number {
    const at = this.n
    if (at + count > this.a.length) {
      const next = new Float32Array(Math.max(this.a.length * 2, at + count))
      next.set(this.a)
      this.a = next
    }
    this.n = at + count
    return at
  }
  trim(): Float32Array {
    return this.a.slice(0, this.n)
  }
}

class U32 {
  a: Uint32Array
  n = 0
  constructor(capacity: number) {
    this.a = new Uint32Array(capacity)
  }
  reserve(count: number): number {
    const at = this.n
    if (at + count > this.a.length) {
      const next = new Uint32Array(Math.max(this.a.length * 2, at + count))
      next.set(this.a)
      this.a = next
    }
    this.n = at + count
    return at
  }
  trim(): Uint32Array {
    return this.a.slice(0, this.n)
  }
}

class F64 {
  a: Float64Array
  n = 0
  constructor(capacity: number) {
    this.a = new Float64Array(capacity)
  }
  reserve(count: number): number {
    const at = this.n
    if (at + count > this.a.length) {
      const next = new Float64Array(Math.max(this.a.length * 2, at + count))
      next.set(this.a)
      this.a = next
    }
    this.n = at + count
    return at
  }
  trim(): Float64Array {
    return this.a.slice(0, this.n)
  }
}

class U8 {
  a: Uint8Array
  n = 0
  constructor(capacity: number) {
    this.a = new Uint8Array(capacity)
  }
  reserve(count: number): number {
    const at = this.n
    if (at + count > this.a.length) {
      const next = new Uint8Array(Math.max(this.a.length * 2, at + count))
      next.set(this.a)
      this.a = next
    }
    this.n = at + count
    return at
  }
  trim(): Uint8Array {
    return this.a.slice(0, this.n)
  }
}

interface OpenEntry {
  slot: number
  firstMark: number
  firstRun: number
}

export const createSceneBuilder: CreateSceneBuilder = (text: Typesetter): SceneBuilder => {
  const boxes = new Uint8Array(BOX_LIMIT * BOX_STRIDE)
  for (let b = 0; b < BOX_LIMIT; b++) {
    boxes[b * BOX_STRIDE] = NONE8
    boxes[b * BOX_STRIDE + 1] = NONE8
  }
  const scales = new Float64Array(SCALE_LIMIT * SCALE_STRIDE)
  const scaleDeclared = new Uint8Array(SCALE_LIMIT)
  let scaleCount = 0

  const palette = new F32(64 * PALETTE_STRIDE)
  const ramps = new F32(4 * RAMP_STRIDE)
  const markF = new F32(256 * MARK_F_STRIDE)
  const markI = new U32(256 * MARK_I_STRIDE)
  const markId = new U32(256)
  const fields = new U32(4 * FIELD_STRIDE)
  const images = new U32(2 * IMAGE_STRIDE)
  const runs = new U32(16 * RUN_STRIDE)
  const strings = new U8(256)
  const semantic = new U32(16 * SEMANTIC_STRIDE)
  const semanticValues = new F64(16)
  const hitF = new F32(8 * HIT_F_STRIDE)
  const hitI = new U32(8 * HIT_I_STRIDE)
  const blocks: SceneBlock[] = []
  const blockIndex = new Map<SceneBlock, number>()
  const stack: OpenEntry[] = []
  const encoder = new TextEncoder()

  let fadeChannel = NONE8
  let clipBox = NONE8
  let softClip = false
  let keepInside = false
  let currentId = 0
  let timed = false
  let grow = false
  let t0 = 0
  let t1 = 0
  let nowFlags = 0
  let markCount = 0
  let shaped: GlyphRun = glyphRun(64)
  const missing = new Set<number>()
  let missingList: number[] = []

  function glyphRun(capacity: number): GlyphRun {
    return { glyphs: new Uint32Array(capacity), pens: new Float32Array(capacity), count: 0, missing: 0 }
  }

  function checkBox(box: number): void {
    if (!(box >= 0 && box < BOX_LIMIT && Number.isInteger(box))) throw new RangeError(`box ${box} is outside 0 to ${BOX_LIMIT - 1}`)
  }

  function tickOn(s: number, value: number): number {
    if (!(s < SCALE_LIMIT) || scaleDeclared[s] === 0) throw new RangeError(`scale ${s} is not declared`)
    const tick = Math.round((value - scales[s * SCALE_STRIDE + SCALE_BASE]) * scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT])
    if (!(tick >= 0 && tick <= 0xffffffff)) throw new RangeError(`value ${value} lies outside the ticks of scale ${s}`)
    return tick
  }

  /** Writes one coordinate: the unit value on an unscaled axis, else the tick; for a MARK_NOW x, the offset from the time in signed ticks. */
  function coordinate(box: number, axis: 0 | 1, value: number, f: number, i: number, now = false): void {
    const s = boxes[box * BOX_STRIDE + axis]
    if (now) {
      if (s === NONE8) throw new RangeError(`box ${box} has no x scale for a mark that follows the time`)
      markF.a[f] = 0
      markI.a[i] = Math.round(value * scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT]) >>> 0
    } else if (s === NONE8) {
      markF.a[f] = value
      markI.a[i] = 0
    } else {
      markF.a[f] = 0
      markI.a[i] = tickOn(s, value)
    }
  }

  /** Appends a mark with the held state; returns its index. Positions and parameters are written by the caller. */
  function mark(kind: number, box: number, color: number, flags: number, turn: number): number {
    checkBox(box)
    const m = markCount++
    const f = markF.reserve(MARK_F_STRIDE)
    const i = markI.reserve(MARK_I_STRIDE)
    markId.reserve(1)
    markF.a.fill(0, f, f + MARK_F_STRIDE)
    let all = flags | nowFlags
    if (softClip && clipBox !== NONE8) all |= MARK_SOFT_CLIP
    if (keepInside && clipBox !== NONE8 && kind === MARK.GLYPH && turn === NONE8) all |= MARK_KEEP_INSIDE
    if (timed) all |= MARK_TIMED | (grow ? MARK_GROW : 0)
    markI.a[i + HEAD] = packHead(kind, box, clipBox, all)
    markI.a[i + STYLE] = packStyle(color, fadeChannel, turn)
    markI.a[i + T0] = timed ? t0 : 0
    markI.a[i + T1] = timed ? t1 : 0
    markI.a[i + X0] = 0
    markI.a[i + X1] = 0
    markI.a[i + Y0] = 0
    markI.a[i + Y1] = 0
    markId.a[m] = currentId
    return m
  }

  function rectPoints(m: number, box: number, x0: number, y0: number, x1: number, y1: number, ox0: number, oy0: number, ox1: number, oy1: number): void {
    const f = m * MARK_F_STRIDE
    const i = m * MARK_I_STRIDE
    coordinate(box, 0, x0, f + U0X, i + X0, (nowFlags & MARK_NOW_X0) !== 0)
    coordinate(box, 1, y0, f + U0Y, i + Y0)
    coordinate(box, 0, x1, f + U1X, i + X1, (nowFlags & MARK_NOW_X1) !== 0)
    coordinate(box, 1, y1, f + U1Y, i + Y1)
    markF.a[f + O0X] = ox0
    markF.a[f + O0Y] = oy0
    markF.a[f + O1X] = ox1
    markF.a[f + O1Y] = oy1
  }

  function block(data: SceneBlock): number {
    const known = blockIndex.get(data)
    if (known !== undefined) return known
    const index = blocks.length
    blocks.push(data)
    blockIndex.set(data, index)
    return index
  }

  function field(): number {
    if (fields.n >= FIELD_LIMIT * FIELD_STRIDE) throw new RangeError(`more than ${FIELD_LIMIT} fields`)
    const at = fields.reserve(FIELD_STRIDE)
    fields.a.fill(0, at, at + FIELD_STRIDE)
    return at
  }

  const builder: SceneBuilder = {
    text,
    get missing(): readonly number[] {
      if (missingList.length !== missing.size) missingList = [...missing].sort((a, b) => a - b)
      return missingList
    },

    box(index, role, xScale = NONE8, yScale = NONE8) {
      checkBox(index)
      boxes[index * BOX_STRIDE] = xScale
      boxes[index * BOX_STRIDE + 1] = yScale
      boxes[index * BOX_STRIDE + 2] = role
      boxes[index * BOX_STRIDE + 3] = 0
    },

    scale(index, base, ticksPerUnit, origin, length) {
      if (!(index >= 0 && index < SCALE_LIMIT && Number.isInteger(index))) throw new RangeError(`scale ${index} is outside 0 to ${SCALE_LIMIT - 1}`)
      const s = index * SCALE_STRIDE
      scales[s + SCALE_BASE] = base
      scales[s + SCALE_TICKS_PER_UNIT] = ticksPerUnit
      scales[s + SCALE_ORIGIN] = origin
      scales[s + SCALE_LENGTH] = length
      scaleDeclared[index] = 1
      scaleCount = Math.max(scaleCount, index + 1)
    },

    color(r, g, b, a) {
      const at = palette.reserve(PALETTE_STRIDE)
      palette.a[at] = r
      palette.a[at + 1] = g
      palette.a[at + 2] = b
      palette.a[at + 3] = a
      return at / PALETTE_STRIDE
    },

    colors(rgba) {
      const at = palette.reserve(rgba.length)
      palette.a.set(rgba, at)
      return at / PALETTE_STRIDE
    },

    ramp(first, count, lo, hi, below = RAMP_CLAMP, above = RAMP_CLAMP, missingEntry = RAMP_CLAMP, stepped = false, shared = false) {
      if (ramps.n >= RAMP_LIMIT * RAMP_STRIDE) throw new RangeError(`more than ${RAMP_LIMIT} ramps`)
      const at = ramps.reserve(RAMP_STRIDE)
      const r = ramps.a
      r[at] = first
      r[at + 1] = count
      r[at + 2] = below
      r[at + 3] = above
      r[at + 4] = missingEntry
      r[at + 5] = (stepped ? RAMP_STEPPED : 0) | (shared ? RAMP_SHARED : 0)
      r[at + 6] = lo
      r[at + 7] = hi
      return at / RAMP_STRIDE
    },

    block,

    grid(values, cols, rows, ramp, mode = 0) {
      const flags = Number(mode)
      if (flags !== 0 && flags !== GRID_SMOOTH && flags !== GRID_POOL) throw new RangeError(`grid mode ${mode} is not 0, GRID_SMOOTH or GRID_POOL`)
      const at = field()
      const w = fields.a
      w[at] = FIELD_GRID
      w[at + 1] = flags
      w[at + GRID_VALUES] = block(values)
      w[at + GRID_COLS] = cols
      w[at + GRID_ROWS] = rows
      w[at + GRID_RAMP] = ramp
      if (flags === GRID_POOL) w[at + GRID_PYRAMID] = block(gridPyramid(values, cols, rows))
      return at / FIELD_STRIDE
    },

    spans(span: SpanField, paletteBase: number) {
      if (!(span.styleBits >= 0 && span.styleBits <= SPAN_STYLE_BITS_LIMIT && span.styleCount <= 2 ** span.styleBits)) {
        throw new RangeError(`${span.styleCount} span looks do not fit ${span.styleBits} style bits (at most ${SPAN_STYLE_BITS_LIMIT})`)
      }
      const at = field()
      const w = fields.a
      w[at] = FIELD_SPANS
      w[at + 1] = 0
      w[at + SPANS_STARTS] = block(span.starts)
      w[at + SPANS_META] = block(span.meta)
      w[at + SPANS_CUM] = block(span.cum)
      w[at + SPANS_ROWS] = block(span.rows)
      w[at + SPANS_STYLES] = block(span.styles)
      w[at + SPANS_STYLE_COUNT] = span.styleCount
      w[at + SPANS_SLOT_COUNT] = span.slotCount
      w[at + SPANS_CUM_STEP] = span.cumStep
      w[at + SPANS_PALETTE_BASE] = paletteBase
      w[at + SPANS_ROW_COUNT] = Math.floor(span.rows.length / SPAN_ROW_STRIDE)
      w[at + SPANS_STYLE_BITS] = span.styleBits
      w[at + SPANS_SLOT_LISTS] = block(span.slotLists)
      return at / FIELD_STRIDE
    },

    valueSpans(span: ValueSpanField, ramp: number) {
      const at = field()
      const w = fields.a
      w[at] = FIELD_SPANS
      w[at + 1] = SPANS_VALUES
      w[at + SPANS_STARTS] = block(span.starts)
      w[at + SPANS_META] = block(span.meta)
      w[at + SPANS_CUM] = block(span.cum)
      w[at + SPANS_ROWS] = block(span.rows)
      w[at + SPANS_STYLES] = block(span.values)
      w[at + SPANS_CUM_STEP] = span.cumStep
      w[at + SPANS_PALETTE_BASE] = ramp
      w[at + SPANS_ROW_COUNT] = Math.floor(span.rows.length / SPAN_ROW_STRIDE)
      return at / FIELD_STRIDE
    },

    bands(xs, ys, lines, paletteBase) {
      if (!(lines >= 2 && ys.length === lines * xs.length && xs.length >= 2)) throw new RangeError(`a band field needs 2 or more points and lines, and ${lines} x ${xs.length} y values`)
      const at = field()
      const w = fields.a
      w[at] = FIELD_BANDS
      w[at + BANDS_XS] = block(xs)
      w[at + BANDS_YS] = block(ys)
      w[at + BANDS_POINTS] = xs.length
      w[at + BANDS_LINES] = lines
      w[at + BANDS_PALETTE_BASE] = paletteBase
      return at / FIELD_STRIDE
    },

    image(width, height) {
      if (images.n >= IMAGE_LIMIT * IMAGE_STRIDE) throw new RangeError(`more than ${IMAGE_LIMIT} image slots`)
      const at = images.reserve(IMAGE_STRIDE)
      images.a[at] = width
      images.a[at + 1] = height
      return at / IMAGE_STRIDE
    },

    fade(channel) {
      fadeChannel = channel
    },
    clip(box, soft = false, inside = false) {
      if (box !== NONE8) checkBox(box)
      clipBox = box
      softClip = soft
      keepInside = inside
    },
    id(id) {
      currentId = id
    },
    during(startMs, endMs, growing = false) {
      timed = true
      grow = growing
      t0 = Math.round(startMs * TIME_TICKS_PER_MS)
      t1 = Math.round(endMs * TIME_TICKS_PER_MS)
    },
    now(first, second) {
      nowFlags = (first ? MARK_NOW_X0 : 0) | (second ? MARK_NOW_X1 : 0)
    },
    plain() {
      fadeChannel = NONE8
      clipBox = NONE8
      softClip = false
      keepInside = false
      currentId = 0
      timed = false
      grow = false
      nowFlags = 0
    },

    rect(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, color, radius = 0, stroke = 0) {
      const m = mark(MARK.RECT, box, color, 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      markF.a[m * MARK_F_STRIDE + P0] = radius
      markF.a[m * MARK_F_STRIDE + P1] = stroke
      return m
    },

    disc(box, x, y, ox, oy, radius, color, stroke = 0, startRadius = 0, size = NONE8) {
      const m = mark(MARK.DISC, box, color, 0, size)
      rectPoints(m, box, x, y, x, y, ox, oy, ox, oy)
      markF.a[m * MARK_F_STRIDE + P0] = radius
      markF.a[m * MARK_F_STRIDE + P1] = stroke
      markF.a[m * MARK_F_STRIDE + P2] = startRadius
      return m
    },

    line(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, width, color, dash = 0, gap = 0, roundCaps = false) {
      const m = mark(MARK.LINE, box, color, roundCaps ? MARK_ROUND_CAPS : 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      const f = m * MARK_F_STRIDE
      markF.a[f + P0] = width
      markF.a[f + P1] = dash
      markF.a[f + P2] = gap
      return m
    },

    triangle(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, direction, color) {
      const m = mark(MARK.TRIANGLE, box, color, 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      markF.a[m * MARK_F_STRIDE + P0] = direction
      return m
    },

    shadow(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, sigma, color) {
      const m = mark(MARK.SHADOW, box, color, 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      markF.a[m * MARK_F_STRIDE + P0] = sigma
      return m
    },

    label(content, face, size, box, x, y, ox, oy, color, align = 0, turn = NONE8) {
      checkBox(box)
      // shape normalises to NFC (font.ts), which may change the number of code points: a run
      // filled to its capacity may have been cut, so it grows until the text fits.
      let widthEm = text.shape(content, face, shaped)
      while (shaped.count === shaped.glyphs.length) {
        shaped = glyphRun(shaped.glyphs.length * 2)
        widthEm = text.shape(content, face, shaped)
      }
      const font = text.font
      const bbox = font.bbox
      const turned = turn !== NONE8
      const firstMark = markCount
      // The run's line box, for a soft clip (scene.ts, GLYPH).
      const start = turned ? 0 : -align * widthEm * size
      const top = -font.metrics[face * 4] * size
      const bottom = -font.metrics[face * 4 + 1] * size
      if (shaped.missing > 0) {
        const normal = content.normalize('NFC')
        for (let i = 0; i < normal.length;) {
          const cp = normal.codePointAt(i) ?? 0
          i += cp > 0xffff ? 2 : 1
          if (glyphOf(font, face, cp) === face * font.glyphCount) missing.add(cp)
        }
      }
      let inked = 0
      for (let k = 0; k < shaped.count; k++) {
        const g = shaped.glyphs[k]
        // The missing glyph draws nothing; its advance stays, so measure and draw agree.
        if (g % font.glyphCount === 0) continue
        if (!(bbox[g * 4 + 2] > bbox[g * 4])) continue
        const m = mark(MARK.GLYPH, box, color, 0, turned ? turn : NONE8)
        rectPoints(m, box, x, y, x, y, ox, oy, 0, 0)
        const f = m * MARK_F_STRIDE
        const pen = shaped.pens[k]
        if (turned) {
          markF.a[f + O1X] = pen * size
          markF.a[f + O1Y] = -align * widthEm * size
        } else {
          markF.a[f + O1X] = (pen - align * widthEm) * size
          markF.a[f + O1Y] = 0
        }
        markF.a[f + P0] = g
        markF.a[f + P1] = size
        markF.a[f + P2] = start
        markF.a[f + P3] = start + widthEm * size
        markF.a[f + U1X] = top
        markF.a[f + U1Y] = bottom
        markI.a[m * MARK_I_STRIDE + X1] = 0
        markI.a[m * MARK_I_STRIDE + Y1] = 0
        inked++
      }
      const bytes = encoder.encode(content)
      const s = strings.reserve(bytes.length)
      strings.a.set(bytes, s)
      const r = runs.reserve(RUN_STRIDE)
      runs.a[r] = firstMark
      runs.a[r + 1] = inked
      runs.a[r + 2] = s
      runs.a[r + 3] = bytes.length
      runs.a[r + 4] = currentId
      runs.a[r + 5] = face
      return widthEm * size
    },

    gridMark(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, fieldIndex) {
      const m = mark(MARK.FIELD, box, 0, 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      markF.a[m * MARK_F_STRIDE + P0] = fieldIndex
      return m
    },

    spanRow(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, fieldIndex, row, from, to, scale) {
      checkBox(box)
      const xScale = boxes[box * BOX_STRIDE]
      const s = xScale !== NONE8 ? xScale : scale
      if (s === undefined || s === NONE8) throw new RangeError('a span row needs a scaled x axis or a scale')
      const a = tickOn(s, from)
      const b = tickOn(s, to)
      const m = mark(MARK.FIELD, box, 0, 0, NONE8)
      // On a scaled x axis coordinate() writes the ticks of from and to; x0 and x1 are ignored.
      rectPoints(m, box, xScale !== NONE8 ? from : x0, y0, xScale !== NONE8 ? to : x1, y1, ox0, oy0, ox1, oy1)
      const i = m * MARK_I_STRIDE
      markI.a[i + X0] = a
      markI.a[i + X1] = b
      markF.a[m * MARK_F_STRIDE + P0] = fieldIndex
      markF.a[m * MARK_F_STRIDE + P1] = row
      return m
    },

    bandMark(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, fieldIndex, first, count) {
      const m = mark(MARK.FIELD, box, 0, 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      const f = m * MARK_F_STRIDE
      markF.a[f + P0] = fieldIndex
      markF.a[f + P1] = first
      markF.a[f + P2] = count
      return m
    },

    picture(box, x0, y0, x1, y1, ox0, oy0, ox1, oy1, slot, desaturate = 0, dim = 0, dimColor = 0) {
      const m = mark(MARK.IMAGE, box, dimColor, 0, NONE8)
      rectPoints(m, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1)
      const f = m * MARK_F_STRIDE
      markF.a[f + P0] = slot
      markF.a[f + P1] = desaturate
      markF.a[f + P2] = dim
      return m
    },

    begin(role, id = 0, value = NaN) {
      const at = semantic.reserve(SEMANTIC_STRIDE)
      semantic.a[at] = role
      semantic.a[at + 1] = id
      const v = semanticValues.reserve(1)
      semanticValues.a[v] = value
      stack.push({ slot: at, firstMark: markCount, firstRun: runs.n / RUN_STRIDE })
    },

    end() {
      const entry = stack.pop()
      if (entry === undefined) throw new Error('end without begin')
      const w = semantic.a
      const marks = markCount - entry.firstMark
      w[entry.slot + 2] = entry.firstMark
      w[entry.slot + 3] = marks
      w[entry.slot + 4] = runs.n / RUN_STRIDE > entry.firstRun ? entry.firstRun : NONE32
      w[entry.slot + 5] = marks > 0 ? headBox(markI.a[entry.firstMark * MARK_I_STRIDE + HEAD]) : NONE32
    },

    region(role, id, box, x0, y0, x1, y1, ox0, oy0, ox1, oy1) {
      checkBox(box)
      const f = hitF.reserve(HIT_F_STRIDE)
      const h = hitF.a
      h[f] = x0
      h[f + 1] = y0
      h[f + 2] = x1
      h[f + 3] = y1
      h[f + 4] = ox0
      h[f + 5] = oy0
      h[f + 6] = ox1
      h[f + 7] = oy1
      const i = hitI.reserve(HIT_I_STRIDE)
      hitI.a[i] = id
      hitI.a[i + 1] = box
      hitI.a[i + 2] = role
    },

    finish(): Scene {
      if (stack.length > 0) throw new Error(`${stack.length} semantic entries are not ended`)
      return {
        font: text.font.id,
        boxes: boxes.slice(),
        scales: scales.slice(0, scaleCount * SCALE_STRIDE),
        palette: palette.trim(),
        ramps: ramps.trim(),
        markF: markF.trim(),
        markI: markI.trim(),
        markId: markId.trim(),
        markCount,
        fields: fields.trim(),
        blocks: blocks.slice(),
        images: images.trim(),
        runs: runs.trim(),
        strings: strings.trim(),
        semantic: semantic.trim(),
        semanticValues: semanticValues.trim(),
        hitF: hitF.trim(),
        hitI: hitI.trim(),
      }
    },
  }
  return builder
}
