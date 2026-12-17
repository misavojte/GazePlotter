import { count, extent, numberText, plural, rangeText } from '$lib/data/library/format'
import { MOST_GROUPS, isNumeric, numberOf, type ItemColumn as Variable, type Level } from '$lib/data/variables/column'
import { median } from '$lib/metrics/core/numeric'
import { estimateTextWidth } from '$lib/shared/textMeasure'

/**
 * The figures of the Participants library as plain geometry: where each
 * participant's dot stands, in px, for a figure of a given width. One grid
 * for the page (name, value, count, dots) and one mark for a participant: a
 * filled dot has the value, a grey ring has none. Counted dots stand in
 * tens, so a line's length tells the number; a number with many values is a
 * scale. Every row knows whom it holds, so pointing at one finds the same
 * people in all the others.
 */

export interface Person {
  readonly id: number
  readonly name: string
}

export interface Dot {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly ring: boolean
  /** "P01, 24". */
  readonly title: string
}

/** One drawing: its dots in one colour, the lines they stand on and the words along them. */
export interface Drawing {
  readonly width: number
  readonly height: number
  readonly radius: number
  readonly dots: readonly Dot[]
  readonly lines: readonly { kind: 'base' | 'tick' | 'median'; x1: number; x2: number; y1: number; y2: number }[]
  readonly words: readonly { text: string; x: number; y: number; anchor: 'start' | 'middle' | 'end'; quiet: boolean }[]
}

/** One line of a figure: a value, how many have it, and their dots. */
export interface FigureRow {
  readonly key: string
  readonly label: string
  /** Beside the label: how many, or their median. */
  readonly count: string
  /** Whom the row holds: pressed, they are marked and named. */
  readonly people: readonly number[]
  readonly quiet: boolean
  /** The place of the value its dots are coloured by; null: the participants' one colour. */
  readonly group: number | null
  readonly drawing: Drawing
  /** How far the label stands under the row's top, to meet its dots. */
  readonly drop: number
  /** A scale or a strip of values: where the page is narrow it takes the whole width, under its label. */
  readonly broad: boolean
  readonly note: string | null
  /** Its one or two people stand by name beside their dots, so no press has to ask. */
  readonly named: boolean
}

export interface FigureSection {
  readonly key: string
  readonly name: string
  /** The variable its name opens; null for none. */
  readonly variable: number | null
  readonly rows: readonly FigureRow[]
  /** The axis under the rows, and what it calls the numbers beside them. */
  readonly foot: { readonly caption: string; readonly drawing: Drawing } | null
  /** In place of rows. */
  readonly words: string | null
}

// ── The page's measures ─────────────────────────────────────────────────────

export interface Fit {
  readonly width: number
  /** A phone: the names above, a broad drawing under its label. */
  readonly narrow: boolean
  /** The text columns: the variable's name, the value, the count. */
  readonly name: number
  readonly value: number
  readonly count: number
  /** The drawings' column, and what a broad one has. */
  readonly field: number
  readonly broad: number
  /** From one dot to the next, and a dot's radius. */
  readonly pitch: number
  readonly radius: number
  readonly perLine: number
  /** Dots on top of each other in a line, the same in every row, so lengths compare. */
  readonly thick: number
}

/** The name, value and count columns of a wide page with the room between them and the drawings. */
const TEXT = 290
const NARROW = 600
const WIDEST = 720

const clamp = (least: number, x: number, most: number) => Math.max(least, Math.min(most, x))
const textWidth = (text: string, size = 12) => estimateTextWidth(text, size)
const widest = (texts: readonly string[], size = 12) => texts.reduce((most, text) => Math.max(most, textWidth(text, size)), 0)

/** The measures of a page `width` px wide for a study of `people`: one split of the text columns, by the longest of `labels` and `counts`. */
export function fitFigure(people: number, width: number, labels: readonly string[], counts: readonly string[] = []): Fit {
  const total = Math.min(WIDEST, width)
  const narrow = total < NARROW
  const [pitch, radius] = people <= 26 ? [14, 5.5] : [10, 4]
  const value = Math.ceil(clamp(78, widest(labels, 13) + 10, narrow ? Math.max(78, total * 0.36) : 118))
  const counted = Math.ceil(Math.max(32, widest(counts, 13) + 6))
  const field = narrow ? total - value - counted - 16 : total - TEXT
  const tens = Math.max(1, Math.floor((field + pitch) / (pitch * 11)))
  const more = narrow ? 0 : clamp(0, Math.floor((field - tens * pitch * 11) / pitch), 9)
  const perLine = tens * 10 + more
  return { width: total, narrow, name: TEXT - 36 - value - counted, value, count: counted, field, broad: narrow ? total : field, pitch, radius, perLine, thick: narrow ? 1 : Math.max(1, Math.ceil(people / perLine)) }
}

// ── Who has which value ───────────────────────────────────────

const levelNumber = (level: Level | undefined): number => (level ? numberOf(level.name) : NaN)
const numbersOf = (variable: Variable, people: readonly Person[]): number[] => people.flatMap(p => {
  const level = variable.of.get(p.id)
  return level ? [levelNumber(level)] : []
})
const filled = (variable: Variable, people: readonly Person[]) => people.filter(p => variable.of.has(p.id))
const without = (variable: Variable, people: readonly Person[]) => people.filter(p => !variable.of.has(p.id))
const having = (variable: Variable, level: Level, people: readonly Person[]) => people.filter(p => variable.of.get(p.id)?.id === level.id)

/** More different values than groups can have. */
export const isMany = (variable: Variable): boolean => variable.levels.length > MOST_GROUPS

/** Whether a variable tells groups apart. */
export const isGrouping = (variable: Variable): boolean => variable.levels.length > 1 && !isMany(variable)

/** Numbers stand on a scale when they have many values, or few that are far apart and hardly shared. */
export function isScale(variable: Variable): boolean {
  const { levels, of } = variable
  if (!isNumeric(variable)) return false
  if (isMany(variable)) return true
  if (levels.length < 3 || levels.length <= of.size / 2) return false
  const numbers = levels.map(levelNumber)
  return numbers[numbers.length - 1] - numbers[0] > 10 || !numbers.every(Number.isInteger)
}

// ── Counted dots ────────────────────────────────────────────────────────────

const LINE = 24

/** Where the `i`th counted dot stands: `thick` on top of each other and then the next column, an empty place after every ten columns; a narrow page begins a new line instead, after whole tens. */
function lineSpot({ narrow, perLine, pitch, thick }: Fit, i: number): [number, number] {
  const [column, row] = narrow ? [i % perLine, Math.floor(i / perLine)] : [Math.floor(i / thick), i % thick]
  return [pitch / 2 + (column + Math.floor(column / 10)) * pitch, row * pitch]
}

const titled = (person: Person, value: string | undefined) => `${person.name}, ${value ?? 'no value'}`

/** People as counted dots: each says what `said` gives, and is a ring where `ringed`. */
export function dotLine(fit: Fit, people: readonly Person[], said: (id: number) => string | undefined, ringed: (id: number) => boolean = () => false): Drawing {
  const spots = people.map((_, i) => lineSpot(fit, i))
  const tall = spots.reduce((most, [, y]) => Math.max(most, y), 0)
  const height = Math.max(LINE, tall + fit.pitch + 8)
  const top = (height - tall) / 2
  return {
    width: fit.field,
    height,
    radius: fit.radius,
    dots: people.map((p, i) => ({ id: p.id, x: spots[i][0], y: top + spots[i][1], ring: ringed(p.id), title: titled(p, said(p.id)) })),
    lines: [],
    words: [],
  }
}

// ── A scale ─────────────────────────────────────────────────────────────────

export interface Axis {
  /** The column a number's dot stands in, and that column's place. */
  readonly column: (x: number) => number
  readonly columnX: (column: number) => number
  /** A number's own place: a tick's, the median's. */
  readonly x: (x: number) => number
  readonly ticks: readonly number[]
}

/** The least of 1, 2, 5, 10, ... (and their tenths) that `fits`; null when none up to the size of `most` does. */
function roundStep(from: number, most: number, fits: (step: number) => boolean): number | null {
  for (let power = Math.floor(Math.log10(from)); power <= Math.ceil(Math.log10(most)) + 1; power++)
    for (const unit of [1, 2, 5]) {
      const step = Number(`${unit}e${power}`)
      if (fits(step)) return step
    }
  return null
}

const NEAR = 1e-9

/** The round numbers from `lo` to `hi` far enough apart for their words. */
function ticksOf(lo: number, hi: number, perUnit: number, whole: boolean): number[] {
  if (hi === lo) return [lo]
  const apart = Math.max(44, textWidth(numberText(lo)) + 20, textWidth(numberText(hi)) + 20)
  const step = roundStep(apart / perUnit, hi - lo, t => (!whole || t >= 1) && t * perUnit >= apart) ?? hi - lo
  const first = Math.ceil(lo / step - NEAR)
  const ticks = Array.from({ length: Math.max(0, Math.floor(hi / step + NEAR) - first + 1) }, (_, i) => Number(((first + i) * step).toPrecision(12)))
  return ticks.length > 0 ? ticks : [lo]
}

/**
 * A scale `width` px wide for `numbers`, a dot `pitch` px wide: each number
 * at its own place while the dots of neighbours stay apart, else in columns
 * a round step of the number wide.
 */
export function axisOf(numbers: readonly number[], width: number, pitch: number): Axis {
  const [lo, hi] = extent(numbers)
  const whole = numbers.every(Number.isInteger)
  const apart = [...new Set(numbers)].sort((a, b) => a - b)
  const perUnit = (width - pitch) / (hi - lo || 1)
  const closest = apart.reduce((least, x, i) => (i === 0 ? least : Math.min(least, x - apart[i - 1])), Infinity)
  if (closest * perUnit >= pitch - 0.01) {
    const x = (v: number) => pitch / 2 + (v - lo) * perUnit
    return { column: v => v, columnX: x, x, ticks: ticksOf(lo, hi, perUnit, whole) }
  }
  const most = Math.floor(width / pitch)
  const at = (v: number, step: number) => Math.floor(v / step + NEAR)
  const step = roundStep((hi - lo) / most, hi - lo, t => (!whole || t >= 1) && at(hi, t) - at(lo, t) + 1 <= most) ?? hi - lo
  const first = at(lo, step)
  const px = width / (at(hi, step) - first + 1)
  // A whole number stands in the middle of its own share of a column.
  const middle = whole ? px / step / 2 : 0
  return {
    column: v => at(v, step) - first,
    columnX: column => (column + 0.5) * px,
    x: v => (v / step - first) * px + middle,
    ticks: ticksOf(lo, hi, px / step, whole),
  }
}

/** The dots of one scale: people with one number, or in one column, on top of each other. */
function stacked(variable: Variable, people: readonly Person[], axis: Axis, pitch: number): { height: number; dots: (base: number) => Dot[] } {
  const columns = new Map<number, { person: Person; number: number }[]>()
  for (const person of people) {
    const number = levelNumber(variable.of.get(person.id))
    const column = axis.column(number)
    const here = columns.get(column)
    if (here) here.push({ person, number })
    else columns.set(column, [{ person, number }])
  }
  const tallest = [...columns.values()].reduce((most, c) => Math.max(most, c.length), 0)
  return {
    height: Math.max(LINE, tallest * pitch + 6),
    dots: base =>
      [...columns].flatMap(([column, here]) =>
        here
          .sort((a, b) => a.number - b.number)
          .map(({ person }, i) => ({ id: person.id, x: axis.columnX(column), y: base - 1 - pitch / 2 - i * pitch, ring: false, title: titled(person, variable.of.get(person.id)?.name) }))
      ),
  }
}

const baseLine = (x1: number, x2: number, y: number) => ({ kind: 'base' as const, x1, x2, y1: y, y2: y })
const upright = (kind: 'tick' | 'median', x: number, y1: number, y2: number) => ({ kind, x1: x, x2: x, y1, y2 })

/** The ticks under a scale and their numbers. */
const tickMarks = (axis: Axis, y: number): Pick<Drawing, 'lines' | 'words'> => ({
  lines: axis.ticks.map(t => upright('tick', axis.x(t), y, y + 4)),
  words: axis.ticks.map(t => ({ text: numberText(t), x: axis.x(t), y: y + 17, anchor: 'middle', quiet: true })),
})
const AXIS = 18

/** The narrowest a dot may stand from the next on a scale: touching, not overlapping. */
const scalePitch = (radius: number) => 2 * radius + 0.25

// ── Words under a strip of values ───────────────────────────────────────────

const WORD_LINE = 15
/** The pieces a word list breaks into: at spaces, and after a hyphen, a slash or an underscore. */
const pieces = (text: string) => text.split(/(?<=[\s/_-])/)

/** A text in lines at most `width` px wide; a word too long for a line is cut. */
export function wrapped(text: string, width: number): string[] {
  const lines = ['']
  for (let piece of pieces(text)) {
    const last = lines.length - 1
    if (textWidth((lines[last] + piece).trim()) <= width) {
      lines[last] += piece
      continue
    }
    if (lines[last] !== '') lines.push('')
    while (piece.trim().length > 1 && textWidth(piece.trim()) > width) {
      let cut = piece.length
      while (cut > 1 && textWidth(piece.slice(0, cut)) > width) cut--
      lines[lines.length - 1] = piece.slice(0, cut)
      piece = piece.slice(cut)
      lines.push('')
    }
    lines[lines.length - 1] = piece
  }
  return lines.map(line => line.trim()).filter(line => line !== '')
}

/** The values' names under their places of `each` px; where one is too narrow for its words, every second name stands lower, on a line from its place. */
function placeWords(names: readonly { text: string; quiet: boolean }[], each: number): Drawing {
  const longest = (text: string) => widest(pieces(text).map(piece => piece.trim()))
  const last = names.length - 1
  const two = last > 1 && names.some(n => longest(n.text) > each - 8)
  // The last name has its own place alone: one too long for it ends with the strip, and takes the rest from the one before it in its line.
  const taken = two ? clamp(0, Math.ceil(longest(names[last].text)) + 2 - each, each - 14) : 0
  const room = (i: number) => {
    if (!two) return each - 8
    if (i === last) return each + taken
    return i === last - 1 ? 2 * each - 8 : 2 * each - 14 - (i === last - 2 ? taken : 0)
  }
  const lines = names.map((n, i) => wrapped(n.text, room(i)))
  const tallest = (parity: number) => lines.reduce((most, l, i) => (i % 2 === parity ? Math.max(most, l.length) : most), 0)
  const lower = two ? tallest(0) * WORD_LINE + 2 : 0
  const drop = (i: number) => (i % 2 === 1 ? lower : 0)
  const width = each * names.length
  return {
    width,
    height: lines.reduce((most, l, i) => Math.max(most, l.length * WORD_LINE + drop(i)), 0) + 7,
    radius: 0,
    dots: [],
    lines: two ? names.flatMap((_, i) => (i % 2 === 1 ? [upright('tick', i * each + 0.5, 0, lower + (i === last && taken > 0 ? 2 : 17))] : [])) : [],
    words: lines.flatMap((own, i) => {
      const ends = i === last && taken > 0
      return own.map((text, j) => ({ text, x: ends ? width : i * each + (two && i % 2 === 1 ? 6 : 0), y: 17 + drop(i) + j * WORD_LINE, anchor: ends ? ('end' as const) : ('start' as const), quiet: names[i].quiet }))
    }),
  }
}

// ── The overview ────────────────────────────────────────────────────────────

type RowParts = Pick<FigureRow, 'key' | 'label' | 'people' | 'drawing'> & Partial<FigureRow>

const row = (parts: RowParts): FigureRow => ({ count: count(parts.people.length), quiet: parts.people.length === 0, group: null, drop: 0, broad: false, note: null, named: false, ...parts })
const ids = (people: readonly Person[]) => people.map(p => p.id)

/** A row of counted dots, its label level with them. */
function lineRow(fit: Fit, key: string, label: string, people: readonly Person[], more: Partial<FigureRow> = {}, said: (id: number) => string | undefined = () => label): FigureRow {
  const drawing = dotLine(fit, people, said)
  return row({ key, label, people: ids(people), drawing, drop: (drawing.height - LINE) / 2, ...more })
}

const noValueRow = (fit: Fit, variable: Variable, people: readonly Person[]): FigureRow[] => {
  const none = without(variable, people)
  if (none.length === 0) return []
  const drawing = dotLine(fit, none, () => undefined, () => true)
  return [row({ key: `${variable.id}:none`, label: 'no value', people: ids(none), drawing, drop: (drawing.height - LINE) / 2, quiet: true })]
}

const levelRows = (fit: Fit, variable: Variable, people: readonly Person[]): FigureRow[] => [...variable.levels.map(level => lineRow(fit, `${variable.id}:${level.id}`, level.name, having(variable, level, people))), ...noValueRow(fit, variable, people)]

const section = (variable: Variable, parts: Partial<FigureSection>): FigureSection => ({ key: String(variable.id), name: variable.name, variable: variable.id, rows: [], foot: null, words: null, ...parts })

/** How a variable's own rows are called: the page's value column is as wide as the longest. A range counts with its longest number at both ends, so a narrowed list keeps the columns. */
export function rowLabels(variable: Variable): string[] {
  if (isScale(variable)) return variable.levels.map(level => numberText(levelNumber(level))).map(text => `${text} to ${text}`)
  return isMany(variable) ? [plural(variable.levels.length, 'value', 'values')] : variable.levels.map(level => level.name)
}

/** One variable in the overview: its values and who of `people` has each; the scale is of `everyone`, so narrowing moves nobody. */
export function variableSection(fit: Fit, variable: Variable, people: readonly Person[], everyone: readonly Person[]): FigureSection {
  const have = filled(variable, people)
  const none = noValueRow(fit, variable, people)
  if (isScale(variable)) {
    if (have.length === 0) return section(variable, { rows: none })
    const axis = axisOf(numbersOf(variable, everyone), fit.broad, scalePitch(fit.radius))
    const { height, dots } = stacked(variable, have, axis, fit.pitch)
    const ticks = tickMarks(axis, height - 0.5)
    // The numbers belong to the scale, so they stand in its drawing: the rings of those without a value come after.
    const drawing = { width: fit.broad, height: height + AXIS, radius: fit.radius, dots: dots(height - 0.5), lines: [baseLine(0, fit.broad, height - 0.5), ...ticks.lines], words: ticks.words }
    return section(variable, { rows: [row({ key: `${variable.id}:all`, label: rangeText(numbersOf(variable, people)), people: ids(have), drawing, drop: height - 20, broad: true }), ...none] })
  }
  if (isMany(variable)) return section(variable, { rows: [...(have.length > 0 ? [lineRow(fit, `${variable.id}:all`, plural(new Set(have.map(p => variable.of.get(p.id)?.id)).size, 'value', 'values'), have, {}, id => variable.of.get(id)?.name)] : []), ...none] })
  return section(variable, { rows: levelRows(fit, variable, people) })
}

/** What a study without variables could know: the examples of a table's columns, nobody with a value yet. */
export const EXAMPLES = ['Group', 'Age', 'Score']
export const UNKNOWN = 'unknown'

/** What nobody said yet about the participants: a ring for each, in a row for each example. */
export function unknownSection(fit: Fit, people: readonly Person[]): FigureSection {
  const drawing = dotLine(fit, people, () => undefined, () => true)
  return {
    key: UNKNOWN,
    name: 'What you know about them',
    variable: null,
    rows: EXAMPLES.map(label => row({ key: `${UNKNOWN}:${label}`, label, count: '', people: [], drawing, drop: (drawing.height - LINE) / 2 })),
    foot: null,
    words: null,
  }
}

export interface RecordedStimulus {
  readonly id: number
  readonly name: string
  readonly by: ReadonlySet<number>
}

/** Who was recorded on what: everyone keeps their place in every row. One row for all stimuli when nobody misses any, but where `each` asks for them. */
export function recordedSection(fit: Fit, stimuli: readonly RecordedStimulus[], people: readonly Person[], each: boolean): FigureSection {
  const whole = !each && stimuli.length > 1 && stimuli.every(s => people.every(p => s.by.has(p.id)))
  const rows = whole
    ? [lineRow(fit, 'recorded:all', allStimuli(stimuli.length), people)]
    : stimuli.map(s => {
        const missing = people.filter(p => !s.by.has(p.id))
        const drawing = dotLine(fit, people, id => (s.by.has(id) ? s.name : 'not recorded'), id => !s.by.has(id))
        return row({
          key: `recorded:${s.id}`,
          label: s.name,
          people: ids(people.filter(p => s.by.has(p.id))),
          drawing,
          drop: (drawing.height - LINE) / 2,
          note: missing.length > 0 && missing.length <= 3 && missing.length < people.length ? `without ${missing.map(p => p.name).join(', ')}` : null,
        })
      })
  return { key: 'recorded', name: 'Recorded on', variable: null, rows, foot: null, words: null }
}

export const allStimuli = (n: number): string => `all ${count(n)} stimuli`

// ── A variable's groups in every other variable ─────────────────────────────

/** The strip of those without a value beside a scale, and the room before it. */
const NONE_STRIP = 60
const NONE_GAP = 20
const NONE_ACROSS = 5

/** Rows of one section as tall as the tallest, unless that wastes room: the tops then differ, the dots never shrink. */
const levelled = (heights: readonly number[]): number[] => {
  const most = Math.max(...heights)
  return most > 70 ? [...heights] : heights.map(() => most)
}

interface Group {
  readonly level: Level
  readonly place: number
  readonly people: readonly Person[]
}

const groupsIn = (variable: Variable, people: readonly Person[]): Group[] => variable.levels.map((level, place) => ({ level, place, people: having(variable, level, people) }))

const medianOf = (variable: Variable, people: readonly Person[]): number | null => {
  const numbers = numbersOf(variable, people)
  return numbers.length > 0 ? median(numbers) : null
}

/** The numbers beside the groups' rows: the count column is as wide as the longest. */
export const medianTexts = (by: Variable, others: readonly Variable[], people: readonly Person[]): string[] =>
  others.filter(isScale).flatMap(x => groupsIn(by, people).flatMap(g => {
    const m = medianOf(x, g.people)
    return m === null ? [] : [numberText(m)]
  }))

function scaleByGroup(fit: Fit, x: Variable, groups: readonly Group[]): FigureSection {
  const everyone = groups.flatMap(g => g.people)
  const missing = without(x, everyone).length > 0
  const numbers = numbersOf(x, everyone)
  const width = missing ? fit.broad - NONE_STRIP - NONE_GAP : fit.broad
  const from = fit.broad - NONE_STRIP
  const axis = axisOf(numbers, width, scalePitch(fit.radius))
  const drawn = groups.map(g => ({ ...g, stack: stacked(x, filled(x, g.people), axis, fit.pitch), none: without(x, g.people), median: medianOf(x, g.people) }))
  const heights = levelled(drawn.map(d => Math.max(d.stack.height, Math.ceil(d.none.length / NONE_ACROSS) * fit.pitch + 6) + 6))
  const rows = drawn.map((d, i): FigureRow => {
    const height = heights[i]
    const base = height - 0.5
    return row({
      key: `${x.id}:${d.level.id}`,
      label: d.level.name,
      // A phone's axis has no column of text beside it to call the numbers a median.
      count: d.median === null ? '' : `${fit.narrow ? 'median ' : ''}${numberText(d.median)}`,
      people: ids(d.people),
      group: d.place,
      drop: height - 20,
      broad: true,
      drawing: {
        width: fit.broad,
        height,
        radius: fit.radius,
        dots: [
          ...d.stack.dots(base),
          ...d.none.map((p, j) => ({ id: p.id, x: from + fit.pitch / 2 + (j % NONE_ACROSS) * fit.pitch, y: base - 1 - fit.pitch / 2 - Math.floor(j / NONE_ACROSS) * fit.pitch, ring: true, title: titled(p, undefined) })),
        ],
        lines: [baseLine(0, width, base), ...(missing ? [baseLine(from, fit.broad, base)] : []), ...(d.median === null ? [] : [upright('median', axis.x(d.median), 3, height + 4)])],
        words: [],
      },
    })
  })
  const ticks = tickMarks(axis, 0)
  const words = missing ? [...ticks.words, { text: 'no value', x: from, y: 17, anchor: 'start' as const, quiet: true }] : ticks.words
  return section(x, { rows, foot: { caption: fit.narrow ? '' : 'median', drawing: { width: fit.broad, height: AXIS + 4, radius: 0, dots: [], lines: ticks.lines, words } } })
}

function valuesByGroup(fit: Fit, x: Variable, groups: readonly Group[]): FigureSection {
  const places = x.levels.map(level => ({ text: level.name, quiet: false, ring: false, holds: (p: Person) => x.of.get(p.id)?.id === level.id }))
  if (groups.some(g => without(x, g.people).length > 0)) places.push({ text: 'no value', quiet: true, ring: true, holds: p => !x.of.has(p.id) })
  const each = fit.broad / places.length
  const cells = groups.map(g => places.map(place => g.people.filter(place.holds)))
  const most = Math.max(1, ...cells.flat().map(c => c.length))
  // Beside the dots: their count, and the room before the next value.
  const across = clamp(1, Math.floor((each - 16 - textWidth(count(most))) / fit.pitch), 10)
  const thick = Math.ceil(most / across)
  const heights = levelled(cells.map(c => Math.max(LINE, Math.min(thick, Math.max(...c.map(q => q.length))) * fit.pitch + 8)))
  const rows = groups.map((g, i): FigureRow => {
    const height = heights[i]
    const base = height - 0.5
    return row({
      key: `${x.id}:${g.level.id}`,
      label: g.level.name,
      count: '',
      people: ids(g.people),
      group: g.place,
      drop: height - 20,
      broad: true,
      drawing: {
        width: fit.broad,
        height,
        radius: fit.radius,
        dots: cells[i].flatMap((here, j) =>
          here.map((p, n) => ({ id: p.id, x: j * each + fit.pitch / 2 + Math.floor(n / thick) * fit.pitch, y: base - 1 - fit.pitch / 2 - (n % thick) * fit.pitch, ring: places[j].ring, title: titled(p, places[j].text) }))
        ),
        lines: places.map((_, j) => baseLine(j * each, (j + 1) * each - (j < places.length - 1 ? 10 : 0), base)),
        words: cells[i].map((here, j) => ({ text: count(here.length), x: j * each + (here.length > 0 ? Math.ceil(here.length / thick) * fit.pitch + 4 : 0), y: height - 4, anchor: 'start' as const, quiet: here.length === 0 })),
      },
    })
  })
  return section(x, { rows, foot: { caption: '', drawing: placeWords(places, each) } })
}

/** The groups of `by`, each in its colour, and then in every other variable. */
export function groupSections(fit: Fit, by: Variable, others: readonly Variable[], people: readonly Person[]): FigureSection[] {
  const groups = groupsIn(by, people)
  const everyone = groups.flatMap(g => g.people)
  return [
    section(by, { variable: null, rows: [...groups.map(g => lineRow(fit, `${by.id}:${g.level.id}`, g.level.name, g.people, { group: g.place })), ...noValueRow(fit, by, people)] }),
    ...others.filter(x => x.of.size > 0).map(x => {
      if (!everyone.some(p => x.of.has(p.id))) return valuesByGroup(fit, { ...x, levels: [] }, groups)
      if (isScale(x)) return scaleByGroup(fit, x, groups)
      return isMany(x) ? section(x, { words: `${count(x.levels.length)} different values, too many to compare` }) : valuesByGroup(fit, x, groups)
    }),
  ]
}

// ── One variable alone ──────────────────────────────────────────────────────

/** A variable's numbers on one scale, the median over them. */
export function aloneScale(fit: Fit, variable: Variable, people: readonly Person[]): Drawing {
  const HEAD = 26
  const numbers = numbersOf(variable, people)
  const pitch = 2 * fit.radius + 3
  const axis = axisOf(numbers, fit.width, pitch)
  const { height, dots } = stacked(variable, filled(variable, people), axis, pitch)
  const base = HEAD + height - 0.5
  const middle = median(numbers)
  const x = axis.x(middle)
  const text = `median ${numberText(middle)}`
  const left = x > fit.width - textWidth(text) - 12
  const ticks = tickMarks(axis, base)
  return {
    width: fit.width,
    height: HEAD + height + AXIS + 4,
    radius: fit.radius + 1,
    dots: dots(base),
    lines: [baseLine(0, fit.width, base), upright('median', x, 4, base + 4), ...ticks.lines],
    words: [{ text, x: x + (left ? -8 : 8), y: 14, anchor: left ? 'end' : 'start', quiet: false }, ...ticks.words],
  }
}

/** The people behind a scale in the order of their numbers, in columns read downwards; a number stands once, at its first. */
export function indexColumns(fit: Fit, variable: Variable, people: readonly Person[]): { person: Person; number: string; first: boolean }[][] {
  const sorted = filled(variable, people)
    .map(person => ({ person, value: levelNumber(variable.of.get(person.id)) }))
    .sort((a, b) => a.value - b.value)
  const decimals = Math.max(0, ...sorted.map(({ value }) => numberText(value).split('.')[1]?.length ?? 0))
  const each = widest(sorted.map(({ person }) => person.name), 13) + 80
  const columns = clamp(1, Math.min(Math.ceil(sorted.length / 5), Math.floor(fit.width / each)), 5)
  const long = Math.ceil(sorted.length / columns)
  return Array.from({ length: columns }, (_, c) =>
    sorted.slice(c * long, (c + 1) * long).map(({ person, value }, i, own) => ({ person, number: value.toFixed(decimals).replace('-', '−'), first: i === 0 || own[i - 1].value !== value }))
  ).filter(column => column.length > 0)
}

/** Words, or a few numbers: a line for each value, with the names where one or two people have it. */
export function aloneRows(fit: Fit, variable: Variable, people: readonly Person[]): FigureSection {
  const rows = levelRows(fit, variable, people).map(own =>
    own.people.length === 0 || own.people.length > MOST_BESIDE ? own : { ...own, named: true, drawing: { ...own.drawing, width: own.people.length * fit.pitch } }
  )
  return section(variable, { variable: null, rows })
}
const MOST_BESIDE = 2

/** The measures of a page about one variable alone: its name is the title, so no row says it again, and the values have the names' room. */
export const aloneFit = (fit: Fit): Fit => ({ ...fit, name: 0, ...(fit.narrow ? {} : { value: TEXT - 24 - 44, count: 44 }) })

// ── Whom a row names ────────────────────────────────────────────────────────

/** How many of `names` stand in one line of `width` px, with "and 10 more" after them when not all do. At least one. */
export function namesInLine(names: readonly string[], width: number): number {
  const all = textWidth(names.join(', '), 13)
  if (all <= width) return names.length
  const room = width - textWidth(` and ${count(names.length)} more`, 13)
  let used = 0
  let n = 0
  while (n < names.length && (used += textWidth(`${names[n]}, `, 13)) <= room) n++
  return Math.max(1, n)
}

/** How to read the dots of `sections`, the empty ones only where there are any. */
export function dotWords(sections: readonly FigureSection[]): string {
  const ringed = (recorded: boolean) => sections.some(s => (s.key === 'recorded') === recorded && [...s.rows, ...(s.foot ? [s.foot] : [])].some(r => r.drawing.dots.some(d => d.ring)))
  const lacks = [ringed(false) ? 'value' : '', ringed(true) ? 'recording' : ''].filter(Boolean).join(' or ')
  return `Each dot is one participant${lacks ? `, an empty one has no ${lacks} there` : ''}.`
}
