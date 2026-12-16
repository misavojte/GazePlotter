// Category axes: one name per row (left) or column (top or bottom). A name is an identity, never
// a position: where the names cannot all stand, every k-th one does (k from NAME_STRIDES) and always
// the last, the one before it giving way where the two would touch (namedItems), each with
// a tick at its own row or column, so every name shown points at exactly its item and the rest can
// be told from their neighbours and named in the tooltip. A name longer than its band's cut
// (NamesBand.cut, at most NAME_MAX) is cut with an ellipsis, measured once per input and cut; the
// band is as wide as the longest name shown, whatever the stride, so a change of stride moves
// nothing. A cut name still reads as its one label (cutAll). Under its least cut the band's names
// go; its title stays only beside the other axis's names, so a reader of one axis always has both
// directions, and goes too where no name stands on either.
//
//   left      names flush right in LEFT, against the gap before the data; the title turned at LEFT's
//             outer edge, or upright over the names in the corner a column header leaves (a table's
//             stub head, NamesBand.stub). LEFT reaches NAME_EDGE above and below DATA so the first
//             and last row keep their glyphs.
//   top       names stand on their column a gap above it: upright and centred where every name
//             shown fits its columns, on one line or on two (parted at the word that evens the
//             lines, each line cut on its own), else turned 45 degrees or steep at 90, reading
//             upward from the column. The frame picks the form at the stepped size (fitFrame,
//             NamesBand.form, COLUMN_FORM).
//   bottom    the same under the data, reading downward from the column.
//
// Each name has its own ink (tokens.ts, emitChromeColors with the spec in `names`), so a highlight
// dims the others alone (tint.ts, dimNames). Fade: one channel, the names, at the axis's base.
import type { Typesetter } from '../font'
import { BOX_STRIDE, NONE8, PLACE_CHANNELS, ROLE, type SceneBuilder } from '../scene'
import type { PlotPlacement } from '../placement'
import { emitTitleText, titleRun } from './axes'
import { BOX, CHANNEL, COLUMN_FORM, NAME_EDGE, columnNeed, columnsRoom, headerDepth, namedItems, nameStride, namesAt, rowNeed, rowsRoom, type NamesBand } from './frame'
import { AXIS_TITLE_GAP, FACE, INK, NAME_MAX, NAME_PITCH, PAD_SIDE, TEXT_SIZE, TICK_LABEL_GAP, TICK_LENGTH, capHeight } from './tokens'

/** Fade channels a names axis takes: the names. */
export const NAMES_CHANNELS = 1

export interface NamesSpec {
  readonly side: 'left' | 'top' | 'bottom'
  readonly labels: readonly string[]
  /** Unit position of each name's centre along the axis; null spaces them evenly, (i + 0.5) / n. */
  readonly centers: Float64Array | null
  /**
   * The box whose columns the top or bottom names stand on: BOX.DATA, or a kit's box inside it (a
   * matrix's cells), unscaled along the names: a name stands at its unit centre. Left names always
   * stand along LEFT, DATA's height; a kit whose rows fill a box of its own aligns LEFT to it in
   * place (alignLeft).
   */
  readonly box: number
  /** '' for none. */
  readonly title: string
  /** Face of the names (tokens.ts, FACE). */
  readonly face: number
}

export interface NamesDecision {
  /** Every stride-th item carries its name, and the last; 1 names them all; 0 none, the title alone. */
  readonly stride: number
  /** The items that carry their names, in order (frame.ts, namedItems). */
  readonly items: readonly number[]
  /** The run the names are cut to, content px (NamesBand.cut). */
  readonly cut: number
  /**
   * The title stands on the table's head line (NamesBand.stub): the rows' in the corner over the
   * row names, the columns' (none named) beside it over DATA.
   */
  readonly stub: boolean
  /** Column names' form (NamesBand.form, COLUMN_FORM). */
  readonly form: number
  /** Height of the names a top header's title stands over, content px from DATA (NamesBand.seat). */
  readonly seat: number
  readonly key: string
}

interface Measured {
  /** Each name as drawn: cut with an ellipsis past its cut. */
  shown: readonly string[]
  widths: Float64Array
  widest: number
  /** Each name on two lines (one for a single word, or one no wider than the widest stack), and the widest line of them. */
  stacks: readonly (readonly string[])[]
  stackWidest: number
  /** The spacing of centres level names need, on one line and on two (DrawnNames). */
  oneApart: number
  twoApart: number
  /** The narrowest spacing of two centres, unit. */
  spacing: number
}

const ELLIPSIS = String.fromCharCode(0x2026)
/** Per spec, the names measured at each cut. */
const measuredCache = new WeakMap<NamesSpec, Map<number, Measured>>()

function centre(spec: NamesSpec, i: number): number {
  return spec.centers === null ? (i + 0.5) / spec.labels.length : spec.centers[i]
}

/**
 * The label cut to `max` content px with an ellipsis, at the last whole character that leaves room
 * for it; back to the last whole word where one stands before it (a word's first letters tell the
 * reader nothing and cost the cells room), and never after a space or a joining sign ("Pictures..."
 * for "Pictures & map").
 */
function cut(text: Typesetter, label: string, face: number, max: number): string {
  if (text.measure(label, face) * TEXT_SIZE <= max) return label
  const chars = Array.from(label)
  let lo = 0
  let hi = chars.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (text.measure(chars.slice(0, mid).join('').trimEnd() + ELLIPSIS, face) * TEXT_SIZE <= max) lo = mid
    else hi = mid - 1
  }
  let head = chars.slice(0, lo).join('')
  const space = head.lastIndexOf(' ')
  if (lo < chars.length && chars[lo] !== ' ' && space > 0) head = head.slice(0, space)
  return head.replace(TRAILING_JOIN, '') + ELLIPSIS
}
/** The fewest characters of a name parted onto two lines. */
const WRAP_FROM = 8
/** Spaces and joining signs a cut name never ends on. */
const TRAILING_JOIN = /[\s&+,;:/-]+$/

/**
 * The label on the two lines that part it at the word evening them most, each cut to `max`; a single
 * word on one. Only the last line may be cut where a part allows it: a cut ends the name, so a first
 * line cut would drop words from its middle ("Outside... stimulus").
 */
function stackOf(text: Typesetter, label: string, face: number, max: number): string[] {
  const words = label.split(' ').filter(w => w !== '')
  if (words.length < 2) return [cut(text, label, face, max)]
  let best: string[] = []
  let bestRank = Infinity
  for (let k = 1; k < words.length; k++) {
    const head = words.slice(0, k).join(' ')
    const lines = [head, words.slice(k).join(' ')].map(line => cut(text, line, face, max))
    const width = Math.max(...lines.map(line => text.measure(line, face) * TEXT_SIZE))
    const rank = (lines[0] === head ? 0 : 1e6) + width
    if (rank < bestRank) {
      best = lines
      bestRank = rank
    }
  }
  return best
}

/**
 * The spacing of evenly spaced centres at which names of these widths keep clear of each other: half
 * of each of two neighbours. The first keeps to its own column, beside the corner's title; the last
 * may reach the plot's side pad.
 */
function apartOf(widths: ArrayLike<number>): number {
  const n = widths.length
  if (n === 0) return 0
  let most = Math.max(widths[0], widths[n - 1] - PAD_SIDE)
  for (let i = 1; i < n; i++) most = Math.max(most, (widths[i - 1] + widths[i]) / 2)
  return most
}

/**
 * The labels cut to `max` content px, each read as its own name. A cut that leaves a name readable as
 * two or more labels ("Children..." for "Children faces" and "Children bodies") keeps, for every label
 * it reads as, the same whole first words and each label's own end from the word where they part,
 * the ellipsis between ("Area of...name 4"); where that does not fit, each runs two letters past where
 * they part ("Children fa..."); else the plain cut stays.
 */
function cutAll(text: Typesetter, labels: readonly string[], face: number, max: number): string[] {
  const shown = labels.map(label => cut(text, label, face, max))
  const fits = (s: string) => text.measure(s, face) * TEXT_SIZE <= max
  const done = new Set<number>()
  for (let i = 0; i < labels.length; i++) {
    if (done.has(i) || shown[i] === labels[i]) continue
    const group = labels.flatMap((label, j) => (readsAs(shown[i], label) ? [j] : []))
    if (group.length < 2) continue
    for (const j of group) done.add(j)
    // Where each label parts from the rest of the group.
    const parts = group.map(j => {
      let from = 0
      for (const k of group) {
        if (k === j) continue
        let c = 0
        while (c < labels[j].length && labels[j][c] === labels[k][c]) c++
        from = Math.max(from, c)
      }
      return from
    })
    const ends = group.map((j, g) => {
      const label = labels[j]
      let start = label.lastIndexOf(' ', Math.min(parts[g], label.length - 1)) + 1
      if (label.length - start <= 3 && start > 0) start = label.lastIndexOf(' ', start - 2) + 1
      return { words: label.slice(0, start).split(' ').filter(w => w !== ''), tail: label.slice(start) }
    })
    let cuts: string[] | null = null
    for (let n = Math.min(...ends.map(e => e.words.length)); n >= 1 && cuts === null; n--) {
      const tried = ends.map(e => e.words.slice(0, n).join(' ') + ELLIPSIS + e.tail)
      if (tried.every(fits)) cuts = tried
    }
    if (cuts === null) {
      const tried = group.map((j, g) => labels[j].slice(0, parts[g] + 2).trimEnd() + ELLIPSIS)
      if (tried.every((t, g) => fits(t) || t.length > labels[group[g]].length)) cuts = tried.map((t, g) => (t.length > labels[group[g]].length ? cut(text, labels[group[g]], face, max) : t))
    }
    const final = cuts
    if (final !== null) group.forEach((j, g) => (shown[j] = final[g]))
  }
  return shown
}

/** Whether a name as shown (whole, or a head and an end about an ellipsis) can be read as `label`. */
function readsAs(shown: string, label: string): boolean {
  const at = shown.indexOf(ELLIPSIS)
  if (at < 0) return shown === label
  const head = shown.slice(0, at)
  const tail = shown.slice(at + ELLIPSIS.length)
  return label.length >= head.length + tail.length && label.startsWith(head) && label.endsWith(tail)
}

/**
 * The shortest cut at which every name reads as its own label alone (cutAll), content px; the whole
 * run where the labels themselves repeat. A names band is never cut shorter.
 */
function distinctRun(spec: NamesSpec, text: Typesetter, whole: number): number {
  const known = apartCache.get(spec)
  if (known !== undefined) return known
  const labels = spec.labels
  if (new Set(labels).size < labels.length) return 0
  const apart = (max: number) => cutAll(text, labels, spec.face, max).every(s => labels.filter(l => readsAs(s, l)).length === 1)
  let lo = 1
  let hi = Math.ceil(whole)
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (apart(mid)) hi = mid
    else lo = mid + 1
  }
  apartCache.set(spec, lo)
  return lo
}
const apartCache = new WeakMap<NamesSpec, number>()

/** The names cut to `run` content px (none, 0, measures them whole: only the spacing is read). */
function measure(spec: NamesSpec, text: Typesetter, run = NAME_MAX): Measured {
  let known = measuredCache.get(spec)
  if (!known) {
    known = new Map()
    measuredCache.set(spec, known)
  }
  const at = run > 0 ? run : NAME_MAX
  const hit = known.get(at)
  if (hit) return hit
  const n = spec.labels.length
  const shown = cutAll(text, spec.labels, spec.face, at)
  const widths = new Float64Array(n)
  let widest = 0
  for (let i = 0; i < n; i++) {
    widths[i] = text.measure(shown[i], spec.face) * TEXT_SIZE
    widest = Math.max(widest, widths[i])
  }
  let spacing = n > 0 ? 1 / n : 1
  if (spec.centers !== null) for (let i = 1; i < n; i++) spacing = Math.min(spacing, Math.abs(spec.centers[i] - spec.centers[i - 1]))
  // A short name stays on one line: parted, it reads as two names.
  const parted = spec.labels.map((label, i) => (label.length < WRAP_FROM ? [shown[i]] : stackOf(text, label, spec.face, at)))
  const stackWidths = parted.map(lines => Math.max(...lines.map(line => text.measure(line, spec.face) * TEXT_SIZE)))
  const result = { shown, widths, widest, stacks: parted, stackWidest: Math.max(0, ...stackWidths), oneApart: apartOf(widths), twoApart: apartOf(stackWidths), spacing }
  known.set(at, result)
  return result
}

/**
 * Room the names take beside DATA, content px, from the input alone, at their whole run:
 * layout.left for left names, layout.top or layout.bottom for column names, turned (the frame
 * lowers it to the upright form's where that stands, and over an aspect-held DATA to a shorter cut,
 * fitFrame).
 */
export function namesReserve(spec: NamesSpec, text: Typesetter): number {
  const band = namesBand(spec, text)
  return spec.side === 'left' ? rowsRoom(band) : columnsRoom(band)
}

/**
 * layout.rows for left names, layout.columns for top or bottom names, at their reserve (NAME_MAX),
 * turned until fitFrame finds the upright form stands. `longest` is the longest run its names ever
 * take: NAME_MAX where the reserve is the room, Infinity where the frame gives names what the plot
 * has to spare (an aspect-held DATA, bestFrame).
 */
export function namesBand(spec: NamesSpec, text: Typesetter, longest: number = NAME_MAX): NamesBand {
  const m = measure(spec, text, longest)
  const whole: NamesBand = { side: spec.side, widths: m.widths, apart: distinctRun(spec, text, m.widest), ellipsis: text.measure(ELLIPSIS, FACE.REGULAR) * TEXT_SIZE, whole: m.widest, drawn: cut => measure(spec, text, cut), cut: NAME_MAX, stub: false, titled: true, name: 0, spacing: 0, seat: 0, share: m.spacing, form: spec.side === 'left' ? COLUMN_FORM.ONE : COLUMN_FORM.TURNED, depth: 0, spill: 0, title: titleRun(text, spec.title) }
  return namesAt(whole, NAME_MAX, false)
}

/**
 * How far turned column names reach past DATA's right edge at their whole run, content px
 * (layout.spillRight): the last name at 45 degrees from its column's centre.
 */
export function namesSpill(spec: NamesSpec, text: Typesetter): number {
  return namesBand(spec, text).spill
}

/**
 * Which names stand at a data length (content px along the axis), in the form the frame chose for
 * the band (its cut, its turn, its stub head; none passed: the whole run, upright): every k-th, the
 * least k of NAME_STRIDES at which each name shown has its room (a line's pitch at the left, its
 * run and a pad upright, a line's pitch across 45 degrees turned), or none for a cut of 0.
 * Writes fades[fade0]: on while the band stands, its names with its title, or its title alone
 * (titled).
 */
export function decideNames(spec: NamesSpec, length: number, text: Typesetter, fades: Float32Array, fade0: number, band: NamesBand | null = null): NamesDecision {
  const n = spec.labels.length
  const cut = band?.cut ?? NAME_MAX
  const form = band?.form ?? COLUMN_FORM.ONE
  const stub = band?.stub ?? false
  const named = n > 0 && cut > 0
  const m = measure(spec, text, cut)
  const pitch = length * m.spacing
  const need = spec.side === 'left' ? rowNeed(form) : columnNeed(form, form === COLUMN_FORM.ONE ? m.oneApart : m.twoApart)
  const stride = named ? nameStride(pitch, need) : 0
  const items = namedItems(n, stride, pitch, need)
  const titled = named || (band?.titled ?? false)
  fades[fade0] = titled ? 1 : 0
  const seat = named ? headerDepth(form, band?.seat ?? (form === COLUMN_FORM.TWO ? m.stackWidest : m.widest)) : 0
  return { stride, items, cut, stub, form, seat, key: `names ${stride} ${stride > 0 ? cut : 0} ${form} ${items.length}${spec.side === 'top' && named ? ` seat${Math.round(seat)}` : ''}${stub ? ' stub' : titled && !named ? ' title' : ''}` }
}



/** Writes the names of the decision's stride under fade fade0 with the axis's title, a tick at each name when not every item is named. */
export function emitNames(b: SceneBuilder, spec: NamesSpec, d: NamesDecision, ink: number, fade0: number): void {
  const n = spec.labels.length
  if (n === 0) return
  const m = measure(spec, b.text, d.cut)
  const half = (capHeight(b.text, spec.face) * TEXT_SIZE) / 2
  const left = spec.side === 'left'
  const top = spec.side === 'top'
  const ticks = d.stride > 1
  b.begin(left ? ROLE.AXIS_Y : ROLE.AXIS_X)
  b.fade(PLACE_CHANNELS + fade0)
  for (const i of d.items) {
    const c = centre(spec, i)
    b.begin(ROLE.TICK_LABEL, i + 1)
    if (left) {
      const oy = (1 - 2 * c) * NAME_EDGE
      if (ticks) {
        b.clip(NONE8)
        b.line(BOX.LEFT, 1, c, 1, c, TICK_LABEL_GAP - TICK_LENGTH, oy, TICK_LABEL_GAP, oy, 1, INK.RULE)
      }
      b.clip(BOX.LEFT, true)
      // A stack centred on its row.
      const lines = d.form === COLUMN_FORM.TWO ? m.stacks[i] : [m.shown[i]]
      for (let k = 0; k < lines.length; k++) b.label(lines[k], spec.face, TEXT_SIZE, BOX.LEFT, 1, c, 0, half + oy + (k - (lines.length - 1) / 2) * NAME_PITCH, ink + i, 1)
    } else {
      const y = top ? 0 : 1
      const s = top ? -1 : 1
      b.clip(BOX.COLUMNS, true)
      if (ticks) b.line(spec.box, c, y, c, y, 0, 0, 0, s * TICK_LENGTH, 1, INK.RULE)
      if (d.form === COLUMN_FORM.TWO) {
        // A stack stands on the header's base: its last line on top, its first at the bottom.
        const stack = m.stacks[i]
        for (let k = 0; k < stack.length; k++) {
          const oy = top ? -TICK_LABEL_GAP - (stack.length - 1 - k) * NAME_PITCH : TICK_LABEL_GAP + 2 * half + k * NAME_PITCH
          b.label(stack[k], spec.face, TEXT_SIZE, spec.box, c, y, 0, oy, ink + i, 0.5)
        }
      } else if (d.form === COLUMN_FORM.STEEP) {
        // Along the column, reading upward on top and downward at the bottom: the glyphs centred on it.
        b.label(m.shown[i], spec.face, TEXT_SIZE, spec.box, c, y, top ? half : -half, top ? -TICK_LABEL_GAP : TICK_LABEL_GAP, ink + i, 0.5, CHANNEL.COLUMN_TURN)
      } else if (top) b.label(m.shown[i], spec.face, TEXT_SIZE, spec.box, c, 0, 0, -TICK_LABEL_GAP, ink + i, 0.5, CHANNEL.COLUMN_TURN)
      else b.label(m.shown[i], spec.face, TEXT_SIZE, spec.box, c, 1, 0, TICK_LABEL_GAP + 2 * half, ink + i, 0.5, CHANNEL.COLUMN_TURN)
    }
    b.end()
  }
  emitSideTitle(b, spec.side, spec.title, d.stub, d.seat)
  b.end()
}

/**
 * A names axis's title, under the fade set before it: turned at LEFT's outer edge, or over the row
 * names in the corner (stub), its baseline on an upright column name's and flush right with the
 * names; under BOTTOM; over TOP, or with no column names on the row title's line, centred over
 * DATA (stub). Leaves the builder plain.
 */
function emitSideTitle(b: SceneBuilder, side: NamesSpec['side'], title: string, stub: boolean, seat: number): void {
  if (title === '') return b.plain()
  if (side === 'left' && !stub) return emitTitleText(b, side, title)
  if (side === 'bottom') return emitTitleText(b, side, title)
  const cap = capHeight(b.text, FACE.REGULAR) * TEXT_SIZE
  b.begin(ROLE.AXIS_TITLE)
  b.clip(BOX.PLOT, true)
  if (side === 'left') b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.LEFT, 1, 0, 0, NAME_EDGE - TICK_LABEL_GAP, INK.SCALE, 1)
  else if (stub) b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.TOP, 0.5, 1, 0, -TICK_LABEL_GAP, INK.SCALE, 0.5)
  else b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.TOP, 0.5, 1, 0, -seat - AXIS_TITLE_GAP, INK.SCALE, 0.5)
  b.plain()
  b.end()
}

/**
 * Sets LEFT's height to a kit box's (plus NAME_EDGE above and below) after placeFrame, for a kit
 * whose rows fill a box of its own inside DATA. Arithmetic only: call it from place.
 */
export function alignLeft(boxes: Float32Array, box: number, cs: number): void {
  const l = BOX.LEFT * BOX_STRIDE
  const o = box * BOX_STRIDE
  boxes[l + 1] = boxes[o + 1] - NAME_EDGE * cs
  boxes[l + 3] = boxes[o + 3] + 2 * NAME_EDGE * cs
}

/**
 * The item whose name lies under a point (device px from the plot origin), or -1: a row in LEFT's
 * height, a column name along its run at the shown turn. Reads the placement, so it answers for the
 * exact size and turn shown; an item without a name at this stride has none to point at.
 */
export function nameAt(spec: NamesSpec, d: NamesDecision, placement: PlotPlacement, text: Typesetter, x: number, y: number): number {
  const n = spec.labels.length
  if (n === 0) return -1
  const boxes = placement.boxes
  const cs = placement.contentScale
  const m = measure(spec, text, d.cut)
  if (d.stride === 0) return -1
  if (spec.side === 'left') {
    const l = BOX.LEFT * BOX_STRIDE
    if (x < boxes[l] || x > boxes[l] + boxes[l + 2]) return -1
    const edge = NAME_EDGE * cs
    const h = boxes[l + 3] - 2 * edge
    if (!(h > 0)) return -1
    const u = (y - boxes[l + 1] - edge) / h
    let best = -1
    let gap = Infinity
    for (const i of d.items) {
      const g = Math.abs(centre(spec, i) - u)
      if (g < gap) {
        gap = g
        best = i
      }
    }
    return gap * h <= Math.max((m.spacing * h) / 2, (rowNeed(d.form) * cs) / 2) ? best : -1
  }
  // Column names: along each name's run from its anchor, turned by the channel's angle.
  const o = spec.box * BOX_STRIDE
  const theta = placement.channels[CHANNEL.COLUMN_TURN]
  const align = placement.channels[CHANNEL.COLUMN_TURN + 1]
  const ux = Math.cos(theta)
  const uy = Math.sin(theta)
  const top = spec.side === 'top'
  const cap = capHeight(text, spec.face) * TEXT_SIZE * cs
  const rows = d.form === COLUMN_FORM.TWO ? 2 : 1
  for (const i of d.items) {
    const ax = boxes[o] + centre(spec, i) * boxes[o + 2]
    const ay = top ? boxes[o + 1] - TICK_LABEL_GAP * cs : boxes[o + 1] + boxes[o + 3] + (TICK_LABEL_GAP * cs + cap)
    if (d.form === COLUMN_FORM.TWO) {
      // The stack's box: its widest line across, its lines from the header's base outward.
      const w = Math.max(...m.stacks[i].map(line => text.measure(line, spec.face) * TEXT_SIZE)) * cs
      const out = top ? ay - y : y - ay
      const depth = (rows - 1) * NAME_PITCH * cs + cap
      if (Math.abs(x - ax) <= w / 2 && out >= -cap / 2 && out <= depth) return i
      continue
    }
    const w = m.widths[i] * cs
    const along = (x - ax) * ux + (y - ay) * uy + w * 0.5 * align
    // The glyphs stand on the baseline: their middle is half a cap toward their tops.
    const across = -(x - ax) * uy + (y - ay) * ux + cap / 2
    if (along >= 0 && along <= w && Math.abs(across) <= (TEXT_SIZE * cs) / 2) return i
  }
  return -1
}
