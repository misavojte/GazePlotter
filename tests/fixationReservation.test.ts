/**
 * Fixation is the baseline every AOI metric and the scarf's AOI layer scan:
 * part 0 of the eye-movement types, item 0. The Eye movements library never
 * renames it, joins it or joins another type into it, and its name is taken
 * (refused like any taken name); a workspace whose fixation type is joined
 * with another is refused on load.
 */
import { describe, it, expect, vi } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import { processAndValidateData } from '../src/lib/data/ingest/workspace/validator'
import { EyeMovementLibraryData } from '../src/lib/data/library/partLibraryData'
import { WorkspaceCommandBus } from '../src/lib/workspace/commands/bus'
import { takenWords } from '../src/lib/data/library/words'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { evidenceOf } from './helpers/evidenceFixtures'

const CATEGORIES = [
  ['Fixation', 'Fixation', '#000000'],
  ['Saccade', 'Saccade', '#111111'],
  ['Blink', 'Blink', '#222222'],
]

const SEGMENTS = [[], [[[0, 100, 0, 1], [100, 150, 1], [150, 200, 2]]]]

function setup() {
  const engine = makeTestEngine(SEGMENTS, { categories: CATEGORIES })
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  return { engine, library: new EyeMovementLibraryData(engine, bus) }
}

describe('Fixation in the Eye movements library', () => {
  it('is never renamed, joined, or joined into', () => {
    const { engine, library } = setup()
    const locked = 'Fixation is the reserved baseline type.'
    expect(library.apply({ kind: 'rename', id: 0, to: 'Gaze' })).toEqual({ ok: false, reason: locked })
    expect(library.apply({ kind: 'join', ids: [0], into: 1 })).toEqual({ ok: false, reason: locked })
    expect(library.apply({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: false, reason: locked })
    expect(engine.metadata?.categories.partsOf(0)).toEqual([0])
  })

  it('keeps its name: another type cannot take it', () => {
    const { library } = setup()
    expect(library.apply({ kind: 'rename', id: 1, to: 'Fixation' })).toEqual({ ok: false, reason: 'Fixation is the reserved baseline type.' })
    expect(library.apply({ kind: 'rename', id: 1, to: 'Blink' })).toEqual({ ok: false, reason: takenWords('Blink') })
  })

  it('is left out of Rename or join by name', () => {
    const { engine, library } = setup()
    expect(library.apply({ kind: 'rename-names', find: '*', to: 'Type *' }).ok).toBe(true)
    expect(Array.from(engine.metadata?.categories.order ?? [], id => engine.metadata?.categories.itemName[id])).toEqual(['Fixation', 'Type Saccade', 'Type Blink'])
  })
})

describe('workspace load', () => {
  const payload = (categories: unknown) => ({
    stimuli: { items: ['s0'], parts: [[0]] },
    participants: { items: ['p0'], parts: [[0]] },
    categories,
    aois: { catalog: [], file: [] },
    evidence: evidenceOf([[[[0, 100, 0]]]]),
  })

  it('refuses a file whose fixation type is joined with another', () => {
    const joined = { items: [['Fixation', '#000000'], ['Blink', '#222222']], parts: [[0, [0, 'Saccade'], 1]] }
    expect(() => processAndValidateData(payload(joined))).toThrow('the fixation type is joined with another type')
  })

  it('reads a file whose fixation type stands alone', () => {
    const alone = { items: [['Fixation', '#000000'], ['Moving', '#111111']], parts: [[0, [1, 'Saccade'], [1, 'Blink']]] }
    const result = processAndValidateData(payload(alone))
    expect(result.categories.partsOf(0)).toEqual([0])
    expect(result.categories.partsOf(1)).toEqual([1, 2])
  })
})
