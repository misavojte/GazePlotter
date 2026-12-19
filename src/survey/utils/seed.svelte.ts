import { untrack } from 'svelte'

/** A survey answer, seeded once from its initial value. */

export function createSeededState<T>(
  getInitialValue: () => T,
  fallback: T
) {
  let value = $state<T>(untrack(getInitialValue) ?? fallback)

  return {
    get current() {
      return value
    },
    set current(v: T) {
      value = v
    },
  }
}
