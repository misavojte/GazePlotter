import { describe, expect, it } from 'vitest'
import { plainClone } from '../src/lib/shared/plainClone'

describe('plainClone', () => {
  it('deep-copies a proxied object with nested arrays', () => {
    const source = { a: [{ b: 1 }, [2, 3]] }
    const proxy = new Proxy(source, {})
    const copy = plainClone(proxy)
    expect(copy).toEqual(source)
    expect(copy.a[0]).not.toBe(source.a[0])
    expect(copy.a[1]).not.toBe(source.a[1])
  })

  it('drops undefined fields', () => {
    expect(plainClone({ a: 1, b: undefined })).toStrictEqual({ a: 1 })
  })
})
