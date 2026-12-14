/**
 * AOI files dropped on a loaded study: matched to each participant's own
 * screen by name and shown in Check files before anything is applied, the
 * AOIs and screens made, all one undo step. A file that names no
 * participant is asked about there, and Cancel adds nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGazePlotterSession } from '$lib/session'
import type { CheckedFiles } from '$lib/modals/import/definitions'
import { makeDataType } from './helpers/dataTypeFixtures'
import { SOURCE_FILE } from '$lib/data/aois/outlines'
import { NONE } from '$lib/data/parts/table'

const rect = `<Points><Point><X>0</X><Y>0</Y></Point><Point><X>100</X><Y>50</Y></Point></Points>`
const key = (t: number) => `<KeyFrame>${rect}<PinPoints /><Visible>true</Visible><Timestamp>${t}</Timestamp><Angle>0</Angle></KeyFrame>`
const aoi = (name: string) =>
  `<DynamicAOI><ID>1</ID><Enabled>true</Enabled><Scope>Local</Scope>${rect}<Type>Rectangle</Type><Name>${name}</Name><MovieFrameRate>25</MovieFrameRate><KeyFrames>${key(0)}${key(40_000)}</KeyFrames><TrackedKeyFrames /></DynamicAOI>`
const begaze = (name: string, ...aois: string[]) => new File([`<?xml version="1.0"?>\n<ArrayOfDynamicAOI>${aois.map(aoi).join('')}</ArrayOfDynamicAOI>`], name, { type: 'text/xml' })

/** Two stimuli (S0, S1), two participants (P0, P1), each recorded on both. */
function loaded() {
  const session = createGazePlotterSession()
  session.ingest.applyParsedData({
    version: 4,
    data: makeDataType([
      [[[0, 100, 0, 0]], [[0, 80, 0, 0]]],
      [[[0, 90, 0, 0]], [[0, 70, 0, 0]]],
    ]),
    reads: [],
    current: { fileNames: ['study.tsv'], fileSizes: [1], parseDate: '' },
  } as never)
  return session
}

describe('AOI files onto a loaded study', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows each pairing, lands each file on the screen its name says, makes the AOIs, and Undo takes it all back', async () => {
    const session = loaded()
    const push = vi.spyOn(session.modalState, 'push').mockResolvedValue({ picks: [], near: false, keep: true } satisfies CheckedFiles as never)
    const success = vi.spyOn(session.toastState, 'addSuccess')
    const { engine } = session
    const before = engine.metadata?.aois.list.map(a => a.name)

    expect(await session.ingest.loadFiles([begaze('S1_P0 (AOIs).xml', 'Menu', 'Map'), begaze('S1_P1 (AOIs).xml', 'Menu')])).toBe(true)
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][1]).toMatchObject({
      matched: [{ line: 'S1: 2 AOI files, one per participant.', note: null, pairs: ['S1_P0 (AOIs).xml to P0', 'S1_P1 (AOIs).xml to P1'] }],
      rows: [],
      near: [],
    })
    expect(success).toHaveBeenLastCalledWith('2 AOI files added.')
    const screens = [0, 1].map(p => engine.cells?.mediumOf(1, p) ?? NONE)
    expect(screens.every(m => m !== NONE)).toBe(true)
    expect(screens.map(m => engine.metadata?.media.mediumRecord(m)?.frameSource)).toEqual(['file', 'file'])
    const outlines = (m: number) => (engine.metadata?.aois.tracks ?? []).filter(r => r.medium === m).map(r => [engine.metadata?.aois.parts.itemName[engine.metadata.aois.parts.partItem[r.part]], r.outline.source[0]])
    expect(outlines(screens[0])).toEqual([['Menu', SOURCE_FILE], ['Map', SOURCE_FILE]])
    expect(outlines(screens[1])).toEqual([['Menu', SOURCE_FILE]])
    expect(engine.cells?.mediumOf(0, 0)).toBe(NONE)

    expect(session.workspace.undo()).toBe(true)
    expect([0, 1].map(p => engine.cells?.mediumOf(1, p))).toEqual([NONE, NONE])
    expect(engine.metadata?.aois.list.map(a => a.name)).toEqual(before)
  })

  it('asks about a file that names no participant; its Cancel adds nothing', async () => {
    const session = loaded()
    const push = vi.spyOn(session.modalState, 'push').mockResolvedValue(null as never)
    await session.ingest.loadFiles([begaze('S1 (AOIs).xml', 'Menu')])
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][1]).toMatchObject({ rows: [{ name: 'S1 (AOIs).xml', why: 'Its name matches no participant.', options: ['P0 on S1', 'P1 on S1'] }], outlined: 0 })
    expect(session.engine.cells?.mediumOf(1, 0)).toBe(NONE)
  })

  it('applies what is picked in Check files', async () => {
    const session = loaded()
    vi.spyOn(session.modalState, 'push').mockResolvedValue({ picks: [1], near: false, keep: true } satisfies CheckedFiles as never)
    await session.ingest.loadFiles([begaze('S1 (AOIs).xml', 'Menu')])
    expect(session.engine.cells?.mediumOf(1, 0)).toBe(NONE)
    expect(session.engine.cells?.mediumOf(1, 1)).not.toBe(NONE)
  })

  it('reads close names as their participants only when that one choice is ticked', async () => {
    for (const near of [false, true]) {
      const session = loaded()
      const push = vi.spyOn(session.modalState, 'push').mockResolvedValue({ picks: [], near, keep: true } satisfies CheckedFiles as never)
      await session.ingest.loadFiles([begaze('S1_P01 (AOIs).xml', 'Menu')])
      expect(push.mock.calls[0][1]).toMatchObject({ rows: [], near: ['S1_P01 (AOIs).xml as P1 on S1'] })
      expect(session.engine.cells?.mediumOf(1, 1) !== NONE).toBe(near)
    }
  })
})
