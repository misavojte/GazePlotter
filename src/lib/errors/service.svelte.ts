import { generateUniqueId } from '$lib/shared/uniqueId'
import type { ToastState } from '$lib/toaster/toastState.svelte'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { formatFileSize } from '$lib/shared/format'

type ErrorOrigin =
  | 'workspace'
  | 'ingest'
  | 'export'
  | 'bootstrap'
  | 'modal'
  | 'plot'
  | 'survey'
type ErrorSeverity = 'recoverable' | 'fatal-load'

export type ErrorInput = {
  origin: ErrorOrigin
  severity: ErrorSeverity
  userMessage: string
  cause: unknown
  context?: Record<string, unknown>
}

export type ErrorRecord = {
  id: number
  createdAt: string
  origin: ErrorOrigin
  severity: ErrorSeverity
  userMessage: string
  debugMessage: string
  stack?: string
  context?: Record<string, unknown>
}

export function getDebugMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message.trim().length > 0) {
    return cause.message
  }

  if (typeof cause === 'string' && cause.trim().length > 0) {
    return cause
  }

  if (
    typeof cause === 'object' &&
    cause !== null &&
    'message' in cause &&
    typeof cause.message === 'string' &&
    cause.message.trim().length > 0
  ) {
    return cause.message
  }

  try {
    const serialized = JSON.stringify(cause)
    if (serialized && serialized !== '{}') return serialized
  } catch {
    // Fall back to the supplied message when the value is not serializable.
  }

  return fallback
}

function getStack(cause: unknown): string | undefined {
  if (cause instanceof Error && typeof cause.stack === 'string') {
    return cause.stack
  }

  if (
    typeof cause === 'object' &&
    cause !== null &&
    'stack' in cause &&
    typeof cause.stack === 'string'
  ) {
    return cause.stack
  }

  return undefined
}

/** The browser's JavaScript heap, where it says (Chromium only). */
function heapText(): string | null {
  const memory: unknown = typeof performance === 'undefined' ? undefined : Reflect.get(performance, 'memory')
  if (typeof memory !== 'object' || memory === null) return null
  const used: unknown = Reflect.get(memory, 'usedJSHeapSize')
  const limit: unknown = Reflect.get(memory, 'jsHeapSizeLimit')
  if (typeof used !== 'number' || typeof limit !== 'number' || limit <= 0) return null
  return `${formatFileSize(used)} of ${formatFileSize(limit)}`
}

/**
 * An error as plain text for a problem report: what the person saw, what the
 * code saw, where, and the app and browser it happened in.
 */
export function errorDetailsText(
  record: ErrorRecord,
  environment: { version: string; userAgent: string; heap: string | null }
): string {
  const lines = [
    `GazePlotter ${environment.version}`,
    `Browser: ${environment.userAgent}`,
    ...(environment.heap ? [`Memory in use: ${environment.heap}`] : []),
    `Time: ${record.createdAt}`,
    `Error ID: ${record.id} (${record.origin}, ${record.severity})`,
    `Message: ${record.userMessage}`,
    ...(record.debugMessage !== record.userMessage ? [`Detail: ${record.debugMessage}`] : []),
  ]
  if (record.context) lines.push('', 'Context:', JSON.stringify(record.context, null, 2))
  if (record.stack) lines.push('', 'Stack:', record.stack)
  return `${lines.join('\n')}\n`
}

export class ErrorService {
  fatalLoad = $state<ErrorRecord | null>(null)

  constructor(
    private readonly toastState: Pick<ToastState, 'addError' | 'copy' | 'details'>
  ) {}

  /** Puts the error's details on the clipboard, for a problem report. */
  copyDetails(record: ErrorRecord): void {
    this.toastState.copy(this.detailsText(record))
  }

  /** Built when asked: the heap reading is of that moment. */
  private detailsText(record: ErrorRecord): string {
    return errorDetailsText(record, {
      version: GAZEPLOTTER_VERSION,
      userAgent: typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent,
      heap: heapText(),
    })
  }

  report(input: ErrorInput): ErrorRecord {
    const fallback = 'Unexpected error'
    const record: ErrorRecord = {
      id: generateUniqueId(),
      createdAt: new Date().toISOString(),
      origin: input.origin,
      severity: input.severity,
      userMessage: input.userMessage,
      debugMessage: getDebugMessage(input.cause, fallback),
      stack: getStack(input.cause),
      context: input.context,
    }

    console.groupCollapsed(
      `[${record.origin}] ${record.severity}: ${record.userMessage}`
    )
    console.error('Debug message:', record.debugMessage)
    if (record.context) {
      console.error('Context:', record.context)
    }
    console.error('Cause:', input.cause)
    if (record.stack) {
      console.error('Stack:', record.stack)
    }
    console.groupEnd()

    this.toastState.addError(record.userMessage, this.toastState.details(() => this.detailsText(record)))

    if (record.severity === 'fatal-load') {
      this.fatalLoad = record
    }

    return record
  }

  clearFatalLoad(): void {
    this.fatalLoad = null
  }
}
