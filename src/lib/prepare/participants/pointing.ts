/** The participant whose dot the pointer is on, or null. */
export function personAt(event: Event): number | null {
  const id = event.target instanceof Element ? event.target.closest('[data-person]')?.getAttribute('data-person') : null
  return id ? Number(id) : null
}

/** Whether a mouse did it: a finger is too wide for one dot, so a tap counts for the row. */
export const byMouse = (event: MouseEvent): boolean => event instanceof PointerEvent && event.pointerType === 'mouse'
