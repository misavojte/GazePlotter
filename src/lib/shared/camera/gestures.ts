import type { Camera } from './camera.svelte'
import type { Point } from './core'

export type SurfaceParams = {
  /**
   * Pan drags through the camera (default on): the middle button, and
   * presses the surface hands over with `camera.pan(event)`. The workspace
   * pans through its grid drag controller instead.
   */
  pan?: boolean
  /**
   * Canvas-first: the targets one finger pans over; the plain wheel pans over
   * the whole frame, since no press of its own competes with it. Null keeps
   * the cooperative mode, where both belong to the page.
   */
  panTarget?: ((target: Node) => boolean) | null
  /** Whether a double-click fits now (it never fits on a control or inside `[data-no-fit]`). */
  fits?: () => boolean
  /** A second finger landed: drop what the first one started. */
  onPinch?: () => void
}

/** Double-clicks here keep their own meaning. */
const NO_FIT =
  'button, a, input, select, textarea, label, [role="button"], [data-no-fit]'

/**
 * The camera on one surface, the same on the workspace and both stages
 * (`{@attach camera.surface(params)}`): the node is the camera's frame;
 * Ctrl/Cmd + wheel and trackpad pinch zoom around the pointer; two fingers
 * pan and pinch; double-click fits; with `pan`, the middle button and
 * handed-over presses drag the view. The wheel listener is not passive, so
 * it can take the wheel from the page.
 */
export function surface(camera: Camera, p: SurfaceParams) {
  return (node: HTMLElement) => attach(node, camera, { pan: true, ...p })
}

function attach(node: HTMLElement, camera: Camera, p: SurfaceParams) {
  let gesture: Gesture | null = null
  const fingers = new Set<number>()
  camera.setFrame(node)

  const onWheel = (event: WheelEvent) => {
    if (camera.wheel(event)) return
    if (p.panTarget) camera.wheelPan(event)
  }

  const onPointerDown = (event: PointerEvent) => {
    if (
      event.pointerType === 'touch' &&
      fingers.add(event.pointerId).size === 2
    ) {
      camera.pinching = true
      camera.release()
      p.onPinch?.()
    }
    if (p.pan && event.button === 1 && !camera.pinching) camera.pan(event)
  }
  const onPointerMove = (event: PointerEvent) => camera.drag(event)
  const onPointerUp = (event: PointerEvent) => {
    camera.release()
    if (
      event.pointerType === 'touch' &&
      fingers.delete(event.pointerId) &&
      fingers.size === 0
    )
      camera.pinching = false
  }
  // The browser's middle-click autoscroll would fight the pan.
  const onMouseDown = (event: MouseEvent) => {
    if (p.pan && event.button === 1) event.preventDefault()
  }
  const onDoubleClick = (event: MouseEvent) => {
    const t = event.target
    if (t instanceof Element && t.closest(NO_FIT)) return
    if (p.fits?.() ?? true) camera.fit()
  }

  const onTouchStart = (event: TouchEvent) => {
    const touches = event.touches
    if (touches.length === 2) {
      const distance = spread(touches)
      gesture = {
        fingers: 2,
        point: midpoint(touches),
        spread: distance,
        origin: distance,
        zooming: false,
        down: null,
      }
      return
    }
    if (touches.length === 1 && p.panTarget?.(touches[0].target as Node)) {
      const point = pointOf(touches[0])
      // A pinch that lost a finger goes on panning with the one left; a
      // fresh press waits out the tap slack.
      gesture = {
        fingers: 1,
        point,
        spread: 0,
        origin: 0,
        zooming: false,
        down: gesture ? null : point,
      }
      return
    }
    gesture = null
  }

  const onTouchMove = (event: TouchEvent) => {
    const touches = event.touches
    if (!gesture || touches.length !== gesture.fingers) return
    if (gesture.fingers === 1) {
      const point = pointOf(touches[0])
      if (gesture.down && !travelled(gesture.down, point)) return
      // Past the slack the finger is panning, not tapping: the page must not
      // scroll with it, and no click may follow it onto the plot underneath.
      event.preventDefault()
      gesture.down = null
      camera.panBy(point.x - gesture.point.x, point.y - gesture.point.y)
      gesture.point = point
      return
    }
    event.preventDefault()
    const point = midpoint(touches)
    const distance = spread(touches)
    const drift = gesture.origin > 0 ? distance / gesture.origin : 1
    const zooming =
      gesture.zooming || drift > PINCH_SLACK || drift < 1 / PINCH_SLACK
    // The frame the pinch engages on still only pans: scale is read from the
    // previous frame, so crossing the slack never jumps the view.
    const scale =
      gesture.zooming && gesture.spread > 0 ? distance / gesture.spread : 1
    camera.pinch(
      point,
      { x: point.x - gesture.point.x, y: point.y - gesture.point.y },
      scale
    )
    gesture = { ...gesture, point, spread: distance, zooming }
  }

  const offs: (() => void)[] = []
  const on = <K extends keyof HTMLElementEventMap>(
    type: K,
    fn: (event: HTMLElementEventMap[K]) => void,
    passive = true
  ) => {
    node.addEventListener(type, fn, { passive })
    offs.push(() => node.removeEventListener(type, fn))
  }
  on('wheel', onWheel, false)
  on('pointerdown', onPointerDown)
  on('pointermove', onPointerMove)
  on('pointerup', onPointerUp)
  on('pointercancel', onPointerUp)
  on('mousedown', onMouseDown, false)
  on('dblclick', onDoubleClick)
  // A lifted finger restarts the gesture from the fingers still down.
  on('touchstart', onTouchStart)
  on('touchmove', onTouchMove, false)
  on('touchend', onTouchStart)
  on('touchcancel', onTouchStart)

  return () => {
    for (const off of offs) off()
    camera.setFrame(null)
  }
}

type Gesture = {
  /** The finger, or the midpoint of two. */
  point: Point
  fingers: number
  /** Two fingers: how far apart they are now, and when they landed. */
  spread: number
  origin: number
  zooming: boolean
  /** One finger: where it landed, until the press becomes a pan. */
  down: Point | null
}

/**
 * Two fingers must spread or close by this much before the gesture zooms.
 * No real two-finger drag holds an even spread, so without the slack every
 * pan drifts in and out of zoom.
 */
const PINCH_SLACK = 1.15

/** A one-finger press travels this far before it pans instead of tapping. */
const TAP_SLACK_PX = 8

const pointOf = (touch: Touch): Point => ({
  x: touch.clientX,
  y: touch.clientY,
})
const midpoint = (t: TouchList): Point => ({
  x: (t[0].clientX + t[1].clientX) / 2,
  y: (t[0].clientY + t[1].clientY) / 2,
})
const spread = (t: TouchList) =>
  Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
const travelled = (from: Point, to: Point) =>
  Math.hypot(to.x - from.x, to.y - from.y) > TAP_SLACK_PX
