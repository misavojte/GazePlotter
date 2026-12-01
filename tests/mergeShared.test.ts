import { expect, test } from 'vitest'
import { cloneSegments } from '$lib/data/merge/shared'

test('cloneSegments is deep: mutating a leaf of the copy leaves the source unchanged', () => {
  const src = [[[[1, 2], [3, 4]]], [[[5, 6]]]]
  const copy = cloneSegments(src)
  copy[0][0][1][0] = 99
  expect(src[0][0][1][0]).toBe(3)
  expect(copy).not.toBe(src)
  expect(copy[1]).toEqual(src[1])
})
