// plotStill: one plot at one size with its fades settled, for the painter, the serializer and tests.
import { createSceneBuilder } from '../build/builder'
import type { Decision, PlotKit, PlotStill, Still } from '../kit'
import type { Typesetter } from '../font'
import { contentScaleAt, createPlacement, decideSize, FADE_STRIDE } from '../placement'
import { FADE_CHANNELS, type Scene } from '../scene'

export const plotStill: PlotStill = <I, D extends Decision, H, S>(
  kit: PlotKit<I, D, H, S>, input: I, text: Typesetter, width: number, height: number, scale: number, state?: S, zoom = 1,
): Still => {
  const emit = (d: D): Scene => {
    const builder = createSceneBuilder(text)
    kit.emit(input, d, builder)
    return builder.finish()
  }
  const decision = kit.decide(input, { ...decideSize(width, height, zoom), text })
  const scene = emit(decision)
  const placement = createPlacement(scene)
  placement.x = 0
  placement.y = 0
  placement.width = width * zoom * scale
  placement.height = height * zoom * scale
  placement.contentScale = contentScaleAt(zoom) * scale
  kit.place(decision, placement.width, placement.height, placement.contentScale, placement.boxes, placement.channels)
  for (let c = 0; c < FADE_CHANNELS; c++) {
    const target = c < decision.fades.length ? decision.fades[c] : 1
    placement.fades[c * FADE_STRIDE] = target
    placement.fades[c * FADE_STRIDE + 1] = target
    placement.fades[c * FADE_STRIDE + 2] = 0
  }
  let overlay: Scene | null = null
  if (state !== undefined) {
    if (kit.tint) kit.tint(input, decision, state, placement.palette)
    if (kit.overlay) {
      const top = createSceneBuilder(text)
      kit.overlay(input, decision, state, top)
      overlay = top.finish()
    }
  }
  return { scene, overlay, placement }
}
