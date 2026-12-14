import type { WorkspaceCommandChain } from './types'
import type { StepNote } from '$lib/data/library/stepLog'

/**
 * Byte budget for the payloads the undo history stores (estimated, see
 * estimatePayloadBytes). Past it the oldest chains are dropped, never the newest.
 */
export const UNDO_BYTE_BUDGET = 256 * 1024 * 1024

/** Edits to the same settings or layout closer together than this are one undo step. */
const COALESCE_WINDOW_MS = 1000

function createWorkspaceHistoryError(message: string): Error {
  const error = new Error(message)
  error.name = 'WorkspaceHistoryError'
  return error
}

/** Where a step was made: in Prepare (a library dialog open) or on the workspace. */
export type Surface = 'prepare' | 'workspace'

/**
 * One undo step: a root command and its children, undone and redone
 * together, with the surface it was made on and, for a library's step, its
 * note (name and landing). Prepare steps on top of the stack form a run.
 */
export interface CommandChainEntry {
  readonly chainId: number
  readonly commands: Array<{
    original: WorkspaceCommandChain
    reverse: WorkspaceCommandChain
  }>
  readonly surface: Surface
  readonly note: StepNote | null
}

/**
 * Cheap, deterministic size estimate of a stored payload in bytes: typed
 * arrays and buffers by byteLength, strings by length times two, numbers 8,
 * booleans 4, plain objects and arrays recursively (object keys count as
 * strings). An object reached twice is counted once.
 */
export function estimatePayloadBytes(value: unknown, seen: Set<object> = new Set()): number {
  if (typeof value === 'string') return value.length * 2
  if (typeof value === 'number') return 8
  if (typeof value === 'boolean') return 4
  if (typeof value !== 'object' || value === null) return 0
  if (seen.has(value)) return 0
  seen.add(value)
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value.byteLength
  let bytes = 0
  if (Array.isArray(value)) {
    for (const item of value) bytes += estimatePayloadBytes(item, seen)
    return bytes
  }
  if (value instanceof Map) {
    for (const [key, item] of value) {
      bytes += estimatePayloadBytes(key, seen) + estimatePayloadBytes(item, seen)
    }
    return bytes
  }
  if (value instanceof Set) {
    for (const item of value) bytes += estimatePayloadBytes(item, seen)
    return bytes
  }
  for (const [key, item] of Object.entries(value)) {
    bytes += key.length * 2 + estimatePayloadBytes(item, seen)
  }
  return bytes
}

/** Estimated bytes one chain holds: every original and reverse command. */
function chainBytes(chain: CommandChainEntry): number {
  const seen = new Set<object>()
  let bytes = 0
  for (const { original, reverse } of chain.commands) {
    bytes += estimatePayloadBytes(original, seen) + estimatePayloadBytes(reverse, seen)
  }
  return bytes
}

/**
 * Type, items and keys of a lone settings or layout edit; null for anything
 * else (an outline edit is a step of its own: the AOI stage merges a run of nudges itself).
 */
function editSignature(chain: CommandChainEntry): string | null {
  if (chain.commands.length !== 1) return null
  const command = chain.commands[0].original
  if (command.type === 'updateSettings') {
    return `settings ${command.updates
      .map(({ itemId, settings }) => `${itemId}:${Object.keys(settings).sort()}`)
      .join('|')}`
  }
  // Arrow-key nudges: a quick run of them is one move.
  if (command.type === 'updateLayout') {
    return `layout ${command.updates
      .map(({ itemId, layout }) => `${itemId}:${Object.keys(layout).sort()}`)
      .join('|')}`
  }
  return null
}

export class UndoRedoStateStore {
  /** Estimated payload bytes the undo history may hold. */
  private readonly byteBudget: number

  constructor(byteBudget: number = UNDO_BYTE_BUDGET) {
    this.byteBudget = byteBudget
  }

  // --- Core Reactive State ---
  // `$state.raw`: the stacks are only ever reassigned immutably, and chain
  // entries can carry large command payloads (event buffers, AOI tables) —
  // deep-proxying them buys nothing.
  undoStack = $state.raw<CommandChainEntry[]>([])
  redoStack = $state.raw<CommandChainEntry[]>([])
  pendingChain = $state.raw<CommandChainEntry | null>(null)
  // Newest chain dropped by the byte budget: the history's floor once trimmed.
  private trimmedBase = $state<number | null>(null)
  private savedHead = $state<number | null>(null)
  // The top chain while it may still absorb the next keystroke's edit.
  private openEdit: { signature: string; at: number } | null = null
  // Estimated payload bytes per chain, computed once when the chain is stored.
  private readonly bytesByChain = new WeakMap<CommandChainEntry, number>()
  // A Prepare run the workspace's Undo took back at once, by its chain now on top of the redo stack: its length.
  private readonly batches = new WeakMap<CommandChainEntry, number>()

  // --- Derived Calculations (Runes) ---
  canUndo = $derived(this.undoStack.length > 0)
  canRedo = $derived(this.redoStack.length > 0)

  /** Identity of the current history position (chain ids are unique). */
  head = $derived(
    this.pendingChain?.chainId ??
      this.undoStack.at(-1)?.chainId ??
      this.trimmedBase
  )
  /** The workspace differs from the last saved (or loaded) position. */
  isDirty = $derived(this.head !== this.savedHead)

  /** The root command of the chain the next undo/redo would replay (labels). */
  lastUndoCommand = $derived(this.undoStack.at(-1)?.commands[0].original ?? null)
  lastRedoCommand = $derived(this.redoStack.at(-1)?.commands[0].original ?? null)
  /** The chain Redo would replay, as its id (null: none). */
  redoHead = $derived(this.redoStack.at(-1)?.chainId ?? null)

  /** The Prepare steps on top of the undo stack (a run): how many. What the byte budget dropped is not counted. */
  undoRun = $derived.by(() => {
    const stack = this.undoStack
    let run = 0
    while (run < stack.length && stack[stack.length - 1 - run].surface === 'prepare') run++
    return run
  })

  /**
   * What the workspace's Redo replays: the run its Undo took back (its
   * length), one workspace step, or none (0) when the top is a Prepare step
   * undone inside Prepare, which only Prepare redoes.
   */
  redoBatch = $derived.by(() => {
    const top = this.redoStack.at(-1)
    if (!top) return 0
    return this.batches.get(top) ?? (top.surface === 'prepare' ? 0 : 1)
  })

  /** The step Prepare's Undo takes: the top of the undo stack while it is a Prepare step. */
  prepareUndo = $derived.by(() => {
    const top = this.undoStack.at(-1)
    return top?.surface === 'prepare' ? top : null
  })

  /** The step Prepare's Redo replays: the top of the redo stack while it is a Prepare step. */
  prepareRedo = $derived.by(() => {
    const top = this.redoStack.at(-1)
    return top?.surface === 'prepare' ? top : null
  })

  // --- Public API Methods ---

  /**
   * Records a command in the undo history with its pre-computed reverse.
   * Groups root commands and their children together into command chains.
   * All commands in a chain will be undone/redone together as an atomic operation.
   *
   * @param original - The command that was just executed
   * @param reverse - The pre-computed reverse command (created BEFORE execution)
   * @param surface - Where a root command was made (a child joins its root's chain)
   * @param note - A library step's note (name and landing), for a root command
   */
  recordCommand(
    original: WorkspaceCommandChain,
    reverse: WorkspaceCommandChain,
    surface: Surface = 'workspace',
    note: StepNote | null = null
  ): void {
    // add 'redo.' as prefix to the source
    const changedOriginalSource = 'redo.' + original.source
    // add 'undo.' as prefix to the reverse source
    const changedReverseSource = 'undo.' + reverse.source

    const originalCommand: WorkspaceCommandChain = {
      ...original,
      source: changedOriginalSource,
    }
    const reverseCommand: WorkspaceCommandChain = {
      ...reverse,
      source: changedReverseSource,
    }

    // Start a new chain if this is a root command
    if (original.isRootCommand) {
      // If there's a pending chain, finalize it first
      if (this.pendingChain) {
        this.push(this.pendingChain)
        this.openEdit = null
      }

      // Start new pending chain with this root command
      this.pendingChain = {
        chainId: original.chainId,
        commands: [{ original: originalCommand, reverse: reverseCommand }],
        surface,
        note,
      }
      this.redoStack = [] // Clear redo stack when new command is recorded
    } else {
      // This is a child command - add it to the pending chain
      if (!this.pendingChain) {
        throw createWorkspaceHistoryError(
          'Child command recorded without a pending chain'
        )
      }

      // Verify it belongs to the current chain
      if (this.pendingChain.chainId !== original.chainId) {
        throw createWorkspaceHistoryError(
          'Child command chainId does not match pending chain'
        )
      }

      // Add to pending chain
      this.pendingChain = {
        ...this.pendingChain,
        commands: [
          ...this.pendingChain.commands,
          { original: originalCommand, reverse: reverseCommand },
        ],
      }
    }
  }

  /**
   * Finalizes the currently pending command chain.
   * Should be called after a root command and all its children have been executed.
   */
  finalizeChain(): void {
    const chain = this.pendingChain
    if (!chain) return
    this.pendingChain = null

    // Typing "5000" is one edit, not four: a quick follow-up to the same
    // settings (or layout) keeps the first reverse and the newest original.
    const signature = editSignature(chain)
    const now = Date.now()
    const top = this.undoStack.at(-1)
    if (
      top &&
      signature !== null &&
      this.openEdit?.signature === signature &&
      now - this.openEdit.at < COALESCE_WINDOW_MS
    ) {
      const merged: CommandChainEntry = {
        chainId: chain.chainId,
        commands: [
          { original: chain.commands[0].original, reverse: top.commands[0].reverse },
        ],
        surface: chain.surface,
        note: chain.note,
      }
      this.undoStack = [...this.undoStack.slice(0, -1), merged]
      this.bytesByChain.set(merged, chainBytes(merged))
    } else {
      this.push(chain)
    }
    this.openEdit = signature === null ? null : { signature, at: now }
  }

  /**
   * Adds a chain, then drops the oldest chains while the stored payloads are
   * over the byte budget. The newest chain is always kept, even alone over it.
   * A coalesced edit adds no chain, so drops none. Pushes only happen with an
   * empty redo stack (a new root command clears it), so the undo stack holds
   * every stored payload here.
   */
  private push(chain: CommandChainEntry): void {
    this.bytesByChain.set(chain, chainBytes(chain))
    const stack = [...this.undoStack, chain]
    let total = 0
    let keepFrom = stack.length - 1
    for (let i = stack.length - 1; i >= 0; i--) {
      total += this.bytesByChain.get(stack[i]) ?? chainBytes(stack[i])
      if (total > this.byteBudget && i < stack.length - 1) break
      keepFrom = i
    }
    if (keepFrom > 0) this.trimmedBase = stack[keepFrom - 1].chainId
    this.undoStack = keepFrom > 0 ? stack.slice(keepFrom) : stack
  }

  /**
   * Undoes the newest `count` chains, newest first, as one replay: every
   * chain's reverse commands, last child first, root last. `batched`: the
   * workspace took back a Prepare run at once, so its Redo replays exactly
   * these chains. Null when there is nothing to undo.
   */
  undo(count = 1, batched = false): WorkspaceCommandChain[] | null {
    // Finalize any pending chain first
    this.finalizeChain()
    const chains = this.transfer('undoStack', count)
    if (chains.length === 0) return null
    if (batched) this.batches.set(chains[chains.length - 1], chains.length)
    return chains.flatMap(chain => chain.commands.slice().reverse().map(pair => pair.reverse))
  }

  /** Redoes the newest `count` undone chains, oldest first, as one replay (root first, children after). Null when there is none. */
  redo(count = 1): WorkspaceCommandChain[] | null {
    const chains = this.transfer('redoStack', count)
    return chains.length === 0 ? null : chains.flatMap(chain => chain.commands.map(pair => pair.original))
  }

  /** Pops up to `count` chains off `from` onto the other stack, in the order taken. */
  private transfer(from: 'undoStack' | 'redoStack', count: number): CommandChainEntry[] {
    const source = this[from]
    const take = Math.min(count, source.length)
    if (take <= 0) return []
    const chains = source.slice(source.length - take).reverse()
    // A moved chain's batch went with the Undo that made it.
    for (const chain of chains) this.batches.delete(chain)
    this.openEdit = null
    this[from] = source.slice(0, source.length - take)
    const to = from === 'undoStack' ? 'redoStack' : 'undoStack'
    this[to] = [...this[to], ...chains]
    return chains
  }

  /** The current position is what was just saved. */
  markSaved(head: number | null): void {
    // Undo must still be able to land on the saved state.
    this.openEdit = null
    this.savedHead = head
  }

  /**
   * Clears all undo/redo history; the cleared state counts as saved.
   * Useful when loading a new file or resetting the workspace.
   */
  clear(): void {
    this.undoStack = []
    this.redoStack = []
    this.pendingChain = null
    this.trimmedBase = null
    this.savedHead = null
    this.openEdit = null
  }
}

