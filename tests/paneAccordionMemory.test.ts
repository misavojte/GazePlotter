import { describe, expect, it } from 'vitest'
import { readOpenStates, rememberOpenStates } from '$lib/workspace/pane/accordion'

function memoryStorage(initial?: string) {
  let value: string | null = initial ?? null
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next
    },
  }
}

describe('pane section memory', () => {
  it('remembers collapsed sections across a reload', () => {
    const storage = memoryStorage()
    rememberOpenStates({ 'Time range': false, Stimulus: true }, storage)
    expect(readOpenStates(storage)).toEqual({ 'Time range': false, Stimulus: true })
  })

  it('remembers nothing from empty, corrupt or foreign storage', () => {
    expect(readOpenStates(memoryStorage())).toEqual({})
    expect(readOpenStates(memoryStorage('{not json'))).toEqual({})
    expect(readOpenStates(memoryStorage('[1,2]'))).toEqual({})
    expect(readOpenStates(memoryStorage('{"Stimulus":"yes","Method":false}'))).toEqual({ Method: false })
  })

  it('survives blocked storage', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readOpenStates(blocked)).toEqual({})
    expect(() => rememberOpenStates({ Stimulus: false }, blocked)).not.toThrow()
    expect(readOpenStates(null)).toEqual({})
  })
})
