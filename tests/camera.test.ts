import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  Camera,
  FRAME_INSET,
  ZOOM_MIN,
  ZOOM_STEP,
} from '$lib/shared/camera/camera.svelte'
import type { Bounds, Point } from '$lib/shared/camera/core'
import {
  OPEN_ZOOM_MIN,
  ZOOM_MAX,
  FIT_ZOOM_MIN,
  createWorkspaceCamera,
  openLayout,
} from '$lib/workspace/camera'

/** An 800×600 frame whose padding box starts at client (100, 50). */
function frame(width = 800, height = 600) {
  return {
    clientWidth: width,
    clientHeight: height,
    clientLeft: 0,
    clientTop: 0,
    getBoundingClientRect: () => ({
      left: 100,
      top: 50,
      right: 900,
      bottom: 650,
    }),
  } as unknown as HTMLElement
}

function camera(
  bounds: Bounds | null = { left: 0, top: 0, right: 1600, bottom: 1200 }
) {
  const cam = createWorkspaceCamera()
  cam.setFrame(frame())
  cam.setContentBounds(() => bounds)
  return Object.assign(cam, { bounds })
}

function wheel(init: {
  deltaY: number
  ctrlKey?: boolean
  clientX?: number
  clientY?: number
}) {
  return {
    deltaY: init.deltaY,
    deltaMode: 0,
    ctrlKey: init.ctrlKey ?? true,
    metaKey: false,
    clientX: init.clientX ?? 100,
    clientY: init.clientY ?? 50,
    preventDefault: vi.fn(),
  } as unknown as WheelEvent & { preventDefault: ReturnType<typeof vi.fn> }
}

/** The grid point under frame point (x, y). */
const gridAt = (cam: Camera, x: number, y: number) => ({
  x: (x - cam.x) / cam.zoom,
  y: (y - cam.y) / cam.zoom,
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the workspace camera', () => {
  // No requestAnimationFrame in Node: animated moves land immediately.

  it('rests with the grid origin clear of the tool card, full scale', () => {
    const cam = camera()
    expect([cam.x, cam.y, cam.zoom]).toEqual([
      FRAME_INSET.left,
      FRAME_INSET.top,
      ZOOM_MAX,
    ])
  })

  it('opens a fresh load showing the whole layout, centred, from the top', () => {
    // 1400 wide in an 800-wide frame: the width limits the zoom, so the
    // layout fills the room and sits at the left inset.
    const wide = camera({ left: 0, top: 0, right: 1400, bottom: 500 })
    openLayout(wide, wide.bounds)
    const { left, right, top, bottom } = FRAME_INSET
    expect(wide.zoom).toBeCloseTo((800 - left - right) / 1400)
    expect(wide.x).toBeCloseTo(left)
    expect(wide.y).toBeCloseTo(top)

    // Tall: the height limits the zoom, and the narrower layout is centred.
    const tall = camera({ left: 0, top: 0, right: 400, bottom: 1000 })
    openLayout(tall, tall.bounds)
    const zoom = (600 - top - bottom) / 1000
    const roomW = 800 - left - right
    expect(tall.zoom).toBeCloseTo(zoom)
    expect(tall.x).toBeCloseTo(left + (roomW - 400 * zoom) / 2)
    expect(tall.y).toBeCloseTo(top)
  })

  it('opens no smaller than readable, and never above full scale', () => {
    const huge = camera({ left: 0, top: 0, right: 10000, bottom: 8000 })
    openLayout(huge, huge.bounds)
    expect(huge.zoom).toBe(OPEN_ZOOM_MIN)

    const small = camera({ left: 0, top: 0, right: 200, bottom: 100 })
    openLayout(small, small.bounds)
    expect(small.zoom).toBe(ZOOM_MAX)
  })

  it('steps zoom by a factor around the middle of the frame', () => {
    const cam = camera()
    const before = gridAt(cam, 400, 300)

    cam.out()

    expect(cam.zoom).toBeCloseTo(ZOOM_MAX / ZOOM_STEP)
    const after = gridAt(cam, 400, 300)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('clamps every zoom write, including jumps', () => {
    const cam = camera()
    cam.jump({ ...cam.view, zoom: 99 })
    expect(cam.zoom).toBe(ZOOM_MAX)
    cam.jump({ ...cam.view, zoom: -5 })
    expect(cam.zoom).toBe(ZOOM_MIN)
    expect(cam.canZoomOut).toBe(false)
    cam.reset()
    expect(cam.zoom).toBe(ZOOM_MAX)
  })

  it('zooms around the pointer on Ctrl+wheel', () => {
    const cam = camera()
    const event = wheel({ deltaY: 100, clientX: 400, clientY: 250 })
    // Client (400, 250) is frame (300, 200).
    const before = gridAt(cam, 300, 200)

    expect(cam.wheel(event)).toBe(true)

    expect(event.preventDefault).toHaveBeenCalled()
    expect(cam.zoom).toBeCloseTo(Math.exp(-0.2))
    const after = gridAt(cam, 300, 200)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('leaves a plain wheel to the page', () => {
    const cam = camera()
    const event = wheel({ deltaY: 100, ctrlKey: false })

    expect(cam.wheel(event)).toBe(false)

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(cam.zoom).toBe(ZOOM_MAX)
  })

  it('pans freely past the origin, but keeps some of the layout in view', () => {
    const cam = camera({ left: 0, top: 0, right: 400, bottom: 300 })

    cam.panTo(300, 200)
    expect([cam.x, cam.y]).toEqual([300, 200])

    // Far right/down: the layout's left/top edge stops 120px inside the frame.
    cam.panTo(5000, 5000)
    expect([cam.x, cam.y]).toEqual([800 - 120, 600 - 120])

    // Far left/up: its right/bottom edge stops 120px inside.
    cam.panTo(-5000, -5000)
    expect([cam.x, cam.y]).toEqual([120 - 400, 120 - 300])
  })

  it('fits the whole layout in the frame, centred, never above full scale', () => {
    const cam = camera({ left: 0, top: 0, right: 1000, bottom: 530 })

    cam.fit()

    // The width left between the control insets is the limiting axis.
    const { left, right, top, bottom } = FRAME_INSET
    const roomW = 800 - left - right
    const roomH = 600 - top - bottom
    const zoom = roomW / 1000
    expect(cam.zoom).toBeCloseTo(zoom)
    expect(cam.x).toBeCloseTo(left + (roomW - 1000 * zoom) / 2)
    expect(cam.y).toBeCloseTo(top + (roomH - 530 * zoom) / 2)

    const small = camera({ left: 0, top: 0, right: 100, bottom: 100 })
    small.fit()
    expect(small.zoom).toBe(ZOOM_MAX)
  })

  it('never fits below readable text: a layout too large shows from its top left at the floor', () => {
    // 12 px plot text at 8 CSS px.
    expect(FIT_ZOOM_MIN).toBeCloseTo(2 / 3)
    const cam = camera({ left: 100, top: 40, right: 1560, bottom: 570 })

    cam.fit()

    // Too wide at the floor: starts at the left inset. Fits in height: centred down.
    const { left, top, bottom } = FRAME_INSET
    const roomH = 600 - top - bottom
    expect(cam.zoom).toBeCloseTo(FIT_ZOOM_MIN)
    expect(cam.x).toBeCloseTo(left - 100 * FIT_ZOOM_MIN)
    expect(cam.y).toBeCloseTo(top + (roomH - 530 * FIT_ZOOM_MIN) / 2 - 40 * FIT_ZOOM_MIN)

    // Too large both ways: the top left, at the insets.
    const big = camera({ left: 0, top: 0, right: 3000, bottom: 3000 })
    big.fit()
    expect([big.zoom, big.x, big.y]).toEqual([FIT_ZOOM_MIN, left, top])

    // Manual zoom keeps its own limit below the floor.
    big.jump({ ...big.view, zoom: -5 })
    expect(big.zoom).toBeLessThan(FIT_ZOOM_MIN)
  })

  it('fits given bounds instead of the layout (Zoom to plot)', () => {
    const cam = camera({ left: 0, top: 0, right: 5000, bottom: 5000 })
    const plot = { left: 1000, top: 2000, right: 1400, bottom: 2300 }

    cam.fit(plot)

    // A plot smaller than the frame lands at full scale, centred.
    const { left, right, top, bottom } = FRAME_INSET
    const roomW = 800 - left - right
    const roomH = 600 - top - bottom
    expect(cam.zoom).toBe(ZOOM_MAX)
    expect(cam.x).toBeCloseTo(
      left + (roomW - 400 * ZOOM_MAX) / 2 - 1000 * ZOOM_MAX
    )
    expect(cam.y).toBeCloseTo(
      top + (roomH - 300 * ZOOM_MAX) / 2 - 2000 * ZOOM_MAX
    )
  })

  it('follows a layout shift so nothing moves on screen', () => {
    const cam = camera()
    cam.jump({ ...cam.view, zoom: 0.5 })
    const x = cam.x
    const y = cam.y

    cam.followShift(200, 100)

    expect(cam.x).toBeCloseTo(x - 100)
    expect(cam.y).toBeCloseTo(y - 50)
  })

  it('reveals a rectangle in the middle of the frame at the same zoom', () => {
    const cam = camera({ left: 0, top: 0, right: 4000, bottom: 4000 })

    cam.reveal({ left: 2000, top: 1000, right: 2400, bottom: 1200 })

    expect(cam.zoom).toBe(ZOOM_MAX)
    expect(cam.x + 2200).toBeCloseTo(400)
    expect(cam.y + 1100).toBeCloseTo(300)
  })

  it('pinches around the finger midpoint and pans with it', () => {
    const cam = camera()
    // Midpoint at client (500, 350) = frame (400, 300); fingers spread to 0.5×.
    const before = gridAt(cam, 400, 300)

    cam.pinch({ x: 500, y: 350 }, { x: 0, y: 0 }, 0.5)

    expect(cam.zoom).toBeCloseTo(0.5)
    const after = gridAt(cam, 400, 300)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)

    const x = cam.x
    cam.pinch({ x: 520, y: 350 }, { x: 20, y: 0 }, 1)
    expect(cam.x).toBeCloseTo(x + 20)
  })
})

/** The frame as a surface that hands back the touch listeners the action installs. */
function touchSurface(cam: Camera, onePanFinger = false) {
  const listeners = new Map<string, (event: TouchEvent) => void>()
  const node = Object.assign(frame(), {
    addEventListener: (type: string, fn: (event: TouchEvent) => void) =>
      listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  cam.surface({ panTarget: onePanFinger ? () => true : null })(node)
  const fire = (type: string, ...fingers: Point[]) => {
    listeners.get(type)?.({
      touches: fingers.map(f => ({ clientX: f.x, clientY: f.y })),
      preventDefault: () => {},
    } as unknown as TouchEvent)
  }
  return {
    start: (...fingers: Point[]) => fire('touchstart', ...fingers),
    move: (...fingers: Point[]) => fire('touchmove', ...fingers),
    /** The fingers still down after one lifts. */
    end: (...fingers: Point[]) => fire('touchend', ...fingers),
  }
}

describe('a visit and the way back', () => {
  const plot = { left: 900, top: 100, right: 1300, bottom: 400 }

  it('comes back from a closer look to the view it left', () => {
    const cam = camera()
    const before = cam.view
    cam.visit(plot)
    expect(cam.view).not.toEqual(before)
    cam.comeBack()
    expect(cam.view).toEqual(before)
  })

  it('comes back from an uncovering pan, and from a closer look taken during it, to the first view', () => {
    const cam = camera()
    const before = cam.view
    cam.uncover(plot)
    expect(cam.zoom).toBe(before.zoom)
    expect(cam.x).not.toBe(before.x)
    cam.visit(plot)
    cam.comeBack()
    expect(cam.view).toEqual(before)
  })

  it('stays where the user has gone since', () => {
    const cam = camera()
    cam.visit(plot)
    cam.panBy(-40, 0)
    const moved = cam.view
    cam.comeBack()
    expect(cam.view).toEqual(moved)
  })
})

describe('cameraSurface touch', () => {
  it('pans through the wobble of a two-finger drag without zooming', () => {
    const cam = camera()
    const x = cam.x
    const touch = touchSurface(cam)

    touch.start({ x: 400, y: 300 }, { x: 600, y: 300 })
    // The midpoint travels 45px right while the fingers hold their spread.
    touch.move({ x: 445, y: 300 }, { x: 645, y: 300 })
    // And 5px back as they drift 5% closer: still a drag, not a pinch.
    touch.move({ x: 445, y: 300 }, { x: 635, y: 300 })

    expect(cam.zoom).toBe(ZOOM_MAX)
    expect(cam.x).toBeCloseTo(x + 40)
  })

  it('pans with one finger in canvas-first mode, once it leaves the tap', () => {
    const cam = camera()
    const x = cam.x
    const touch = touchSurface(cam, true)

    touch.start({ x: 400, y: 300 })
    // Inside the tap slack: a press that wobbles is still a tap.
    touch.move({ x: 404, y: 300 })
    expect(cam.x).toBe(x)

    touch.move({ x: 440, y: 320 })

    expect(cam.x).toBeCloseTo(x + 40)
    expect(cam.y).toBeCloseTo(FRAME_INSET.top + 20)
    expect(cam.zoom).toBe(ZOOM_MAX)
  })

  it('leaves one finger to the page when the host keeps the gesture', () => {
    const cam = camera()
    const x = cam.x
    const touch = touchSurface(cam)

    touch.start({ x: 400, y: 300 })
    touch.move({ x: 500, y: 400 })

    expect(cam.x).toBe(x)
  })

  it('goes on panning with the finger a pinch leaves behind', () => {
    const cam = camera()
    const touch = touchSurface(cam, true)

    touch.start({ x: 400, y: 300 }, { x: 600, y: 300 })
    touch.move({ x: 440, y: 300 }, { x: 640, y: 300 })
    const x = cam.x

    // One finger lifts: the other keeps the pan going from where it is, with
    // no second tap slack to cross.
    touch.end({ x: 440, y: 300 })
    touch.move({ x: 450, y: 300 })

    expect(cam.x).toBeCloseTo(x + 10)
  })

  it('zooms once the fingers clearly close, without jumping as it engages', () => {
    const cam = camera()
    const touch = touchSurface(cam)

    touch.start({ x: 400, y: 300 }, { x: 600, y: 300 })
    touch.move({ x: 445, y: 300 }, { x: 645, y: 300 })
    touch.move({ x: 445, y: 300 }, { x: 635, y: 300 })
    // 20% closer: the pinch engages, but this frame still only pans.
    touch.move({ x: 460, y: 300 }, { x: 620, y: 300 })
    expect(cam.zoom).toBe(ZOOM_MAX)

    // Client midpoint (540, 300) is frame (440, 250).
    const before = gridAt(cam, 440, 250)
    touch.move({ x: 480, y: 300 }, { x: 600, y: 300 })

    expect(cam.zoom).toBeCloseTo(0.75)
    const after = gridAt(cam, 440, 250)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })
})

describe('a stage camera', () => {
  const picture = { left: 0, top: 0, right: 1000, bottom: 500 }

  function stage(el = frame()) {
    const cam = new Camera({ maxZoom: () => 8 })
    cam.setContentBounds(() => picture)
    cam.setFrame(el)
    return cam
  }

  it('fits a new picture once the frame has a size', () => {
    const cam = new Camera({ maxZoom: () => 8 })
    cam.setContentBounds(() => picture)
    cam.fitNow()
    cam.setFrame(frame())
    expect(cam.zoom).toBeCloseTo((800 - 48) / 1000)
    expect(cam.x).toBeCloseTo(FRAME_INSET.left)
  })

  it('zooms out to the fit when the picture needs more than the floor, and in to its own limit', () => {
    const cam = stage(frame(200, 150))
    for (let i = 0; i < 20; i++) cam.out()
    expect(cam.zoom).toBeCloseTo((200 - 48) / 1000)
    for (let i = 0; i < 40; i++) cam.in()
    expect(cam.zoom).toBeCloseTo(8)
    expect(cam.canZoomIn).toBe(false)
  })

  it('keeps some of the picture in view however far it is panned', () => {
    const cam = stage()
    cam.panBy(5000, 0)
    expect(cam.x).toBeLessThan(800)
  })
})

describe('a fitted view as the frame resizes', () => {
  const picture = { left: 0, top: 0, right: 1000, bottom: 500 }
  let observers: (() => void)[] = []

  /** A frame the stubbed ResizeObserver reports on. */
  function observed(width = 800, height = 600) {
    observers = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observers.push(callback)
        }
        observe() {}
        disconnect() {}
      }
    )
    return frame(width, height)
  }
  function resize(el: HTMLElement, width: number, height: number) {
    Object.assign(el, { clientWidth: width, clientHeight: height })
    for (const callback of observers) callback()
  }
  function stage(el: HTMLElement) {
    const cam = new Camera({ maxZoom: () => 8 })
    cam.setContentBounds(() => picture)
    cam.setFrame(el)
    return cam
  }
  /** The fit by hand on a fresh camera at this size. */
  function fittedAt(width: number, height: number) {
    const cam = stage(frame(width, height))
    cam.fit()
    return cam.view
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('refits at once, as fitting by hand at the new size would', () => {
    const el = observed()
    const cam = stage(el)
    cam.fitNow()

    // The video bar grows: the stage loses 72 px of height.
    resize(el, 800, 528)
    expect(cam.view).toEqual(fittedAt(800, 528))
    resize(el, 400, 300)
    expect(cam.view).toEqual(fittedAt(400, 300))
  })

  it('after a gesture the view is the user\'s: a resize moves nothing', () => {
    const gestures: [string, (cam: Camera) => void][] = [
      ['wheel zoom', cam => cam.wheel(wheel({ deltaY: -100, clientX: 300, clientY: 200 }))],
      ['pinch', cam => cam.pinch({ x: 300, y: 200 }, { x: 0, y: 0 }, 1.5)],
      ['pan', cam => cam.panBy(40, 10)],
      ['zoom step', cam => cam.in()],
      ['reveal', cam => cam.reveal({ left: 100, top: 100, right: 200, bottom: 200 })],
    ]
    for (const [name, gesture] of gestures) {
      const el = observed()
      const cam = stage(el)
      cam.fit()
      gesture(cam)
      const view = cam.view

      resize(el, 400, 300)
      expect(cam.view, name).toEqual(view)
    }
  })

  it('fitting again makes it fitted again', () => {
    const el = observed()
    const cam = stage(el)
    cam.fit()
    cam.panBy(40, 10)
    resize(el, 600, 500)

    cam.fit()
    resize(el, 400, 300)
    expect(cam.view).toEqual(fittedAt(400, 300))
  })

  it('keeps the workspace fit, its readable floor and its fitted bounds', () => {
    const layout = { left: 0, top: 0, right: 1600, bottom: 1200 }
    const plot = { left: 400, top: 300, right: 1200, bottom: 900 }
    const el = observed()
    const cam = createWorkspaceCamera()
    cam.setFrame(el)
    cam.setContentBounds(() => layout)
    cam.fit()
    resize(el, 600, 400)
    expect(cam.zoom).toBeCloseTo(FIT_ZOOM_MIN)
    expect([cam.x, cam.y]).toEqual([FRAME_INSET.left, FRAME_INSET.top])

    // Zoom to plot stays on that plot.
    cam.fit(plot)
    resize(el, 1000, 800)
    const fresh = createWorkspaceCamera()
    fresh.setFrame(frame(1000, 800))
    fresh.setContentBounds(() => layout)
    fresh.fit(plot)
    expect(cam.view).toEqual(fresh.view)
  })
})

describe('discrete wheel vs continuous trackpad zoom', () => {
  function stubRafClock(startNow = 1000) {
    let now = startNow
    let nextId = 1
    const queue = new Map<number, (t: number) => void>()
    vi.stubGlobal('performance', { now: () => now })
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
      const id = nextId++
      queue.set(id, cb)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      queue.delete(id)
    })
    const stepFrame = (dt: number, rafTime = now + dt) => {
      now += dt
      const pending = [...queue.values()]
      queue.clear()
      for (const cb of pending) cb(rafTime)
    }
    const flush = (stepMs = 16) => {
      let guard = 0
      while (queue.size > 0 && guard++ < 100) stepFrame(stepMs)
    }
    return {
      setNow: (t: number) => {
        now = t
      },
      pendingCount: () => queue.size,
      stepFrame,
      flush,
    }
  }

  function fullWheel(init: {
    deltaY?: number
    deltaX?: number
    deltaMode?: number
    wheelDeltaX?: number
    wheelDeltaY?: number
    ctrlKey?: boolean
    shiftKey?: boolean
    clientX?: number
    clientY?: number
  }) {
    return {
      deltaY: init.deltaY ?? 0,
      deltaX: init.deltaX ?? 0,
      deltaMode: init.deltaMode ?? 0,
      wheelDeltaX: init.wheelDeltaX,
      wheelDeltaY: init.wheelDeltaY,
      ctrlKey: init.ctrlKey ?? true,
      shiftKey: init.shiftKey ?? false,
      metaKey: false,
      clientX: init.clientX ?? 400,
      clientY: init.clientY ?? 250,
      preventDefault: vi.fn(),
    } as unknown as WheelEvent & { preventDefault: ReturnType<typeof vi.fn> }
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('animates discrete mouse wheel notches smoothly around the pointer without backward first-frame lurch', () => {
    const raf = stubRafClock(1000)
    const cam = camera()
    // Client (400, 250) is frame (300, 200).
    const before = gridAt(cam, 300, 200)

    cam.wheel(fullWheel({ deltaY: 100, wheelDeltaY: -120 }))
    // Discrete notch schedules an animation instead of teleporting in 1 frame.
    expect(cam.zoom).toBe(ZOOM_MAX)
    expect(raf.pendingCount()).toBe(1)

    // First rAF arrives with a VSync timestamp earlier than performance.now() (1000): must not lurch > 1.
    raf.stepFrame(0, 992)
    expect(cam.zoom).toBe(ZOOM_MAX)
    expect(gridAt(cam, 300, 200).x).toBeCloseTo(before.x)
    expect(gridAt(cam, 300, 200).y).toBeCloseTo(before.y)

    // Mid-animation step keeps the pointer anchor pinned.
    raf.stepFrame(60)
    expect(cam.zoom).toBeLessThan(ZOOM_MAX)
    expect(cam.zoom).toBeGreaterThan(Math.exp(-60 * 0.002))
    expect(gridAt(cam, 300, 200).x).toBeCloseTo(before.x)
    expect(gridAt(cam, 300, 200).y).toBeCloseTo(before.y)

    raf.flush()
    expect(cam.zoom).toBeCloseTo(Math.exp(-60 * 0.002))
    expect(gridAt(cam, 300, 200).x).toBeCloseTo(before.x)
    expect(gridAt(cam, 300, 200).y).toBeCloseTo(before.y)
  })

  it('normalizes OS-scaled wheelDeltaY, deltaMode 1 (lines), and deltaMode 2 (pages) to consistent notch steps', () => {
    for (const ev of [
      { deltaY: 200, wheelDeltaY: -120 },
      { deltaY: 3, deltaMode: 1 },
      { deltaY: 1, deltaMode: 2 },
    ]) {
      const raf = stubRafClock(1000)
      const cam = camera()
      cam.wheel(fullWheel(ev))
      expect(cam.zoom).toBe(ZOOM_MAX)
      raf.flush()
      expect(cam.zoom).toBeCloseTo(Math.exp(-60 * 0.002))
    }
  })

  it('accumulates rapid consecutive notches onto restingZoom and reverses symmetrically', () => {
    const raf = stubRafClock(1000)
    const cam = camera()
    cam.wheel(fullWheel({ deltaY: 100, wheelDeltaY: -120 }))
    raf.stepFrame(32)
    cam.wheel(fullWheel({ deltaY: 100, wheelDeltaY: -120 }))
    expect(cam.restingZoom).toBeCloseTo(Math.exp(-120 * 0.002))

    raf.flush()
    expect(cam.zoom).toBeCloseTo(Math.exp(-120 * 0.002))

    // Scrolling two notches back returns to full scale.
    cam.wheel(fullWheel({ deltaY: -100, wheelDeltaY: 120 }))
    cam.wheel(fullWheel({ deltaY: -100, wheelDeltaY: 120 }))
    raf.flush()
    expect(cam.zoom).toBeCloseTo(ZOOM_MAX)
  })

  it('applies continuous trackpad deltas immediately without rAF lag, even across brief fast spikes', () => {
    const raf = stubRafClock(1000)
    const cam = camera()

    // Small fractional trackpad pinch event lands immediately.
    cam.wheel(fullWheel({ deltaY: 4.5, wheelDeltaY: -14 }))
    expect(raf.pendingCount()).toBe(0)
    expect(cam.zoom).toBeCloseTo(Math.exp(-4.5 * 0.002))

    // A fast flick spike within TRACKPAD_HOLD_MS (80 ms) stays direct without scheduling rAF.
    raf.setNow(1030)
    cam.wheel(fullWheel({ deltaY: 100, wheelDeltaY: -120 }))
    expect(raf.pendingCount()).toBe(0)
    expect(cam.zoom).toBeCloseTo(Math.exp(-104.5 * 0.002))

    // Trackpad gesture with deltaX !== 0 also lands immediately.
    raf.setNow(1500)
    cam.wheel(fullWheel({ deltaX: 2, deltaY: 60 }))
    expect(raf.pendingCount()).toBe(0)
    expect(cam.zoom).toBeCloseTo(Math.exp(-164.5 * 0.002))
  })

  it('animates discrete vertical and sideways wheel pans smoothly and accumulates rapid notches', () => {
    const raf = stubRafClock(1000)
    const cam = camera()
    const [x0, y0] = [cam.x, cam.y]

    // Vertical notch animates smoothly and accumulates a second notch mid-flight.
    cam.wheelPan(fullWheel({ deltaY: 100, wheelDeltaY: -120, ctrlKey: false }))
    expect(cam.y).toBe(y0)
    expect(raf.pendingCount()).toBe(1)
    raf.stepFrame(40)
    expect(cam.y).toBeLessThan(y0)
    expect(cam.y).toBeGreaterThan(y0 - 100)
    cam.wheelPan(fullWheel({ deltaY: 3, deltaMode: 1, ctrlKey: false }))
    raf.flush()
    expect(cam.x).toBeCloseTo(x0)
    expect(cam.y).toBeCloseTo(y0 - 200)

    // Sideways Shift+wheel (both OS-swapped deltaX and raw deltaY) also animates smoothly.
    cam.wheelPan(fullWheel({ deltaX: 100, wheelDeltaX: -120, shiftKey: true, ctrlKey: false }))
    expect(cam.x).toBeCloseTo(x0)
    expect(raf.pendingCount()).toBe(1)
    cam.wheelPan(fullWheel({ deltaY: 100, wheelDeltaY: -120, shiftKey: true, ctrlKey: false }))
    raf.flush()
    expect(cam.x).toBeCloseTo(x0 - 200)
    expect(cam.y).toBeCloseTo(y0 - 200)
    // High-res discrete wheel sub-notch (e.g. 1/3 notch: wheelDeltaY = 40, deltaY = -33.33).
    cam.wheelPan(fullWheel({ deltaY: -100 / 3, wheelDeltaY: 40, ctrlKey: false }))
    expect(raf.pendingCount()).toBe(1)
    raf.flush()
    expect(cam.y).toBeCloseTo(y0 - 200 + 100 / 3)
  })

  it('keeps continuous trackpad pan 1:1 without scheduling rAF', () => {
    const raf = stubRafClock(1000)
    const cam = camera()
    const [x0, y0] = [cam.x, cam.y]

    cam.wheelPan(fullWheel({ deltaX: 6, deltaY: 14, ctrlKey: false }))
    expect(raf.pendingCount()).toBe(0)
    expect(cam.x).toBeCloseTo(x0 - 6)
    expect(cam.y).toBeCloseTo(y0 - 14)
  })
})
