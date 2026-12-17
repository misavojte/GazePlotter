/**
 * The one name rule (Prepare fix plan, item 6): `nameKey` trims, applies
 * NFC and folds case, and every place that compares names uses it: the
 * part table, the import planners, the named-library commands, the AOI
 * catalog and commands, saved selections, the kit's name field and media
 * matching. Each accepted form of one name is tried against each of them.
 */
import { describe, expect, it, vi } from 'vitest'
import { NONE, PartTable, decodeParts, nameKey, writtenName } from '$lib/data/parts/table'
import { rowLibrary, rowsPatch } from '$lib/data/parts/library'
import { planNamed, renameByPattern } from '$lib/data/library/namedItems'
import { findAoiIn, nameOwner } from '$lib/data/library/commands'
import type { LibraryAoi } from '$lib/prepare/aoi-library/libraryData'
import { tableFromLabels } from '$lib/data/aois/catalog'
import { matchScreenFiles } from '$lib/data/ingest/screenFiles'
import { SavedSelections } from '$lib/prepare/kit/savedSelections.svelte'
import { editSelections } from '$lib/data/library/selectionEdit'
import { TaskGuard } from '$lib/prepare/kit/taskGuard'
import type { KitSelection } from '$lib/prepare/kit/libraryData'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { LibraryUi } from '$lib/prepare/kit/libraryUi.svelte'
import { makeDataType } from './helpers/dataTypeFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

const BASE = 'Café P01'

/** Every form that is the name BASE: spacing around it, NFD, case, and all at once. */
const SAME: readonly [string, string][] = [
  ['as written', BASE],
  ['leading and trailing spaces', '  Café P01 '],
  ['tab and newline around it', '\tCafé P01\n'],
  ['trailing tab', 'Café P01\t'],
  ['trailing tabs and spaces', 'Café P01 \t \t'],
  ['trailing no-break space', 'Café P01\u00a0'],
  ['NFD with a trailing tab', 'Cafe\u0301 P01\t'],
  ['NFD lower case with trailing spaces', 'cafe\u0301 p01  '],
  ['NFD', 'Café P01'],
  ['lower case', 'café p01'],
  ['upper case', 'CAFÉ P01'],
  ['upper case NFD', 'CAFÉ P01'],
  ['spaces, NFD and mixed case', ' cAFÉ p01  '],
]

/** Forms that are other names: inner spacing and letters count. */
const OTHER: readonly [string, string][] = [
  ['inner spaces doubled', 'Café  P01'],
  ['no accent', 'Cafe P01'],
  ['another number', 'Café P02'],
]

const twoItems = () => rowLibrary([BASE, 'Other'])

describe('nameKey', () => {
  it.each(SAME)('%s is the same name', (_, form) => {
    expect(nameKey(form)).toBe(nameKey(BASE))
  })
  it.each(OTHER)('%s is another name', (_, form) => {
    expect(nameKey(form)).not.toBe(nameKey(BASE))
  })
  it('writes a name trimmed and in NFC, case and inner spaces kept', () => {
    expect(writtenName(' Café  P01 ')).toBe('Café  P01')
    expect(writtenName('CAFÉ')).toBe('CAFÉ')
  })
})

describe('the part table and the import planners', () => {
  it.each(SAME)('%s finds the item', (_, form) => {
    expect(twoItems().itemNamed(form)).toBe(0)
  })
  it.each(OTHER)('%s finds no item', (_, form) => {
    expect(twoItems().itemNamed(form)).toBe(NONE)
  })
  it.each(SAME)('rows named %s are one item named as the first row wrote it', (_, form) => {
    const table = rowLibrary([BASE, form])
    expect(Array.from(table.order)).toEqual([0])
    expect(table.partItem[1]).toBe(0)
    expect(table.itemName[0]).toBe(BASE)
    expect(table.partName[1]).toBe(writtenName(form))
  })
  it.each(SAME)('a row added later named %s joins the item', (_, form) => {
    const table = twoItems().apply(rowsPatch(twoItems(), [form]))
    expect(table.partItem[2]).toBe(0)
    expect(table.order.length).toBe(2)
  })
  it.each(SAME.slice(1))('a file listing %s beside the name is refused', (_, form) => {
    const file = { items: [{ name: BASE, color: '' }, { name: form, color: '' }], parts: [[0, 1]], except: [] }
    expect(() => decodeParts(file, [0], 0)).toThrow(/listed twice/)
  })
  it.each(SAME)('a removed item named %s comes back with its id', (_, form) => {
    const table = twoItems().apply({ items: [{ id: 0, rec: null }], order: Uint32Array.of(1) })
    expect(table.goneItemNamed(form)).toBe(0)
  })
})

describe('the named-library commands', () => {
  const plan = (table: PartTable, id: number, to: string) => planNamed({ kind: 'rename', id, to }, table, 'lead', () => null, 'item')
  it.each(SAME)('another item renamed to %s is refused: the name is taken', (_, form) => {
    expect(plan(twoItems(), 1, form).ok).toBe(false)
  })
  it.each(SAME.filter(([, f]) => writtenName(f) !== BASE))('the item renamed to %s is a rename of itself', (_, form) => {
    const table = twoItems()
    const result = plan(table, 0, form)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const next = table.apply(result.patch)
    expect(next.itemName[0]).toBe(writtenName(form))
    expect(next.order.length).toBe(2)
    expect(result.renamed.get(nameKey(BASE))).toBe(writtenName(form))
  })
  it('a pattern that changes case only renames; one that meets another name joins', () => {
    const rows = [{ name: 'p01' }, { name: 'P02' }, { name: 'x02' }]
    const cased = renameByPattern(rows, 'p*', 'P*')
    expect(cased.renamed).toEqual([{ from: 'p01', to: 'P01' }])
    expect(cased.joined).toEqual([])
    const met = renameByPattern(rows, 'x*', 'p*')
    expect(met.renamed).toEqual([])
    expect(met.joined).toEqual([{ into: 'P02', from: ['x02'] }])
  })
})

describe('AOIs', () => {
  const aoi = (name: string, id: number): LibraryAoi => ({ id, name, color: '#000', countBy: 'given', stimuli: [], outlined: [], hasFileHits: true, keeps: [] })
  it.each(SAME)('%s names the AOI and is taken', (_, form) => {
    const list = [aoi(BASE, 1), aoi('Logo', 2)]
    expect(findAoiIn(list, form)?.name).toBe(BASE)
    expect(nameOwner(list, () => [], form, 'Logo')?.aoi.name).toBe(BASE)
    expect(nameOwner(list, () => [], form, BASE)).toBeNull()
  })
  it.each(SAME)('a vendor name written %s on another stimulus counts for the AOI of that name', (_, form) => {
    // Labels 0 and 2 on stimulus row 0, label 1 on row 1.
    const { table } = tableFromLabels([BASE, form, 'Logo'], [0, 0, 1, 1, 2, 0], row => `S${row}`)
    expect(table.list.map(e => e.name)).toEqual([BASE, 'Logo'])
    expect(table.parts.partItem[1]).toBe(table.parts.partItem[0])
  })
  it.each(SAME.filter(([, form]) => form !== BASE))('a vendor name written %s on the same stimulus is its own AOI', (_, form) => {
    const { table, report } = tableFromLabels([BASE, form], [0, 0, 1, 0], row => `S${row}`)
    expect(table.parts.partItem[1]).not.toBe(table.parts.partItem[0])
    expect(report).toEqual([`${writtenName(form)} and ${BASE} are both on S0, kept apart as ${writtenName(form)} (2)`])
  })
})

describe('saved selections', () => {
  const setup = () => {
    let saved: readonly KitSelection[] = [{ id: 1, name: BASE, rows: [0], absent: [] }, { id: 2, name: 'Other', rows: [1], absent: [] }]
    const selections = new SavedSelections({
      selections: () => saved,
      save: edit => {
        const after = editSelections(saved.map(s => ({ id: s.id, name: s.name, members: s.rows })), edit, rows => [...rows], () => null)
        if (after.ok) saved = after.list.map(s => ({ id: s.id, name: s.name, rows: s.members, absent: [] }))
        return after.ok
      },
      reservedIds: () => [],
      guard: new TaskGuard(() => {}),
    })
    return { selections, saved: () => saved }
  }
  it.each(SAME)('%s is taken by the selection of that name', (_, form) => {
    const { selections } = setup()
    expect(selections.nameTaken(form)).toBe(true)
    expect(selections.nameTaken(form, 1)).toBe(false)
    expect(selections.create(form, [1])).toBe(false)
    expect(selections.rename(2, form)).toBe('keep')
  })
  it('a case-only rename renames the selection', () => {
    const { selections, saved } = setup()
    expect(selections.rename(1, 'café p01')).toBe('done')
    expect(saved()[0].name).toBe('café p01')
  })
})

describe('the kit name field', () => {
  const participants = () => {
    const engine = new DataEngine()
    engine.loadDataset(makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]]))
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    const warnings: string[] = []
    const ui = new LibraryUi(new ParticipantLibraryData(engine, bus), {
      addWarning: (text: string) => warnings.push(text),
      addSuccess: () => 0,
      remove: () => {},
      lift: null,
    })
    return { ui, warnings }
  }
  it('a case-only change renames the item; another item in another case is a join offer', () => {
    const { ui, warnings } = participants()
    const [a, b] = ui.items
    const upper = a.name.toUpperCase() === a.name ? a.name.toLowerCase() : a.name.toUpperCase()
    expect(ui.rename(a.id, ` ${upper} `, 'enter')).toBe('done')
    expect(ui.items.find(i => i.id === a.id)?.name).toBe(upper)
    expect(ui.rename(b.id, upper.toLowerCase(), 'enter')).toBe('keep')
    expect(warnings).toHaveLength(1)
    expect(ui.items).toHaveLength(2)
  })
})

describe('media files', () => {
  it.each(SAME)('a file named %s matches the stimulus', (_, form) => {
    const study = { stimuli: [{ id: 4, names: [BASE] }, { id: 5, names: ['Other'] }], participants: [], recorded: () => true }
    const [m] = matchScreenFiles([{ name: `${form}.png`, kind: 'picture', own: null }], study)
    expect(m.target).toEqual({ stimulus: 4, participant: null })
  })
})
