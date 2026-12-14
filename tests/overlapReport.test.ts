/**
 * The AOI overlap lines of the import report
 * (design-notes/audit-2026-12-06/overlap-decision.md, step 6): one line per
 * stimulus whose AOIs share fixations, then one line for the plots. Worked
 * out from the current AOIs whenever the report is read, never saved in a
 * record or said among a load's notes. A version 6 file whose AOIs share
 * fixations when opened says one note among the load's notes, never saved.
 */
import { blankScreens } from './helpers/media'
import { beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ingest, type Ingested } from '$lib/data/ingest/ingest'
import { makeDataType } from './helpers/dataTypeFixtures'
import { workspaceFile } from './helpers/workspaceFile'
import { aoisFromRows, joinAois } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { box } from './helpers/outlines'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { planAoi, type AoiIntent } from '$lib/data/aois/plan'
import { stillTrack } from '$lib/data/aois/outlines'
import { PART_DRAWN } from '$lib/data/aois/table'
import { overlapReport } from '$lib/data/ingest/overlapReport'

const staticFile = async (name: string) => new File([await readFile(resolve(__dirname, '../static/data', name))], name)
const PROMPTS = { prompts: { 'begaze-eye': 'right' } }

/** The record's notes of a workspace with one. */
const recordNotes = (opened: Ingested): string[] => (opened.reads ?? []).flatMap(read => (read.status === 'success' ? (read.warnings ?? []) : []))
/** Overlap lines, wherever a load might have put them. */
const saidLines = (opened: Ingested): string[] => [...opened.warnings, ...recordNotes(opened)].filter(l => l.startsWith('On ') || l.startsWith('Plots that need'))

const PLOTS = 'Plots that need one AOI per fixation stop on these stimuli.'
// Both studies hold an AOI recurrence metric, which left such fixations out.
const V6_NOTE = 'Plots that need one AOI per fixation now stop where AOIs share a fixation, instead of counting it twice or leaving it out.'

describe('the overlap lines', () => {
  let etvis: Ingested
  let etvis26: Ingested
  beforeAll(async () => {
    etvis = await ingest([await staticFile('etvis.json')], PROMPTS)
    etvis26 = await ingest([await staticFile('etvis26.json')], PROMPTS)
  }, 60_000)

  it('etvis (version 2, no record): Task5, and the version 6 note said once among the load\'s notes', () => {
    expect(etvis.reads).toEqual([])
    expect(overlapReport(etvis.engine)).toEqual(['On Task5, Legend and Visualization share 6 fixations.', PLOTS])
    expect(etvis.warnings.filter(l => l === V6_NOTE)).toHaveLength(1)
    expect(recordNotes(etvis)).toEqual([])
  })

  it('etvis26 (version 3, with a record): the top pair, then the rest counted; the version 6 note said once, saved nowhere', async () => {
    expect(overlapReport(etvis26.engine)).toEqual([
      'On R9dSV, Target and All share 266 fixations, as do 6 more pairs.',
      PLOTS,
    ])
    expect(saidLines(etvis26)).toEqual([V6_NOTE])
    expect(etvis26.warnings).toContain(V6_NOTE)
    // Saved and opened again: a version 7 file, so the note is not said again; the live lines keep the plain wording.
    const data = etvis26.engine.toDataType()
    if (!data) throw new Error('no study')
    const reopened = await ingest([await workspaceFile(data, [], etvis26.reads ?? [])])
    expect(saidLines(reopened)).toEqual([])
    expect(overlapReport(reopened.engine).at(-1)).toBe(PLOTS)
  })

  it('the demo study shares no fixation: no line', async () => {
    for (const name of ['demo.json', 'demo.gazeplotter']) {
      const opened = await ingest([await staticFile(name)], PROMPTS)
      expect(overlapReport(opened.engine), name).toEqual([])
    }
  }, 60_000)

  it('a fresh import: the plain wording, kept out of the notes and the record', async () => {
    const csv = 'From,To,Participant,Stimulus,AOI\n0,100,P1,Map,A|B\n100,200,P1,Map,A\n200,300,P2,Map,A|B\n'
    const opened = await ingest([new File([csv], 'rec.csv')], PROMPTS)
    expect(overlapReport(opened.engine)).toEqual([
      'On Map, A and B share 2 fixations.',
      // A new study had no earlier count to compare with.
      'Plots that need one AOI per fixation stop on these stimuli.',
    ])
    expect(saidLines(opened)).toEqual([])
  })

  it('follows the current outlines: a moved outline changes the line', () => {
    // Fixations at (5, 5) and (80, 80); the export says both hit A. B counts by its outline.
    const evidence = evidenceOf([[[[0, 100, 0, 0], [100, 200, 0, 0]]]], [[[[5, 5], [80, 80]]]])
    const engine = new DataEngine()
    engine.loadDataset(
      makeDataType([], {
        stimuli: tableOfRows([['S0', 'S0']]),
        participants: tableOfRows([['P0', 'P0']]),
        metricInstances: [],
        ...aoisFromRows([[['A', 'A', '#ff0000'], ['B', 'B', '#0000ff']]], [], evidence),
        media: blankScreens(1),
      })
    )
    const edit = (intents: AoiIntent[]) => {
      const meta = engine.metadata
      if (!meta) throw new Error('no study')
      engine.applyAoiEdit(planAoi(meta, intents).edit)
    }
    const outline = (x: number, y: number, size: number) => {
      const table = engine.metadata?.aois
      const id = table?.parts.itemNamed('B')
      const part = table && id !== undefined ? table.parts.partsOf(id).find(p => table.parts.partKind[p] === PART_DRAWN) : undefined
      edit([{ type: 'track.put', tracks: [{ medium: 0, part: part ?? { drawn: 'B', aoi: 'B' }, outlines: [stillTrack(box(x + size / 2, y + size / 2, size, size))] }] }])
    }
    const b = engine.metadata?.aois.list.find(e => e.name === 'B')
    if (!b) throw new Error('no B')
    edit([{ type: 'aoi.put', put: [{ ...b, countBy: 'outline' }], remove: [] }])
    outline(70, 70, 20)
    expect(overlapReport(engine)[0]).toBe('On S0, A and B share 1 fixation.')
    outline(0, 0, 100)
    expect(overlapReport(engine)[0]).toBe('On S0, A and B share 2 fixations.')
    outline(200, 200, 10)
    expect(overlapReport(engine)).toEqual([])
  })

  it('follows the current AOIs: joining AOIs changes the line, and a saved study says it nowhere', async () => {
    const rows = [[['A', 'A', '#ff0000'], ['B', 'B', '#00ff00'], ['C', 'C', '#0000ff']]]
    const data = makeDataType([[[[0, 100, 0, 0, 1], [100, 200, 0, 0, 2]]]], {}, { rows })
    const opened = await ingest([await workspaceFile({ ...data, metricInstances: [] })])
    expect(overlapReport(opened.engine)[0]).toBe('On S0, A and B share 1 fixation, as does 1 more pair.')
    expect(saidLines(opened)).toEqual([])

    joinAois(opened.engine, ['C'], 'B')
    expect(overlapReport(opened.engine)[0]).toBe('On S0, A and B share 2 fixations.')
    joinAois(opened.engine, ['B'], 'A')
    expect(overlapReport(opened.engine)).toEqual([])
  })
})
