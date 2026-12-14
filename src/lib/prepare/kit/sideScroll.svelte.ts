/**
 * Columns wider than their view, scrolled sideways only: by the round edge
 * buttons a page at a time, or by a sideways wheel or swipe. Rows never
 * scroll with it (they stay with the list). The stimulus columns and the
 * person by stimulus grid use it.
 */
export class SideScroll {
  /** The visible width, bound by the view. */
  viewport = $state(0)
  #wanted = $state(0)
  readonly #width: () => number
  readonly #column: () => number

  /** `width`: all columns together; `column`: one column, the least a page moves. */
  constructor(width: () => number, column: () => number) {
    this.#width = width
    this.#column = column
  }

  get max(): number {
    return Math.max(0, this.#width() - this.viewport)
  }

  /** How far the columns are scrolled, within what there is. */
  get x(): number {
    return Math.min(this.#wanted, this.max)
  }

  /** A page that way: the view's width less a column, so one column stays in sight. */
  page(by: 1 | -1) {
    const column = this.#column()
    this.#wanted = Math.max(0, Math.min(this.max, this.x + by * Math.max(column, this.viewport - column)))
  }

  /** A sideways wheel or swipe scrolls; an upright one passes on. */
  readonly wheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || this.max === 0) return
    event.preventDefault()
    this.#wanted = Math.max(0, Math.min(this.max, this.x + event.deltaX))
  }
}
