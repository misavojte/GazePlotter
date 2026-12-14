import { describe, expect, it } from 'vitest'
import { createWorkspaceCommandRegistry } from '$lib/workspace/commands/registry'
import { colourPatch, joinPatch, renamePatch } from '$lib/data/parts/library'
import { createChainedCommand, createMockEngine, createMockGridStore, createMockMetadata } from './helpers/workspaceCommandFixtures'
import { tableOfNames } from './helpers/libraryTables'

// `library.put` on the eye-movement types: the patch applies to the table
// (the engine's applyLibrary), and its reverse is the inverse patch on the
// table as it is before the change.

const categories = () => tableOfNames(['Fixation', 'Saccade', 'Blink'], ['#ffffff', '#555555', '#a6a6a6'])

function setup() {
  const grid = createMockGridStore([])
  const engine = createMockEngine(createMockMetadata({ categories: categories() }))
  return { grid, engine, registry: createWorkspaceCommandRegistry(grid, engine) }
}

const view = (table: ReturnType<typeof categories>) => Array.from(table.order, id => [id, table.itemName[id], table.itemColor[id], table.partsOf(id).join(',')])

describe('library.put on the eye-movement types', () => {
  it('renames and recolours through the patch and redraws', () => {
    const { grid, engine, registry } = setup()
    const before = categories()
    const patch = renamePatch(before, 1, 'Saccadic movement')
    registry.execute(createChainedCommand({ type: 'library.put', library: 'categories', patch }, { source: 'test', chainId: 1 }), { isUndoRedoOperation: false, dispatch: () => {} })
    expect(engine.metadata?.categories.itemName[1]).toBe('Saccadic movement')
    expect(grid.triggerRedraw).toHaveBeenCalled()
    const colour = colourPatch(before, 2, '#ff0000')
    registry.execute(createChainedCommand({ type: 'library.put', library: 'categories', patch: colour }, { source: 'test', chainId: 2 }), { isUndoRedoOperation: false, dispatch: () => {} })
    expect(engine.metadata?.categories.itemColor[2]).toBe('#ff0000')
  })

  it('reverses a join with the inverse patch: the table comes back exactly', () => {
    const { engine, registry } = setup()
    const meta = engine.metadata
    if (!meta) throw new Error('no metadata')
    const before = view(meta.categories)
    const command = createChainedCommand({ type: 'library.put', library: 'categories', patch: joinPatch(meta.categories, [2], 1, 'lead') }, { source: 'test', chainId: 3 })
    const reverse = registry.reverse(command)
    registry.execute(command, { isUndoRedoOperation: false, dispatch: () => {} })
    expect(view(meta.categories)).toEqual([
      [0, 'Fixation', '#ffffff', '0'],
      [1, 'Saccade', '#555555', '1,2'],
    ])
    if (!reverse) throw new Error('no reverse')
    registry.execute(reverse, { isUndoRedoOperation: true, dispatch: () => {} })
    expect(view(meta.categories)).toEqual(before)
  })
})
