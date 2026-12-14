// The stimulus stage under a gaze plot, shared by the scanpath and the fixation heatmap: the view
// DATA frames in stimulus px (the world a kit wants shown, centred at an aspect held between 1:3 and
// 3:1), its two scales, the paper and the picture in its background mode (stimulusBackground.ts),
// and the point a pointer grabs. The fixation under a time is intervalAt (timelineUtils.ts).
import type { Rect } from '$lib/data/media/mediaAlignment'
import type { StimulusBackground } from '$lib/plots/shared/stimulusBackground'
import { ticksPerUnitFor, type HitProbe } from '../kit'
import { dataAt } from '../placement'
import { BOX_STRIDE, type SceneBuilder } from '../scene'
import { BOX, declareFrame } from './frame'
import { INK } from './tokens'

/** The image slot of the stimulus: both stimulus kits declare it first, in the scene and in an overlay. */
export const STIMULUS_SLOT = 0

/** How far 'dimmed' washes the grey picture toward the paper (stimulusBackground.ts, DIM_ALPHA). */
const DIM_ALPHA = 0.5
/** The stage's aspect never passes 1:3 or 3:1 (worldAspect): a line of fixations is not a sliver. */
const ASPECT_LIMIT = 3

/** What DATA frames: the view in stimulus px and its aspect (layout.aspect), and its scales. */
export interface Stage {
  readonly view: Rect
  readonly aspect: number
  /** The scales' base, at or before everything drawn on the stage, and their ticks per stimulus px. */
  readonly baseX: number
  readonly baseY: number
  readonly ticksPerUnit: number
}

/**
 * The stage of a world rect: the world centred in the view of its aspect held within 1:3 to 3:1
 * (fitView's letterbox). `reach` holds every mark drawn on it, where marks pass the world.
 */
export function stageOf(world: Rect, reach: Rect = world): Stage {
  const aspect = Math.min(Math.max(world.height > 0 && world.width > 0 ? world.width / world.height : 1, 1 / ASPECT_LIMIT), ASPECT_LIMIT)
  let view: Rect
  if (world.width / world.height > aspect) {
    const height = world.width / aspect
    view = { x: world.x, y: world.y - (height - world.height) / 2, width: world.width, height }
  } else {
    const width = world.height * aspect
    view = { x: world.x - (width - world.width) / 2, y: world.y, width, height: world.height }
  }
  const baseX = Math.min(view.x, reach.x)
  const baseY = Math.min(view.y, reach.y)
  const extent = Math.max(view.x + view.width, reach.x + reach.width) - baseX
  const extentY = Math.max(view.y + view.height, reach.y + reach.height) - baseY
  // Twice the extent within 2^30 ticks: room for a scale's window past the marks.
  return { view, aspect, baseX, baseY, ticksPerUnit: ticksPerUnitFor(8 * Math.max(extent, extentY), 65536) }
}

/** The frame with DATA on the stage in stimulus px: x on scale 0, y on scale 1, y growing downward as the eye tracker's. */
export function declareStage(b: SceneBuilder, stage: Stage): void {
  const v = stage.view
  declareFrame(b, 0, 1)
  b.scale(0, stage.baseX, stage.ticksPerUnit, v.x, v.width)
  b.scale(1, stage.baseY, stage.ticksPerUnit, v.y, v.height)
}

/** A point of the stage (stimulus px) in device px from the plot origin, at the placement's view of it. */
export function stageToDevice(probe: HitProbe, x: number, y: number): { readonly x: number; readonly y: number } {
  const p = probe.placement
  const o = BOX.DATA * BOX_STRIDE
  return {
    x: p.boxes[o] + ((x - p.view[0]) / p.view[1]) * p.boxes[o + 2],
    y: p.boxes[o + 1] + ((y - p.view[2]) / p.view[3]) * p.boxes[o + 3],
  }
}

/**
 * The point a pointer grabs: of points 0 to count - 1 at xs, ys (stimulus px) with a radius each
 * (content px, negative for one not shown), the nearest whose disc grown to `least` plus `margin`
 * holds the pointer; a tie goes to the later point, drawn on top. -1 for none.
 */
export function grabPoint(probe: HitProbe, xs: ArrayLike<number>, ys: ArrayLike<number>, count: number, radius: (i: number) => number, least: number, margin: number): number {
  const p = probe.placement
  const wx = dataAt(probe.scene, p, BOX.DATA, 0, probe.x)
  const wy = dataAt(probe.scene, p, BOX.DATA, 1, probe.y)
  // Content px per stimulus px: DATA keeps the view's aspect, so x and y agree.
  const zoom = p.boxes[BOX.DATA * BOX_STRIDE + 2] / p.view[1] / p.contentScale
  let best = -1
  let bestDist = Infinity
  for (let i = 0; i < count; i++) {
    const r = radius(i)
    if (r < 0) continue
    const dist = Math.hypot(wx - xs[i], wy - ys[i]) * zoom
    if (dist <= Math.max(r, least) + margin && dist <= bestDist) {
      best = i
      bestDist = dist
    }
  }
  return best
}

/** Paper in palette entry `paper` over x0, y0 to x1, y1 of `box`, and its outline in the rule's ink. */
export function emitPaper(b: SceneBuilder, box: number, x0: number, y0: number, x1: number, y1: number, paper: number): void {
  b.rect(box, x0, y0, x1, y1, 0, 0, 0, 0, paper)
  b.rect(box, x0, y0, x1, y1, 0, 0, 0, 0, INK.RULE, 0, 1)
}

/**
 * The picture in image slot `slot` over x0, y0 to x1, y1 of `box`: as it is for 'image', grey for
 * 'grayscale', grey washed halfway to the paper for 'dimmed'. An empty slot leaves the paper.
 */
export function emitPicture(b: SceneBuilder, box: number, x0: number, y0: number, x1: number, y1: number, slot: number, background: StimulusBackground, paper: number): void {
  const grey = background === 'grayscale' || background === 'dimmed' ? 1 : 0
  b.picture(box, x0, y0, x1, y1, 0, 0, 0, 0, slot, grey, background === 'dimmed' ? DIM_ALPHA : 0, paper)
}
