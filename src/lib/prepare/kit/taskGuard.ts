import { escHoldWords } from '$lib/data/library/words'

/**
 * Esc on a running task never throws away what was typed or picked (2.10,
 * kit-wide): while the task holds work, Esc moves focus to its Cancel, the
 * one control that discards it, and the live region says so. The task
 * screen attaches what it holds and how to reach its Cancel; the library's
 * Esc asks here first.
 */
export class TaskGuard {
  #holds: (() => string | null) | null = null
  #focusCancel: (() => void) | null = null
  readonly #say: (text: string) => void

  constructor(say: (text: string) => void) {
    this.#say = say
  }

  /** The open task screen: what it holds in a word ("picks", null: nothing), and its Cancel. Returns the detach. */
  attach(holds: () => string | null, focusCancel: () => void): () => void {
    this.#holds = holds
    this.#focusCancel = focusCancel
    return () => {
      if (this.#holds !== holds) return
      this.#holds = null
      this.#focusCancel = null
    }
  }

  /** Esc on a task: true when it holds work, focus went to its Cancel and the live region said why. */
  hold(): boolean {
    const held = this.#holds?.() ?? null
    if (held === null) return false
    this.#focusCancel?.()
    this.#say(escHoldWords(held))
    return true
  }
}
