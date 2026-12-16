/**
 * A joined stimulus shows its lead row's medium (owner, 2026-12-07): every
 * cell of the joined item reads it, and plots, hits and the stage agree.
 * The other rows keep their own media, unread, and show them again after
 * "Make it its own". Attaching to a joined stimulus gives the file to every
 * row, so each keeps it after the rows part.
 */
import { describe, expect, it, vi } from 'vitest'
import { mediumOfCell, shownMedium, stimulusMedium } from '$lib/data/engine'
import { AxisLibraryData } from '$lib/data/library/partLibraryData'
import { SHARED } from '$lib/data/media/table'
import type { ReadMediaFile } from '$lib/data/media/mediaChange'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeTestEngine } from './helpers/testEngine'
import { mediaTable, type TestMedium } from './helpers/media'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

// S0 recorded by P0 at 1920 x 1080, S1 by P1 at 1280 x 720: they may join.
const SEGMENTS = [[[[0, 100, 0]], []], [[], [[0, 100, 0]]]]
const S0: TestMedium = { stimulus: 0, name: 'wide.png', width: 1920, height: 1080 }
const S1: TestMedium = { stimulus: 1, name: 'small.png', width: 1280, height: 720 }

function setup(media: TestMedium[]) {
  const engine = makeTestEngine(SEGMENTS, { stimuli: [['S0'], ['S1']], participants: [['P0'], ['P1']], media: mediaTable(media) })
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const stimuli = new AxisLibraryData(engine, bus, 'stimulus')
  return { engine, bus, stimuli }
}

const read = (name: string): ReadMediaFile => ({
  file: { name, mime: 'image/png', lengthUs: Number.NaN, frames: null },
  kind: 'image',
  width: 800,
  height: 600,
  blob: new Blob([name]),
  timing: null,
})

describe('a joined stimulus', () => {
  it('every cell reads the lead row\'s medium; the other row keeps its own, unread', () => {
    const { engine, stimuli } = setup([S0, S1])
    expect(mediumOfCell(engine, 1, 1)?.name).toBe('small.png')
    expect(stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(mediumOfCell(engine, 0, 0)?.name).toBe('wide.png')
    expect(mediumOfCell(engine, 1, 1)).toMatchObject({ name: 'wide.png', width: 1920, height: 1080 })
    // Pooled, every cell agrees: one medium.
    expect(shownMedium(engine, 0)?.name).toBe('wide.png')
    expect(stimulusMedium(engine, 1)?.name).toBe('wide.png')
    // The second row's own medium is still in the tables.
    const media = engine.metadata?.media
    expect(media && media.shown(media.mediumAt(1, SHARED), media.mappingAt(1, SHARED), null)?.name).toBe('small.png')
  })

  it('a row without media reads the lead\'s; a lead without media gives none', () => {
    const joinedOnto = setup([S0])
    expect(joinedOnto.stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(mediumOfCell(joinedOnto.engine, 1, 1)?.name).toBe('wide.png')
    const noLead = setup([S1])
    expect(noLead.stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(mediumOfCell(noLead.engine, 1, 1)).toBeNull()
    expect(stimulusMedium(noLead.engine, 0)).toBeNull()
  })

  it('"Make it its own" shows the row\'s own medium again', () => {
    const { engine, stimuli } = setup([S0, S1])
    expect(stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(stimuli.apply({ kind: 'own', part: 1 }).ok).toBe(true)
    expect(mediumOfCell(engine, 1, 1)).toMatchObject({ name: 'small.png', width: 1280, height: 720 })
    expect(mediumOfCell(engine, 0, 0)?.name).toBe('wide.png')
  })

  it('a file attached to it goes to every row, and each keeps it after they part', () => {
    const { engine, stimuli } = setup([])
    expect(stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(stimuli.apply({ kind: 'media', changes: [{ stimulus: 0, participant: null, file: read('shared.png') }] }).ok).toBe(true)
    expect(mediumOfCell(engine, 1, 1)?.name).toBe('shared.png')
    expect(engine.metadata?.media.fileName).toEqual(['shared.png'])
    expect(stimuli.apply({ kind: 'own', part: 1 }).ok).toBe(true)
    expect(mediumOfCell(engine, 0, 0)?.name).toBe('shared.png')
    expect(mediumOfCell(engine, 1, 1)?.name).toBe('shared.png')
  })

  it('removing the file takes it from the rows that show it, not from a row with its own', () => {
    const { engine, stimuli } = setup([S0, S1])
    expect(stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(stimuli.apply({ kind: 'media', changes: [{ stimulus: 0, participant: null, file: null }] }).ok).toBe(true)
    expect(stimulusMedium(engine, 0)?.kind).toBeNull()
    expect(stimuli.apply({ kind: 'own', part: 1 }).ok).toBe(true)
    expect(mediumOfCell(engine, 1, 1)?.name).toBe('small.png')
  })

  it('the join says once which picture it shows and whose comes back', () => {
    const both = setup([S0, S1])
    expect(both.stimuli.joinNote([1], 0)).toBe("S0 uses S0's picture. S1's own picture comes back if you make it its own again.")
    // Joined into the higher row, the lowest row's picture is still the one shown.
    expect(both.stimuli.joinNote([0], 1)).toBe("S1 uses S0's picture. S1's own picture comes back if you make it its own again.")
    expect(setup([S1]).stimuli.joinNote([1], 0)).toBe("S0 has no picture or video. S1's own picture comes back if you make it its own again.")
    // Nothing is set aside: no words.
    expect(setup([S0]).stimuli.joinNote([1], 0)).toBeNull()
    expect(new AxisLibraryData(both.engine, both.bus, 'participant').joinNote([1], 0)).toBeNull()
  })

  it('an attach to it is one stimulus for Undo, named', () => {
    const { engine, stimuli } = setup([])
    expect(stimuli.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    const outcome = stimuli.apply({ kind: 'media', changes: [{ stimulus: 0, participant: null, file: read('shared.png') }] })
    expect(outcome).toEqual({ ok: true, undoLabel: 'Attach picture to S0' })
    expect(stimuli.apply({ kind: 'media', changes: [{ stimulus: 0, participant: null, file: read('next.png') }] })).toEqual({ ok: true, undoLabel: 'Replace picture of S0' })
    expect(stimuli.apply({ kind: 'placement', stimuli: [0], placement: { fit: 'custom', rect: { x: 5, y: 5, width: 800, height: 600 } } })).toEqual({ ok: true, undoLabel: 'Placement of S0' })
    expect(stimuli.apply({ kind: 'media', changes: [{ stimulus: 0, participant: null, file: null }] })).toEqual({ ok: true, undoLabel: 'Remove picture from S0' })
    expect(engine.metadata?.media.isEmpty).toBe(false)
  })
})
