import { describe, expect, it } from 'vitest'
import { takesKey, type KeyPlace } from '../src/lib/prepare/aoi-library/keys'

const VIDEO_KEYS = ['k', 'K', 'h', 'H', 'Delete', 'Backspace']

describe('takesKey', () => {
  it('takes every key on the picture', () => {
    for (const key of [...VIDEO_KEYS, ' ', 'Enter', 'Tab', 'ArrowLeft', 'Home']) expect(takesKey('picture', key)).toBe(true)
  })

  it('takes nothing in a text field or a control outside the video bar', () => {
    for (const place of ['text', 'control'] satisfies KeyPlace[]) {
      for (const key of [...VIDEO_KEYS, ' ', 'Enter', 'ArrowLeft']) expect(takesKey(place, key)).toBe(false)
    }
  })

  it('takes K, H and Delete from any control in the video bar', () => {
    for (const place of ['bar-button', 'bar-control'] satisfies KeyPlace[]) {
      for (const key of VIDEO_KEYS) expect(takesKey(place, key)).toBe(true)
    }
  })

  it('leaves Space and Enter to a focused button, so it is pressed once', () => {
    expect(takesKey('bar-button', ' ')).toBe(false)
    expect(takesKey('bar-button', 'Enter')).toBe(false)
    expect(takesKey('bar-control', ' ')).toBe(true)
  })

  it('leaves arrows, Home, End and Tab to the bar control that has focus', () => {
    for (const place of ['bar-button', 'bar-control'] satisfies KeyPlace[]) {
      for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab']) expect(takesKey(place, key)).toBe(false)
    }
  })
})
