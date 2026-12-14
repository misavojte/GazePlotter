import type { AllGridTypes } from '..'
import type {
  DuplicateGridItemsCommand,
  RemoveGridItemsCommand,
  UpdateLayoutCommand,
} from '$lib/workspace/commands'
import { createCommandSourcePlotPattern } from '$lib/workspace/commands/utils'
import type { GridConfig, GridItemPosition } from './types'
import type { GridState } from './gridState.svelte'
import { generateUniqueId } from '$lib/shared/uniqueId'

// Narrowed by COMMAND: `apply` accepts the whole union, so naming the members
// here is what still stops this layer reaching for the rest of it. A full
// WorkspaceCommandBus satisfies this.
type WorkspaceGridCommands = {
  apply: (
    command: UpdateLayoutCommand | RemoveGridItemsCommand | DuplicateGridItemsCommand
  ) => boolean
}

type GridItemIdentity = Pick<AllGridTypes, 'id' | 'type'>
type GridItemMinimum = Pick<AllGridTypes, 'min'>

export type GridMoveCommit = { id: number; x: number; y: number }
export type GridResizeCommit = GridItemPosition
export type GridDuplicationCommit = { id: number; duplicateId: number }

function findGridItem(
  items: AllGridTypes[],
  itemId: number
): AllGridTypes | undefined {
  return items.find(item => item.id === itemId)
}

export function getGridItemCommandSource(item: GridItemIdentity): string {
  return createCommandSourcePlotPattern(item, 'workspace')
}

export function getGridItemMinimumSize(
  item: GridItemMinimum,
  gridConfig: GridConfig
): { w: number; h: number } {
  return {
    w: Math.max(gridConfig.minWidth, item.min?.w ?? gridConfig.minWidth),
    h: Math.max(gridConfig.minHeight, item.min?.h ?? gridConfig.minHeight),
  }
}

export function commitGridItemGroupMove(
  workspace: WorkspaceGridCommands,
  items: AllGridTypes[],
  commits: GridMoveCommit[]
): boolean {
  // Keep only commits that still map to a live item; build one atomic
  // layout command so the whole group moves (and undoes) in one step.
  const updates = commits
    .filter(commit => items.some(item => item.id === commit.id))
    .map(commit => ({
      itemId: commit.id,
      layout: { x: commit.x, y: commit.y },
    }))
  if (updates.length === 0) return false

  const anchor = findGridItem(items, commits[0].id) ?? items[0]
  return workspace.apply({
    type: 'updateLayout',
    updates,
    source: getGridItemCommandSource(anchor),
  })
}

export function commitGridItemResize(
  workspace: WorkspaceGridCommands,
  items: AllGridTypes[],
  gridConfig: GridConfig,
  commit: GridResizeCommit
): boolean {
  const item = findGridItem(items, commit.id)
  if (!item) return false

  const min = getGridItemMinimumSize(item, gridConfig)

  // Resizing from a TL/TR/BL corner anchors the opposite edge and moves
  // x/y as the opposite dimension shrinks. Persist the new position along
  // with the new size; committing only w/h would leave the item anchored
  // to its original top-left on the grid.
  return workspace.apply({
    type: 'updateLayout',
    updates: [
      {
        itemId: item.id,
        layout: {
          // Negative is fine: the layout command shifts everything back.
          x: commit.x,
          y: commit.y,
          w: Math.max(min.w, commit.w),
          h: Math.max(min.h, commit.h),
        },
      },
    ],
    source: getGridItemCommandSource(item),
  })
}

// Removal and duplication act on a set (one item or a multi-selection), each
// as one undo step.
export function commitGridItemsRemoval(
  workspace: WorkspaceGridCommands,
  items: AllGridTypes[],
  ids: number[]
): boolean {
  const live = ids.filter(id => findGridItem(items, id))
  if (live.length === 0) return false
  return workspace.apply({
    type: 'removeGridItems',
    itemIds: live,
    source: getGridItemCommandSource(findGridItem(items, live[0])!),
  })
}

// The caller brings the copies' ids so it can select them.
export function commitGridItemsDuplication(
  workspace: WorkspaceGridCommands,
  items: AllGridTypes[],
  commits: GridDuplicationCommit[]
): boolean {
  const live = commits.filter(commit => findGridItem(items, commit.id))
  if (live.length === 0) return false
  return workspace.apply({
    type: 'duplicateGridItems',
    itemIds: live.map(commit => commit.id),
    duplicateIds: live.map(commit => commit.duplicateId),
    source: getGridItemCommandSource(findGridItem(items, live[0].id)!),
  })
}

/**
 * Duplicate a set (one plot or the selection) in one step; the copies become
 * the selection. The copies land next to the originals, in one free area
 * keeping their arrangement; a lone copy also opens its pane where the pane
 * opens on selection (`openPane`).
 */
export function duplicateGridItems(
  workspace: WorkspaceGridCommands,
  grid: GridState,
  ids: number[],
  openPane: boolean
): void {
  const commits = ids.map(id => ({ id, duplicateId: generateUniqueId() }))
  if (!commitGridItemsDuplication(workspace, grid.items, commits)) return
  grid.setSelection(commits.map(commit => commit.duplicateId))
  if (commits.length === 1 && openPane) grid.openPane(commits[0].duplicateId)
}
