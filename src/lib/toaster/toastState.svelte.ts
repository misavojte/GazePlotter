import type { ToastAction, ToastFillingType } from './types'
import { generateUniqueId } from '$lib/shared/uniqueId'

const MAX_VISIBLE_TOASTS = 5
const MAX_MESSAGE_LENGTH = 280
const TOAST_DEDUP_WINDOW_MS = 2000
// About 200 words a minute: a long toast stays until it can be read.
const READING_MS_PER_CHAR = 60

function normalizeToastMessage(message: string): string {
  const singleLine = message.replace(/\s+/g, ' ').trim()
  if (singleLine.length <= MAX_MESSAGE_LENGTH) {
    return singleLine
  }

  return `${singleLine.slice(0, MAX_MESSAGE_LENGTH - 3)}...`
}

function pruneExpiredToastTimes(
  recentToastTimes: Map<string, number>,
  now: number
): void {
  for (const [key, lastShownAt] of recentToastTimes) {
    if (now - lastShownAt >= TOAST_DEDUP_WINDOW_MS) {
      recentToastTimes.delete(key)
    }
  }
}

export class ToastState {
  current = $state<ToastFillingType[]>([])
  /** A CSS length that lifts the toasts above a host's bottom chrome (a dialog footer on a phone); null: the page's own offset. */
  lift = $state<string | null>(null)
  private readonly recentToastTimes = new Map<string, number>()

  add(toast: ToastFillingType): void {
    const message = normalizeToastMessage(toast.message)
    const normalizedToast = {
      ...toast,
      message,
      duration:
        toast.duration === null
          ? null
          : Math.max(toast.duration, message.length * READING_MS_PER_CHAR),
    }

    if (normalizedToast.message.length === 0) return

    const now = Date.now()
    pruneExpiredToastTimes(this.recentToastTimes, now)
    const dedupeKey = [
      normalizedToast.type,
      normalizedToast.message,
    ].join(':')
    const lastShownAt = this.recentToastTimes.get(dedupeKey)

    if (
      typeof lastShownAt === 'number' &&
      now - lastShownAt < TOAST_DEDUP_WINDOW_MS
    ) {
      return
    }

    this.recentToastTimes.set(dedupeKey, now)
    this.current = [
      ...this.current.slice(-(MAX_VISIBLE_TOASTS - 1)),
      normalizedToast,
    ]
  }

  remove(id: number): void {
    this.current = this.current.filter(t => t.id !== id)
  }

  /** Shows a toast; its id, so the caller can take it away (an Undo that reverses its step). */
  private show(
    type: ToastFillingType['type'],
    message: string,
    duration: number,
    action?: ToastAction
  ): number {
    const id = generateUniqueId()
    this.add({ id, message, type, duration, action })
    return id
  }

  addError(message: string, action?: ToastAction): void {
    this.show('error', message, 8000, action)
  }

  addSuccess(message: string, action?: ToastAction): number {
    return this.show('success', message, 4000, action)
  }

  addWarning(message: string, action?: ToastAction): number {
    return this.show('warning', message, 12000, action)
  }

  addInfo(message: string, action?: ToastAction): number {
    return this.show('info', message, 8000, action)
  }

  /** Puts text on the clipboard, then says whether that worked. */
  copy(text: string): void {
    // Called at once, inside the click (Safari only lets a page write the clipboard there);
    // a browser without a clipboard throws, and says so the same way.
    let written: Promise<void>
    try {
      written = navigator.clipboard.writeText(text)
    } catch (error) {
      written = Promise.reject(error)
    }
    written.then(
      () => this.addSuccess('Details copied, ready to paste'),
      () => this.addWarning('Could not copy to the clipboard')
    )
  }

  /** The Copy details action under a short toast; the text is built when clicked. */
  details(text: () => string): ToastAction {
    return { label: 'Copy details', onAction: () => this.copy(text()) }
  }

  clear(): void {
    this.current = []
    this.recentToastTimes.clear()
  }
}
