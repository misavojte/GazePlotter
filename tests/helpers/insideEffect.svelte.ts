/**
 * Runs `make` inside an effect, as a component's setup does, then ends that
 * effect, as closing the component does. What `make` returns outlives it.
 */
export function madeInsideEffect<T>(make: () => T): T {
  const made: { value: T | null } = { value: null }
  const end = $effect.root(() => {
    made.value = make()
  })
  end()
  if (made.value === null) throw new Error('The effect did not run')
  return made.value
}
