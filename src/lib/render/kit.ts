// The kit contract: what the author of a plot writes. A kit is plain functions over its input.
// It never draws; it says what the plot is (emit), which discrete choices fit a size (decide) and
// where its boxes are at an exact size (place). The surface, the painter and the serializer do
// the rest.
//
//   decide   when the input changes or a stepped size or scale window changes. May measure text
//            and allocate. Returns the decision: discrete choices only. Before the first emit
//            there are no windows to give it, so after an emit decide runs once more with the
//            scene's windows, and emit again only if that changes the emitKey.
//   place    every frame. Arithmetic only, from the decision and the exact size into the boxes and
//            the place channels. Stateless and continuous under one decision: the same size gives
//            the same layout, a small change of size a small change of layout. A new decision may
//            move the boxes; the surface morphs them over MORPH_MS, so at rest every plot shows its
//            best layout for the size and in motion nothing jumps.
//   emit     when the input or the decision's emitKey changes. Writes the scene.
//   overlay  when the driver's state changes (hover, shared cursor). Writes a small scene drawn
//            over the main one with the same placement.
//   tint     when the driver's state changes. Rewrites palette entries (highlight, dimming).
//   hit      on pointer input, in unit or data space of its boxes.
//
// Contract file. Implemented by
//   kit/rules.ts    checkKit: CheckKit
//   kit/still.ts    plotStill: PlotStill
//   kit/render.ts   render: Render (render.ts)
//   kit/spans.ts    packSpans: PackSpans, packValueSpans: PackValueSpans
import type { Typesetter } from './font'
import type { PlotPlacement } from './placement'
import type { Scene, SceneBuilder, SpanField, ValueSpanField } from './scene'

/** What decide returns. A kit extends it with whatever place and emit need (measured widths, the levels shown). */
export interface Decision {
  /** emit runs again when this differs from the last decision's. Everything else in a decision reaches the screen through place or the fades. */
  readonly emitKey: string
  /** FADE_CHANNELS targets, 0 or 1: what is shown at this size. The surface eases toward them. */
  readonly fades: Float32Array
}

export interface DecideFrame {
  /** Plot size in content pixels, stepped down: a multiple of DECIDE_STEP at zoom 1, times the zoom's step (placement.ts, decideSize). */
  readonly width: number
  readonly height: number
  readonly text: Typesetter
  /**
   * The plot's size in content pixels at zoom 1 (its size in board units), stepped to
   * DECIDE_STEP. Absent where nothing zooms out (an export, a still): then the size above. The fit guard
   * reads it to tell a plot too small for its tile from one that is only zoomed out.
   */
  readonly atZoomOne?: { readonly width: number; readonly height: number }
}

/** A pointer position for `hit`: device pixels relative to the plot origin. Use unitAt and dataAt (placement.ts) to enter a box. */
export interface HitProbe {
  readonly scene: Scene
  readonly placement: PlotPlacement
  readonly x: number
  readonly y: number
  /** The typesetter the scene was built with, for hits on text (names, legend items). */
  readonly text: Typesetter
}

/**
 * I input, D decision, H what a hit returns, S the driver's state for overlay and tint (hover,
 * highlights, shared cursor). The engine passes S through without reading it.
 */
export interface PlotKit<I, D extends Decision = Decision, H = unknown, S = unknown> {
  readonly name: string
  decide(input: I, frame: DecideFrame): D
  /**
   * Writes every box the scene uses into `boxes` (x, y, width, height in device pixels relative to
   * the plot origin; box 0 is 0, 0, width, height) and the place channels the scene uses into
   * `channels`. `width` and `height` are the exact size in device pixels; `contentScale` is device
   * pixels per content pixel.
   */
  place(decision: D, width: number, height: number, contentScale: number, boxes: Float32Array, channels: Float32Array): void
  emit(input: I, decision: D, scene: SceneBuilder): void
  overlay?(input: I, decision: D, state: S, scene: SceneBuilder): void
  /** `palette` holds the scene's own colours on entry. */
  tint?(input: I, decision: D, state: S, palette: Float32Array): void
  hit?(input: I, decision: D, probe: HitProbe): H | null
}

// ---------------------------------------------------------------------------------------------
// What a kit may not do. Each rule is checked by checkKit on what the kit produces: its boxes
// over sweeps of sizes, its emitted scene, and the source text of its place function. For place
// the sweep is the proof; the source check is a readable hint that names the usual offenders.
// ---------------------------------------------------------------------------------------------

export const KIT_RULES = {
  'place-stateless': 'place called again with the same arguments, after calls at other sizes, writes the same bytes.',
  'place-continuous': 'Over sweeps of the width, of the height and of the board zoom (size and content scale together, contentScaleAt) in steps of PLACE_SWEEP_STEP device pixels, each long enough to cross several DECIDE_STEP boundaries and deciding again at each one, every box value is continuous under one decision: it never moves by more than PLACE_SLOPE_LIMIT times the step, and while it moves it takes as many distinct values as a continuous function would. Nothing is rounded, floored or snapped to any grid, in place or in a helper. Across a new decision a box may move: the surface morphs it.',
  'place-box-zero': 'Box 0 is 0, 0, width, height.',
  'still-centred': 'Standing still with its fades settled, at every board zoom of a dense ladder from 0.25 to 1 (STILL_ZOOMS, size and content scale together), the plot is painted with its ink centred in its area: the centre of the ink is within STILL_CENTRE of the area\'s width and of its height from the area\'s centre. A plot whose ink is only a placeholder\'s sign is left out.',
  'place-arithmetic-only': 'The source of place holds none of PLACE_FORBIDDEN: no rounding, no allocation, no text measuring, no array methods that allocate. A hint only: it cannot see helpers, the place-continuous sweep is the proof.',
  'decide-deterministic': 'decide called twice with the same input and frame returns the same emitKey and fades, and every fade target is 0 or 1.',
  'emit-deterministic': 'emit called twice with the same input and decision produces the same scene.',
  'emit-valid': 'The emitted scene passes validateScene, and uses only boxes that place writes.',
  'emit-glyphs': 'Every character the kit writes has a glyph in the font tables (SceneBuilder.missing is empty): a missing one would draw nothing.',
  'no-abutting-rects': 'A box holds no chain of more than ABUT_LIMIT RECT marks that share an edge exactly: a tiling is a field.',
} as const
export type KitRule = keyof typeof KIT_RULES

/** Step of the place sweep in device pixels. */
export const PLACE_SWEEP_STEP = 0.01
/** A box value may move at most this many times as fast as the size. A rounded value jumps by 1 over a step of 0.01. */
export const PLACE_SLOPE_LIMIT = 8
export const ABUT_LIMIT = 4
/** Regular expression sources matched against place.toString() with its comments removed: a hint, see place-arithmetic-only. */
export const PLACE_FORBIDDEN: readonly string[] = [
  'Math\\.(round|floor|ceil|trunc|fround)\\b',
  '\\.toFixed\\(',
  '\\|\\s*0\\b',
  '>>>?\\s*0\\b',
  '%\\s*[\\d.]',
  '~~',
  '\\bnew\\b',
  '\\.(measure|shape)\\(',
  '\\.(map|filter|slice|concat|push|flat|join|split)\\(',
  '\\[\\s*\\]',
  '`',
]

export interface KitViolation {
  rule: KitRule
  detail: string
}

export interface CheckKitOptions {
  /** Sizes in device pixels the sweeps start from; default a small, a medium and a large plot. */
  sizes?: readonly (readonly [number, number])[]
  /** Content scales to sweep at; default 1 and 2. */
  contentScales?: readonly number[]
}

/** Runs every rule against a kit with one input. Empty when the kit keeps the contract. */
export type CheckKit = <I, D extends Decision, H, S>(kit: PlotKit<I, D, H, S>, input: I, text: Typesetter, options?: CheckKitOptions) => KitViolation[]

// ---------------------------------------------------------------------------------------------
// Helpers for kits and drivers
// ---------------------------------------------------------------------------------------------

/** A plot at one size, ready for the painter or the serializer: decide, place, emit, fades settled. encodeScene(scene, placement) makes it a still file (scene.ts). */
export interface Still {
  scene: Scene
  /** The overlay scene, when the kit has one and a state was given. */
  overlay: Scene | null
  placement: PlotPlacement
}
/**
 * `width` and `height` are content pixels; the placement is `width * scale` by `height * scale`
 * device pixels at content scale `scale`, at the origin.
 */
export type PlotStill = <I, D extends Decision, H, S>(kit: PlotKit<I, D, H, S>, input: I, text: Typesetter, width: number, height: number, scale: number, state?: S, zoom?: number) => Still

/**
 * Ticks per data unit for a scale whose marks extend over `extent` data units: the largest power
 * of two up to `finest` that keeps extent * ticks below 2^32, so every tick fits a u32. The
 * cumulative tables of span fields are 64-bit and need nothing more. For time in milliseconds the
 * finest is TIME_TICKS_PER_MS.
 */
export function ticksPerUnitFor(extent: number, finest: number): number {
  let ticks = finest
  while (ticks > 1 / 1024 && extent * ticks >= 4294967296) ticks /= 2
  return ticks
}

/** Rows of segments in data units, as a kit has them. */
export interface SpanRows {
  /** Per row + 1: the range of segments [rowStart[r], rowStart[r + 1]). */
  rowStart: Uint32Array
  /** Start and end of every segment in data units; within a row ascending and not overlapping. */
  start: Float64Array
  end: Float64Array
  /** Look of every segment, below styleCount. */
  style: Uint8Array | Uint16Array | Uint32Array
  /** The looks table of the field (scene.ts, SPANS): every look's weights sum to SPAN_WEIGHT_STEPS. */
  styles: Float32Array
  styleCount: number
  slotCount: number
  /** The scale the ticks are on: its base and resolution. */
  base: number
  ticksPerUnit: number
}
/**
 * Packs rows into a slot span field: ticks, style bits, split long segments, the slots of every
 * row and the cumulative tables. Segments are clamped to tick 0 at the scale's base. Memoise the
 * result per input: the builder and the backend recognise the arrays by reference and upload
 * nothing twice. No limit on looks or slots beyond SPAN_STYLE_BITS_LIMIT style bits.
 */
export type PackSpans = (rows: SpanRows) => SpanField

/** Rows of valued segments (a timeline heatmap): as SpanRows, with a value per segment, NaN missing. */
export interface ValueSpanRows {
  rowStart: Uint32Array
  start: Float64Array
  end: Float64Array
  value: Float32Array | Float64Array
  base: number
  ticksPerUnit: number
}
/** Packs valued rows into a value span field (scene.ts, SPANS_VALUES). Memoise as PackSpans. */
export type PackValueSpans = (rows: ValueSpanRows) => ValueSpanField
