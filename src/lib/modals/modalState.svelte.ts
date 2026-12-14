import type { Component } from 'svelte'
import type { ModalDefinition, ModalProps, ModalResult } from './defineModal'

type AnyModalDefinition = ModalDefinition<Component<any>, unknown>

export type ModalStackEntry = {
  id: number
  definition: AnyModalDefinition
  props: Record<string, unknown>
  resolve: (value: unknown | null) => void
  /** The content's first claim on Escape (`ModalEntryControls.setEscape`): true when it used the key. */
  escape: ((target: EventTarget | null) => boolean) | null
}

export class ModalState {
  // Replaced whole on every change, never edited in place: no deep proxy over dialogs and their props.
  stack = $state.raw<ModalStackEntry[]>([])
  activeModal = $derived(this.stack.at(-1) ?? null)
  private nextEntryId = 0

  /** Undo, redo and save are the workspace's: no dialog in front, or one
   *  that keeps them (a library). */
  get blocksShortcuts(): boolean {
    return this.activeModal !== null && !this.activeModal.definition.keepsShortcuts
  }

  /**
   * A dialog of its own: it replaces every dialog open, each of which
   * resolves null. For what a person opens from the workspace.
   */
  open<TDefinition extends ModalDefinition<Component<any>, any>>(
    definition: TDefinition,
    props: ModalProps<TDefinition>
  ): Promise<ModalResult<TDefinition> | null> {
    return new Promise<ModalResult<TDefinition> | null>(resolve => {
      const previousStack = [...this.stack]
      const nextEntry = this.createEntry(definition, props, value =>
        resolve(value as ModalResult<TDefinition> | null)
      )

      this.stack = [nextEntry]

      for (const entry of previousStack) {
        entry.resolve(null)
      }
    })
  }

  /**
   * A dialog over the one in front (a question asked mid-way, a library
   * opened from another): closing it returns to that dialog as it was.
   */
  push<TDefinition extends ModalDefinition<Component<any>, any>>(
    definition: TDefinition,
    props: ModalProps<TDefinition>
  ): Promise<ModalResult<TDefinition> | null> {
    return new Promise<ModalResult<TDefinition> | null>(resolve => {
      const nextEntry = this.createEntry(definition, props, value =>
        resolve(value as ModalResult<TDefinition> | null)
      )

      this.stack = [...this.stack, nextEntry]
    })
  }

  finish<TResult>(value: TResult): void {
    const activeModal = this.activeModal
    if (!activeModal) return

    this.stack = this.stack.slice(0, -1)
    activeModal.resolve(value)
  }

  /** Closes the front dialog (Close, Esc, Back): it resolves null. Nothing keeps a dialog open. */
  close(): void {
    this.finish(null)
  }

  /** Keeps the first `depth` dialogs and closes the rest, front first; each resolves null. */
  closeAbove(depth: number): void {
    const popped = this.stack.slice(Math.max(0, depth)).reverse()
    if (popped.length === 0) return
    this.stack = this.stack.slice(0, Math.max(0, depth))
    for (const entry of popped) {
      entry.resolve(null)
    }
  }

  private createEntry<TDefinition extends ModalDefinition<Component<any>, any>>(
    definition: TDefinition,
    props: ModalProps<TDefinition>,
    resolve: (value: unknown | null) => void
  ): ModalStackEntry {
    return {
      id: ++this.nextEntryId,
      definition: definition as AnyModalDefinition,
      props: props as Record<string, unknown>,
      resolve,
      escape: null,
    }
  }
}
