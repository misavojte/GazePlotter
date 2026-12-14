// The parameter rows: per plot two rows (one per layer) of two textures carry its placement. They
// are composed into a CPU mirror; a row whose bytes changed is uploaded at the next draw, as one
// span per texture. A pan rewrites two floats per plot and uploads one span of float rows.
import { FADE_STRIDE, isParked, windowTicks, type PlotPlacement } from '../placement'
import {
  BANDS_XS, BANDS_YS, BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, FIELD_BANDS, FIELD_GRID, FIELD_SPANS, FIELD_STRIDE, GRID_PYRAMID,
  GRID_VALUES, NONE8, PLACE_CHANNELS, RAMP_FLAGS, RAMP_HI, RAMP_LO, RAMP_SHARED, RAMP_STRIDE, SCALE_LENGTH, SCALE_ORIGIN,
  SCALE_STRIDE, SCALE_TICKS_PER_UNIT, SPANS_CUM, SPANS_META, SPANS_ROWS, SPANS_SLOT_LISTS, SPANS_STARTS, SPANS_STYLES,
  TIME_TICKS_PER_MS, type Scene, type SceneBlock,
} from '../scene'
import { LAYER_MAIN } from '../surface'
import { DirtyRows } from './ranges'
import { FORMAT_RGBA32F, FORMAT_RGBA32UI, type GpuResources } from './resources'
import {
  RF_BOXES, RF_FADES, RF_HEAD, RF_PLACE, RF_RAMPS, RF_SCALES, RF_TIME, RI_BOXES, RI_FIELDS, RI_HEAD, RI_SCALES, ROW_TEXELS, UNIT,
} from './shaders/layout'
import type { GpuState, LayerState, SlotState } from './state'

/** Layers per plot: the main scene and the overlay. */
export const LAYERS = 2
export const SLOT_CAPACITY = 8
const ROW_FLOATS = ROW_TEXELS * 4
const TWO_32 = 4294967296
/** A trail of Infinity in a float32 row: sinceEnd over this is 0, the mark stays. */
const TRAIL_FOREVER = 1e30
/** Field words that name a block, per field kind. */
const GRID_WORDS: readonly number[] = [GRID_VALUES, GRID_PYRAMID]
const SPANS_WORDS: readonly number[] = [SPANS_STARTS, SPANS_META, SPANS_CUM, SPANS_ROWS, SPANS_STYLES, SPANS_SLOT_LISTS]
const BANDS_WORDS: readonly number[] = [BANDS_XS, BANDS_YS]
const NO_WORDS: readonly number[] = []

function mod32(v: number): number {
  return ((v % TWO_32) + TWO_32) % TWO_32
}

function sameWords(a: Uint32Array, at: number, b: Uint32Array): boolean {
  for (let i = 0; i < b.length; i++) if (a[at + i] !== b[i]) return false
  return true
}

function ownView(scene: Scene): Float64Array {
  const count = scene.scales.length / SCALE_STRIDE
  const view = new Float64Array(count * 2)
  for (let s = 0; s < count; s++) {
    view[s * 2] = scene.scales[s * SCALE_STRIDE + SCALE_ORIGIN]
    view[s * 2 + 1] = scene.scales[s * SCALE_STRIDE + SCALE_LENGTH]
  }
  return view
}

export class ParameterRows {
  /** Slots the mirrors (and the row textures) have room for. */
  capacity = SLOT_CAPACITY
  private f = new Float32Array(SLOT_CAPACITY * LAYERS * ROW_FLOATS)
  private fBits = new Uint32Array(this.f.buffer)
  private i = new Uint32Array(SLOT_CAPACITY * LAYERS * ROW_FLOATS)
  private readonly dirtyF = new DirtyRows()
  private readonly dirtyI = new DirtyRows()
  private readonly scratchF = new Float32Array(ROW_FLOATS)
  private readonly scratchFBits = new Uint32Array(this.scratchF.buffer)
  private readonly scratchI = new Uint32Array(ROW_FLOATS)
  private readonly windowScratch = new Float64Array(3)

  /** `blockOffset` gives where a block sits in its arena, which a field row names. */
  constructor(
    private readonly res: GpuResources,
    private readonly blockOffset: (data: SceneBlock) => number,
  ) {}

  /** The row textures at the present capacity. */
  createTextures(): Pick<GpuState, 'rowF' | 'rowI'> {
    return {
      rowF: this.res.createStorage(UNIT.ROW_F, ROW_TEXELS, this.capacity * LAYERS, FORMAT_RGBA32F, 'plot parameter rows'),
      rowI: this.res.createStorage(UNIT.ROW_I, ROW_TEXELS, this.capacity * LAYERS, FORMAT_RGBA32UI, 'plot parameter rows'),
    }
  }

  /** Gives the mirrors (and the row textures, with a context) room for `capacity` slots, keeping the rows below it. */
  resize(capacity: number, state: GpuState | null): void {
    const res = this.res
    if (state) res.checkSize(ROW_TEXELS, capacity * LAYERS, 'plot parameter rows')
    const keep = Math.min(capacity, this.capacity) * LAYERS * ROW_FLOATS
    const f = new Float32Array(capacity * LAYERS * ROW_FLOATS)
    f.set(this.f.subarray(0, keep))
    const i = new Uint32Array(capacity * LAYERS * ROW_FLOATS)
    i.set(this.i.subarray(0, keep))
    this.f = f
    this.fBits = new Uint32Array(f.buffer)
    this.i = i
    this.capacity = capacity
    this.dirtyF.clear()
    this.dirtyI.clear()
    if (!state) return
    res.deleteTexture(state.rowF)
    res.deleteTexture(state.rowI)
    state.rowF = res.createStorage(UNIT.ROW_F, ROW_TEXELS, capacity * LAYERS, FORMAT_RGBA32F, 'plot parameter rows')
    res.uploadRows(FORMAT_RGBA32F, ROW_TEXELS, 0, capacity * LAYERS, this.f, 0)
    state.rowI = res.createStorage(UNIT.ROW_I, ROW_TEXELS, capacity * LAYERS, FORMAT_RGBA32UI, 'plot parameter rows')
    res.uploadRows(FORMAT_RGBA32UI, ROW_TEXELS, 0, capacity * LAYERS, this.i, 0)
  }

  /** The context is back: every row zero and nothing to upload. */
  reset(): void {
    this.f.fill(0)
    this.i.fill(0)
    this.dirtyF.clear()
    this.dirtyI.clear()
  }

  /** Moves a row's plot to (x, y) without composing it again. */
  setOrigin(row: number, x: number, y: number): void {
    const at = row * ROW_FLOATS + RF_HEAD * 4
    this.f[at] = x
    this.f[at + 1] = y
    this.dirtyF.add(row)
  }

  /** Writes a slot's two rows into the mirror (zeros for a slot that is gone); a row whose bytes changed is uploaded at the next draw. */
  write(slot: number, s: SlotState | null): void {
    for (let l = 0; l < LAYERS; l++) {
      const row = slot * LAYERS + l
      this.compose(l, s ? s.layers[l] : null, s ? s.placement : null)
      const at = row * ROW_FLOATS
      if (!sameWords(this.fBits, at, this.scratchFBits)) {
        this.f.set(this.scratchF, at)
        this.dirtyF.add(row)
      }
      if (!sameWords(this.i, at, this.scratchI)) {
        this.i.set(this.scratchI, at)
        this.dirtyI.add(row)
      }
    }
  }

  upload(state: GpuState): void {
    const { res, dirtyF, dirtyI } = this
    if (dirtyF.end > dirtyF.first) {
      res.bind(UNIT.ROW_F, state.rowF)
      res.uploadRows(FORMAT_RGBA32F, ROW_TEXELS, dirtyF.first, dirtyF.end - dirtyF.first, this.f, dirtyF.first * ROW_FLOATS)
      dirtyF.clear()
    }
    if (dirtyI.end > dirtyI.first) {
      res.bind(UNIT.ROW_I, state.rowI)
      res.uploadRows(FORMAT_RGBA32UI, ROW_TEXELS, dirtyI.first, dirtyI.end - dirtyI.first, this.i, dirtyI.first * ROW_FLOATS)
      dirtyI.clear()
    }
  }

  /** Writes one parameter row into the scratch rows: zeros when the layer or the placement is missing. */
  private compose(layerIndex: number, layer: LayerState | null, placement: PlotPlacement | null): void {
    const { scratchF, scratchI, windowScratch } = this
    scratchF.fill(0)
    scratchI.fill(0)
    if (!layer || !placement) return
    const scene = layer.scene
    const p = placement
    scratchF[RF_HEAD * 4] = p.x
    scratchF[RF_HEAD * 4 + 1] = p.y
    scratchF[RF_HEAD * 4 + 2] = p.contentScale
    scratchF[RF_HEAD * 4 + 3] = p.opacity
    const parked = isParked(p.time)
    const now = parked ? 0 : p.time * TIME_TICKS_PER_MS
    const whole = Math.floor(now)
    scratchF[RF_TIME * 4] = now - whole
    scratchF[RF_TIME * 4 + 1] = Math.min(p.trail * TIME_TICKS_PER_MS, TRAIL_FOREVER)
    scratchF[RF_TIME * 4 + 2] = parked ? 1 : 0
    scratchI[RI_HEAD * 4] = mod32(whole)
    scratchI[RI_HEAD * 4 + 1] = layer.paletteStart
    scratchI[RI_HEAD * 4 + 2] = layer.paletteLength
    scratchF.set(p.boxes.subarray(0, BOX_LIMIT * BOX_STRIDE), RF_BOXES * 4)
    scratchF.set(p.channels.subarray(0, PLACE_CHANNELS), RF_PLACE * 4)
    scratchF.set(p.fades.subarray(0, FADE_CHANNELS * FADE_STRIDE), RF_FADES * 4)
    for (let b = 0; b < BOX_LIMIT; b++) {
      const x = b * BOX_STRIDE < scene.boxes.length ? scene.boxes[b * BOX_STRIDE] : NONE8
      const y = b * BOX_STRIDE + 1 < scene.boxes.length ? scene.boxes[b * BOX_STRIDE + 1] : NONE8
      scratchI[RI_BOXES * 4 + b] = x | (y << 8)
    }
    const scaleCount = scene.scales.length / SCALE_STRIDE
    // An overlay may declare more scales than its plot has windows: those show the overlay's own (rare, so allocated here).
    const viewed = p.view.length >= scaleCount * 2 ? p : { ...p, view: ownView(scene) }
    for (let s = 0; s < scaleCount; s++) {
      windowTicks(scene, viewed, s, windowScratch)
      scratchI[RI_SCALES * 4 + s] = mod32(windowScratch[0])
      scratchF[(RF_SCALES + s) * 4] = windowScratch[1]
      scratchF[(RF_SCALES + s) * 4 + 1] = windowScratch[2]
      // The playback time on this scale from the window origin, for MARK_NOW points (placement.ts, nowUnit).
      if (!parked) scratchF[(RF_SCALES + s) * 4 + 2] = (p.time - viewed.view[s * 2]) * scene.scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT]
    }
    const rampCount = scene.ramps.length / RAMP_STRIDE
    const ownDomains = layerIndex === LAYER_MAIN
    for (let r = 0; r < rampCount; r++) {
      const at = (RF_RAMPS + r * 2) * 4
      scratchF.set(scene.ramps.subarray(r * RAMP_STRIDE, r * RAMP_STRIDE + RAMP_STRIDE), at)
      // The overlay keeps its own domains except where a ramp is shared (placement.ts, overlayPlacement).
      if ((ownDomains || (scene.ramps[r * RAMP_STRIDE + RAMP_FLAGS] & RAMP_SHARED) !== 0) && p.ramps.length >= r * 2 + 2) {
        scratchF[at + RAMP_LO] = p.ramps[r * 2]
        scratchF[at + RAMP_HI] = p.ramps[r * 2 + 1]
      }
    }
    const fieldCount = scene.fields.length / FIELD_STRIDE
    for (let k = 0; k < fieldCount; k++) {
      const src = k * FIELD_STRIDE
      const at = RI_FIELDS * 4 + src
      scratchI.set(scene.fields.subarray(src, src + FIELD_STRIDE), at)
      const kind = scene.fields[src]
      const words = kind === FIELD_GRID ? GRID_WORDS : kind === FIELD_SPANS ? SPANS_WORDS : kind === FIELD_BANDS ? BANDS_WORDS : NO_WORDS
      for (const w of words) {
        const data = scene.blocks[scene.fields[src + w]]
        scratchI[at + w] = data ? this.blockOffset(data) : 0
      }
    }
  }
}
