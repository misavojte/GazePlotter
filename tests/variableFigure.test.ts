import { describe, expect, it } from 'vitest'
import { itemColumn, type ItemColumn as Variable } from '$lib/data/variables/column'
import { numberText, rangeText } from '$lib/data/library/format'
import { aloneRows, aloneScale, axisOf, dotLine, fitFigure, groupSections, indexColumns, isGrouping, isScale, namesInLine, recordedSection, variableSection, wrapped, type Drawing, type FigureSection, type Person } from '$lib/prepare/participants/variableFigure'
import { makeDataType } from './helpers/dataTypeFixtures'
import { variablesOf } from './helpers/variables'
import { seeded } from './helpers/random'

// Where the dots of the Participants figures stand: nobody is hidden behind
// another, everybody is drawn once a section, and a number is at its place.

/** `n` people, P0 up, with each variable's value by place; '' is none. */
function study(n: number, values: Record<string, (i: number) => string>): { people: Person[]; variables: Variable[] } {
  const table = makeDataType([Array.from({ length: n }, () => [])]).participants
  const columns = variablesOf(table, Object.fromEntries(Object.entries(values).map(([name, at]) => [name, Object.fromEntries(Array.from({ length: n }, (_, i) => [`P${i}`, at(i)]).filter(([, value]) => value !== ''))])))
  return { people: Array.from({ length: n }, (_, id) => ({ id, name: `P${id}` })), variables: columns.columns.map(column => itemColumn(column, table)) }
}

/** The least distance of two dots' centres, less a dot: below 0 they overlap. */
function room({ dots, radius }: Drawing): number {
  let least = Infinity
  for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) least = Math.min(least, Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y))
  return least - 2 * radius
}
const inside = (d: Drawing) => d.dots.every(dot => dot.x >= d.radius - 1.01 && dot.x <= d.width - d.radius + 1.01 && dot.y >= d.radius && dot.y <= d.height)
const everyone = (section: FigureSection) => section.rows.flatMap(r => r.drawing.dots.map(d => d.id)).sort((a, b) => a - b)

const random = seeded(11)
const spread = (n: number) =>
  study(n, {
    Group: i => (i % 9 === 8 ? '' : 'ABCDEFGH'[i % 8]),
    Two: i => (i % 3 === 0 ? 'ano' : 'ne'),
    Age: () => String(18 + Math.floor(random() ** 2 * 60)),
    Score: i => (i % 7 === 5 ? '' : (random() * 3).toFixed(2)),
  })

it('names the one or two people of a value beside their dots', () => {
  const { people, variables } = study(6, { Note: i => ['a', 'b', 'b', 'c', 'c', 'c'][i] })
  const { rows } = aloneRows(fitFigure(6, 720, []), variables[0], people)
  expect(rows.map(row => [row.label, row.people.length, row.named])).toEqual([['a', 1, true], ['b', 2, true], ['c', 3, false]])
  expect(rows.every(row => inside(row.drawing))).toBe(true)
})

describe('the dots of a figure', () => {
  for (const n of [8, 26, 27, 200])
    for (const width of [720, 600, 358])
      it(`stand apart and are all there: ${n} people, ${width} px`, () => {
        const { people, variables } = spread(n)
        const fit = fitFigure(n, width, ['ano', 'ne'])
        expect(fit.radius).toBe(n <= 26 ? 5.5 : 4)
        const stimulus = { id: 0, name: 'S0', by: new Set(people.slice(1).map(p => p.id)) }
        const sections = [...variables.map(v => variableSection(fit, v, people, people)), recordedSection(fit, [stimulus], people, true)]
        for (const section of sections) expect(everyone(section)).toEqual(people.map(p => p.id))
        const group = variables[0]
        const compared = groupSections(fit, group, variables.slice(1), people)
        for (const section of compared.slice(1)) expect(everyone(section)).toEqual([...group.of.keys()].sort((a, b) => a - b))
        const drawings = [...sections, ...compared].flatMap(s => s.rows.map(r => r.drawing))
        for (const drawing of [...drawings, aloneScale(fit, variables[2], people)]) {
          expect(room(drawing)).toBeGreaterThanOrEqual(0)
          expect(inside(drawing)).toBe(true)
        }
      })

  it('stand in tens', () => {
    const { people } = study(12, {})
    const { dots } = dotLine(fitFigure(12, 720, []), people, () => 'ano')
    expect(dots[1].x - dots[0].x).toBe(14)
    expect(dots[10].x - dots[9].x).toBe(28)
    expect(dots[0].title).toBe('P0, ano')
  })

  it('keep a participant in one place on every stimulus, a ring where not recorded', () => {
    const { people } = study(6, {})
    const all = new Set(people.map(p => p.id))
    const fit = fitFigure(6, 720, [])
    const { rows } = recordedSection(fit, [{ id: 0, name: 'S0', by: all }, { id: 1, name: 'S1', by: new Set([0, 1, 2, 4, 5]) }], people, false)
    expect(rows[0].drawing.dots.map(d => d.x)).toEqual(rows[1].drawing.dots.map(d => d.x))
    expect(rows[1].drawing.dots.filter(d => d.ring).map(d => d.title)).toEqual(['P3, not recorded'])
    expect(rows[1]).toMatchObject({ count: '5', note: 'without P3' })
    const whole = [{ id: 0, name: 'S0', by: all }, { id: 1, name: 'S1', by: all }]
    expect(recordedSection(fit, whole, people, false).rows.map(r => r.label)).toEqual(['all 2 stimuli'])
    expect(recordedSection(fit, whole, people, true).rows.map(r => r.label)).toEqual(['S0', 'S1'])
  })
})

describe('a scale', () => {
  it('gives each whole number its column while they fit', () => {
    const numbers = Array.from({ length: 40 }, (_, i) => 18 + i)
    const axis = axisOf(numbers, 430, 8.25)
    expect(new Set(numbers.map(axis.column)).size).toBe(40)
    // 100 years do not: then the same round number of years in each.
    const many = Array.from({ length: 100 }, (_, i) => i)
    const sizes = new Map<number, number>()
    const wide = axisOf(many, 430, 8.25)
    for (const x of many) sizes.set(wide.column(x), (sizes.get(wide.column(x)) ?? 0) + 1)
    expect(new Set(sizes.values())).toEqual(new Set([2]))
  })

  it('has round ticks far enough apart for their numbers', () => {
    for (const numbers of [[19, 24, 40], [0.02, 1.5, 2.96], [-12, 4, 18], [377, 9252], [1e6, 5e6], [5, 5]]) {
      const axis = axisOf(numbers, 430, 8.25)
      expect(axis.ticks.length).toBeGreaterThan(0)
      const places = axis.ticks.map(axis.x)
      for (let i = 1; i < places.length; i++) expect(places[i] - places[i - 1]).toBeGreaterThanOrEqual(44 - 1e-6)
    }
    expect(axisOf([19, 24, 40], 430, 8.25).ticks).toEqual([20, 25, 30, 35, 40])
  })

  it('shows the median at its place', () => {
    const { people, variables } = study(5, { Age: i => ['20', '22', '24,5', '60', '61'][i] })
    const fit = fitFigure(5, 720, [])
    const drawing = aloneScale(fit, variables[0], people)
    const line = drawing.lines.find(l => l.kind === 'median')
    expect(line?.x1).toBeCloseTo(drawing.dots.find(d => d.id === 2)?.x ?? NaN, 6)
    expect(drawing.words[0].text).toBe('median 24.5')
  })

  it('is for many numbers, or a few far apart and hardly shared', () => {
    const scale = (values: string[]) => isScale(study(values.length, { X: i => values[i] }).variables[0])
    expect(scale(['21', '24', '35', '52', '24'])).toBe(true)
    expect(scale(['1', '2', '3', '4', '5'])).toBe(false)
    expect(scale(['1', '2', '1', '2', '1', '20'])).toBe(false)
    expect(scale(['0', '50'])).toBe(false)
    expect(scale(Array.from({ length: 30 }, (_, i) => String(i % 9)))).toBe(true)
    expect(scale(Array.from({ length: 30 }, (_, i) => `note ${i}`))).toBe(false)
  })

  it('moves nobody when the list is narrowed', () => {
    const { people, variables } = spread(40)
    const fit = fitFigure(40, 720, [])
    const at = (shown: Person[]) => new Map(variableSection(fit, variables[2], shown, people).rows[0].drawing.dots.map(d => [d.id, d.x]))
    const all = at(people)
    for (const [id, x] of at(people.slice(20))) expect(x).toBe(all.get(id))
  })
})

describe('groups', () => {
  it('are 2 to 8 values, each with its own colour', () => {
    const of = (n: number) => study(16, { G: i => `g${i % n}` }).variables[0]
    expect([1, 2, 8, 9].map(n => isGrouping(of(n)))).toEqual([false, true, true, false])
    const { people, variables } = study(16, { G: i => `g${i % 8}`, Age: i => String(20 + i), Note: i => `note ${i}`, Two: i => (i < 8 ? 'ano' : 'ne') })
    const [own, age, note, two] = groupSections(fitFigure(16, 720, []), variables[0], variables.slice(1), people)
    for (const section of [own, age, two]) expect(section.rows.map(r => r.group)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(own.variable).toBeNull()
    expect(age.rows.map(r => r.count)).toEqual(['24', '25', '26', '27', '28', '29', '30', '31'])
    expect(age.foot?.caption).toBe('median')
    expect(note).toMatchObject({ rows: [], words: '16 different values, too many to compare' })
  })
})

describe('words', () => {
  it('write numbers plainly', () => {
    expect([24.5, -3, 0.1 + 0.2, 100].map(numberText)).toEqual(['24.5', '−3', '0.3', '100'])
    expect(rangeText([40, 19, 24])).toBe('19 to 40')
    expect(rangeText([7, 7])).toBe('7')
  })

  it('break at spaces and lose nothing', () => {
    expect(wrapped('Středoškolské s maturitou', 90)).toEqual(['Středoškolské', 's maturitou'])
    expect(wrapped('nerozdělitelnéslovo', 40).join('')).toBe('nerozdělitelnéslovo')
  })

  it('name as many people as fit in a line, at least one', () => {
    const names = Array.from({ length: 12 }, (_, i) => `P${i + 1}`)
    expect(namesInLine(names, 1000)).toBe(12)
    const some = namesInLine(names, 150)
    expect(some).toBeGreaterThan(1)
    expect(some).toBeLessThan(12)
    expect(namesInLine(['A very long name indeed', 'B'], 20)).toBe(1)
  })

  it('list everyone once in the order of their numbers', () => {
    const { people, variables } = study(12, { Age: i => String(30 - (i % 9)) })
    const columns = indexColumns(fitFigure(12, 720, []), variables[0], people)
    const all = columns.flat()
    expect(all).toHaveLength(12)
    expect(all.map(r => Number(r.number))).toEqual([...all.map(r => Number(r.number))].sort((a, b) => a - b))
    for (const column of columns) expect(column[0].first).toBe(true)
  })
})
