import type { WorkspaceCommandChain } from './types'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { isHistoryCommand } from './utils'
import { GridState } from '$lib/workspace/grid'
import {
  createWorkspaceCommandRegistry,
  type WorkspaceCommandRegistryErrorContext,
} from './registry'
import { UndoRedoStateStore, type Surface } from './undoRedoState.svelte'
import type { StepNote } from '$lib/data/library/stepLog'
import { getSuccessLabel } from './labels'

/**
 * Creates a command handler for workspace changes with integrated undo/redo support.
 *
 * This handler centralizes all data and settings mutations, ensuring:
 * - All changes go through a single point
 * - Automatic redraw propagation after data changes
 * - Consistent error handling
 * - Full undo/redo functionality through command reversal
 *
 * @param gridStore - The grid store instance
 * @param onSuccess - Callback for successful operations
 * @returns Object containing the handler function and undo/redo service
 */
export function createCommandHandler(
  gridStore: GridState,
  engine: DataEngine,
  history: UndoRedoStateStore,
  onSuccess: (message: string, command: WorkspaceCommandChain) => void,
  onWorkspaceCommandChain: (command: WorkspaceCommandChain) => void,
  onRegistryError?: (
    error: unknown,
    context: WorkspaceCommandRegistryErrorContext
  ) => void
) {
  const commandRegistry = createWorkspaceCommandRegistry(
    gridStore,
    engine,
    onRegistryError
  )

  const isNormalRootCommand = (
    command: WorkspaceCommandChain,
    isUndoRedoOperation: boolean
  ) => command.isRootCommand && !isUndoRedoOperation

  const shouldShowSuccessToast = (
    command: WorkspaceCommandChain,
    isUndoRedoOperation: boolean
  ) => {
    if (!isNormalRootCommand(command, isUndoRedoOperation)) return false

    // Ignore layout updates as they are frequent and don't need notifications
    if (command.type === 'updateLayout' || command.type === 'setLayoutState') {
      return false
    }

    // Ignore updateSettings unless it's clearly user-triggered from a modal.
    if (command.type === 'updateSettings') {
      return command.source.endsWith('.modal')
    }

    // The upload pipeline toasts its own, more specific outcome (how many
    // files attached, which stimuli had media replaced).
    if (command.source.startsWith('ingest.')) return false

    // Edits made in Prepare show themselves there, in the list or on the
    // picture, and each is one undo step in the tab row.
    if (command.source.startsWith('prepare.')) return false
    if (command.type === 'track.put' || command.type === 'track.edit') return false

    return true
  }

  /**
   * Runs one command. A new command (not an undo or redo replay) is recorded
   * with its reverse first; `surface` and `note` name a root's history entry
   * (where it was made, a library step's note), children join its chain.
   */
  function handleCommand(
    command: WorkspaceCommandChain,
    surface: Surface = 'workspace',
    note: StepNote | null = null
  ): void {
    const isUndoRedoOperation = isHistoryCommand(command.source)
    let reverseCommand: ReturnType<typeof commandRegistry.reverse> = null

    const refused = commandRegistry.refusal(command)
    if (refused) throw new Error(refused)

    if (!isUndoRedoOperation) {
      // Create reverse command BEFORE executing (to capture current state)
      // For ALL commands (root and children) unless we're in undo/redo mode.
      // No inverse -> no execution: refusing the mutation outright is
      // simpler and safer than applying a change that could never be
      // undone. The registry already reported the underlying cause.
      reverseCommand = commandRegistry.reverse(command)
      if (!reverseCommand) {
        throw new Error(
          `Command '${command.type}' was rejected because its undo state could not be captured.`
        )
      }

      // Record the command BEFORE executing so it appears in correct order
      // (root first, then children)
      history.recordCommand(command, reverseCommand, surface, note)
    }

    commandRegistry.execute(command, {
      isUndoRedoOperation,
      dispatch: child => handleCommand(child),
    })

    // Finalize the command chain if this is a root command
    // This groups the root + all children together as an atomic operation
    if (isNormalRootCommand(command, isUndoRedoOperation)) {
      history.finalizeChain()
    }

    if (shouldShowSuccessToast(command, isUndoRedoOperation)) {
      const message = getSuccessLabel(command, reverseCommand)
      if (message) onSuccess(message, command)
    }

    // Notify listeners about the command
    onWorkspaceCommandChain(command)
  }
  return handleCommand
}
