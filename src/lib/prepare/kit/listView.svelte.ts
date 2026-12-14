import type { Attachment } from 'svelte/attachments'
import { matches } from '$lib/data/library/format'

/**
 * Where a library's list rows are, for a right side drawn row for row with
 * them (the Events overviews): the rows' top from the top of the frame,
 * which moves as the list scrolls, the rows the list's Find leaves (so both
 * sides show the same rows) and whether the two sides stand side by side at all (on a
 * phone they do not, and the right side names its own rows). The list
 * writes it from its scroll and size, never by mirroring state.
 */
export class ListView {
  /** The first row's top, in px from the top of the frame; moves with the list's scroll. */
  rowsTop = $state(52)
  /** Where the list's scrolling area starts, in px from the top of the frame: rows above it are out of view. */
  viewTop = $state(48)
  readonly rowHeight = 32
  #scroller: HTMLElement | null = null
  readonly #narrow: () => boolean
  readonly #find: () => string

  /** `find`: the list's Find text, read live. */
  constructor(narrow: () => boolean, find: () => string) {
    this.#narrow = narrow
    this.#find = find
  }

  /** One side at a time (a phone): the right side carries its own names. */
  get narrow(): boolean {
    return this.#narrow()
  }

  /** The rows the list shows, in its order: Find narrows both sides alike. */
  shown<I extends { name: string }>(rows: readonly I[]): I[] {
    const find = this.#find()
    return find ? rows.filter(r => matches(r.name, find)) : [...rows]
  }

  /** On the list's rows: keeps `rowsTop` with their place as the list scrolls or resizes. */
  readonly rows: Attachment<HTMLElement> = node => {
    const frame = node.closest('.lib') ?? node.parentElement
    const scroller = scrollParent(node)
    this.#scroller = scroller
    const measure = () => {
      if (!frame) return
      const frameTop = frame.getBoundingClientRect().top
      const top = node.getBoundingClientRect().top - frameTop + parseFloat(getComputedStyle(node).paddingTop)
      if (top !== this.rowsTop) this.rowsTop = top
      const view = scroller ? scroller.getBoundingClientRect().top - frameTop : 0
      if (view !== this.viewTop) this.viewTop = view
    }
    measure()
    scroller?.addEventListener('scroll', measure, { passive: true })
    const resize = new ResizeObserver(measure)
    resize.observe(node)
    if (frame) resize.observe(frame)
    return () => {
      scroller?.removeEventListener('scroll', measure)
      resize.disconnect()
      if (this.#scroller === scroller) this.#scroller = null
    }
  }

  /** On the right side: a vertical wheel there scrolls the list, so both move together. */
  readonly follow: Attachment<HTMLElement> = node => {
    const wheel = (event: WheelEvent) => {
      if (!this.#scroller || this.narrow || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      event.preventDefault()
      this.#scroller.scrollTop += event.deltaY
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }
}

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const y = getComputedStyle(el).overflowY
    if (y === 'auto' || y === 'scroll') return el
  }
  return null
}
