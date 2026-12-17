// A scene to an SVG document, by the mapping in render.ts (ToSvg). Marks become native elements,
// text becomes glyph outlines, fields past their limits become images painted by the painter.
// Positions are the placement's device pixels; nothing is snapped, numbers carry four decimals.
import { GREY_B, GREY_G, GREY_R, SHADOW_REACH, SOFT_CLIP } from '../coverage'
import { FONT_UNITS, type Font } from '../font'
import { markPoints, overlayPlacement, type PlotPlacement } from '../placement'
import { SVG_GRID_CELL_LIMIT, SVG_SPAN_SEGMENT_LIMIT, type Raster, type SvgOptions, type ToSvg } from '../render'
import {
  BANDS_LINES, BANDS_PALETTE_BASE, BANDS_POINTS, BANDS_XS, BANDS_YS, BOX_STRIDE, FIELD_BANDS, FIELD_FLAGS, FIELD_GRID,
  FIELD_KIND, FIELD_SPANS, FIELD_STRIDE, GRID_COLS, GRID_RAMP, GRID_ROWS, GRID_SMOOTH, GRID_VALUES, HEAD, MARK,
  MARK_F_STRIDE, MARK_I_STRIDE, MARK_ROUND_CAPS, MARK_SOFT_CLIP, NONE8, O1X, O1Y, P0, P1, P2, ROLE, RUN_BYTES,
  RUN_FIRST_MARK, RUN_GLYPHS, RUN_STRIDE, RUN_STRING, SEM_FIRST_MARK, SEM_ID, SEM_MARKS, SEM_ROLE, SEMANTIC_STRIDE,
  SPAN_PART_STRIDE, STYLE, X0, X1, headClip, headFlags, headKind, stylePalette, type Scene,
} from '../scene'
import {
  discSize, markOpacity, markTurn, openSpans, paintRange, rampFor, softExtent, SpanRow, toRgba8, usesPalette,
} from './painter'
import { encodePng } from './png'

/** A number with at most `digits` decimals, trailing zeros trimmed. */
function num(v: number, digits = 4): string {
  let s = v.toFixed(digits)
  if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '')
  return s === '-0' ? '0' : s
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function hex(v: number): string {
  return Math.round(Math.min(Math.max(v, 0), 1) * 255).toString(16).padStart(2, '0')
}

function colorHex(r: number, g: number, b: number): string {
  return `#${hex(r)}${hex(g)}${hex(b)}`
}

const ROLE_NAMES: string[] = []
for (const [name, value] of Object.entries(ROLE)) ROLE_NAMES[value] = name.toLowerCase().replace(/_/g, '-')

function roleName(role: number): string {
  return ROLE_NAMES[role] ?? String(role)
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}

/** Image bytes (straight alpha) with IMAGE's desaturation and dim applied per texel (scene.ts, IMAGE). */
function adjustedBytes(bytes: Uint8Array, desaturate: number, dim: number, dr: number, dg: number, db: number): Uint8Array {
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i += 4) {
    const r = bytes[i] / 255, g = bytes[i + 1] / 255, b = bytes[i + 2] / 255
    const grey = GREY_R * r + GREY_G * g + GREY_B * b
    const rr = r + (grey - r) * desaturate, gg = g + (grey - g) * desaturate, bb = b + (grey - b) * desaturate
    out[i] = Math.round(Math.min(Math.max(rr + (dr - rr) * dim, 0), 1) * 255)
    out[i + 1] = Math.round(Math.min(Math.max(gg + (dg - gg) * dim, 0), 1) * 255)
    out[i + 2] = Math.round(Math.min(Math.max(bb + (db - bb) * dim, 0), 1) * 255)
    out[i + 3] = bytes[i + 3]
  }
  return out
}

async function pngDataUri(rgba: Uint8Array, width: number, height: number): Promise<string> {
  return `data:image/png;base64,${base64(await encodePng(rgba, width, height))}`
}

interface Group {
  end: number
  /** Index in the body of the opening tag, so an empty group can be dropped. */
  at: number
}

class SvgWriter {
  readonly defs: string[] = []
  readonly body: string[] = []
  readonly glyphs = new Set<number>()
  readonly clips = new Map<string, string>()
  readonly points = new Float64Array(4)
  readonly turn = new Float64Array(3)
  readonly color = new Float64Array(4)
  readonly size = new Float64Array(2)
  readonly extent = new Float64Array(4)
  next = 0
  readonly decoder = new TextDecoder()

  constructor(readonly font: Font, readonly options: SvgOptions) {}

  id(prefix: string): string {
    return `${prefix}${this.next++}`
  }

  /** The clip of a mark as a wrapping group's attribute, or '' for none. */
  clipAttribute(scene: Scene, placement: PlotPlacement, m: number): string {
    const head = scene.markI[m * MARK_I_STRIDE + HEAD]
    const c = headClip(head)
    if (c === NONE8) return ''
    const B = placement.boxes
    const x = placement.x + B[c * BOX_STRIDE], y = placement.y + B[c * BOX_STRIDE + 1]
    const w = B[c * BOX_STRIDE + 2], h = B[c * BOX_STRIDE + 3]
    const rect = `x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"`
    if (!(headFlags(head) & MARK_SOFT_CLIP)) {
      const key = `c ${rect}`
      let id = this.clips.get(key)
      if (id === undefined) {
        id = this.id('c')
        this.defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><rect ${rect}/></clipPath>`)
        this.clips.set(key, id)
      }
      return `clip-path="url(#${id})"`
    }
    // The soft clip of coverage.ts: per edge a ramp over min(overhang, reach) inside it, measured
    // from the mark's extent. A horizontal and a vertical gradient, the second masking the first.
    const reach = SOFT_CLIP * placement.contentScale
    softExtent(scene, placement, m, this.options.clock, this.points, this.extent)
    const e = this.extent
    const ramp = (over: number): number => Math.min(Math.max(over, 0), reach)
    const left = ramp(x - e[0]), right = ramp(e[2] - x - w), top = ramp(y - e[1]), bottom = ramp(e[3] - y - h)
    const key = `m ${num(left)} ${num(right)} ${num(top)} ${num(bottom)} ${rect}`
    let id = this.clips.get(key)
    if (id === undefined) {
      id = this.id('m')
      const across = this.gradient(x, w, left, right, true)
      const down = this.gradient(y, h, top, bottom, false)
      let inner = `<rect ${rect} fill="${across}"/>`
      if (down !== '#fff') {
        const downMask = this.id('m')
        this.defs.push(`<mask id="${downMask}" maskUnits="userSpaceOnUse" ${rect}><rect ${rect} fill="${down}"/></mask>`)
        inner = `<rect ${rect} fill="${across}" mask="url(#${downMask})"/>`
      }
      this.defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" ${rect}>${inner}</mask>`)
      this.clips.set(key, id)
    }
    return `mask="url(#${id})"`
  }

  /**
   * A paint that rises from 0 at `start` to 1 over `rise` and falls to 0 at start + length over
   * `fall`, the product of the two ramps; '#fff' when neither.
   */
  gradient(start: number, length: number, rise: number, fall: number, horizontal: boolean): string {
    if (!(rise > 0) && !(fall > 0)) return '#fff'
    const id = this.id('lg')
    const at = (t: number): number => (rise > 0 ? Math.min(t * length / rise, 1) : 1) * (fall > 0 ? Math.min((1 - t) * length / fall, 1) : 1)
    // Corners of the product: the ends of both ramps; between two ramps that overlap it is curved,
    // so the overlap is sampled.
    const offsets = new Set<number>([0, 1, Math.min(rise / length, 1), Math.max(1 - fall / length, 0)])
    if (rise + fall > length) for (let k = 1; k < 8; k++) offsets.add(k / 8)
    const stops = [...offsets].sort((p, q) => p - q).map((t) => `<stop offset="${num(t)}" stop-color="#fff" stop-opacity="${num(at(t))}"/>`).join('')
    const coords = horizontal
      ? `x1="${num(start)}" y1="0" x2="${num(start + length)}" y2="0"`
      : `x1="0" y1="${num(start)}" x2="0" y2="${num(start + length)}"`
    this.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ${coords}>${stops}</linearGradient>`)
    return `url(#${id})`
  }

  fill(r: number, g: number, b: number, alpha: number): string {
    return alpha >= 1 ? `fill="${colorHex(r, g, b)}"` : `fill="${colorHex(r, g, b)}" fill-opacity="${num(alpha)}"`
  }

  glyphDef(glyph: number): void {
    if (this.glyphs.has(glyph)) return
    this.glyphs.add(glyph)
    const C = this.font.curves
    const first = this.font.curveIndex[glyph], end = this.font.curveIndex[glyph + 1]
    let d = ''
    let lastX = NaN, lastY = NaN
    for (let c = first; c < end; c++) {
      const o = c * 6
      if (C[o] !== lastX || C[o + 1] !== lastY) {
        if (c > first) d += 'Z'
        d += `M${num(C[o] * FONT_UNITS)} ${num(C[o + 1] * FONT_UNITS)}`
      }
      d += `Q${num(C[o + 2] * FONT_UNITS)} ${num(C[o + 3] * FONT_UNITS)} ${num(C[o + 4] * FONT_UNITS)} ${num(C[o + 5] * FONT_UNITS)}`
      lastX = C[o + 4]
      lastY = C[o + 5]
    }
    if (end > first) d += 'Z'
    this.defs.push(`<path id="g${glyph}" d="${d}"/>`)
  }

  async scene(scene: Scene, placement: PlotPlacement): Promise<void> {
    const entries: { first: number, count: number, rank: number, open: string }[] = []
    const S = scene.semantic
    for (let e = 0; e < S.length / SEMANTIC_STRIDE; e++) {
      const at = e * SEMANTIC_STRIDE
      const value = scene.semanticValues[e]
      let open = `<g data-role="${roleName(S[at + SEM_ROLE])}" data-id="${S[at + SEM_ID]}"`
      if (Number.isFinite(value)) open += ` data-value="${String(value)}"`
      entries.push({ first: S[at + SEM_FIRST_MARK], count: S[at + SEM_MARKS], rank: 0, open: `${open}>` })
    }
    const R = scene.runs
    for (let r = 0; r < R.length / RUN_STRIDE; r++) {
      const at = r * RUN_STRIDE
      const text = this.decoder.decode(scene.strings.subarray(R[at + RUN_STRING], R[at + RUN_STRING] + R[at + RUN_BYTES]))
      entries.push({ first: R[at + RUN_FIRST_MARK], count: R[at + RUN_GLYPHS], rank: 1, open: `<g aria-label="${escapeXml(text)}">` })
    }
    entries.sort((a, b) => a.first - b.first || b.count - a.count || a.rank - b.rank)
    const stack: Group[] = []
    const close = (): void => {
      const group = stack.pop()
      if (!group) return
      if (this.body.length === group.at + 1) this.body.pop()
      else this.body.push('</g>')
    }
    let e = 0
    for (let m = 0; m <= scene.markCount; m++) {
      while (stack.length > 0 && stack[stack.length - 1].end <= m) close()
      while (e < entries.length && entries[e].first <= m) {
        const entry = entries[e++]
        this.body.push(entry.open)
        stack.push({ end: entry.first + entry.count, at: this.body.length - 1 })
        if (entry.count === 0) close()
      }
      if (m < scene.markCount) await this.mark(scene, placement, m)
    }
    while (stack.length > 0) close()
  }

  async mark(scene: Scene, placement: PlotPlacement, m: number): Promise<void> {
    const i = m * MARK_I_STRIDE
    const f = m * MARK_F_STRIDE
    const head = scene.markI[i + HEAD]
    const kind = headKind(head)
    const flags = headFlags(head)
    const clock = this.options.clock
    const P = placement.palette
    const pal = stylePalette(scene.markI[i + STYLE])
    let alpha = markOpacity(scene, placement, m, clock)
    if (usesPalette(kind)) alpha *= P[pal * 4 + 3]
    if (!(alpha > 0)) return
    const pts = this.points
    markPoints(scene, placement, m, pts)
    if (!(Number.isFinite(pts[0]) && Number.isFinite(pts[1]))) return
    if (kind !== MARK.GLYPH && kind !== MARK.DISC && !(Number.isFinite(pts[2]) && Number.isFinite(pts[3]))) return
    const F = scene.markF
    const cs = placement.contentScale
    const ax = pts[0], ay = pts[1], bx = pts[2], by = pts[3]
    const x0 = Math.min(ax, bx), y0 = Math.min(ay, by), w = Math.abs(bx - ax), h = Math.abs(by - ay)
    const fill = this.fill(P[pal * 4], P[pal * 4 + 1], P[pal * 4 + 2], alpha)
    const stroke = (width: number): string => {
      const s = `stroke="${colorHex(P[pal * 4], P[pal * 4 + 1], P[pal * 4 + 2])}" stroke-width="${num(width)}"`
      return alpha >= 1 ? s : `${s} stroke-opacity="${num(alpha)}"`
    }
    let element = ''
    switch (kind) {
      case MARK.RECT: {
        const radius = Math.min(F[f + P0] * cs, 0.5 * w, 0.5 * h)
        const sw = F[f + P1] * cs
        if (sw > 0 && w > 2 * sw && h > 2 * sw) {
          const rx = Math.max(radius - 0.5 * sw, 0)
          element = `<rect x="${num(x0 + 0.5 * sw)}" y="${num(y0 + 0.5 * sw)}" width="${num(w - sw)}" height="${num(h - sw)}"${rx > 0 ? ` rx="${num(rx)}"` : ''} fill="none" ${stroke(sw)}/>`
        } else {
          element = `<rect x="${num(x0)}" y="${num(y0)}" width="${num(w)}" height="${num(h)}"${radius > 0 ? ` rx="${num(radius)}"` : ''} ${fill}/>`
        }
        break
      }
      case MARK.DISC: {
        discSize(scene, placement, m, clock, this.size)
        const radius = this.size[0] * cs
        if (!(radius > 0)) return
        const sw = this.size[1] * cs
        element = sw > 0
          ? `<circle cx="${num(ax)}" cy="${num(ay)}" r="${num(Math.max(radius - 0.5 * sw, 0))}" fill="none" ${stroke(Math.min(sw, radius))}/>`
          : `<circle cx="${num(ax)}" cy="${num(ay)}" r="${num(radius)}" ${fill}/>`
        break
      }
      case MARK.LINE: {
        const dash = F[f + P1] * cs, gap = F[f + P2] * cs
        const cap = flags & MARK_ROUND_CAPS ? 'round' : 'butt'
        const dashes = dash > 0 ? ` stroke-dasharray="${num(dash)} ${num(gap)}"` : ''
        element = `<line x1="${num(ax)}" y1="${num(ay)}" x2="${num(bx)}" y2="${num(by)}" ${stroke(F[f + P0] * cs)} stroke-linecap="${cap}"${dashes}/>`
        break
      }
      case MARK.TRIANGLE: {
        const x1 = x0 + w, y1 = y0 + h, mx = x0 + 0.5 * w, my = y0 + 0.5 * h
        const direction = F[f + P0]
        const corners = direction === 0 ? [x0, y0, x1, my, x0, y1]
          : direction === 1 ? [x0, y0, x1, y0, mx, y1]
          : direction === 2 ? [x1, y0, x1, y1, x0, my]
          : [x0, y1, mx, y0, x1, y1]
        element = `<polygon points="${corners.map((v) => num(v)).join(' ')}" ${fill}/>`
        break
      }
      case MARK.SHADOW: {
        const sigma = Math.max(F[f + P0] * cs, 0.01)
        const reach = SHADOW_REACH * sigma
        const id = this.id('s')
        this.defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" x="${num(x0 - reach)}" y="${num(y0 - reach)}" width="${num(w + 2 * reach)}" height="${num(h + 2 * reach)}"><feGaussianBlur stdDeviation="${num(sigma)}"/></filter>`)
        element = `<rect x="${num(x0)}" y="${num(y0)}" width="${num(w)}" height="${num(h)}" ${fill} filter="url(#${id})"/>`
        break
      }
      case MARK.GLYPH: {
        const glyph = F[f + P0]
        const s = F[f + P1] * cs
        if (!(s > 0) || this.font.curveIndex[glyph + 1] === this.font.curveIndex[glyph]) return
        this.glyphDef(glyph)
        markTurn(scene, placement, m, clock, this.turn)
        const cos = this.turn[0], sin = this.turn[1]
        const shift = (F[f + O1X] + F[f + O1Y] * this.turn[2]) * cs
        const k = s / FONT_UNITS
        // Font units to the screen: scale by the em size, flip y, turn clockwise, place at the anchor.
        const matrix = [num(cos * k, 10), num(sin * k, 10), num(sin * k, 10), num(-cos * k, 10), num(ax + cos * shift), num(ay + sin * shift)].join(' ')
        element = `<use href="#g${glyph}" transform="matrix(${matrix})" ${fill}/>`
        break
      }
      case MARK.FIELD: {
        element = await this.field(scene, placement, m, alpha, x0, y0, w, h)
        break
      }
      case MARK.IMAGE: {
        const pixels = placement.images[F[f + P0]]
        if (!pixels || !(w > 0 && h > 0)) return
        let bytes = pixels.data instanceof Uint8Array ? pixels.data : new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength)
        const desaturate = F[f + P1], dim = F[f + P2]
        if (desaturate !== 0 || dim !== 0) bytes = adjustedBytes(bytes, desaturate, dim, P[pal * 4], P[pal * 4 + 1], P[pal * 4 + 2])
        const href = await pngDataUri(bytes, pixels.width, pixels.height)
        element = `<image x="${num(x0)}" y="${num(y0)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="none"${alpha < 1 ? ` opacity="${num(alpha)}"` : ''} href="${href}"/>`
        break
      }
    }
    if (element === '') return
    const clip = this.clipAttribute(scene, placement, m)
    this.body.push(clip === '' ? element : `<g ${clip}>${element}</g>`)
  }

  async field(scene: Scene, placement: PlotPlacement, m: number, alpha: number, x0: number, y0: number, w: number, h: number): Promise<string> {
    const F = scene.markF
    const f = m * MARK_F_STRIDE
    const field = F[f + P0]
    const W = scene.fields
    const at = field * FIELD_STRIDE
    const kind = W[at + FIELD_KIND]
    if (!(w > 0 && h > 0)) return ''
    if (kind === FIELD_GRID && !(W[at + FIELD_FLAGS] & GRID_SMOOTH) && W[at + GRID_COLS] * W[at + GRID_ROWS] <= SVG_GRID_CELL_LIMIT) {
      const values = scene.blocks[W[at + GRID_VALUES]]
      if (!(values instanceof Float32Array)) return ''
      const cols = W[at + GRID_COLS], rows = W[at + GRID_ROWS], ramp = W[at + GRID_RAMP]
      const cw = w / cols, ch = h / rows
      const color = this.color
      const rampColor = rampFor(scene, placement, ramp)
      let out = ''
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          rampColor(values[r * cols + c], color)
          const a = color[3] * alpha
          if (!(a > 0)) continue
          out += `<rect x="${num(x0 + c * cw)}" y="${num(y0 + r * ch)}" width="${num(cw)}" height="${num(ch)}" ${this.fill(color[0] / color[3], color[1] / color[3], color[2] / color[3], a)}/>`
        }
      }
      return out === '' ? '' : `<g>${out}</g>`
    }
    if (kind === FIELD_SPANS) {
      const rects = this.spanRects(scene, placement, m, alpha, y0, h)
      if (rects !== null) return rects === '' ? '' : `<g>${rects}</g>`
    }
    if (kind === FIELD_BANDS) {
      const polygons = this.bandPolygons(scene, placement, m, alpha, x0, y0, w, h)
      return polygons === '' ? '' : `<g>${polygons}</g>`
    }
    if (kind !== FIELD_GRID && kind !== FIELD_SPANS) return ''
    return this.paintedImage(scene, placement, m, x0, y0, w, h)
  }

  /** One polygon per layer of a band mark: along its upper line and back along its lower one. */
  bandPolygons(scene: Scene, placement: PlotPlacement, m: number, alpha: number, x0: number, y0: number, w: number, h: number): string {
    const F = scene.markF
    const f = m * MARK_F_STRIDE
    const at = F[f + P0] * FIELD_STRIDE
    const W = scene.fields
    const xs = scene.blocks[W[at + BANDS_XS]]
    const ys = scene.blocks[W[at + BANDS_YS]]
    if (!(xs instanceof Float32Array && ys instanceof Float32Array)) return ''
    const n = W[at + BANDS_POINTS]
    const base = W[at + BANDS_PALETTE_BASE]
    const last = Math.min(F[f + P1] + F[f + P2], W[at + BANDS_LINES] - 1)
    const P = placement.palette
    let out = ''
    for (let layer = F[f + P1]; layer < last; layer++) {
      const c = (base + layer) * 4
      const a = P[c + 3] * alpha
      if (!(a > 0)) continue
      const points: string[] = []
      for (let i = 0; i < n; i++) points.push(`${num(x0 + xs[i] * w)},${num(y0 + ys[layer * n + i] * h)}`)
      for (let i = n - 1; i >= 0; i--) points.push(`${num(x0 + xs[i] * w)},${num(y0 + ys[(layer + 1) * n + i] * h)}`)
      out += `<polygon points="${points.join(' ')}" ${this.fill(P[c], P[c + 1], P[c + 2], a)}/>`
    }
    return out
  }

  /** One rect per visible segment part, or null past SVG_SPAN_SEGMENT_LIMIT. */
  spanRects(scene: Scene, placement: PlotPlacement, m: number, alpha: number, y0: number, h: number): string | null {
    const F = scene.markF
    const f = m * MARK_F_STRIDE
    const i = m * MARK_I_STRIDE
    const field = F[f + P0], row = F[f + P1]
    const span = openSpans(scene, field)
    const reader = new SpanRow(span, row)
    const t0 = scene.markI[i + X0], t1 = scene.markI[i + X1]
    if (!(t1 > t0) || reader.count === 0) return ''
    const jB = reader.lastAtOrBefore(t1)
    if (jB < 0) return ''
    const jA = Math.max(reader.lastAtOrBefore(t0), 0)
    if (jB - jA + 1 > SVG_SPAN_SEGMENT_LIMIT) return null
    const ax = this.points[0], bx = this.points[2]
    const xOf = (t: number): number => ax + (t - t0) / (t1 - t0) * (bx - ax)
    const P = placement.palette
    const base = span.base
    const styles = span.styles
    const color = this.color
    const rampColor = span.values ? rampFor(scene, placement, base) : null
    let out = ''
    for (let j = jA; j <= jB; j++) {
      const S = reader.start(j), D = reader.duration(j)
      const from = Math.max(S, t0), to = Math.min(S + D, t1)
      if (!(to > from)) continue
      const xa = xOf(from), xb = xOf(to)
      if (span.values) {
        rampColor!(styles[reader.first + j], color)
        const a = color[3] * alpha
        if (a > 0) out += `<rect x="${num(Math.min(xa, xb))}" y="${num(y0)}" width="${num(Math.abs(xb - xa))}" height="${num(h)}" ${this.fill(color[0] / color[3], color[1] / color[3], color[2] / color[3], a)}/>`
        continue
      }
      const style = reader.style(j)
      const first = styles[style * 2], parts = styles[style * 2 + 1]
      for (let p = 0; p < parts; p++) {
        const q = span.partBase + (first + p) * SPAN_PART_STRIDE
        const c = (base + styles[q]) * 4
        const a = P[c + 3] * alpha
        if (!(a > 0)) continue
        const top = y0 + styles[q + 1] * h, bottom = y0 + styles[q + 2] * h
        out += `<rect x="${num(Math.min(xa, xb))}" y="${num(top)}" width="${num(Math.abs(xb - xa))}" height="${num(bottom - top)}" ${this.fill(P[c], P[c + 1], P[c + 2], a)}/>`
      }
    }
    return out
  }

  /** The field painted alone, at the output scale, over the part of its rect inside the picture and its clip box. */
  async paintedImage(scene: Scene, placement: PlotPlacement, m: number, x0: number, y0: number, w: number, h: number): Promise<string> {
    let ex0 = Math.max(x0, 0), ey0 = Math.max(y0, 0)
    let ex1 = Math.min(x0 + w, this.options.width * this.options.scale)
    let ey1 = Math.min(y0 + h, this.options.height * this.options.scale)
    const c = headClip(scene.markI[m * MARK_I_STRIDE + HEAD])
    if (c !== NONE8) {
      const B = placement.boxes
      const cx = placement.x + B[c * BOX_STRIDE], cy = placement.y + B[c * BOX_STRIDE + 1]
      ex0 = Math.max(ex0, cx); ey0 = Math.max(ey0, cy)
      ex1 = Math.min(ex1, cx + B[c * BOX_STRIDE + 2]); ey1 = Math.min(ey1, cy + B[c * BOX_STRIDE + 3])
    }
    if (!(ex1 > ex0 && ey1 > ey0)) return ''
    // Whole pixels of the output that the field can touch: loop bounds of the raster, not a position.
    const ix0 = Math.floor(ex0), iy0 = Math.floor(ey0)
    const width = Math.ceil(ex1) - ix0, height = Math.ceil(ey1) - iy0
    const raster: Raster = { width, height, data: new Float32Array(width * height * 4) }
    const shifted: PlotPlacement = { ...placement, x: placement.x - ix0, y: placement.y - iy0 }
    paintRange(scene, shifted, this.font, raster, this.options.clock, m, m + 1, false)
    const href = await pngDataUri(toRgba8(raster), width, height)
    return `<image x="${ix0}" y="${iy0}" width="${width}" height="${height}" preserveAspectRatio="none" href="${href}"/>`
  }

  finish(): string {
    const { width, height, scale, background } = this.options
    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width * scale)} ${num(height * scale)}">`
    if (this.defs.length > 0) out += `<defs>${this.defs.join('')}</defs>`
    if (background) out += `<rect x="0" y="0" width="${num(width * scale)}" height="${num(height * scale)}" ${this.fill(background[0], background[1], background[2], background[3])}/>`
    return `${out}${this.body.join('')}</svg>`
  }
}

export const toSvg: ToSvg = async (scene, placement, font, options) => {
  const writer = new SvgWriter(font, options)
  await writer.scene(scene, placement)
  if (options.overlay) await writer.scene(options.overlay, overlayPlacement(placement, options.overlay))
  return writer.finish()
}
