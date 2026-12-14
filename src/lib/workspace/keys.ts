/**
 * Workspace keyboard: which key means what, and whether a key belongs to the
 * workspace at all. Reading the event is pure and lives here; whether a
 * shortcut may RUN is policy, and stays with the state it acts on.
 */

/** Input types a person types text into; every other input (checkbox, range, button) is a control. */
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set(['text', 'search', 'number', 'email', 'url', 'password', 'tel'])

/** Whether a key's target is a field that takes typing: a text-like input, a textarea or editable content. */
export function isTextField(target: object | null): boolean {
  if (target === null) return false
  // `=== true`: a keydown target can be a Document, which has no such flag.
  if ('isContentEditable' in target && target.isContentEditable === true) return true
  if (!('tagName' in target)) return false
  if (target.tagName === 'TEXTAREA') return true
  return target.tagName === 'INPUT' && 'type' in target && typeof target.type === 'string' && TEXT_INPUT_TYPES.has(target.type)
}

/** True when the key belongs to a text field rather than to a shortcut. */
export function isTextEntryTarget(event: KeyboardEvent): boolean {
  return isTextField(event.target)
}

/** What a shortcut is read from: the key and its modifiers. */
export type ShortcutKey = Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

export type WorkspaceShortcut =
  | 'undo'
  | 'redo'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'zoom-fit'
  | 'zoom-selection'
  | 'save'
  | 'save-as'
  | 'duplicate'
  | 'copy-image'
  | 'open'
  | 'select-all'
  | 'previous-stimulus'
  | 'next-stimulus'

/** The shortcut this event is (a Ctrl/Cmd chord, Alt+Up/Down, Shift+1 or Shift+2), or null. */
export function resolveWorkspaceShortcut(
  event: ShortcutKey
): WorkspaceShortcut | null {
  // Shift+1 zooms to fit and Shift+2 to the selection, as in Figma and
  // Miro: the bare-key shortcuts.
  if (event.shiftKey && !(event.ctrlKey || event.metaKey || event.altKey)) {
    if (event.code === 'Digit1') return 'zoom-fit'
    if (event.code === 'Digit2') return 'zoom-selection'
  }
  // Alt+Up/Down steps through the stimuli, like the next row of a list.
  if (event.altKey && !(event.ctrlKey || event.metaKey || event.shiftKey)) {
    if (event.key === 'ArrowUp') return 'previous-stimulus'
    if (event.key === 'ArrowDown') return 'next-stimulus'
    return null
  }
  // AltGr arrives as Ctrl+Alt on Windows: it types a letter (ó, ś), never a chord.
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null
  // `code` for the letters so the chord survives a non-QWERTY layout; `key` for
  // the zoom glyphs, where +/= share one physical key.
  if (event.code === 'KeyZ') return event.shiftKey ? 'redo' : 'undo'
  if (event.code === 'KeyY' && !event.shiftKey) return 'redo'
  if (event.code === 'KeyS') return event.shiftKey ? 'save-as' : 'save'
  if (event.code === 'KeyD' && !event.shiftKey) return 'duplicate'
  if (event.code === 'KeyC' && !event.shiftKey) return 'copy-image'
  if (event.code === 'KeyO' && !event.shiftKey) return 'open'
  if (event.code === 'KeyA' && !event.shiftKey) return 'select-all'
  if (event.key === '+' || event.key === '=') return 'zoom-in'
  if (event.key === '-') return 'zoom-out'
  if (event.key === '0') return 'zoom-reset'
  return null
}

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.userAgent)

/** The key that removes selected plots, as its users see it written. */
export const DELETE_KEY_LABEL = IS_MAC ? '⌫' : 'Delete'

const SHORTCUT_LABELS: Record<WorkspaceShortcut, [mac: string, other: string]> = {
  undo: ['⌘Z', 'Ctrl+Z'],
  redo: ['⇧⌘Z', 'Ctrl+Y'],
  'zoom-in': ['⌘+', 'Ctrl+Plus'],
  'zoom-out': ['⌘-', 'Ctrl+Minus'],
  'zoom-reset': ['⌘0', 'Ctrl+0'],
  'zoom-fit': ['⇧1', 'Shift+1'],
  'zoom-selection': ['⇧2', 'Shift+2'],
  save: ['⌘S', 'Ctrl+S'],
  'save-as': ['⇧⌘S', 'Ctrl+Shift+S'],
  duplicate: ['⌘D', 'Ctrl+D'],
  'copy-image': ['⌘C', 'Ctrl+C'],
  open: ['⌘O', 'Ctrl+O'],
  'select-all': ['⌘A', 'Ctrl+A'],
  'previous-stimulus': ['⌥↑', 'Alt+Up'],
  'next-stimulus': ['⌥↓', 'Alt+Down'],
}

/** A shortcut as this platform writes it (`Ctrl+S`, `⌘S`). */
export function shortcutLabel(shortcut: WorkspaceShortcut): string {
  return SHORTCUT_LABELS[shortcut][IS_MAC ? 0 : 1]
}

/** A control label with its shortcut, in one notation per platform. */
export function withShortcut(label: string, shortcut: WorkspaceShortcut): string {
  return `${label} (${shortcutLabel(shortcut)})`
}
