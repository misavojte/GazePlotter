// Builds src/lib/render/text/figtree.fonttable from the app's Figtree woff2 subsets: advances,
// kerning and quadratic outlines without overlapping contours for weights 400 and 600, in the
// layout of src/lib/render/font.ts, plus the few characters the plots write that the subsets lack
// (SYNTHETIC).
// Run: npm install && npm run build (in this folder).
import CanvasKitInit from 'canvaskit-wasm'
import * as fontkit from 'fontkit'
import wawoff2 from 'wawoff2'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')
const SOURCES = ['figtree-latin.woff2', 'figtree-latin-ext.woff2'].map((name) => join(root, 'src/lib/assets/fonts', name))
const OUT = join(root, 'src/lib/render/text/figtree.fonttable')

// Mirrors src/lib/render/font.ts.
const FONT_MAGIC = 0x54465047
const FONT_VERSION = 1
const FONT_HEADER_BYTES = 24
const FONT_UNITS = 16384
const FONT_SECTION = { FACES: 1, MAP_CODES: 2, MAP_GLYPHS: 3 }
const FACE_SECTION = { ADVANCES: 0, CURVE_INDEX: 1, CURVES: 2, KERN_KEYS: 3, KERN_VALUES: 4 }
const FONT_FACE_BASE = 16
const WEIGHTS = [400, 600]
const LAYOUT_FEATURES = { kern: true, liga: false, clig: false, calt: false }

// Synthetic glyphs: characters the plots' labels use that the subsets lack. Each is a function of
// the instanced fonts giving { advance, cmds } in units of the first font's em (cmds as Skia path
// commands, y up), unioned and checked like every glyph. The spaces have no outline and the
// advances Unicode gives them; the others are built from the font's own glyphs (shapes below).
const space = (share) => (fonts) => ({ advance: fonts[0].unitsPerEm * share, cmds: [] })
const advanceOf = (cp) => (fonts) => ({ advance: fonts[0].glyphForCodePoint(cp).advanceWidth, cmds: [] })
const SYNTHETIC = [
  [0x2002, space(1 / 2)], // en space
  [0x2003, space(1)], // em space
  [0x2004, space(1 / 3)], // three-per-em space
  [0x2005, space(1 / 4)], // four-per-em space
  [0x2006, space(1 / 6)], // six-per-em space
  [0x2007, advanceOf(0x30)], // figure space: the width of a digit
  [0x2008, advanceOf(0x2e)], // punctuation space: the width of a full stop
  [0x2009, space(1 / 5)], // thin space (digit groups)
  [0x200a, space(1 / 10)], // hair space
  [0x200b, space(0)], // zero width space
  [0x202f, space(1 / 5)], // narrow no-break space
  [0x2208, (fonts) => elementOf(fonts)], // element of
  [0x2264, (fonts) => lessOrEqual(fonts, 0x3c)], // less-than or equal to
  [0x2265, (fonts) => lessOrEqual(fonts, 0x3e)], // greater-than or equal to
  [0x2192, (fonts) => turnedArrow(fonts, -1)], // rightwards arrow: the up arrow turned clockwise
  [0x2190, (fonts) => turnedArrow(fonts, 1)], // leftwards arrow: turned counterclockwise
]

// fontkit cannot instance a variable font straight from woff2: decode to sfnt first.
const bases = []
for (const path of SOURCES) bases.push(fontkit.create(Buffer.from(await wawoff2.decompress(readFileSync(path)))))

// Code point map: the first file that has a code point owns it. Table glyph 0 is the missing glyph
// (.notdef of the first file), then one glyph per distinct (file, font glyph id) in code point order.
const owner = new Map()
for (let file = 0; file < bases.length; file++) {
  for (const cp of bases[file].characterSet) if (!owner.has(cp)) owner.set(cp, file)
}
// Characters the plots write that the subsets lack, made here from the font's own glyphs (see
// SYNTHETIC above). A code point the sources map keeps their glyph.
const synthetic = new Map()
for (const [cp, make] of SYNTHETIC) if (!owner.has(cp)) synthetic.set(cp, make)
const codes = [...owner.keys(), ...synthetic.keys()].sort((a, b) => a - b)
const sources = [{ file: 0, id: 0 }]
const tableGlyph = new Map([['0:0', 0]])
const mapGlyphs = []
for (const cp of codes) {
  if (synthetic.has(cp)) {
    mapGlyphs.push(sources.length)
    sources.push({ make: synthetic.get(cp), cp })
    continue
  }
  const file = owner.get(cp)
  const id = bases[file].glyphForCodePoint(cp).id
  const key = id === 0 ? '0:0' : `${file}:${id}`
  let g = tableGlyph.get(key)
  if (g === undefined) {
    g = sources.length
    sources.push({ file, id })
    tableGlyph.set(key, g)
  }
  mapGlyphs.push(g)
}
const glyphCount = sources.length
if (glyphCount > 0xffff) throw new Error('too many glyphs for 16-bit glyph numbers')
console.log(`${codes.length} code points, ${glyphCount} glyphs`)

const units = (value, em) => Math.round((value / em) * FONT_UNITS)
const int16 = (v, what) => {
  if (v < -32768 || v > 32767) throw new Error(`${what} ${v} out of Int16 range`)
  return v
}

// Outlines. Figtree's variable outlines keep overlapping contours (the strokes of a caron, the bar
// of a dollar sign), drawn under the nonzero rule. The engine's coverage sums signed areas, so the
// table holds the union of each glyph's contours instead: Skia's path ops (CanvasKit) resolve the
// overlaps and keep quadratic curves quadratic, cutting them only where contours cross. The result
// is rounded to whole table units.
const CK = await CanvasKitInit()
const EMPTY = new CK.Path()

function skiaCommands(glyph) {
  const cmds = []
  for (const c of glyph.path.commands) {
    if (c.command === 'moveTo') cmds.push(CK.MOVE_VERB, ...c.args)
    else if (c.command === 'lineTo') cmds.push(CK.LINE_VERB, ...c.args)
    else if (c.command === 'quadraticCurveTo') cmds.push(CK.QUAD_VERB, ...c.args)
    else if (c.command === 'closePath') cmds.push(CK.CLOSE_VERB)
    else throw new Error(`${c.command} in an outline: expected a TrueType font`)
  }
  return cmds
}

/**
 * Curves of a command list as x0, y0, cx, cy, x1, y1 in table units; a straight edge has its
 * control point at the middle. With `round`, points are whole units and curves that collapse to a
 * point or retrace themselves are dropped.
 */
function toCurves(cmds, em, round) {
  const k = FONT_UNITS / em
  const at = round ? (v) => Math.round(v * k) : (v) => v * k
  const mid = round ? (a, b) => Math.round((a + b) / 2) : (a, b) => (a + b) / 2
  const out = []
  let sx = 0, sy = 0, px = 0, py = 0
  const curve = (cx, cy, x, y) => {
    if (x !== px || y !== py) out.push(px, py, cx, cy, x, y)
    px = x
    py = y
  }
  const line = (x, y) => curve(mid(px, x), mid(py, y), x, y)
  for (let i = 0; i < cmds.length;) {
    const verb = cmds[i++]
    if (verb === CK.MOVE_VERB) { sx = px = at(cmds[i++]); sy = py = at(cmds[i++]) }
    else if (verb === CK.LINE_VERB) { line(at(cmds[i]), at(cmds[i + 1])); i += 2 }
    else if (verb === CK.QUAD_VERB) { curve(at(cmds[i]), at(cmds[i + 1]), at(cmds[i + 2]), at(cmds[i + 3])); i += 4 }
    else if (verb === CK.CLOSE_VERB) line(sx, sy)
    else throw new Error(`path verb ${verb}: expected lines and quadratic curves only`)
  }
  return out
}

// Shapes of the synthetic glyphs, in units of the font's em, y up. Every part takes its measures
// from the font: the stroke from the minus sign's bar, the height and side bearings from < and the
// up arrow, the math axis from the minus sign's bar centre.
const verbPoints = (verb) => (verb === CK.MOVE_VERB || verb === CK.LINE_VERB ? 2 : verb === CK.QUAD_VERB ? 4 : 0)

function boundsOf(cmds) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let i = 0; i < cmds.length;) {
    const n = verbPoints(cmds[i++])
    for (let k = 0; k < n; k += 2) {
      x0 = Math.min(x0, cmds[i + k]); x1 = Math.max(x1, cmds[i + k])
      y0 = Math.min(y0, cmds[i + k + 1]); y1 = Math.max(y1, cmds[i + k + 1])
    }
    i += n
  }
  return { x0, y0, x1, y1 }
}

/** The minus sign's bar: its centre height (the math axis) and its thickness. */
function mathAxis(font) {
  const b = boundsOf(skiaCommands(font.glyphForCodePoint(0x2212)))
  return { axis: (b.y0 + b.y1) / 2, stroke: b.y1 - b.y0 }
}

function transformed(cmds, f) {
  const out = []
  for (let i = 0; i < cmds.length;) {
    const verb = cmds[i++]
    out.push(verb)
    const n = verbPoints(verb)
    for (let k = 0; k < n; k += 2) out.push(...f(cmds[i + k], cmds[i + k + 1]))
    i += n
  }
  return out
}

/**
 * A rectangle wound clockwise (y up), as TrueType outer contours are: the union keeps the winding
 * of disjoint contours, and the table's contours all turn one way.
 */
function rect(x0, y0, x1, y1) {
  return [CK.MOVE_VERB, x0, y0, CK.LINE_VERB, x0, y1, CK.LINE_VERB, x1, y1, CK.LINE_VERB, x1, y0, CK.CLOSE_VERB]
}

/** An arc of radius r about (cx, cy) from angle a0 to a1 as quadratic curves of at most 22.5 degrees, continuing the current contour. */
function arc(cx, cy, r, a0, a1) {
  const out = []
  const n = Math.ceil(Math.abs(a1 - a0) / (Math.PI / 8))
  const step = (a1 - a0) / n
  for (let k = 0; k < n; k++) {
    const s = a0 + k * step, e = s + step, m = s + step / 2
    const c = r / Math.cos(step / 2)
    out.push(CK.QUAD_VERB, cx + c * Math.cos(m), cy + c * Math.sin(m), cx + r * Math.cos(e), cy + r * Math.sin(e))
  }
  return out
}

/** Element of: a half ring open to the right, its two arms and a middle bar, as tall as an x, on the math axis, with the side bearings of <. */
function elementOf(fonts) {
  const font = fonts[0]
  const side = boundsOf(skiaCommands(font.glyphForCodePoint(0x3c))).x0
  const { axis, stroke } = mathAxis(font)
  const outer = font.xHeight / 2
  const inner = outer - stroke
  const cx = side + outer
  const right = cx + outer * 0.9
  const cmds = [
    // The half ring, clockwise: from the top down round the left inside, back up outside.
    CK.MOVE_VERB, cx, axis + outer, CK.LINE_VERB, cx, axis + inner, ...arc(cx, axis, inner, Math.PI / 2, 1.5 * Math.PI),
    CK.LINE_VERB, cx, axis - outer, ...arc(cx, axis, outer, 1.5 * Math.PI, Math.PI / 2), CK.CLOSE_VERB,
    ...rect(cx, axis + inner, right, axis + outer),
    ...rect(cx, axis - outer, right, axis - inner),
    ...rect(cx - outer + stroke / 2, axis - stroke / 2, right, axis + stroke / 2),
  ]
  return { advance: right + side, cmds }
}

/** Less or greater than or equal to: the chevron at 0.8 of its height on top, a bar at its old bottom. */
function lessOrEqual(fonts, base) {
  const font = fonts[0]
  const glyph = font.glyphForCodePoint(base)
  const cmds = skiaCommands(glyph)
  const b = boundsOf(cmds)
  const { stroke } = mathAxis(font)
  const height = (b.y1 - b.y0) * 0.8
  const gap = stroke * 1.2
  // The chevron sits on the bar plus a gap, its top raised so the whole keeps the chevron's centre.
  const top = (b.y0 + b.y1) / 2 + (height + gap + stroke) / 2
  const chevron = transformed(cmds, (x, y) => [x, top - (b.y1 - y) * 0.8])
  const barTop = top - height - gap
  return { advance: glyph.advanceWidth, cmds: [...chevron, ...rect(b.x0, barTop - stroke, b.x1, barTop)] }
}

/** A horizontal arrow: the up arrow turned a quarter (direction -1 clockwise, to the right), centred on the math axis. */
function turnedArrow(fonts, direction) {
  const font = fonts[0]
  const up = font.glyphForCodePoint(0x2191)
  const cmds = skiaCommands(up)
  const b = boundsOf(cmds)
  const { axis } = mathAxis(font)
  const side = b.x0
  const length = b.y1 - b.y0
  const midX = (b.x0 + b.x1) / 2
  // A quarter turn keeps the winding: clockwise (x, y) -> (y, -x), counterclockwise (x, y) -> (-y, x).
  const turned = transformed(cmds, (x, y) => (direction < 0
    ? [side + (y - b.y0), axis - (x - midX)]
    : [side + (b.y1 - y), axis + (x - midX)]))
  return { advance: length + 2 * side, cmds: turned }
}

/** The outline of a table glyph in a face: a glyph of the sources, or a synthetic one. */
function outlineOf(source, fonts) {
  if (source.make) {
    const made = source.make(fonts)
    return { em: fonts[0].unitsPerEm, advance: made.advance, cmds: made.cmds, name: `U+${source.cp.toString(16)}` }
  }
  const font = fonts[source.file]
  const glyph = font.getGlyph(source.id)
  return { em: font.unitsPerEm, advance: glyph.advanceWidth, cmds: skiaCommands(glyph), name: glyph.name }
}

function union(cmds, em, name) {
  if (cmds.length === 0) return []
  const path = CK.Path.MakeFromCmds(cmds)
  if (!path) throw new Error(`glyph ${name}: no path`)
  path.setFillType(CK.FillType.Winding)
  const evenOdd = CK.Path.MakeFromOp(path, EMPTY, CK.PathOp.Union)
  // Path ops answer under the even-odd rule; the table needs holes wound against their outline.
  const merged = evenOdd && evenOdd.makeAsWinding()
  if (!merged) throw new Error(`glyph ${name}: union failed`)
  const curves = toCurves(merged.toCmds(), em, true)
  path.delete()
  evenOdd.delete()
  merged.delete()
  return curves
}

// Checks of the union, in table units. Every glyph: the area of the merged outline equals the
// nonzero-winding area of the source, and every point of the merged outline lies on the source
// outline. A glyph without overlaps: also every point of the source lies on the merged outline,
// so nothing was dropped or moved beyond rounding.
const CHECK_STEPS = 64
const DISTANCE_TOLERANCE = 1
const overlapping = new Set()
let worstArea = 0
let worstDistance = 0

function flatten(curves) {
  const out = []
  for (let c = 0; c < curves.length; c += 6) {
    const [x0, y0, cx, cy, x1, y1] = curves.slice(c, c + 6)
    let px = x0, py = y0
    for (let k = 1; k <= CHECK_STEPS; k++) {
      const t = k / CHECK_STEPS, u = 1 - t
      const qx = u * u * x0 + 2 * u * t * cx + t * t * x1
      const qy = u * u * y0 + 2 * u * t * cy + t * t * y1
      out.push(px, py, qx, qy)
      px = qx
      py = qy
    }
  }
  return out
}

function shoelace(segments) {
  let twice = 0
  for (let i = 0; i < segments.length; i += 4) twice += segments[i] * segments[i + 3] - segments[i + 2] * segments[i + 1]
  return Math.abs(0.5 * twice)
}

/**
 * Exact area of closed polylines under the nonzero winding rule. Between consecutive heights at
 * which a segment ends or two segments cross, the covered width is linear in y, so the width at the
 * middle times the height is exact.
 */
function nonzeroArea(segments) {
  const edges = []
  const heights = new Set()
  for (let i = 0; i < segments.length; i += 4) {
    const xa = segments[i], ya = segments[i + 1], xb = segments[i + 2], yb = segments[i + 3]
    if (ya === yb) continue
    edges.push(ya < yb ? { x0: xa, y0: ya, x1: xb, y1: yb, dir: 1 } : { x0: xb, y0: yb, x1: xa, y1: ya, dir: -1 })
    heights.add(ya)
    heights.add(yb)
  }
  edges.sort((p, q) => p.y0 - q.y0)
  const ys = [...heights].sort((p, q) => p - q)
  const xAt = (e, y) => e.x0 + ((e.x1 - e.x0) * (y - e.y0)) / (e.y1 - e.y0)
  let active = []
  let next = 0
  let area = 0
  for (let i = 0; i + 1 < ys.length; i++) {
    const lo = ys[i], hi = ys[i + 1]
    active = active.filter((e) => e.y1 > lo)
    while (next < edges.length && edges[next].y0 < hi) active.push(edges[next++])
    const cuts = [lo, hi]
    for (let p = 0; p < active.length; p++) {
      for (let q = p + 1; q < active.length; q++) {
        const d0 = xAt(active[p], lo) - xAt(active[q], lo)
        const d1 = xAt(active[p], hi) - xAt(active[q], hi)
        if (d0 * d1 < 0) cuts.push(lo + ((hi - lo) * d0) / (d0 - d1))
      }
    }
    cuts.sort((p, q) => p - q)
    for (let k = 0; k + 1 < cuts.length; k++) {
      const y = 0.5 * (cuts[k] + cuts[k + 1])
      const hits = active.map((e) => [xAt(e, y), e.dir]).sort((p, q) => p[0] - q[0])
      let winding = 0, start = 0
      for (const [x, dir] of hits) {
        if (winding === 0) start = x
        winding += dir
        if (winding === 0) area += (x - start) * (cuts[k + 1] - cuts[k])
      }
    }
  }
  return area
}

function perimeter(segments) {
  let sum = 0
  for (let i = 0; i < segments.length; i += 4) sum += Math.hypot(segments[i + 2] - segments[i], segments[i + 3] - segments[i + 1])
  return sum
}

/** Largest distance from a point of curves `from` (five per curve) to the polyline `to`. */
function farthest(from, to) {
  let worst = 0
  for (let c = 0; c < from.length; c += 6) {
    const [x0, y0, cx, cy, x1, y1] = from.slice(c, c + 6)
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const u = 1 - t
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1
      const y = u * u * y0 + 2 * u * t * cy + t * t * y1
      let best = Infinity
      for (let i = 0; i < to.length && best > 0; i += 4) {
        const ax = to[i], ay = to[i + 1], bx = to[i + 2] - ax, by = to[i + 3] - ay
        const len = bx * bx + by * by
        const s = len > 0 ? Math.min(Math.max(((x - ax) * bx + (y - ay) * by) / len, 0), 1) : 0
        const dx = x - ax - s * bx, dy = y - ay - s * by
        best = Math.min(best, dx * dx + dy * dy)
      }
      worst = Math.max(worst, Math.sqrt(best))
    }
  }
  return worst
}

function check(g, weight, source, merged) {
  const sourceLines = flatten(source)
  const mergedLines = flatten(merged)
  const ink = nonzeroArea(sourceLines)
  const area = shoelace(mergedLines)
  const what = `glyph ${g} at weight ${weight}`
  if (ink === 0) {
    if (area !== 0) throw new Error(`${what}: ink from an empty outline`)
    return
  }
  const overlaps = shoelace(sourceLines) > ink * (1 + 1e-6)
  if (overlaps) overlapping.add(g)
  // Rounding moves the outline by less than DISTANCE_TOLERANCE, so the area by less than that
  // times the perimeter.
  const areaError = Math.abs(area - ink) / perimeter(mergedLines)
  worstArea = Math.max(worstArea, areaError)
  if (areaError > DISTANCE_TOLERANCE) throw new Error(`${what}: union area ${area} against nonzero area ${ink}`)
  let distance = farthest(merged, sourceLines)
  if (!overlaps) distance = Math.max(distance, farthest(source, mergedLines))
  worstDistance = Math.max(worstDistance, distance)
  if (distance > DISTANCE_TOLERANCE) throw new Error(`${what}: union moved the outline by ${distance} units`)
}

const faces = []
for (const weight of WEIGHTS) {
  const fonts = bases.map((base) => base.getVariation({ wght: weight }))
  const head = fonts[0]
  const metrics = [weight, units(head.ascent, head.unitsPerEm), units(head.descent, head.unitsPerEm), units(head.capHeight, head.unitsPerEm), units(head.xHeight, head.unitsPerEm)]

  const advances = new Uint16Array(glyphCount)
  const curveIndex = new Uint32Array(glyphCount + 1)
  const curves = []
  for (let g = 0; g < glyphCount; g++) {
    const outline = outlineOf(sources[g], fonts)
    const em = outline.em
    const advance = units(outline.advance, em)
    if (advance < 0 || advance > 0xffff) throw new Error(`advance of glyph ${g} out of range`)
    advances[g] = advance
    curveIndex[g] = curves.length / 6
    const source = toCurves(outline.cmds, em, false)
    const merged = union(outline.cmds, em, outline.name)
    for (let k = 0; k < merged.length; k += 6) for (let j = 0; j < 6; j++) curves.push(int16(merged[k + j], 'coordinate'))
    check(g, weight, source, merged)
  }
  curveIndex[glyphCount] = curves.length / 6

  // Kerning: the shaped advance of a pair minus the nominal advance, per source file. A pair whose
  // characters live in different files has none: each subset's GPOS kerns only glyphs that subset
  // maps (latin-ext holds T, r and other base glyphs unmapped, as accent components, and none of
  // its pairs involve them), so the source holds no such pair.
  const kern = new Map()
  for (let file = 0; file < bases.length; file++) {
    const font = fonts[file]
    // Code points the font maps to its missing glyph take no kerning.
    const set = bases[file].characterSet.filter((cp) => mapGlyphs[codes.indexOf(cp)] !== 0)
    let done = 0
    for (const a of set) {
      const left = mapGlyphs[codes.indexOf(a)]
      for (const b of set) {
        const run = font.layout(String.fromCodePoint(a, b), LAYOUT_FEATURES)
        if (run.glyphs.length !== 2) continue
        const d = run.positions[0].xAdvance - run.glyphs[0].advanceWidth
        if (Math.abs(d) <= 0.5) continue
        const right = mapGlyphs[codes.indexOf(b)]
        const key = ((left << 16) | right) >>> 0
        if (!kern.has(key)) kern.set(key, int16(units(d, font.unitsPerEm), 'kern'))
      }
      done++
      if (done % 50 === 0 || done === set.length) process.stdout.write(`\rweight ${weight}, file ${file}: kerning ${done}/${set.length}`)
    }
    process.stdout.write('\n')
  }
  const kernKeys = [...kern.keys()].sort((a, b) => a - b)
  const kernValues = kernKeys.map((k) => kern.get(k))
  faces.push({ metrics, advances, curveIndex, curves: Int16Array.from(curves), kernKeys: Uint32Array.from(kernKeys), kernValues: Int16Array.from(kernValues) })
  console.log(`weight ${weight}: ${glyphCount} glyphs, ${curves.length / 6} curves, ${kernKeys.length} kerning pairs`)
}

const overlapCodes = codes.filter((_, i) => overlapping.has(mapGlyphs[i]))
console.log(`overlaps removed in ${overlapping.size} glyphs (${overlapCodes.length} code points); union against source: area within ${worstArea.toFixed(3)} units times the perimeter, outline within ${worstDistance.toFixed(3)} units`)

// Sections in file order.
const sections = [
  { kind: FONT_SECTION.FACES, data: Int32Array.from(faces.flatMap((f) => f.metrics)), count: faces.length },
  { kind: FONT_SECTION.MAP_CODES, data: Uint32Array.from(codes), count: codes.length },
  { kind: FONT_SECTION.MAP_GLYPHS, data: Uint16Array.from(mapGlyphs), count: codes.length },
]
faces.forEach((f, i) => {
  const base = FONT_FACE_BASE * (i + 1)
  sections.push(
    { kind: base + FACE_SECTION.ADVANCES, data: f.advances, count: glyphCount },
    { kind: base + FACE_SECTION.CURVE_INDEX, data: f.curveIndex, count: glyphCount + 1 },
    { kind: base + FACE_SECTION.CURVES, data: f.curves, count: f.curves.length / 6 },
    { kind: base + FACE_SECTION.KERN_KEYS, data: f.kernKeys, count: f.kernKeys.length },
    { kind: base + FACE_SECTION.KERN_VALUES, data: f.kernValues, count: f.kernValues.length },
  )
})

const align4 = (n) => (n + 3) & ~3
let offset = FONT_HEADER_BYTES + sections.length * 16
for (const s of sections) {
  s.offset = offset
  offset = align4(offset + s.data.byteLength)
}
const bytes = new Uint8Array(offset)
const view = new DataView(bytes.buffer)
view.setUint32(0, FONT_MAGIC, true)
view.setUint32(4, FONT_VERSION, true)
view.setUint32(8, bytes.length, true)
view.setUint32(12, sections.length, true)
view.setUint32(16, faces.length, true)
view.setUint32(20, glyphCount, true)
sections.forEach((s, i) => {
  const at = FONT_HEADER_BYTES + i * 16
  view.setUint32(at, s.kind, true)
  view.setUint32(at + 4, s.offset, true)
  view.setUint32(at + 8, s.data.byteLength, true)
  view.setUint32(at + 12, s.count, true)
  const step = s.data.BYTES_PER_ELEMENT
  for (let k = 0; k < s.data.length; k++) {
    const p = s.offset + k * step
    if (s.data instanceof Int32Array) view.setInt32(p, s.data[k], true)
    else if (s.data instanceof Uint32Array) view.setUint32(p, s.data[k], true)
    else if (s.data instanceof Int16Array) view.setInt16(p, s.data[k], true)
    else view.setUint16(p, s.data[k], true)
  }
})
writeFileSync(OUT, bytes)
console.log(`wrote ${OUT}: ${bytes.length} bytes`)
