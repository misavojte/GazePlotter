import { resolveItemPositionCollisions } from '../engine'
import type { GridConfig, GridItemPosition } from '../types'
import {
  followPointer,
  marqueeBoundsOf,
  heldRectOf,
  startSession,
  withPreviews,
  type Gesture,
  type GridInteractionMode,
  type GridInteractionRect,
  type GridInteractionSession,
  type InteractionPoint,
  type MarqueeBounds,
} from './model'

/** The camera as the gestures see it: where the grid sits in its frame. */
export type InteractionCamera = {
  readonly x: number
  readonly y: number
  readonly zoom: number
  readonly frame: HTMLElement | null
  panTo(x: number, y: number): void
}

type Direction = -1 | 0 | 1

// Edge auto-pan: within EDGE px of the frame's visible edge a dragged plot
// pulls the camera that way, easing up to MAX_SPEED px per frame.
const EDGE = 25
const MAX_SPEED = 8
const ACCELERATION = 0.08
const DECELERATION = 0.15
const REST = 0.05

const towards = (direction: Direction, speed: number): number =>
  direction !== 0
    ? speed + (direction * MAX_SPEED - speed) * ACCELERATION
    : Math.abs(speed) > REST
      ? speed * (1 - DECELERATION)
      : 0

const edgeDirection = (at: number, low: number, high: number): Direction =>
  at >= high - EDGE ? 1 : at <= low + EDGE ? -1 : 0

/** The layout a gesture acts in: where every plot stands, and how many columns the window shows. */
export type InteractionLayout = {
  readonly positions: GridItemPosition[]
  readonly columns: number
}

const sameRect = (a: GridInteractionRect, b: GridInteractionRect): boolean =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

/**
 * The one gesture under way on the workspace grid, shown as it happens: the
 * plot in hand follows the pointer, moved or resized, pixel by pixel, and
 * the plots in the way stand aside at once, where the release would put
 * them. Letting go settles the plot into the nearest cells, never more than
 * half a cell away.
 */
export class GridInteractionController {
  #session = $state.raw<GridInteractionSession>({ kind: 'idle' })
  // How far the pointer is from its press, in grid px.
  #travel = $state.raw<InteractionPoint>({ x: 0, y: 0 })
  #camera: () => InteractionCamera
  #layout: () => InteractionLayout
  #config: GridConfig
  // The last pointer position (client px), replayed while auto-pan moves the
  // grid under a still pointer.
  #pointer: InteractionPoint = { x: 0, y: 0 }
  #direction: { x: Direction; y: Direction } = { x: 0, y: 0 }
  #speed = { x: 0, y: 0 }
  #frame: number | null = null

  constructor(camera: () => InteractionCamera, layout: () => InteractionLayout, config: GridConfig) {
    this.#camera = camera
    this.#layout = layout
    this.#config = config
  }

  // Where the release would put the plots in the way: the same resolution
  // the commit runs, on the layout with the previews in place.
  #aside = $derived.by(() => {
    const previews = this.previewRects
    const aside = new Map<number, GridInteractionRect>()
    if (previews.length === 0) return aside
    const { positions, columns } = this.#layout()
    const landed = withPreviews(positions, previews)
    for (const { itemId, settings } of resolveItemPositionCollisions(previews.map(p => p.id), landed, columns)) {
      const at = landed.find(position => position.id === itemId)
      if (at) aside.set(itemId, { ...at, ...settings })
    }
    return aside
  })

  get mode(): GridInteractionMode {
    return this.#session.kind
  }

  get isInteracting(): boolean {
    return this.#session.kind !== 'idle'
  }

  get isTransforming(): boolean {
    return this.#session.kind === 'moving' || this.#session.kind === 'resizing'
  }

  get isPanning(): boolean {
    return this.#session.kind === 'panning'
  }

  /** The selection rectangle being dragged, in grid px, or null. */
  get marqueeBounds(): MarqueeBounds | null {
    return this.#session.kind === 'selecting' ? marqueeBoundsOf(this.#session) : null
  }

  /** Where the moved or resized items would land (their ids included). */
  get previewRects(): GridInteractionRect[] {
    if (this.#session.kind === 'moving') return this.#session.members.map(m => m.preview)
    if (this.#session.kind === 'resizing') return [this.#session.preview]
    return []
  }

  /** The layout as the release would leave it: the previews, and the plots that stand aside for them. */
  withPreviews<T extends GridItemPosition>(positions: T[]): T[] {
    return withPreviews(positions, [...this.previewRects, ...this.#aside.values()])
  }

  /**
   * Where a plot stands while the gesture lasts, in cells. A moved plot keeps
   * its place and adds {@link travelOf}; a resized one is as the hand holds
   * it, between whole cells; one in the way is where it stands aside.
   */
  placementOf<T extends GridItemPosition>(item: T): GridItemPosition {
    const session = this.#session
    if (session.kind === 'resizing' && session.preview.id === item.id) return heldRectOf(session, this.#travel, this.#config)
    return this.#aside.get(item.id) ?? item
  }

  /** How far a moved plot is from its place, in grid px; null for any other plot. */
  travelOf(id: number): InteractionPoint | null {
    const session = this.#session
    return session.kind === 'moving' && session.members.some(member => member.id === id) ? this.#travel : null
  }

  begin(gesture: Gesture, point: InteractionPoint): void {
    this.cancel()
    if (gesture.kind === 'moving' && gesture.items.length === 0) return
    const camera = this.#camera()
    this.#pointer = point
    this.#session = startSession(gesture, this.#toGrid(point), point, { x: camera.x, y: camera.y })
  }

  update(point: InteractionPoint): void {
    const session = this.#session
    this.#pointer = point
    if (session.kind === 'panning') {
      // Measured from where the drag began, not summed per move, so the
      // grabbed point stays under the cursor (screen px at any zoom).
      this.#camera().panTo(
        session.cameraStart.x + point.x - session.pointerStart.x,
        session.cameraStart.y + point.y - session.pointerStart.y
      )
      return
    }
    this.#follow()
    if (this.isTransforming) this.#autoPan(point)
  }

  /** Ends the gesture; returns what a move or resize lands on. */
  finish(): GridInteractionRect[] {
    const previews = this.previewRects
    this.cancel()
    return previews
  }

  cancel(): void {
    if (this.#frame !== null) cancelAnimationFrame(this.#frame)
    this.#frame = null
    this.#direction = { x: 0, y: 0 }
    this.#speed = { x: 0, y: 0 }
    this.#session = { kind: 'idle' }
    this.#travel = { x: 0, y: 0 }
  }

  #follow(): void {
    const session = this.#session
    const grid = this.#toGrid(this.#pointer)
    const next = followPointer(session, grid, this.#config)
    if (next.kind === 'moving' && session.kind === 'moving') {
      this.#travel = { x: grid.x - session.startGrid.x, y: grid.y - session.startGrid.y }
      // The same cells: the plots in the way stay as they are.
      if (next.members.every((member, i) => sameRect(member.preview, session.members[i].preview))) return
    }
    if (next.kind === 'resizing' && session.kind === 'resizing') {
      this.#travel = { x: grid.x - session.startGrid.x, y: grid.y - session.startGrid.y }
      if (sameRect(next.preview, session.preview)) return
    }
    this.#session = next
  }

  /** Client px to grid px: the frame's padding box, the camera, the zoom. */
  #toGrid(point: InteractionPoint): InteractionPoint {
    const camera = this.#camera()
    const frame = camera.frame
    const rect = frame?.getBoundingClientRect()
    return {
      x: (point.x - (rect?.left ?? 0) - (frame?.clientLeft ?? 0) - camera.x) / camera.zoom,
      y: (point.y - (rect?.top ?? 0) - (frame?.clientTop ?? 0) - camera.y) / camera.zoom,
    }
  }

  // Against the part of the frame the window shows.
  #autoPan(pointer: InteractionPoint): void {
    const rect = this.#camera().frame?.getBoundingClientRect()
    if (!rect) return
    const x = edgeDirection(pointer.x, Math.max(0, rect.left), Math.min(window.innerWidth, rect.right))
    const y = edgeDirection(pointer.y, Math.max(0, rect.top), Math.min(window.innerHeight, rect.bottom))
    this.#direction = { x, y }
    if ((x !== 0 || y !== 0) && this.#frame === null) {
      this.#speed = { x: x * 0.5, y: y * 0.5 }
      this.#frame = requestAnimationFrame(this.#step)
    }
  }

  #step = (): void => {
    const { x, y } = this.#direction
    this.#speed = { x: towards(x, this.#speed.x), y: towards(y, this.#speed.y) }
    const moving = Math.abs(this.#speed.x) > REST || Math.abs(this.#speed.y) > REST
    if (moving) {
      const camera = this.#camera()
      camera.panTo(camera.x - this.#speed.x, camera.y - this.#speed.y)
    }
    this.#follow()
    if (!moving && x === 0 && y === 0) {
      this.#frame = null
      return
    }
    this.#frame = requestAnimationFrame(this.#step)
  }
}
