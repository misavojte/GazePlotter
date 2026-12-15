// The surface: placed plots, a camera and the one frame function. Setters record what changed and
// ask the clock for a frame; every decide, emit, place and backend call happens inside frame().
//
// Plots of different kit types live in one array: add() binds a kit's generics in closures (the
// record's `ops`), so the frame loop never sees I, D, H or S.
import { createSceneBuilder } from '../build/builder'
import type { Typesetter } from '../font'
import type { Decision, DecideFrame, PlotKit } from '../kit'
import {
  FADE_MS, FADE_STRIDE, MORPH_MS, PARKED, adoptScene, contentScaleAt, createPlacement, fadeValue, fadesRunning,
  settleFades, setFadeTarget, steppedSize, type ImagePixels, type PlotPlacement,
} from '../placement'
import {
  BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, HEAD, HIT_BOX, PLACE_CHANNELS, HIT_F_STRIDE, HIT_I_STRIDE, HIT_ID, HIT_ROLE,
  MARK_I_STRIDE, NONE8, ROLE, STYLE, headBox, styleFade, type Scene, type SceneBuilder,
} from '../scene'
import {
  LAYER_MAIN, LAYER_OVERLAY, type Backend, type Camera, type CreateSurface, type ImageSource, type PlotHandle,
  type Schedule, type Surface, type SurfaceHit, type SurfaceOptions,
} from '../surface'
import { createClock } from './clock'

/** First scenes built in one frame stop once this much of it is spent; at least one is always built. */
const BUILD_BUDGET_MS = 6

/** A new decision moving no box by more than this many device px shows at once, without a morph. */
const MORPH_FROM = 0.5

/** Plots within this many device pixels of the target are worked on and drawn. */
const VIEW_MARGIN = 40

const DIRTY_PLACE = 1
const DIRTY_INPUT = 2
const DIRTY_STATE = 4
/** The camera moved: when the plot's device size is unchanged, only its origin moved. */
const DIRTY_CAMERA = 8

/** The kit of one plot with its generics bound. */
interface PlotOps {
  /** Runs decide and keeps the decision. */
  decide(frame: DecideFrame): Decision
  emit(scene: SceneBuilder): void
  /** Whether the kit draws an overlay; with a state given, overlay() then writes it. */
  readonly hasOverlay: boolean
  overlay(scene: SceneBuilder): void
  tint(palette: Float32Array): void
  place(width: number, height: number, contentScale: number, boxes: Float32Array, channels: Float32Array): void
}

/** What was last handed to setPlacement, to send only a change. */
interface Sent {
  scalars: Float64Array
  boxes: Float32Array
  channels: Float32Array
  fades: Float32Array
  view: Float64Array
  palette: Float32Array
  ramps: Float32Array
}

interface PlotRecord {
  readonly id: number
  readonly ops: PlotOps
  slot: number
  removed: boolean
  /** Board rectangle. */
  x: number
  y: number
  width: number
  height: number
  dirty: number
  hasState: boolean
  emitKey: string
  /** The stepped size of the last decide. */
  stepWidth: number
  stepHeight: number
  /** The stepped size at zoom 1 the last decide saw (DecideFrame.atZoomOne). */
  stepRest: { width: number; height: number }
  scene: Scene | null
  overlay: Scene | null
  placement: PlotPlacement | null
  sent: Sent | null
  /** Driver values that outlive a new scene. */
  time: number
  trail: number
  /** The opacity set last, and the fade toward it: from, and its start on the fade clock (NaN until the next frame starts it). */
  opacity: number
  opacityFrom: number
  opacityStart: number
  domains: Map<number, readonly [number, number]>
  images: (ImageSource | null)[]
  pendingImages: Set<number>
  /**
   * After a new decision, what showed minus what it places (boxes, then channels), fading to none
   * over MORPH_MS from morphStart; null while no morph runs.
   */
  morph: Float32Array | null
  morphStart: number
  /** In view at the last frame. */
  visible: boolean
  /** The kit or the backend threw while this plot was worked on; cleared by the plot's own setters. */
  failed: boolean
}

const TRANSPARENT: readonly [number, number, number, number] = [0, 0, 0, 0]

function isPixels(source: ImageSource): source is ImagePixels {
  return 'data' in source && (source.data instanceof Uint8Array || source.data instanceof Uint8ClampedArray)
}

function sameNumbers(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i]
    const q = b[i]
    if (p !== q && !(p !== p && q !== q)) return false
  }
  return true
}

function snapshotOf(placement: PlotPlacement): Sent {
  return {
    scalars: new Float64Array(8),
    boxes: placement.boxes.slice(),
    channels: placement.channels.slice(),
    fades: placement.fades.slice(),
    view: placement.view.slice(),
    palette: placement.palette.slice(),
    ramps: placement.ramps.slice(),
  }
}

function writeScalars(placement: PlotPlacement, out: Float64Array): void {
  out[0] = placement.x
  out[1] = placement.y
  out[2] = placement.width
  out[3] = placement.height
  out[4] = placement.contentScale
  out[5] = placement.opacity
  out[6] = placement.time
  out[7] = placement.trail
}

const scalarScratch = new Float64Array(8)

function placementChanged(placement: PlotPlacement, sent: Sent): boolean {
  writeScalars(placement, scalarScratch)
  return !sameNumbers(scalarScratch, sent.scalars) || !sameNumbers(placement.boxes, sent.boxes) ||
    !sameNumbers(placement.channels, sent.channels) || !sameNumbers(placement.fades, sent.fades) ||
    !sameNumbers(placement.view, sent.view) || !sameNumbers(placement.palette, sent.palette) ||
    !sameNumbers(placement.ramps, sent.ramps)
}

function recordSent(placement: PlotPlacement, sent: Sent): void {
  writeScalars(placement, sent.scalars)
  sent.boxes.set(placement.boxes)
  sent.channels.set(placement.channels)
  sent.fades.set(placement.fades)
  if (sent.view.length !== placement.view.length) sent.view = placement.view.slice()
  else sent.view.set(placement.view)
  if (sent.palette.length !== placement.palette.length) sent.palette = placement.palette.slice()
  else sent.palette.set(placement.palette)
  if (sent.ramps.length !== placement.ramps.length) sent.ramps = placement.ramps.slice()
  else sent.ramps.set(placement.ramps)
}

/** The rectangle of hit region `r` in device pixels relative to the plot origin, into out as x0, y0, x1, y1. */
function regionRect(scene: Scene, placement: PlotPlacement, r: number, out: Float64Array): number {
  const f = r * HIT_F_STRIDE
  const box = scene.hitI[r * HIT_I_STRIDE + HIT_BOX]
  const b = box * BOX_STRIDE
  const bx = placement.boxes[b]
  const by = placement.boxes[b + 1]
  const bw = placement.boxes[b + 2]
  const bh = placement.boxes[b + 3]
  const cs = placement.contentScale
  const F = scene.hitF
  const ax = bx + F[f] * bw + F[f + 4] * cs
  const ay = by + F[f + 1] * bh + F[f + 5] * cs
  const cx = bx + F[f + 2] * bw + F[f + 6] * cs
  const cy = by + F[f + 3] * bh + F[f + 7] * cs
  out[0] = Math.min(ax, cx)
  out[1] = Math.min(ay, cy)
  out[2] = Math.max(ax, cx)
  out[3] = Math.max(ay, cy)
  return box
}

function boxDeclared(scene: Scene, box: number): boolean {
  if (box === 0) return true
  const b = box * BOX_STRIDE
  if (b + BOX_STRIDE > scene.boxes.length) return false
  return scene.boxes[b + 2] !== ROLE.NONE || scene.boxes[b] !== NONE8 || scene.boxes[b + 1] !== NONE8
}

/** Bitmask of boxes (0 to BOX_LIMIT - 1) whose marks read each fade channel (0 to FADE_CHANNELS - 1). */
function channelBoxesOf(scene: Scene, out: Uint16Array): void {
  out.fill(0)
  const I = scene.markI
  for (let m = 0; m < scene.markCount; m++) {
    const at = m * MARK_I_STRIDE
    const fade = styleFade(I[at + STYLE]) - PLACE_CHANNELS
    if (fade >= 0 && fade < FADE_CHANNELS) {
      const box = headBox(I[at + HEAD])
      if (box < BOX_LIMIT) out[fade] |= 1 << box
    }
  }
}

export const createSurface: CreateSurface = (backend: Backend, text: Typesetter, schedule: Schedule, options: SurfaceOptions = {}): Surface => {
  const background = options.background ?? TRANSPARENT
  const reducedMotion = options.reducedMotion === true
  // What the last decision shows at the size of a new one: where a morph starts (startMorph).
  const shownBoxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const shownChannels = new Float32Array(PLACE_CHANNELS)
  const report = options.onError ?? ((error: unknown) => console.error(error))
  const camera: Camera = { x: 0, y: 0, zoom: 1 }
  /** The pixel ratio the layout uses: the requested one, lowered when the buffer is smaller. */
  let pixelRatio = 1
  let targetWidth = 0
  let targetHeight = 0
  /** The last resize: CSS width, height and pixel ratio, set again after a restore. */
  let requested: readonly [number, number, number] | null = null
  const confirmed = new Int32Array(2)
  /** In creation order; `order` holds the paint order. */
  const plots: PlotRecord[] = []
  let order: PlotRecord[] = []
  let drawOrder = new Int32Array(16)
  let nextId = 1
  let epoch = 0
  let lastNow = -Infinity
  let running = false
  let lost = false
  let disposed = false
  let waiters: (() => void)[] = []
  const rectScratch = new Float64Array(4)
  const oldChannelBoxes = new Uint16Array(FADE_CHANNELS)
  const newChannelBoxes = new Uint16Array(FADE_CHANNELS)
  const evictedByBox = new Float32Array(BOX_LIMIT)

  backend.setFont(text.font)

  const clock = createClock(schedule, (now) => surface.frame(now))

  function markAll(bits: number): void {
    for (const plot of plots) plot.dirty |= bits
    clock.request()
  }

  /** A setter of the plot itself: also gives a failed plot another try. */
  function mark(plot: PlotRecord, bits: number): void {
    if (plot.removed) return
    plot.dirty |= bits
    plot.failed = false
    clock.request()
  }

  /**
   * Sizes the buffer for the last request. The ratio is lowered, the same on both axes, so the
   * buffer stays within the backend's maxSize, and again when the context gives less than asked.
   */
  function applySize(): void {
    if (requested === null) return
    const [width, height, ratio] = requested
    const limit = backend.maxSize
    let r = Math.min(ratio, width > 0 ? limit / width : ratio, height > 0 ? limit / height : ratio)
    // The buffer is a whole number of pixels; this is its size, not a position.
    let bufferWidth = Math.min(Math.round(width * r), limit)
    let bufferHeight = Math.min(Math.round(height * r), limit)
    backend.resize(bufferWidth, bufferHeight, confirmed)
    if (backend.lost) {
      pixelRatio = r
      return
    }
    if ((confirmed[0] < bufferWidth && width > 0) || (confirmed[1] < bufferHeight && height > 0)) {
      r = Math.min(width > 0 ? confirmed[0] / width : r, height > 0 ? confirmed[1] / height : r)
      bufferWidth = Math.min(Math.round(width * r), confirmed[0])
      bufferHeight = Math.min(Math.round(height * r), confirmed[1])
      backend.resize(bufferWidth, bufferHeight, confirmed)
    }
    targetWidth = confirmed[0]
    targetHeight = confirmed[1]
    pixelRatio = r
  }

  function settleWaiters(): void {
    if (running || clock.pending || waiters.length === 0) return
    const done = waiters
    waiters = []
    for (const resolve of done) resolve()
  }

  /** Writes images set by the driver into slots the scene declares. */
  function applyImages(plot: PlotRecord, placement: PlotPlacement): void {
    for (const slot of plot.pendingImages) {
      if (slot >= placement.images.length) continue
      const source = plot.images[slot] ?? null
      placement.images[slot] = source !== null && isPixels(source) ? source : null
      backend.setImage(plot.slot, slot, source)
      plot.pendingImages.delete(slot)
    }
  }

  function applyDomains(plot: PlotRecord, placement: PlotPlacement): void {
    for (const [ramp, [lo, hi]] of plot.domains) {
      if (ramp * 2 + 1 >= placement.ramps.length) continue
      placement.ramps[ramp * 2] = lo
      placement.ramps[ramp * 2 + 1] = hi
    }
  }

  function buildOverlay(plot: PlotRecord): void {
    if (!plot.hasState || !plot.ops.hasOverlay) return
    const builder = createSceneBuilder(text)
    plot.ops.overlay(builder)
    plot.overlay = builder.finish()
    backend.setScene(plot.slot, LAYER_OVERLAY, plot.overlay)
  }

  function tint(plot: PlotRecord, placement: PlotPlacement, scene: Scene): void {
    if (!plot.hasState) return
    placement.palette.set(scene.palette)
    plot.ops.tint(placement.palette)
  }

  /** Whether a stepped value decide reads changed since the last decide. */
  function stepChanged(plot: PlotRecord, stepWidth: number, stepHeight: number): boolean {
    return stepWidth !== plot.stepWidth || stepHeight !== plot.stepHeight ||
      steppedSize(plot.width) !== plot.stepRest.width || steppedSize(plot.height) !== plot.stepRest.height
  }

  /**
   * decide when the input is new or a stepped value changed; emit when the input is new or the
   * emitKey changed. Returns whether it decided.
   */
  function decideAndEmit(plot: PlotRecord, stepWidth: number, stepHeight: number, inputNew: boolean, clockMs: number): boolean {
    const restWidth = steppedSize(plot.width)
    const restHeight = steppedSize(plot.height)
    if (!inputNew && !stepChanged(plot, stepWidth, stepHeight)) return false
    plot.stepWidth = stepWidth
    plot.stepHeight = stepHeight
    plot.stepRest = { width: restWidth, height: restHeight }
    const decision = plot.ops.decide({ width: stepWidth, height: stepHeight, text, atZoomOne: plot.stepRest })
    const oldScene = plot.scene
    let emittedNew = false
    if (inputNew || plot.scene === null || decision.emitKey !== plot.emitKey) {
      plot.emitKey = decision.emitKey
      const builder = createSceneBuilder(text)
      plot.ops.emit(builder)
      const scene = builder.finish()
      plot.scene = scene
      emittedNew = true
      if (plot.placement === null) plot.placement = createPlacement(scene)
      else adoptScene(plot.placement, scene)
      applyDomains(plot, plot.placement)
      for (let slot = 0; slot < plot.placement.images.length; slot++) if (plot.images[slot] != null) plot.pendingImages.add(slot)
      tint(plot, plot.placement, scene)
      backend.setScene(plot.slot, LAYER_MAIN, scene)
      buildOverlay(plot)
    }
    const placement = plot.placement
    if (placement === null) return true
    if (emittedNew && !inputNew && !reducedMotion && oldScene !== null && plot.scene !== null) {
      channelBoxesOf(oldScene, oldChannelBoxes)
      channelBoxesOf(plot.scene, newChannelBoxes)
      evictedByBox.fill(0)
      for (let c = 0; c < FADE_CHANNELS; c++) {
        const lost = oldChannelBoxes[c] & ~newChannelBoxes[c]
        if (lost === 0) continue
        const v = fadeValue(placement.fades, c, clockMs)
        if (v <= 0) continue
        for (let b = 0; b < BOX_LIMIT; b++) {
          if ((lost & (1 << b)) !== 0) evictedByBox[b] = Math.max(evictedByBox[b], v)
        }
      }
      for (let c = 0; c < FADE_CHANNELS; c++) {
        const target = decision.fades[c] ?? 1
        const boxesMask = newChannelBoxes[c]
        if (boxesMask === 0) {
          placement.fades[c * FADE_STRIDE] = target
          placement.fades[c * FADE_STRIDE + 1] = target
          placement.fades[c * FADE_STRIDE + 2] = 0
          continue
        }
        setFadeTarget(placement.fades, c, target, clockMs)
        if (target === 1) {
          let inherited = 0
          for (let b = 0; b < BOX_LIMIT; b++) {
            if ((boxesMask & (1 << b)) !== 0) inherited = Math.max(inherited, evictedByBox[b])
          }
          if (inherited > 0) {
            const cur = fadeValue(placement.fades, c, clockMs)
            const lifted = Math.min(1, cur + inherited)
            placement.fades[c * FADE_STRIDE] = lifted
            placement.fades[c * FADE_STRIDE + 2] = lifted === 1 ? 0 : clockMs
          }
        }
      }
    } else {
      for (let c = 0; c < FADE_CHANNELS; c++) setFadeTarget(placement.fades, c, decision.fades[c] ?? 1, clockMs)
      if (reducedMotion) settleFades(placement.fades)
    }
    return true
  }

  /**
   * `entering`: the plot was out of view at the last frame. Its fades are then settled, so what it
   * shows does not depend on the decisions it had while out of view.
   */
  function work(plot: PlotRecord, deviceX: number, deviceY: number, deviceWidth: number, deviceHeight: number, clockMs: number, entering: boolean): void {
    const zoom = camera.zoom
    const scale = contentScaleAt(zoom)
    const panned = plot.placement
    if (!entering && (plot.dirty & ~DIRTY_CAMERA) === 0 && panned !== null && plot.sent !== null &&
      panned.width === deviceWidth && panned.height === deviceHeight && panned.contentScale === scale * pixelRatio) {
      // Only the origin moved: no decide, place or palette work.
      panned.x = deviceX
      panned.y = deviceY
      const scalars = plot.sent.scalars
      if (scalars[0] !== deviceX || scalars[1] !== deviceY) {
        scalars[0] = deviceX
        scalars[1] = deviceY
        backend.setOrigin(plot.slot, deviceX, deviceY)
      }
      plot.dirty = 0
      return
    }
    const stepWidth = steppedSize(plot.width * zoom / scale)
    const stepHeight = steppedSize(plot.height * zoom / scale)
    const inputNew = (plot.dirty & DIRTY_INPUT) !== 0
    const hadScene = plot.scene
    // A new decision of the same input morphs from what the old one shows at this size; a new
    // input, a plot coming into view or reduced motion shows the new boxes at once.
    const deviceScale = scale * pixelRatio
    const morphs = !inputNew && !entering && !reducedMotion && plot.sent !== null && stepChanged(plot, stepWidth, stepHeight)
    if (morphs) {
      shownBoxes.fill(0)
      shownChannels.fill(1)
      plot.ops.place(deviceWidth, deviceHeight, deviceScale, shownBoxes, shownChannels)
    } else if (inputNew || entering || reducedMotion) plot.morph = null
    decideAndEmit(plot, stepWidth, stepHeight, inputNew, clockMs)
    const placement = plot.placement
    const scene = plot.scene
    if (placement === null || scene === null) return
    if (entering) settleFades(placement.fades)
    if ((plot.dirty & DIRTY_STATE) !== 0 && hadScene === scene) {
      tint(plot, placement, scene)
      buildOverlay(plot)
    }
    applyImages(plot, placement)
    placement.x = deviceX
    placement.y = deviceY
    placement.width = deviceWidth
    placement.height = deviceHeight
    placement.contentScale = deviceScale
    placement.opacity = opacityAt(plot, clockMs)
    placement.time = plot.time
    placement.trail = plot.trail
    plot.ops.place(deviceWidth, deviceHeight, placement.contentScale, placement.boxes, placement.channels)
    if (morphs) startMorph(plot, placement, clockMs)
    addMorph(plot, placement.boxes, placement.channels, clockMs)
    if (plot.sent === null) {
      plot.sent = snapshotOf(placement)
      writeScalars(placement, plot.sent.scalars)
      backend.setPlacement(plot.slot, placement)
    } else if (placementChanged(placement, plot.sent)) {
      recordSent(placement, plot.sent)
      backend.setPlacement(plot.slot, placement)
    }
    plot.dirty = 0
  }

  /**
   * Starts a morph from what the old decision shows at this size (shownBoxes, shownChannels, its own
   * morph added) to what the new one places, where they differ by more than MORPH_FROM device px in
   * a box. Measured at one size, the morph never holds back a zoom.
   */
  function startMorph(plot: PlotRecord, placement: PlotPlacement, clockMs: number): void {
    const boxes = placement.boxes
    const channels = placement.channels
    let moved = false
    for (let i = 0; i < boxes.length; i++) {
      const d = shownBoxes[i] - boxes[i]
      if (Number.isFinite(d) && Math.abs(d) > MORPH_FROM) {
        moved = true
        break
      }
    }
    if (!moved) {
      for (let i = 0; i < channels.length; i++) {
        const d = shownChannels[i] - channels[i]
        if (Number.isFinite(d) && Math.abs(d) > 1e-4) {
          moved = true
          break
        }
      }
    }
    if (!moved) return
    addMorph(plot, shownBoxes, shownChannels, clockMs)
    const morph = plot.morph ?? new Float32Array(boxes.length + channels.length)
    let far = 0
    for (let i = 0; i < boxes.length; i++) {
      const d = shownBoxes[i] - boxes[i]
      morph[i] = Number.isFinite(d) ? d : 0
      far = Math.max(far, Math.abs(morph[i]))
    }
    for (let i = 0; i < channels.length; i++) {
      const d = shownChannels[i] - channels[i]
      morph[boxes.length + i] = Number.isFinite(d) ? d : 0
    }
    plot.morph = far > MORPH_FROM ? morph : null
    plot.morphStart = clockMs
  }

  /** Adds what is left of the plot's morph to boxes and channels: (1 - t)^2 of it at t of MORPH_MS; ends it at 1. */
  function addMorph(plot: PlotRecord, boxes: Float32Array, channels: Float32Array, clockMs: number): void {
    const morph = plot.morph
    if (morph === null) return
    const t = (clockMs - plot.morphStart) / MORPH_MS
    if (t >= 1) {
      plot.morph = null
      return
    }
    const k = (1 - Math.max(t, 0)) ** 2
    for (let i = 0; i < boxes.length; i++) boxes[i] += k * morph[i]
    for (let i = 0; i < channels.length; i++) channels[i] += k * morph[boxes.length + i]
  }

  /** The plot's opacity on the fade clock: a set opacity fades in over FADE_MS. */
  function opacityAt(plot: PlotRecord, clockMs: number): number {
    if (plot.opacityFrom === plot.opacity) return plot.opacity
    if (plot.opacityStart !== plot.opacityStart) plot.opacityStart = clockMs
    const t = (clockMs - plot.opacityStart) / FADE_MS
    if (t >= 1) {
      plot.opacityFrom = plot.opacity
      return plot.opacity
    }
    return plot.opacityFrom + (plot.opacity - plot.opacityFrom) * Math.max(t, 0)
  }

  function anyFadeRunning(clockMs: number): boolean {
    let any = false
    for (const plot of plots) {
      if (plot.opacityFrom !== plot.opacity) {
        // Out of view or failed, nothing shows the fade: it ends at once.
        if (!plot.visible || plot.failed) plot.opacityFrom = plot.opacity
        else {
          any = true
          plot.dirty |= DIRTY_PLACE
        }
      }
      if (plot.morph !== null) {
        if (!plot.visible || plot.failed) plot.morph = null
        else {
          any = true
          plot.dirty |= DIRTY_PLACE
        }
      }
      if (plot.placement === null) continue
      if (fadesRunning(plot.placement.fades, clockMs)) any = true
      // The backend holds a fade's start on this clock, which restarts at 0 once no fade runs: read
      // then, an ended fade would show its start value. A settled fade is sent again before that.
      if (plot.sent !== null && !sameNumbers(plot.placement.fades, plot.sent.fades)) plot.dirty |= DIRTY_PLACE
    }
    return any
  }

  function plotAt(x: number, y: number): PlotRecord | null {
    const px = x * pixelRatio
    const py = y * pixelRatio
    for (let k = order.length - 1; k >= 0; k--) {
      const plot = order[k]
      const placement = plot.placement
      if (!plot.visible || placement === null || plot.scene === null) continue
      if (px < placement.x || py < placement.y || px > placement.x + placement.width || py > placement.y + placement.height) continue
      return plot
    }
    return null
  }

  function hitInside(plot: PlotRecord, scene: Scene, placement: PlotPlacement, dx: number, dy: number): SurfaceHit {
    let region = 0
    let regionRole = -1
    for (let r = scene.hitI.length / HIT_I_STRIDE - 1; r >= 0; r--) {
      regionRect(scene, placement, r, rectScratch)
      if (dx < rectScratch[0] || dy < rectScratch[1] || dx > rectScratch[2] || dy > rectScratch[3]) continue
      region = scene.hitI[r * HIT_I_STRIDE + HIT_ID]
      regionRole = scene.hitI[r * HIT_I_STRIDE + HIT_ROLE]
      break
    }
    let box = 0
    const boxCount = Math.min(BOX_LIMIT, scene.boxes.length / BOX_STRIDE)
    for (let b = boxCount - 1; b > 0; b--) {
      if (!boxDeclared(scene, b)) continue
      const x0 = placement.boxes[b * BOX_STRIDE]
      const y0 = placement.boxes[b * BOX_STRIDE + 1]
      const w = placement.boxes[b * BOX_STRIDE + 2]
      const h = placement.boxes[b * BOX_STRIDE + 3]
      if (dx < Math.min(x0, x0 + w) || dx > Math.max(x0, x0 + w) || dy < Math.min(y0, y0 + h) || dy > Math.max(y0, y0 + h)) continue
      box = b
      break
    }
    const boxRole = box * BOX_STRIDE + 2 < scene.boxes.length ? scene.boxes[box * BOX_STRIDE + 2] : ROLE.NONE
    return { plot: plot.id, region, role: regionRole >= 0 ? regionRole : boxRole, box }
  }

  /** Reports what a plot threw and keeps it out of the frame until its own setters run; it then starts over from decide. */
  function fail(plot: PlotRecord, error: unknown): void {
    plot.failed = true
    plot.dirty = 0
    plot.scene = null
    plot.overlay = null
    plot.sent = null
    plot.stepWidth = -1
    report(error, plot.id)
  }

  function removePlot(plot: PlotRecord): void {
    if (plot.removed) return
    plot.removed = true
    backend.destroyPlot(plot.slot)
    plots.splice(plots.indexOf(plot), 1)
    order = order.filter((p) => p !== plot)
  }

  function add<I, D extends Decision, H, S>(kit: PlotKit<I, D, H, S>, input: I, x: number, y: number, width: number, height: number): PlotHandle<I, H, S> {
    let decision: D | null = null
    let state: { value: S } | null = null
    const current = { input }
    const needDecision = () => {
      if (decision === null) throw new Error(`${kit.name}: no decision yet`)
      return decision
    }
    const ops: PlotOps = {
      decide(frame) {
        decision = kit.decide(current.input, frame)
        return decision
      },
      emit(builder) {
        kit.emit(current.input, needDecision(), builder)
      },
      hasOverlay: kit.overlay !== undefined,
      overlay(builder) {
        if (state !== null && kit.overlay !== undefined) kit.overlay(current.input, needDecision(), state.value, builder)
      },
      tint(palette) {
        if (state !== null && kit.tint !== undefined) kit.tint(current.input, needDecision(), state.value, palette)
      },
      place(w, h, contentScale, boxes, channels) {
        kit.place(needDecision(), w, h, contentScale, boxes, channels)
      },
    }
    const plot: PlotRecord = {
      id: nextId++, ops, slot: backend.createPlot(), removed: false, x, y, width, height,
      dirty: DIRTY_PLACE | DIRTY_INPUT, hasState: false, emitKey: '',
      stepWidth: -1, stepHeight: -1, stepRest: { width: -1, height: -1 },
      scene: null, overlay: null, placement: null, sent: null,
      time: PARKED, trail: Infinity, opacity: 1, opacityFrom: 1, opacityStart: 0, domains: new Map(), images: [], pendingImages: new Set(),
      morph: null, morphStart: 0, visible: false, failed: false,
    }
    plots.push(plot)
    order.push(plot)
    clock.request()
    const handle: PlotHandle<I, H, S> = {
      id: plot.id,
      setInput(next) {
        current.input = next
        mark(plot, DIRTY_INPUT | DIRTY_PLACE)
      },
      setState(next) {
        state = { value: next }
        plot.hasState = true
        mark(plot, DIRTY_STATE | DIRTY_PLACE)
      },
      setRect(nx, ny, nw, nh) {
        plot.x = nx
        plot.y = ny
        plot.width = nw
        plot.height = nh
        mark(plot, DIRTY_PLACE)
      },
      setTime(timeMs, trailMs) {
        plot.time = timeMs
        plot.trail = trailMs
        mark(plot, DIRTY_PLACE)
      },
      setDomain(ramp, lo, hi) {
        plot.domains.set(ramp, [lo, hi])
        const placement = plot.placement
        if (placement !== null) applyDomains(plot, placement)
        mark(plot, DIRTY_PLACE)
      },
      setImage(slot, source) {
        plot.images[slot] = source
        plot.pendingImages.add(slot)
        mark(plot, DIRTY_PLACE)
      },
      setOpacity(opacity) {
        // Never drawn: nothing to fade from.
        plot.opacityFrom = plot.sent === null ? opacity : plot.placement?.opacity ?? opacity
        plot.opacityStart = plot.sent === null || reducedMotion ? 0 : Number.NaN
        plot.opacity = opacity
        mark(plot, DIRTY_PLACE)
      },
      raise() {
        if (plot.removed) return
        order = order.filter((p) => p !== plot)
        order.push(plot)
        clock.request()
      },
      snapshot() {
        if (plot.scene === null || plot.placement === null) throw new Error(`${kit.name}: the plot has not been drawn yet`)
        return { scene: plot.scene, overlay: plot.overlay, placement: plot.placement }
      },
      remove() {
        if (plot.removed) return
        removePlot(plot)
        clock.request()
      },
      hit(cx, cy) {
        const placement = plot.placement
        const scene = plot.scene
        if (plot.removed || placement === null || scene === null || kit.hit === undefined) return null
        const dx = cx * pixelRatio - placement.x
        const dy = cy * pixelRatio - placement.y
        if (dx < 0 || dy < 0 || dx > placement.width || dy > placement.height) return null
        return kit.hit(current.input, needDecision(), { scene, placement, x: dx, y: dy, text })
      },
    }
    return handle
  }

  const surface: Surface = {
    get camera() {
      return camera
    },
    get pixelRatio() {
      return pixelRatio
    },
    setCamera(x, y, zoom) {
      camera.x = x
      camera.y = y
      camera.zoom = zoom
      markAll(DIRTY_CAMERA)
    },
    resize(width, height, ratio) {
      requested = [width, height, ratio]
      if (!lost) applySize()
      markAll(DIRTY_PLACE)
    },
    add,
    hit(x, y) {
      const plot = plotAt(x, y)
      if (plot === null || plot.placement === null || plot.scene === null) return null
      return hitInside(plot, plot.scene, plot.placement, x * pixelRatio - plot.placement.x, y * pixelRatio - plot.placement.y)
    },
    frame(rawNow) {
      if (disposed || lost) {
        running = false
        settleWaiters()
        return false
      }
      const now = rawNow < lastNow ? lastNow : (lastNow = rawNow)
      running = false
      try {
        if (!anyFadeRunning(now - epoch)) epoch = now
        const clockMs = now - epoch
        const zoom = camera.zoom
        const toDevice = zoom * pixelRatio
        // A plot's first scene is the costly step. Past the budget the rest wait a frame each:
        // they enter by opacity anyway, and no frame carries every plot's build at once.
        const started = performance.now()
        let built = 0
        let waiting = false
        for (const plot of plots) {
          const deviceX = (plot.x - camera.x) * toDevice
          const deviceY = (plot.y - camera.y) * toDevice
          const deviceWidth = plot.width * toDevice
          const deviceHeight = plot.height * toDevice
          const wasVisible = plot.visible
          plot.visible = deviceX < targetWidth + VIEW_MARGIN && deviceY < targetHeight + VIEW_MARGIN &&
            deviceX + deviceWidth > -VIEW_MARGIN && deviceY + deviceHeight > -VIEW_MARGIN
          if (!plot.visible || plot.dirty === 0 || plot.failed) continue
          if (plot.scene === null) {
            if (built > 0 && performance.now() - started > BUILD_BUDGET_MS) {
              waiting = true
              continue
            }
            built++
          }
          try {
            work(plot, deviceX, deviceY, deviceWidth, deviceHeight, clockMs, !wasVisible)
          } catch (error) {
            fail(plot, error)
          }
        }
        if (drawOrder.length < order.length) drawOrder = new Int32Array(order.length * 2)
        let count = 0
        for (const plot of order) if (plot.visible && !plot.failed && plot.scene !== null) drawOrder[count++] = plot.slot
        try {
          backend.draw(drawOrder, count, clockMs, background)
        } catch (error) {
          report(error, null)
        }
        running = anyFadeRunning(clockMs)
        if (waiting) clock.request()
      } finally {
        // The clock clears `pending` before it calls frame, so a frame it schedules next is not counted here.
        if (!running) settleWaiters()
      }
      return running
    },
    get idle() {
      return !running && !clock.pending
    },
    whenIdle() {
      if (!running && !clock.pending) return Promise.resolve()
      return new Promise<void>((resolve) => waiters.push(resolve))
    },
    contextLost() {
      lost = true
      backend.contextLost()
    },
    contextRestored() {
      if (disposed) return
      backend.contextRestored()
      // Lost again while the backend built: wait for the next restore.
      if (backend.lost) return
      lost = false
      // A resize while lost reached no buffer; the buffer is sized before the placements are sent.
      applySize()
      backend.setFont(text.font)
      for (const plot of plots) {
        if (plot.failed || plot.scene === null) continue
        try {
          backend.setScene(plot.slot, LAYER_MAIN, plot.scene)
          if (plot.overlay !== null) backend.setScene(plot.slot, LAYER_OVERLAY, plot.overlay)
          if (plot.placement !== null) {
            backend.setPlacement(plot.slot, plot.placement)
            if (plot.sent !== null) recordSent(plot.placement, plot.sent)
            for (let slot = 0; slot < plot.placement.images.length; slot++) {
              const source = plot.images[slot]
              if (source != null && !plot.pendingImages.has(slot)) backend.setImage(plot.slot, slot, source)
            }
          }
        } catch (error) {
          fail(plot, error)
        }
      }
      markAll(DIRTY_PLACE)
    },
    dispose() {
      if (disposed) return
      for (const plot of plots.slice()) removePlot(plot)
      disposed = true
      clock.stop()
      backend.dispose()
      running = false
      const done = waiters
      waiters = []
      for (const resolve of done) resolve()
    },
  }
  return surface
}

