import { naturalCompare } from '$lib/shared/naturalCompare'

export function sortItems<T>(
  items: T[],
  column: string,
  direction: 'asc' | 'desc'
): T[] {
  return [...items].sort((a, b) => {
    const cmp = naturalCompare(
      (a as Record<string, string>)[column],
      (b as Record<string, string>)[column]
    )
    return direction === 'asc' ? cmp : -cmp
  })
}
