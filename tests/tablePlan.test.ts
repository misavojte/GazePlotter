import { describe, expect, it } from 'vitest'
import { NO_COLUMNS } from '$lib/data/variables/column'
import { editColumns } from '$lib/data/variables/edit'
import { readTable } from '$lib/data/variables/readTable'
import { NO_ANSWERS, planTable, tableFits, type NamePick, type TableAnswers, type TablePlan, type TableStudy } from '$lib/data/variables/tablePlan'
import { commitWords, doneWords, leadWords, noteWords, unnamedWords } from '$lib/data/variables/tableWords'
import { nameKey } from '$lib/data/parts/table'
import { tableOfRows } from './helpers/libraryTables'
import { valuesOf, variablesOf } from './helpers/variables'

// What a table does to a study's participants: which row goes to whom, what
// every column adds or changes, and what stays out with its reason.

interface Made {
  /** What each was recorded on; default: a stimulus of their own. */
  on?: string[][]
  variables?: Record<string, Record<string, string>>
  selections?: string[]
}

/** A participant as its name, or as [name in the file, shown name]; rows of one shown name are one participant. */
function studyOf(people: (string | [string, string])[], { on, variables, selections = [] }: Made = {}): TableStudy {
  const table = tableOfRows(people.map(p => (typeof p === 'string' ? [p, p] : p)))
  return {
    participants: Array.from(table.order, (id, i) => ({ id, name: table.itemName[id], fileNames: table.partsOf(id).map(part => table.partName[part]), stimuli: new Set(on?.[i] ?? [`own ${i}`]) })),
    table,
    columns: variables ? variablesOf(table, variables) : NO_COLUMNS,
    selectionNames: selections,
  }
}

const tableOf = (...lines: string[]) => {
  const table = readTable(lines.join('\n'))
  if (!table.ok) throw new Error(table.reason)
  return table
}
const plan = (study: TableStudy, lines: string[], answers: Partial<TableAnswers> = {}) => planTable(tableOf(...lines), study, { ...NO_ANSWERS, ...answers })
const picked = (picks: Record<string, NamePick>) => new Map(Object.entries(picks).map(([name, pick]) => [nameKey(name), pick]))

/** Each row's name, why, and where it goes, by participant name. */
const goes = (study: TableStudy, p: TablePlan) => Object.fromEntries(p.rows.map(row => [row.name, row.to.length > 0 ? row.to.map(id => study.table.itemName[id]).join(' + ') : row.why]))
const variable = (p: TablePlan, name: string) => {
  const found = p.variables.find(v => v.name === name)
  if (!found) throw new Error(`no ${name}: ${JSON.stringify(p.notAdded)}`)
  return found
}
/** The variables after the plan's edits (joins aside). */
function after(study: TableStudy, p: TablePlan) {
  const edited = editColumns(study.columns, p.command?.edits ?? [], study.table, study.selectionNames)
  if (!edited.ok) throw new Error(edited.reason)
  return valuesOf(edited.columns, study.table)
}

const people = (n: number, name = (i: number) => `P${String(i).padStart(2, '0')}`) => Array.from({ length: n }, (_, i) => name(i + 1))

describe('the column the names are in', () => {
  const study = studyOf(people(4))
  it('is the one that names participants, wherever it stands', () => {
    expect(plan(study, ['Age,Who', '24,P01', '25,P02']).names).toBe(1)
    expect(plan(study, ['Age,Who', '24,1', '25,2']).names).toBe(1)
  })
  it('is not a column of numbers that a few participants happen to share', () => {
    expect(plan(study, ['Who,Trial', 'Anna,1', 'Ben,2', 'Cyril,300', 'Dan,400', 'Eva,500']).names).toBe(0)
  })
  it('is not a column of ages that are also the numbers of a few', () => {
    expect(plan(studyOf(people(40)), ['Age,Who', '20,Anna', '30,Ben']).names).toBe(1)
    expect(plan(studyOf(people(40)), ['Age,Who', '20,Zoe', '30,P02']).names).toBe(1)
  })
  it('is the first of words that all differ when nobody is named, else the first', () => {
    expect(plan(study, ['Age,Group,Who', '50,A,Anna', '60,A,Ben']).names).toBe(2)
    expect(plan(study, ['Age,Group', '50,A', '50,A']).names).toBe(0)
  })
  it('is the one said', () => {
    expect(plan(study, ['Who,Other', 'P01,x', 'P02,y'], { names: 1 }).names).toBe(1)
  })
})

describe('whom a name means', () => {
  it('is the participant of that name, shown or in the file, capitals and spaces aside', () => {
    const study = studyOf([['rec_7', 'Anna'], 'P02'])
    expect(goes(study, plan(study, ['Who,Age', 'anna,1', ' p02 ,2']))).toEqual({ anna: 'Anna', p02: 'P02' })
    expect(goes(study, plan(study, ['Who,Age', 'REC_7,1']))).toEqual({ REC_7: 'Anna' })
  })

  it('waits for the one tick when it is only close: a run of its words, or its number', () => {
    const study = studyOf(['P01_pilot', 'P02', 'P03'])
    const lines = ['Who,Age', 'P01,20', '2,21', '3.0,22']
    const asks = plan(study, lines)
    expect(asks.rows.map(row => [row.why, row.byNumber, row.to])).toEqual([['near', false, []], ['number', true, []], ['number', true, []]])
    expect(asks.asked).toEqual([0, 1, 2])
    expect(goes(study, plan(study, lines, { near: true }))).toEqual({ P01: 'P01_pilot', 2: 'P02', '3.0': 'P03' })
  })

  it('is nobody for a number that counts nothing', () => {
    const study = studyOf(people(3))
    expect(plan(study, ['Who,Age', 'P01,71', '1.5,72', '-2,73', '-99,74']).rows.map(row => row.why)).toEqual([null, 'unknown', 'unknown', 'unknown'])
  })

  it('every close name can be refused but one', () => {
    const study = studyOf(people(3))
    const p = plan(study, ['Who,Age', '1,20', '2,21', '3,22'], { picks: picked({ 2: { to: [1], join: false } }) })
    expect(goes(study, p)).toEqual({ 1: 'number', 2: 'P02', 3: 'number' })
    expect(p.asked).toEqual([0, 1, 2])
    expect(after(study, p)).toEqual({ Age: { P02: '21' } })
    expect(noteWords(p)).toBe('2 rows are left out: 1 and 3.')
  })

  it('is asked when two names look like one participant', () => {
    const study = studyOf(people(2))
    const p = plan(study, ['Who,Age', '1,20', 'p 1,21', '2,22'], { near: true })
    expect(goes(study, p)).toEqual({ 1: 'unknown', 'p 1': 'unknown', 2: 'P02' })
    expect(p.rows[0].clash).toBe('1 and p 1 both look like P01.')
    expect(p.asked).toEqual([0, 1])
  })

  it('stays the exact one, and only the close one is asked, when both stand in the table', () => {
    const study = studyOf(people(2))
    const p = plan(study, ['Who,Age', 'P01,20', '1,21'], { near: true })
    expect(goes(study, p)).toEqual({ P01: 'P01', 1: 'unknown' })
    expect(p.rows[1].clash).toBe('1 and P01 both look like P01.')
  })

  it('is open up to 6 close fits, and nobody beyond', () => {
    const of = (n: number) => plan(studyOf(people(n, i => `P1_${String.fromCharCode(96 + i)}`)), ['Who,Age', 'P1,20']).rows[0]
    expect([of(1).why, of(6).why, of(6).fits.length, of(7).why]).toEqual(['near', 'several', 6, 'unknown'])
  })

  it('is several when one name in the file is of several participants', () => {
    const study = studyOf([['rec', 'Anna'], ['rec', 'Ben']])
    expect(plan(study, ['Who,Age', 'rec,20']).rows[0]).toMatchObject({ why: 'several', fits: [0, 1] })
  })
})

describe('a name that fits several', () => {
  const pairs = studyOf(['P01_pre', 'P01_post', 'P02_pre', 'P02_post'])
  const lines = ['Who,Age', 'P01,20', 'P02,30']

  it('waits, and nothing can be added before', () => {
    const p = plan(pairs, lines)
    expect([p.waits, p.asked, noteWords(p)]).toEqual([true, [], 'Say who P01 is first.'])
  })

  it('makes one person of them, under the name in the table', () => {
    const p = plan(pairs, lines, { twice: 'one' })
    expect(p.command?.joins).toEqual([{ ids: [1], into: 0, name: 'P01' }, { ids: [3], into: 2, name: 'P02' }])
    expect(p.people).toEqual({ all: 2, reach: 2 })
    expect(after(pairs, p)).toEqual({ Age: { P01_pre: '20', P01_post: '20', P02_pre: '30', P02_post: '30' } })
    expect(commitWords(p)).toBe('Join and add to 2 participants')
    expect(doneWords(p)).toBe('1 variable added, 2 joined.')
  })

  it('keeps the name of the first where another participant has the one in the table', () => {
    const study = studyOf([['P01', 'Anna'], ['P01', 'Ben'], ['x', 'P01']])
    // The shown name wins: P01 is the third participant, so the two keep their own.
    expect(plan(study, ['Who,Age', 'P01,20']).rows[0].fits).toEqual([2])
  })

  it('gives each the values when they are different people', () => {
    const p = plan(pairs, lines, { twice: 'different' })
    expect(p.command?.joins).toBeUndefined()
    expect(commitWords(p)).toBe('Add to 4 participants')
  })

  it('goes to one of the two it fits', () => {
    const p = plan(pairs, lines, { twice: 'each', picks: picked({ P01: { to: [1], join: false } }) })
    expect(goes(pairs, p)).toEqual({ P01: 'P01_post', P02: 'several' })
    expect(p.asked).toEqual([0, 1])
    expect(noteWords(p)).toBe('1 row is left out: P02.')
  })

  it('joins those that can be one person and asks for the others, with the reason', () => {
    const study = studyOf(['P01_pre', 'P01_post', 'P02_pre', 'P02_post'], { on: [['map.png'], ['map.png'], ['a'], ['b']] })
    const p = plan(study, lines, { twice: 'one' })
    expect(p.rows.map(row => row.apart)).toEqual(['P01_pre and P01_post were both recorded on map.png. If these are two versions, rename the stimulus first.', null])
    expect(goes(study, p)).toEqual({ P01: 'several', P02: 'P02_pre + P02_post' })
    expect(p.asked).toEqual([0])
    expect(p.command?.joins).toHaveLength(1)
  })

  it('cannot be one person while their values differ, unless the table settles it', () => {
    const study = studyOf(['P01_pre', 'P01_post'], { variables: { Sex: { P01_pre: 'F', P01_post: 'M' } } })
    expect(plan(study, ['Who,Age', 'P01,20']).rows[0].apart).toContain('Sex')
    expect(plan(study, ['Who,Sex', 'P01,F']).rows[0].apart).toBe(null)
    // A blank cell says neither is right.
    expect(plan(study, ['Who,Sex,Age', 'P01,,20']).rows[0].apart).toContain('Sex')
  })

  it('shows every value that a join replaces', () => {
    const study = studyOf(['P01_pre', 'P01_post'], { variables: { Sex: { P01_pre: 'F', P01_post: 'M' } } })
    expect(variable(plan(study, ['Who,Sex', 'P01,X'], { twice: 'one' }), 'Sex').cells.get('p01')).toEqual([{ text: 'X', old: 'F, M', change: 'replaced' }])
  })
})

describe('the rows of one person', () => {
  const joined = studyOf([['P01_pre', 'P01'], ['P01_post', 'P01'], 'P02'])

  it('are one person’s by two names when they agree', () => {
    const p = plan(joined, ['Who,Age', 'P01_pre,20', 'P01_post,20', 'P02,30'])
    expect(after(joined, p)).toEqual({ Age: { P01: '20', P02: '30' } })
    expect(p.people).toEqual({ all: 2, reach: 2 })
  })

  it('leave a column out by name when they do not', () => {
    const p = plan(joined, ['Who,Age', 'P01_pre,20', 'P01_post,21', 'P02,30'])
    expect(p.notAdded).toEqual([{ names: ['Age'], why: 'differs', detail: 'P01 has the rows P01_pre and P01_post, and they differ.' }])
    expect(p.command).toBe(null)
  })

  it.each([['A', ''], ['', 'A'], ['', '']])('take %j and %j together', (first, second) => {
    const p = plan(joined, ['Who,Group,Age', `P01_pre,${first},1`, `P01_post,${second},1`, 'P02,B,1'])
    expect(after(joined, p).Group).toEqual(first || second ? { P01: 'A', P02: 'B' } : { P02: 'B' })
  })

  const study = studyOf(people(9))
  it('differ in every name: the columns are named once, with the way out', () => {
    const p = plan(study, ['Who,Age,trial,correct', ...people(2).flatMap((who, i) => [1, 2, 3].map(t => `${who},${20 + i},${t},${t % 2}`))])
    expect(p.notAdded).toEqual([
      { names: ['trial', 'correct'], why: 'differs', detail: 'The table has 3 rows per participant and these differ between them. A participant has one value for the whole study. To use them, give each its own column in your table, such as correct_1.' },
    ])
    expect(p.differing.map(d => [d.name, d.cells.get('p01')])).toEqual([['trial', '1 to 3'], ['correct', '0 to 1']])
    expect(after(study, p)).toEqual({ Age: { P01: '20', P02: '21' } })
  })

  it('differ in a few names: those are named', () => {
    const twice = (who: string[]) => plan(study, ['Who,Age', ...people(9).map(p => `${p},1`), ...who.map(p => `${p},2`)]).notAdded[0]?.detail
    expect(twice(['P01', 'P04'])).toBe('P01 and P04 have several rows that differ. Keep one row per participant.')
    expect(twice(['P01'])).toBe('P01 has several rows that differ. Keep one row per participant.')
    expect(twice(people(7))).toBe('P01, P02, P03 and 4 more have several rows that differ. Keep one row per participant.')
  })

  it('of a name that goes to nobody count by that name', () => {
    expect(plan(study, ['Who,Age', 'P01,71', 'Zoe,72', 'Zoe,73']).notAdded[0]?.detail).toBe('Zoe has several rows that differ. Keep one row per participant.')
  })
})

describe('columns that stay out', () => {
  const study = studyOf(people(2), { selections: ['Group'] })
  it('are two of one name, one without a name, and one named like a selection', () => {
    const p = plan(study, ['Who,Age,age,,group,Sex,', 'P01,1,2,x,A,F,', 'P02,1,2,x,B,M,'])
    expect(p.variables.map(v => v.name)).toEqual(['Sex'])
    expect(p.notAdded.map(n => [n.names, n.detail])).toEqual([
      [['Age'], 'Two columns have this name.'],
      [['Column 4'], 'A column has no name.'],
      [['group'], 'group is a saved selection. Rename the selection or the column.'],
    ])
  })

  it('are the names, unless one says what the participant’s own does not', () => {
    expect(plan(study, ['Who,Age', 'P01,1', '2,1'], { near: true }).variables.map(v => v.name)).toEqual(['Age'])
    expect(plan(study, ['Who,Age', 'P01,1', 'Zoe,1'], { picks: picked({ Zoe: { to: [1], join: false } }) }).variables.map(v => v.name)).toEqual(['Who', 'Age'])
    // One odd name among many repeats the names of all the others.
    expect(plan(studyOf(people(9)), ['Who,Age', ...people(8).map(p => `${p},1`), 'Zoe,1'], { picks: picked({ Zoe: { to: [8], join: false } }) }).variables.map(v => v.name)).toEqual(['Age'])
  })
})

describe('an update', () => {
  const study = studyOf(people(5), { variables: { Age: { P01: '20', P02: '24', P03: '30' }, Group: { P01: 'A', P02: 'B', P03: 'A' } } })

  it('replaces, fills in and clears, and counts each', () => {
    const p = plan(study, ['Who,age,Group', 'P01,21,a', 'P02,24.0,', 'P04,40,B'])
    expect(variable(p, 'Age')).toMatchObject({ isNew: false, replaced: 1, filled: 1, cleared: 0 })
    expect(variable(p, 'Group')).toMatchObject({ replaced: 0, filled: 1, cleared: 1 })
    expect(variable(p, 'Age').cells.get('p01')).toEqual([{ text: '21', old: '20', change: 'replaced' }])
    expect(after(study, p)).toEqual({ Age: { P01: '21', P02: '24', P03: '30', P04: '40' }, Group: { P01: 'A', P03: 'A', P04: 'B' } })
    expect(commitWords(p)).toBe('Update 3 participants')
    expect(doneWords(p)).toBe('1 value replaced, 2 filled in, 1 cleared.')
  })

  it('that repeats the values changes nothing, 24.0 for 24 too', () => {
    const p = plan(study, ['Who,Age,Group', 'P01,20.0,A', 'P02,"24,0",b', 'P03,30,A'])
    expect([p.command, commitWords(p), leadWords(p)]).toEqual([null, 'Nothing changes', 'Nothing would change.'])
  })

  it('that repeats a table read with a tick changes nothing either: each tick stands as the values were read', () => {
    const lines = ['Who;Pay;Score', 'P01;12,500;-99', 'P02;9,250;3', 'P03;1,000;4']
    const empty = studyOf(people(5))
    const first = plan(empty, lines, { thousands: new Set(['pay']), codes: new Set(['score']) })
    const again = studyOf(people(5), { variables: after(empty, first) })
    expect(after(empty, first)).toEqual({ Pay: { P01: '12500', P02: '9250', P03: '1000' }, Score: { P01: '-99', P02: '3', P03: '4' } })
    const p = plan(again, lines)
    expect([p.command, variable(p, 'Pay').thousands?.ticked, variable(p, 'Score').codes?.ticked]).toEqual([null, true, false])
    // Read as decimals the first time, they are decimals again.
    expect(plan(studyOf(people(5), { variables: after(empty, plan(empty, lines)) }), lines).command).toBe(null)
    // The tick still turns over.
    expect(variable(plan(again, lines, { codes: new Set(['score']) }), 'Score').cleared).toBe(1)
  })

  it('says which word would make words of numbers, even in two rows', () => {
    expect(variable(plan(study, ['Who,Age', 'P01,5 let', 'P02,24']), 'Age').odd).toBe('Age is numbers now. 5 let would make it words.')
  })
})

describe('how a column is read', () => {
  const study = studyOf(people(12))
  const column = (name: string, values: string[], answers: Partial<TableAnswers> = {}) => variable(plan(study, [`Who;${name}`, ...values.map((v, i) => `${people(12)[i]};${v}`)], answers), name)

  it('says its numbers, its few values or how many words, and the gaps', () => {
    expect(column('Age', ['19', '41', '', '20', 'n/a']).read).toBe('Numbers, 19 to 41, 2 without a value')
    expect(column('Group', ['A', 'B', 'a']).read).toBe('Words: A, B')
    expect(column('Note', ['one', 'two', 'three', 'four', 'five']).read).toBe('Words, 5 different values')
    expect(column('Empty', ['', '']).read).toBe('No values')
  })

  it('reads -99 as no value, ticked and counted, while no other number is below 0', () => {
    expect(column('Score', ['1', '-99', '3', '-99']).codes).toEqual({ label: 'Read -99 as no value (2 times)', ticked: true })
    expect(column('Score', ['1', '-99', '3', '-99']).read).toBe('Numbers, 1 to 3, 2 without a value')
    expect(column('Score', ['-9', '-99', '3']).codes?.label).toBe('Read -9 and -99 as no value (2 times)')
    expect(column('Score', ['1', '-99', '-3']).codes).toBe(null)
    const kept = column('Score', ['1', '-99', '3'], { codes: new Set(['score']) })
    expect([kept.codes?.ticked, kept.read]).toEqual([false, 'Numbers, −99 to 3'])
  })

  it('asks about 12,500 only while every comma could part thousands', () => {
    const label = 'Read 12,500 as 12500, not as 12.5'
    expect(column('Pay', ['12,500', '9']).thousands).toEqual({ label, ticked: false })
    expect(column('Pay', ['12,500', '950']).thousands?.label).toBe(label)
    expect(column('Pay', ['12,500', '1,5']).thousands).toBe(null)
    expect(column('Pay', ['12,500', '0,125']).thousands).toBe(null)
    expect(column('Pay', ['12,500', '950'], { thousands: new Set(['pay']) }).read).toBe('Numbers, 950 to 12500')
    expect(column('Pay', ['1,234,567', '950']).thousands?.label).toBe('Read 1,234,567 as 1234567, not as words')
  })

  it('reads thousands parted by spaces, and by points where a comma settles it', () => {
    for (const space of [' ', '\u00a0', '\u202f']) expect(column('Pay', [`12${space}500`, `9${space}200`, '950']).read).toBe('Numbers, 950 to 12500')
    expect(column('RT', ['1.234,5', '1.100', '900']).read).toBe('Numbers, 900 to 1234.5')
    expect(column('RT', ['1.234', '1.5']).read).toBe('Numbers, 1.234 to 1.5')
  })

  it('says of many values that start with a digit why they are words', () => {
    const shares = Array.from({ length: 10 }, (_, i) => `${50 + i} %`)
    expect(column('Share', shares)).toMatchObject({ read: 'Words, 10 different values', odd: 'Counts as words: 50 % is not a number.' })
    expect(column('Day', Array.from({ length: 10 }, (_, i) => `${i + 1}.3.2026`)).odd).toBe(null)
    expect(column('Class', ['5-6', '7-8', '5-6', '7-8', '9']).odd).toBe(null)
    expect(column('Note', Array.from({ length: 10 }, (_, i) => `note ${i}`)).odd).toBe(null)
  })

  it('names a word among numbers, at most one in five of more than four', () => {
    expect(column('Věk', ['1', '2', '3', '4', '5 let']).odd).toBe('Not a number: 5 let. Until corrected, Věk counts as words.')
    expect(column('Věk', ['1', '2', '3', '5 let']).odd).toBe(null)
    expect(column('Věk', ['1', '2', '3', '4', 'x', 'y']).odd).toBe(null)
  })
})

describe('a table without a row of column names', () => {
  it.each([
    ['P01;A;20', ['P02;B;21', 'P03;A;22']],
    ['1;A;20', ['2;B;21', '3;A;22']],
  ])('adds nothing and says whom its first row looks like: %s', (head, rows) => {
    const p = plan(studyOf(people(4)), [head, ...rows], { near: true })
    expect([p.headless, p.command, commitWords(p), leadWords(p)]).toEqual(['P01', null, 'Add', 'The table has no row of column names.'])
  })
  it('is not one whose names are in a column called Participant 1, or Q2', () => {
    const study = studyOf(people(4, i => `Participant ${i}`))
    expect(plan(study, ['Participant,Age', 'Participant 1,20']).headless).toBe(null)
    expect(plan(studyOf(people(4)), ['Wave 2,Age', 'P01,20']).headless).toBe(null)
  })
})

describe('the words over the figure and on the commit', () => {
  const study = studyOf(people(4))
  it('count those who get a value, not the rows', () => {
    const p = plan(study, ['Who,Age', 'P01,20', 'P02,', 'P03,21'])
    expect([leadWords(p), commitWords(p)]).toEqual(['2 of 4 participants get values. Nothing has changed yet.', 'Add to 2 participants'])
    expect(leadWords(plan(study, ['Who,trial', 'P01,1', 'P01,2']))).toBe('Nothing would change.')
  })
  it('say nothing is settled while an answer is missing', () => {
    const p = plan(study, ['Who,Age', '1,20', '2,30'])
    expect([leadWords(p), commitWords(p)]).toEqual(['No participant gets a value yet.', 'Add'])
  })
  it('count the people a table joins', () => {
    const p = plan(studyOf(['P01_pre', 'P01_post', 'P02']), ['Who,Age', 'P01,', 'P02,'], { twice: 'one' })
    expect([leadWords(p), commitWords(p)]).toEqual(['3 participants become 2. Nothing has changed yet.', 'Join 2 participants'])
  })
})

describe('what stays out is counted', () => {
  it('with every row of the name, and the rows without one', () => {
    const study = studyOf(people(2))
    const p = plan(study, ['Who,Age', 'P01,1', ',1', 'Zoe,1', 'Zoe,1', ',2'])
    expect(noteWords(p)).toBe('2 rows are left out: Zoe.')
    expect(unnamedWords(p.unnamed)).toBe('Rows 3 and 6 have no name and are left out. Merged cells? Fill the name in every row.')
    expect(doneWords(p)).toBe('1 variable added, 4 rows left out.')
    expect(p.people).toEqual({ all: 2, reach: 1 })
  })
})

describe('a table fits the study', () => {
  const study = studyOf(people(3))
  it('when a name is one of its participants’ or close, and a column could be added', () => {
    expect(tableFits(tableOf('Who,Age', '1,20', '2,30'), study)).toBe(true)
    expect(tableFits(tableOf('Who,Age', 'Anna,20', 'Ben,30'), study)).toBe(false)
    expect(tableFits(tableOf('Who,Age', 'P01,', 'P02,'), study)).toBe(false)
  })
  it('pasted by chance, only when its names say so or most of its numbers do', () => {
    const study = studyOf(people(20))
    expect([false, true].map(stray => tableFits(tableOf('a,b', '1,2', '3,4'), study, stray))).toEqual([true, false])
    expect(tableFits(tableOf('Who,Age', 'P01,20', 'Zoe,30'), study, true)).toBe(true)
    expect(tableFits(tableOf('No,Age', ...people(20).map((_, i) => `${i + 1},${50 + i}`)), study, true)).toBe(true)
  })
  it('not when every column differs between a person’s rows, as in a raw gaze export', () => {
    expect(tableFits(tableOf('Participant,Time,X,Y', ...[1, 2, 3].flatMap(t => people(3).map(p => `${p},${t * 10},${t},${t + 5}`))), study)).toBe(false)
  })
})

it('plans 5,000 rows over 200 participants in well under a second', () => {
  const study = studyOf(people(200))
  const lines = ['Who,Age,trial,rt', ...Array.from({ length: 5000 }, (_, i) => `${people(200)[i % 200]},${i % 200},${i},${i * 7}`)]
  const table = tableOf(...lines)
  const start = performance.now()
  expect(planTable(table, study, NO_ANSWERS).variables).toHaveLength(1)
  const took = performance.now() - start
  console.info(`planned in ${took.toFixed(0)} ms`)
  expect(took).toBeLessThan(1000)
})
