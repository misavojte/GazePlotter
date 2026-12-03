import { describe, expect, it, vi } from 'vitest'
import { createGridItem } from '$lib/workspace/grid/itemFactory'
import {
  commitGridItemGroupMove,
  commitGridItemResize,
  commitGridItemsDuplication,
  commitGridItemsRemoval,
  getGridItemCommandSource,
  getGridItemMinimumSize,
} from '$lib/workspace/grid/itemCommands'
import type { GridConfig } from '$lib/workspace/grid/types'

const gridConfig: GridConfig = {
  cellSize: { width: 40, height: 40 },
  gap: 10,
  minWidth: 3,
  minHeight: 3,
}

function createWorkspacePort() {
  return {
    // One mutation verb, so these assertions pin the COMMAND that reaches the bus.
    apply: vi.fn(() => true),
  }
}

describe('gridItemCommands', () => {
  it('builds the workspace command source from the grid item identity', () => {
    expect(
      getGridItemCommandSource({
        id: 17,
        type: 'aoiComparison',
      })
    ).toBe('aoiComparison.17.workspace')
  })

  it('resolves the minimum size from item-specific bounds and grid config', () => {
    const item = createGridItem('aoiComparison', { type: 'aoiComparison', id: 9 })

    expect(getGridItemMinimumSize(item, gridConfig)).toEqual({ w: 11, h: 10 })
  })

  it('commits resize, remove, and duplicate operations through the workspace service', () => {
    const workspace = createWorkspacePort()
    const item = createGridItem('aoiComparison', { type: 'aoiComparison', id: 21 })
    const items = [item]

    expect(
      commitGridItemResize(workspace, items, gridConfig, {
        id: 21,
        x: 3,
        y: 4,
        w: 2,
        h: 1,
      })
    ).toBe(true)
    expect(workspace.apply).toHaveBeenNthCalledWith(1, {
      type: 'updateLayout',
      updates: [{ itemId: 21, layout: { x: 3, y: 4, w: 11, h: 10 } }],
      source: 'aoiComparison.21.workspace',
    })

    // A single plot is a set of one: same command as a multi-selection.
    expect(commitGridItemsRemoval(workspace, items, [21])).toBe(true)
    expect(workspace.apply).toHaveBeenNthCalledWith(2, {
      type: 'removeGridItems',
      itemIds: [21],
      source: 'aoiComparison.21.workspace',
    })

    expect(commitGridItemsDuplication(workspace, items, [{ id: 21, duplicateId: 101 }])).toBe(true)
    expect(workspace.apply).toHaveBeenNthCalledWith(3, {
      type: 'duplicateGridItems',
      itemIds: [21],
      duplicateIds: [101],
      source: 'aoiComparison.21.workspace',
    })
  })

  it('commits a group move as one atomic updateLayout command', () => {
    const workspace = createWorkspacePort()
    const a = createGridItem('aoiComparison', { type: 'aoiComparison', id: 21 })
    const b = createGridItem('aoiComparison', { type: 'aoiComparison', id: 22 })
    const items = [a, b]

    expect(
      commitGridItemGroupMove(workspace, items, [
        { id: 21, x: 7, y: 5 },
        { id: 22, x: 9, y: 5 },
      ])
    ).toBe(true)
    // One bulk command (single undo step), not one command per item.
    expect(workspace.apply).toHaveBeenCalledTimes(1)
    expect(workspace.apply).toHaveBeenCalledWith({
      type: 'updateLayout',
      updates: [
        { itemId: 21, layout: { x: 7, y: 5 } },
        { itemId: 22, layout: { x: 9, y: 5 } },
      ],
      source: 'aoiComparison.21.workspace',
    })
  })

  it('group move drops commits for items that no longer exist', () => {
    const workspace = createWorkspacePort()
    const a = createGridItem('aoiComparison', { type: 'aoiComparison', id: 21 })

    expect(
      commitGridItemGroupMove(workspace, [a], [
        { id: 21, x: 1, y: 1 },
        { id: 999, x: 2, y: 2 },
      ])
    ).toBe(true)
    expect(workspace.apply).toHaveBeenCalledWith({
      type: 'updateLayout',
      updates: [{ itemId: 21, layout: { x: 1, y: 1 } }],
      source: 'aoiComparison.21.workspace',
    })
  })

  it('duplicates a multi-selection as one command, carrying the copy ids', () => {
    const workspace = createWorkspacePort()
    const a = createGridItem('aoiComparison', { type: 'aoiComparison', id: 21 })
    const b = createGridItem('aoiComparison', { type: 'aoiComparison', id: 22 })

    expect(
      commitGridItemsDuplication(workspace, [a, b], [
        { id: 21, duplicateId: 101 },
        { id: 22, duplicateId: 102 },
        { id: 999, duplicateId: 103 },
      ])
    ).toBe(true)
    expect(workspace.apply).toHaveBeenCalledWith({
      type: 'duplicateGridItems',
      itemIds: [21, 22],
      duplicateIds: [101, 102],
      source: 'aoiComparison.21.workspace',
    })
  })

  it('returns false when the target item is missing', () => {
    const workspace = createWorkspacePort()

    expect(
      commitGridItemResize(workspace, [], gridConfig, {
        id: 999,
        x: 0,
        y: 0,
        w: 5,
        h: 5,
      })
    ).toBe(false)
    expect(commitGridItemsRemoval(workspace, [], [999])).toBe(false)
    expect(commitGridItemsDuplication(workspace, [], [{ id: 999, duplicateId: 1 }])).toBe(false)

    expect(workspace.apply).not.toHaveBeenCalled()
  })
})
