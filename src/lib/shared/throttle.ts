/** Calls func at most once per animation frame, with the latest arguments. */
export function throttleByRaf<A extends unknown[]>(
  func: (...args: A) => void
): (...args: A) => void {
  let lastArgs: A | null = null

  return (...args: A) => {
    const idle = lastArgs === null
    lastArgs = args
    if (idle) {
      requestAnimationFrame(() => {
        const callArgs = lastArgs as A
        lastArgs = null
        func(...callArgs)
      })
    }
  }
}
