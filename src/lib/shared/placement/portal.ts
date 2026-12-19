import type { Attachment } from 'svelte/attachments'

/**
 * Moves a node out of its current DOM position and appends it to a host
 * element, avoiding overflow/containment and stacking-context issues
 * (`{@attach portal(target)}`). The target is an element, an element id,
 * or nothing for document.body.
 */
export const portal =
  (target?: HTMLElement | string): Attachment<HTMLElement> =>
  node => {
    const destination = typeof target === 'string' ? document.getElementById(target) : target
    ;(destination ?? document.body).appendChild(node)
    return () => node.remove()
  }
