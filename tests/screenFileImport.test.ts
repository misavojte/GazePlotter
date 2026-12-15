/**
 * AOI files dropped on a loaded study: matched to each participant's own
 * screen by name and shown in the Stimuli library's Attach task before
 * anything is applied, the AOIs and screens made, all one undo step. A
 * file that names no participant goes nowhere until a screen is picked
 * for it, and Cancel adds nothing.
 */
import { describe, expect, it } from 'vitest'
import { createGazePlotterSession } from '$lib/session'
import { attachFiles } from '$lib/prepare/attachTask.svelte'
import { targetLabel } from '$lib/session/screenFileCheck'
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

/** The Attach task the files opened in the Stimuli library. */
function attachTask(session: ReturnType<typeof loaded>) {
  const task = session.prepare.uis.stimuli.task
  if (task?.kind !== 'attach') throw new Error('no Attach task')
  expect(session.prepare.current).toBe('stimuli')
  return task
}

describe('AOI files onto a loaded study', () => {
  it('shows each pairing, lands each file on the screen its name says, makes the AOIs, and Undo takes it all back', async () => {
    const session = loaded()
    const { engine } = session
    const before = engine.metadata?.aois.list.map(a => a.name)

    expect(await session.ingest.loadFiles([begaze('S1_P0 (AOIs).xml', 'Menu', 'Map'), begaze('S1_P1 (AOIs).xml', 'Menu')])).toBe(true)
    // A participant's own screen is never paired unseen: nothing is applied before the commit.
    const task = attachTask(session)
    expect(task.targets).toEqual([
      { stimulus: 1, participant: 0 },
      { stimulus: 1, participant: 1 },
    ])
    expect(engine.cells?.mediumOf(1, 0)).toBe(NONE)
    await attachFiles(session.prepare.uis.stimuli, task, session.ingest)
    expect(session.prepare.uis.stimuli.task).toBe(null)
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

  it('offers the screens for a file that names no participant; Cancel adds nothing', async () => {
    const session = loaded()
    await session.ingest.loadFiles([begaze('S1 (AOIs).xml', 'Menu')])
    const task = attachTask(session)
    const meta = session.engine.metadata
    if (!meta) throw new Error('no data')
    expect(task.plan.matches[0].look).toEqual({ why: 'no-name' })
    expect(task.plan.matches[0].options.map(t => targetLabel(meta, t))).toEqual(['P0 on S1', 'P1 on S1'])
    expect(task.targets).toEqual([null])
    session.prepare.uis.stimuli.cancelTask()
    expect(session.engine.cells?.mediumOf(1, 0)).toBe(NONE)
  })

  it('attaches a file to the screen picked for it', async () => {
    const session = loaded()
    await session.ingest.loadFiles([begaze('S1 (AOIs).xml', 'Menu')])
    const task = attachTask(session)
    task.picks = new Map([[0, 1]])
    await attachFiles(session.prepare.uis.stimuli, task, session.ingest)
    expect(session.engine.cells?.mediumOf(1, 0)).toBe(NONE)
    expect(session.engine.cells?.mediumOf(1, 1)).not.toBe(NONE)
  })

  it('reads close names as their participants only when that one choice is ticked', async () => {
    for (const near of [false, true]) {
      const session = loaded()
      await session.ingest.loadFiles([begaze('S1_P01 (AOIs).xml', 'Menu')])
      const task = attachTask(session)
      expect(task.plan.matches[0].look).toMatchObject({ why: 'near', near: { stimulus: 1, participant: 1 } })
      task.near = near
      expect(task.targets).toEqual([near ? { stimulus: 1, participant: 1 } : null])
      if (near) await attachFiles(session.prepare.uis.stimuli, task, session.ingest)
      expect(session.engine.cells?.mediumOf(1, 1) !== NONE).toBe(near)
    }
  })
})
