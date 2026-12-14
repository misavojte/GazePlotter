import { describe, expect, it } from 'vitest'
import {
  isTextEntryTarget,
  resolveWorkspaceShortcut,
} from '$lib/workspace/keys'

function key(init: {
  code?: string
  key?: string
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  target?: unknown
}): KeyboardEvent {
  return {
    code: init.code ?? '',
    key: init.key ?? '',
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    target: init.target ?? null,
  } as unknown as KeyboardEvent
}

describe('resolveWorkspaceShortcut', () => {
  it('claims nothing without Ctrl/Cmd, so bare typing never reaches the workspace', () => {
    expect(resolveWorkspaceShortcut(key({ code: 'KeyZ' }))).toBeNull()
    expect(resolveWorkspaceShortcut(key({ key: '0' }))).toBeNull()
    expect(resolveWorkspaceShortcut(key({ key: '-' }))).toBeNull()
  })

  it('claims nothing with AltGr (Ctrl+Alt on Windows), so typing ó or ś stays text', () => {
    expect(resolveWorkspaceShortcut(key({ code: 'KeyO', ctrlKey: true, altKey: true }))).toBeNull()
    expect(resolveWorkspaceShortcut(key({ code: 'KeyS', ctrlKey: true, altKey: true }))).toBeNull()
  })

  it('maps the history chords, with Shift+Z as redo', () => {
    expect(resolveWorkspaceShortcut(key({ code: 'KeyZ', ctrlKey: true }))).toBe(
      'undo'
    )
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyZ', ctrlKey: true, shiftKey: true }))
    ).toBe('redo')
    expect(resolveWorkspaceShortcut(key({ code: 'KeyY', ctrlKey: true }))).toBe(
      'redo'
    )
    // Cmd on macOS is the same chord.
    expect(resolveWorkspaceShortcut(key({ code: 'KeyZ', metaKey: true }))).toBe(
      'undo'
    )
  })

  it('leaves Ctrl+Shift+Y unclaimed', () => {
    expect(
      resolveWorkspaceShortcut(
        key({ code: 'KeyY', key: 'Y', ctrlKey: true, shiftKey: true })
      )
    ).toBeNull()
  })

  it('maps the zoom chords, treating + and = as one key', () => {
    expect(resolveWorkspaceShortcut(key({ key: '+', ctrlKey: true }))).toBe(
      'zoom-in'
    )
    expect(resolveWorkspaceShortcut(key({ key: '=', ctrlKey: true }))).toBe(
      'zoom-in'
    )
    expect(resolveWorkspaceShortcut(key({ key: '-', ctrlKey: true }))).toBe(
      'zoom-out'
    )
    expect(resolveWorkspaceShortcut(key({ key: '0', ctrlKey: true }))).toBe(
      'zoom-reset'
    )
  })

  it('claims Ctrl+S as save and Ctrl+Shift+S as save as', () => {
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyS', key: 's', ctrlKey: true }))
    ).toBe('save')
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyS', key: 'S', ctrlKey: true, shiftKey: true }))
    ).toBe('save-as')
  })

  it('claims Ctrl+D as duplicate, not Ctrl+Shift+D', () => {
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyD', key: 'd', ctrlKey: true }))
    ).toBe('duplicate')
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyD', key: 'D', ctrlKey: true, shiftKey: true }))
    ).toBeNull()
  })

  it('claims Ctrl+O as open', () => {
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyO', key: 'o', ctrlKey: true }))
    ).toBe('open')
  })

  it('claims Ctrl+C as copying the plot as an image', () => {
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyC', key: 'c', ctrlKey: true }))
    ).toBe('copy-image')
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyC', key: 'C', ctrlKey: true, shiftKey: true }))
    ).toBeNull()
  })

  it('claims Ctrl+A as select all', () => {
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyA', key: 'a', ctrlKey: true }))
    ).toBe('select-all')
  })

  it('claims Alt+Up/Down as stepping the stimulus, and no other Alt arrow', () => {
    expect(
      resolveWorkspaceShortcut(key({ key: 'ArrowUp', altKey: true }))
    ).toBe('previous-stimulus')
    expect(
      resolveWorkspaceShortcut(key({ key: 'ArrowDown', altKey: true }))
    ).toBe('next-stimulus')
    expect(
      resolveWorkspaceShortcut(key({ key: 'ArrowLeft', altKey: true }))
    ).toBeNull()
    expect(
      resolveWorkspaceShortcut(key({ key: 'ArrowDown', altKey: true, shiftKey: true }))
    ).toBeNull()
    expect(resolveWorkspaceShortcut(key({ key: 'ArrowDown' }))).toBeNull()
  })

  it('claims nothing for an unrelated Ctrl chord', () => {
    expect(
      resolveWorkspaceShortcut(key({ code: 'KeyP', key: 'p', ctrlKey: true }))
    ).toBeNull()
  })
})

describe('isTextEntryTarget', () => {
  it('claims the fields that take typing and nothing else', () => {
    for (const type of ['text', 'search', 'number', 'email', 'url', 'password']) {
      expect(isTextEntryTarget(key({ target: { tagName: 'INPUT', type } }))).toBe(true)
    }
    expect(isTextEntryTarget(key({ target: { tagName: 'TEXTAREA' } }))).toBe(true)
    // A checkbox, a slider or a button is a control: the shortcut is the workspace's.
    for (const type of ['checkbox', 'radio', 'range', 'button', 'color']) {
      expect(isTextEntryTarget(key({ target: { tagName: 'INPUT', type } }))).toBe(false)
    }
    expect(isTextEntryTarget(key({ target: { tagName: 'SELECT' } }))).toBe(false)
    expect(isTextEntryTarget(key({ target: { tagName: 'CANVAS' } }))).toBe(false)
    expect(
      isTextEntryTarget(key({ target: { tagName: 'DIV', isContentEditable: true } }))
    ).toBe(true)
    expect(isTextEntryTarget(key({ target: null }))).toBe(false)
  })

  it('reads only what has focus, never what the field holds: an empty Find box is a text field too', () => {
    expect(isTextEntryTarget(key({ target: { tagName: 'INPUT', type: 'search', value: '' } }))).toBe(true)
    expect(isTextEntryTarget(key({ target: { tagName: 'INPUT', type: 'text', value: 'Shelf' } }))).toBe(true)
    expect(isTextEntryTarget(key({ target: { tagName: 'INPUT', type: 'number', value: '' } }))).toBe(true)
  })
})
