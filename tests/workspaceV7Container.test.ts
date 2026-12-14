import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { AOIS_READ_ONLY, planAoi } from '$lib/data/aois/plan'
import { readBlobZip, readZipEntry } from '$lib/data/zip/blobZip'
import { ingest } from '$lib/data/ingest/ingest'
import type { DataType } from '$lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { editedWorkspaceFile, openWorkspace, saveAndOpen, workspaceFile, type SavedDescriptor, type SavedWorkspaceJson } from './helpers/workspaceFile'
import { nestedOf } from './helpers/evidenceFixtures'
import { tableOfNames } from './helpers/libraryTables'

// The version 7 container: workspace.json, aois/aois.json and evidence
// entries named by descriptors. What a newer GazePlotter wrote and this build
// does not know is kept verbatim, left out of every number, reported once,
// and written back on save. A required feature this build does not know
// opens the AOIs read-only.

const study = (): DataType =>
  makeDataType([[[[0, 100, 0, 0], [100, 250, 0, 1]], [[0, 80, 0]]]], {}, { rows: [[['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']]] })

/** The evidence descriptors of a saved workspace.json. */
const descriptorsOf = (workspace: SavedWorkspaceJson): SavedDescriptor[] => workspace.data.evidence.entries

/** The bytes of every entry of a saved file, by name. */
async function entriesOf(file: Blob): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>()
  for (const [name, entry] of await readBlobZip(file)) out.set(name, new Uint8Array(await (await readZipEntry(file, entry)).arrayBuffer()))
  return out
}

const NEWER = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])

/**
 * A file as a newer build would write it: an entry of a kind this build does
 * not know, a known entry at a newer layout version, and an extra column on
 * the first segment entry.
 */
async function newerFile(data: DataType): Promise<File> {
  return editedWorkspaceFile(data, ({ workspace, entries }) => {
    const descriptors = descriptorsOf(workspace)
    // An unknown kind: a layout this build has never seen, owned by recording 0.
    descriptors.push({ path: 'evidence/blinks/0', layout: 'blinks', owner: { recording: 0 }, rows: 2, version: 1, columns: [{ name: 'startUs', type: 'f64', unit: 'us', offset: 0 }] })
    entries.push({ name: 'evidence/blinks/0', content: new Blob([NEWER]) })
    // An unknown entry: a known kind at a version from the future.
    descriptors.push({ path: 'evidence/samples/9', layout: 'samples', owner: { recording: 1 }, rows: 1, version: 99, columns: [] })
    entries.push({ name: 'evidence/samples/9', content: new Blob([NEWER.subarray(0, 8)]) })
    // An unknown column: `confidence` on the first segment entry, after its known columns.
    const segment = descriptors.find(d => d.layout === 'segments')
    if (!segment) throw new Error('no segment entry')
    const at = entries.findIndex(e => e.name === segment.path)
    const end = Math.max(...segment.columns.map(c => c.offset + segment.rows * (c.type === 'f64' ? 8 : 4)))
    const offset = Math.ceil(end / 8) * 8
    segment.columns.push({ name: 'confidence', type: 'f32', unit: '', offset })
    const old = entries[at].content
    if (typeof old === 'string') throw new Error('a binary entry')
    const pad = new Uint8Array(offset - old.size)
    entries[at] = { name: segment.path, content: new Blob([old, pad, new Float32Array(segment.rows).fill(0.5)]) }
  })
}

describe('passthrough', () => {
  it('keeps an unknown kind, entry and column through open and save, out of every number, reported once', async () => {
    const data = study()
    const opened = await openWorkspace(await newerFile(data))
    expect(opened.data.evidence.passthrough.map(p => p.descriptor.layout).sort()).toEqual(['blinks', 'samples'])
    expect(opened.data.evidence.passthroughColumns.map(c => c.column.name)).toEqual(['confidence'])
    expect(opened.warnings?.filter(w => w.includes('newer GazePlotter'))).toEqual([
      'This file has 2 entries and 1 column from a newer GazePlotter: kept as they are, left out of every number, and saved back.',
    ])
    // The known evidence reads as it was saved.
    expect(nestedOf(opened.data.evidence, opened.data.stimuli, opened.data.participants)).toEqual(nestedOf(data.evidence, data.stimuli, data.participants))

    // Saved again, every kept byte goes back, named by its descriptor.
    const saved = await workspaceFile(opened.data)
    const bytes = await entriesOf(saved)
    const json: SavedWorkspaceJson = JSON.parse(new TextDecoder().decode(bytes.get('workspace.json')))
    const descriptors = descriptorsOf(json)
    const blinks = descriptors.find(d => d.layout === 'blinks')
    const future = descriptors.find(d => d.layout === 'samples' && d.version === 99)
    if (!blinks || !future) throw new Error('kept descriptors missing')
    expect(bytes.get(blinks.path)).toEqual(NEWER)
    expect(bytes.get(future.path)).toEqual(NEWER.subarray(0, 8))
    const segment = descriptors.find(d => d.layout === 'segments' && d.owner.recording === 0)
    const confidence = segment?.columns.find(c => c.name === 'confidence')
    if (!segment || !confidence) throw new Error('kept column missing')
    const entry = bytes.get(segment.path)
    if (!entry) throw new Error('segment entry missing')
    expect(Array.from(new Float32Array(entry.slice(confidence.offset, confidence.offset + 4 * segment.rows).buffer))).toEqual([0.5, 0.5])

    // And a second round trip is the same file.
    const again = await openWorkspace(saved)
    expect(again.data.evidence.passthrough).toHaveLength(2)
    expect(again.data.evidence.passthroughColumns).toHaveLength(1)
  })

  it('carries the kept records with their recording when files combine', async () => {
    const first = makeDataType([[[[0, 100, 0, 0]]]], { participants: tableOfNames(['Q']) }, { rows: [[['A', 'A', '#ff0000']]] })
    const { engine } = await ingest([await workspaceFile(first, [], [], 'a.gazeplotter'), new File([await newerFile(study())], 'b.gazeplotter')])
    const evidence = engine.evidence
    if (!evidence) throw new Error('no evidence')
    // Recording 0 of the second file is recording 1 here.
    expect(evidence.passthrough.find(p => p.descriptor.layout === 'blinks')?.descriptor.owner).toEqual({ recording: 1 })
    expect(evidence.passthroughColumns.map(c => c.owner)).toEqual(['recording=1'])
  })
})

describe('catalog fields this build does not know', () => {
  it('stay on their AOI through open, a recolour and a save', async () => {
    const edited = await editedWorkspaceFile(study(), ({ aois }) => {
      const catalog = aois.catalog
      if (!Array.isArray(catalog)) throw new Error('no catalog')
      catalog[0].tags = ['brand']
    })
    const opened = await openWorkspace(edited)
    const entry = (d: Pick<DataType, 'aois'>) => writeAoiFile(d.aois, medium => medium).json.catalog[0]
    expect(entry(opened.data)).toMatchObject({ name: 'A', tags: ['brand'] })
    const recoloured = planAoi(opened.data, [{ type: 'aoi.put', put: [{ name: 'A', color: '#123456', countBy: 'given' }], remove: [] }]).after
    expect(entry(recoloured)).toMatchObject({ name: 'A', color: '#123456', tags: ['brand'] })
    const again = await openWorkspace(await workspaceFile({ ...opened.data, aois: recoloured.aois }))
    expect(entry(again.data)).toMatchObject({ color: '#123456', tags: ['brand'] })
  })
})

describe('features and requires', () => {
  const rename = { type: 'aoi.put' as const, put: [{ name: 'Z', color: '#ff0000', countBy: 'given' as const, was: 'A' }], remove: [], source: 'test' }
  const requiring = (requires: string[]) =>
    editedWorkspaceFile(study(), ({ workspace }) => {
      workspace.data.flags = { features: requires, requires }
    })

  const open = async (file: File) => {
    const opened = await openWorkspace(file)
    const engine = new DataEngine()
    engine.loadDataset(opened.data)
    const report = vi.fn()
    const bus = new WorkspaceCommandBus({ engine, errorService: { report }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    return { engine, bus, report, data: opened.data }
  }

  it('an unknown required feature opens the AOIs read-only; the rest stays editable', async () => {
    const { engine, bus, report } = await open(await requiring(['aoi-generators']))
    expect(bus.apply(rename)).toBe(false)
    expect(report.mock.calls[0][0].cause.message).toBe(AOIS_READ_ONLY)
    expect(engine.metadata?.aois.list.map(e => e.name)).toEqual(['A', 'B'])
    expect(bus.apply({ type: 'track.put', tracks: [], source: 'test' })).toBe(false)
    expect(bus.apply({ type: 'part.put', moves: [], source: 'test' })).toBe(false)
    expect(bus.apply({ type: 'group.put', put: [], remove: [], source: 'test' })).toBe(false)
    // Not an AOI decision: applies.
    expect(bus.apply({ type: 'noAoi.put', name: 'Elsewhere', color: '#000000', source: 'test' })).toBe(true)
    // Its undo puts back only the No AOI bucket, so it is not refused either.
    bus.undo()
    expect(engine.metadata?.noAoiTreatment.displayedName).toBe('No AOI')
  })

  it('a used feature that is not required changes nothing; the flags survive a save', async () => {
    const { engine, bus, data } = await open(
      await editedWorkspaceFile(study(), ({ workspace }) => {
        workspace.data.flags = { features: ['aoi-generators'], requires: [] }
      })
    )
    expect(bus.apply(rename)).toBe(true)
    const again = await openWorkspace(await workspaceFile(data))
    expect(again.data.flags).toEqual({ features: ['aoi-generators'], requires: [] })
  })

  it('refuses flags that are not lists of names', async () => {
    await expect(
      openWorkspace(
        await editedWorkspaceFile(study(), ({ workspace }) => {
          workspace.data.flags = { features: 'all', requires: [] }
        })
      )
    ).rejects.toThrow('flags are not lists of feature names')
  })
})

describe('saved selections', () => {
  const LISTS = ['participantsSelections', 'stimuliSelections', 'categoriesSelections', 'eventsSelections'] as const
  const withSelections = (): DataType =>
    makeDataType(
      [[[[0, 100, 0, 0], [100, 250, 0, 1]], [[0, 80, 0]]]],
      {
        participantsSelections: [{ id: 1, name: 'Second', members: [1] }],
        stimuliSelections: [{ id: 2, name: 'Only', members: [0] }],
        categoriesSelections: [{ id: 3, name: 'Fixations', members: [0] }],
        eventsSelections: [{ id: 4, name: 'Clicks', members: ['Click'] }],
      },
      { rows: [[['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']]], selections: [{ id: 5, name: 'Both', members: ['A', 'B'] }] }
    )

  it('keep their members through a save and an open', async () => {
    const data = withSelections()
    const opened = await saveAndOpen(data)
    for (const list of LISTS) expect(opened.data[list]).toEqual(data[list])
    expect(opened.data.aois.selections).toEqual([{ id: 5, name: 'Both', members: ['A', 'B'] }])
  })

  it('a version 7 file written with the earlier member keys opens with members', async () => {
    const data = withSelections()
    const old = { participantsSelections: 'participantsIds', stimuliSelections: 'memberIds', categoriesSelections: 'memberIds', eventsSelections: 'names' }
    const file = await editedWorkspaceFile(data, ({ workspace }) => {
      for (const [list, key] of Object.entries(old)) {
        const rows: unknown = Reflect.get(workspace.data, list)
        if (!Array.isArray(rows)) throw new Error(`no ${list}`)
        Reflect.set(workspace.data, list, rows.map(({ members, ...row }) => ({ ...row, [key]: members })))
      }
    })
    const opened = await openWorkspace(file)
    for (const list of LISTS) expect(opened.data[list]).toEqual(data[list])
  })
})
