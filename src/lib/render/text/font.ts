// Opens the font tables (src/lib/render/text/figtree.fonttable) and measures and shapes text with
// them. One glyph per code point, advances plus pair kerning. Pure: no DOM, loads in Node.
import {
  FACE_RECORD_INTS,
  FACE_SECTION,
  FLAT_TOLERANCE,
  FONT_BANDS,
  FONT_FACE_BASE,
  FONT_HEADER_BYTES,
  FONT_MAGIC,
  FONT_SECTION,
  FONT_UNITS,
  FONT_VERSION,
  type CreateGlyphRun,
  type CreateTypesetter,
  type Font,
  type GlyphOf,
  type Measure,
  type OpenFont,
  type Shape,
} from '../font'

interface Section {
  offset: number
  length: number
  count: number
}

function readSections(view: DataView, count: number): Map<number, Section> {
  const sections = new Map<number, Section>()
  for (let i = 0; i < count; i++) {
    const at = FONT_HEADER_BYTES + i * 16
    const kind = view.getUint32(at, true)
    const offset = view.getUint32(at + 4, true)
    const length = view.getUint32(at + 8, true)
    if (offset % 4 !== 0 || offset + length > view.byteLength) throw new Error(`font section ${kind} out of bounds`)
    sections.set(kind, { offset, length, count: view.getUint32(at + 12, true) })
  }
  return sections
}

function section(sections: Map<number, Section>, kind: number): Section {
  const s = sections.get(kind)
  if (s === undefined) throw new Error(`font section ${kind} missing`)
  return s
}

/** Grows by doubling; the tables are built once per opened font. */
class FloatList {
  data = new Float32Array(1024)
  length = 0
  push4(a: number, b: number, c: number, d: number): void {
    if (this.length + 4 > this.data.length) {
      const next = new Float32Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    const at = this.length
    this.data[at] = a
    this.data[at + 1] = b
    this.data[at + 2] = c
    this.data[at + 3] = d
    this.length = at + 4
  }
}

/** FNV-1a, 32 bit, over the file: the font's identity (font.ts, Font.id). */
function fontId(bytes: Uint8Array): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193)
  return hash >>> 0
}

export const openFont: OpenFont = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < FONT_HEADER_BYTES) throw new Error('font file too short')
  if (view.getUint32(0, true) !== FONT_MAGIC) throw new Error('not a GazePlotter font file')
  const version = view.getUint32(4, true)
  if (version !== FONT_VERSION) throw new Error(`font file version ${version}, expected ${FONT_VERSION}`)
  if (view.getUint32(8, true) !== bytes.byteLength) throw new Error('font file length does not match its header')
  const sectionCount = view.getUint32(12, true)
  const faceCount = view.getUint32(16, true)
  const glyphCount = view.getUint32(20, true)
  if (FONT_HEADER_BYTES + sectionCount * 16 > bytes.byteLength) throw new Error('font section table out of bounds')
  const sections = readSections(view, sectionCount)
  const total = faceCount * glyphCount

  const faces = section(sections, FONT_SECTION.FACES)
  const weights = new Int32Array(faceCount)
  const metrics = new Float32Array(faceCount * 4)
  for (let f = 0; f < faceCount; f++) {
    const at = faces.offset + f * FACE_RECORD_INTS * 4
    weights[f] = view.getInt32(at, true)
    for (let k = 0; k < 4; k++) metrics[f * 4 + k] = view.getInt32(at + 4 + k * 4, true) / FONT_UNITS
  }

  const codes = section(sections, FONT_SECTION.MAP_CODES)
  const glyphsOfCodes = section(sections, FONT_SECTION.MAP_GLYPHS)
  const mapCodes = new Uint32Array(codes.count)
  const mapGlyphs = new Uint16Array(codes.count)
  for (let i = 0; i < codes.count; i++) {
    mapCodes[i] = view.getUint32(codes.offset + i * 4, true)
    mapGlyphs[i] = view.getUint16(glyphsOfCodes.offset + i * 2, true)
  }

  const advance = new Float32Array(total)
  const kernStart = new Uint32Array(faceCount + 1)
  let kernTotal = 0
  let curveTotal = 0
  for (let f = 0; f < faceCount; f++) {
    const base = FONT_FACE_BASE * (f + 1)
    kernStart[f] = kernTotal
    kernTotal += section(sections, base + FACE_SECTION.KERN_KEYS).count
    curveTotal += section(sections, base + FACE_SECTION.CURVES).count
  }
  kernStart[faceCount] = kernTotal
  const kernKeys = new Uint32Array(kernTotal)
  const kernValues = new Float32Array(kernTotal)
  const curveIndex = new Uint32Array(total + 1)
  const curves = new Float32Array(curveTotal * 6)

  let curveBase = 0
  for (let f = 0; f < faceCount; f++) {
    const base = FONT_FACE_BASE * (f + 1)
    const adv = section(sections, base + FACE_SECTION.ADVANCES)
    const index = section(sections, base + FACE_SECTION.CURVE_INDEX)
    const list = section(sections, base + FACE_SECTION.CURVES)
    const keys = section(sections, base + FACE_SECTION.KERN_KEYS)
    const values = section(sections, base + FACE_SECTION.KERN_VALUES)
    for (let g = 0; g < glyphCount; g++) {
      advance[f * glyphCount + g] = view.getUint16(adv.offset + g * 2, true) / FONT_UNITS
      curveIndex[f * glyphCount + g] = curveBase + view.getUint32(index.offset + g * 4, true)
    }
    for (let k = 0; k < list.count * 6; k++) {
      curves[curveBase * 6 + k] = view.getInt16(list.offset + k * 2, true) / FONT_UNITS
    }
    const k0 = kernStart[f]
    for (let k = 0; k < keys.count; k++) {
      kernKeys[k0 + k] = view.getUint32(keys.offset + k * 4, true)
      kernValues[k0 + k] = view.getInt16(values.offset + k * 2, true) / FONT_UNITS
    }
    curveBase += list.count
  }
  curveIndex[total] = curveBase

  const { bbox, bands, segments } = deriveTables(curves, curveIndex, total)
  return { id: fontId(bytes), faceCount, glyphCount, weights, metrics, mapCodes, mapGlyphs, advance, kernStart, kernKeys, kernValues, bbox, bands, segments, curveIndex, curves }
}

/**
 * Flattening and bands as src/lib/render/font.ts specifies. Only + - * /, sqrt, ceil and max
 * touch the numbers, so every engine derives the same bits.
 */
function deriveTables(curves: Float32Array, curveIndex: Uint32Array, total: number): { bbox: Float32Array; bands: Uint32Array; segments: Float32Array } {
  const bbox = new Float32Array(total * 4)
  const bands = new Uint32Array(total * FONT_BANDS * 2)
  const out = new FloatList()
  // The flattened outline of one glyph, as stored Float32 values.
  let points = new Float32Array(256)

  for (let g = 0; g < total; g++) {
    let n = 0
    for (let c = curveIndex[g]; c < curveIndex[g + 1]; c++) {
      const x0 = curves[c * 6], y0 = curves[c * 6 + 1]
      const cx = curves[c * 6 + 2], cy = curves[c * 6 + 3]
      const x1 = curves[c * 6 + 4], y1 = curves[c * 6 + 5]
      const ddx = x0 - 2 * cx + x1
      const ddy = y0 - 2 * cy + y1
      const d = Math.sqrt(ddx * ddx + ddy * ddy)
      const steps = Math.max(1, Math.ceil(Math.sqrt(d / (4 * FLAT_TOLERANCE))))
      if (n + steps * 4 > points.length) {
        const next = new Float32Array(Math.max(points.length * 2, n + steps * 4))
        next.set(points)
        points = next
      }
      let px = x0, py = y0
      for (let k = 1; k <= steps; k++) {
        const t = k / steps
        const u = 1 - t
        points[n] = px
        points[n + 1] = py
        points[n + 2] = u * u * x0 + 2 * u * t * cx + t * t * x1
        points[n + 3] = u * u * y0 + 2 * u * t * cy + t * t * y1
        px = points[n + 2]
        py = points[n + 3]
        n += 4
      }
    }

    const bandAt = g * FONT_BANDS * 2
    if (n === 0) {
      for (let b = 0; b < FONT_BANDS; b++) bands[bandAt + b * 2] = out.length / 4
      continue
    }
    let bx0 = points[0], by0 = points[1], bx1 = points[0], by1 = points[1]
    for (let i = 0; i < n; i += 2) {
      const x = points[i], y = points[i + 1]
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
    }
    bbox[g * 4] = bx0
    bbox[g * 4 + 1] = by0
    bbox[g * 4 + 2] = bx1
    bbox[g * 4 + 3] = by1

    const y0 = bbox[g * 4 + 1]
    const step = (bbox[g * 4 + 3] - y0) / FONT_BANDS
    for (let b = 0; b < FONT_BANDS; b++) {
      const lo = y0 + b * step
      const hi = lo + step
      const first = out.length / 4
      for (let i = 0; i < n; i += 4) {
        const ya = points[i + 1], yb = points[i + 3]
        if (ya === yb) continue
        if (Math.max(ya, yb) > lo && (ya < yb ? ya : yb) < hi) out.push4(points[i], ya, points[i + 2], yb)
      }
      bands[bandAt + b * 2] = first
      bands[bandAt + b * 2 + 1] = out.length / 4 - first
    }
  }
  return { bbox, bands, segments: out.data.slice(0, out.length) }
}

export const glyphOf: GlyphOf = (font, face, codePoint) => {
  const codes = font.mapCodes
  let lo = 0
  let hi = codes.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const c = codes[mid]
    if (c === codePoint) return face * font.glyphCount + font.mapGlyphs[mid]
    if (c < codePoint) lo = mid + 1
    else hi = mid - 1
  }
  return face * font.glyphCount
}

/** Kerning in em between two glyphs of a face, given as face-local glyph numbers. */
function kernOf(font: Font, face: number, left: number, right: number): number {
  const key = ((left << 16) | right) >>> 0
  const keys = font.kernKeys
  let lo = font.kernStart[face]
  let hi = font.kernStart[face + 1] - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const k = keys[mid]
    if (k === key) return font.kernValues[mid]
    if (k < key) lo = mid + 1
    else hi = mid - 1
  }
  return 0
}

export const measure: Measure = (font, face, given) => {
  const text = given.normalize('NFC')
  const base = face * font.glyphCount
  let width = 0
  let previous = -1
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i) ?? 0
    i += cp > 0xffff ? 2 : 1
    const local = glyphOf(font, face, cp) - base
    if (previous >= 0) width += kernOf(font, face, previous, local)
    width += font.advance[base + local]
    previous = local
  }
  return width
}

export const createGlyphRun: CreateGlyphRun = (capacity) => ({
  glyphs: new Uint32Array(capacity),
  pens: new Float32Array(capacity),
  count: 0,
  missing: 0,
})

export const shape: Shape = (font, face, given, run) => {
  const text = given.normalize('NFC')
  const base = face * font.glyphCount
  const capacity = run.glyphs.length < run.pens.length ? run.glyphs.length : run.pens.length
  let pen = 0
  let count = 0
  let missing = 0
  let previous = -1
  for (let i = 0; i < text.length && count < capacity; ) {
    const cp = text.codePointAt(i) ?? 0
    i += cp > 0xffff ? 2 : 1
    const local = glyphOf(font, face, cp) - base
    if (local === 0) missing++
    if (previous >= 0) pen += kernOf(font, face, previous, local)
    run.glyphs[count] = base + local
    run.pens[count] = pen
    pen += font.advance[base + local]
    previous = local
    count++
  }
  run.count = count
  run.missing = missing
  return pen
}

export const createTypesetter: CreateTypesetter = (font) => ({
  font,
  measure: (text, face) => measure(font, face, text),
  shape: (text, face, run) => shape(font, face, text, run),
})
