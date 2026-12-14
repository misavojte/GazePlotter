/**
 * A plot view as a figure page, with no screen and no DOM: the same scene the
 * board draws, laid out at the page's size with the margin around it, then
 * written as SVG or painted to pixels. The browser's export and the command
 * line both draw through this, so a figure is the same wherever it is made.
 */
import type { PlotView } from '$lib/plots/definePlot'
import { plotStill } from '$lib/render/kit/still'
import type { Font, Typesetter } from '$lib/render/font'
import { paint, toRgba8 } from '$lib/render/paint/painter'
import { encodePng } from '$lib/render/paint/png'
import { toSvg } from '$lib/render/paint/svg'
import { PARKED, overlayPlacement, type ImagePixels, type PlotPlacement } from '$lib/render/placement'
import { PARKED_PLAYBACK, type PlaybackState } from '$lib/render/chrome/playback'
import { NO_CURSOR, type PlotState } from '$lib/render/chrome/hover'
import { STIMULUS_SLOT } from '$lib/render/chrome/stimulus'
import type { Scene } from '$lib/render/scene'
import type { StimulusInput } from '../stimulusSpace'

export interface FigureSize {
  /** The page in CSS px at 96 dpi, margin included. */
  width: number
  height: number
  margin: number
}

export interface FigureOptions extends FigureSize {
  /** Pixels per CSS px, 96 dpi = 1; a vector page has no resolution and is made at 1. */
  scale: number
  /** The plot's highlights, drawn as on the board. */
  highlights: readonly number[]
}

/** The stimulus at the moment drawn: its pixels where they could be decoded, and the note a plot writes where they could not. */
export interface Picture {
  pixels: ImagePixels | null
  footNote: string | null
}

export interface FigurePage {
  scene: Scene
  overlay: Scene | null
  placement: PlotPlacement
  size: FigureSize
  scale: number
}

/** The moment a figure draws: the one saved with the plot, else everything (parked). */
export function savedMoment(stimulus: StimulusInput): PlaybackState {
  const time = stimulus.playbackOff || stimulus.dataEnd === null ? null : (stimulus.settings.playTime ?? null)
  return time === null ? PARKED_PLAYBACK : { time, playing: false, trail: stimulus.trailLength }
}

/** The page a view is drawn on: its sheet at the margin, the stimulus under it when there is one. */
export function figurePage(view: PlotView, o: FigureOptions, text: Typesetter, picture: Picture): FigurePage {
  const stimulus = view.stimulus ?? null
  const playback = stimulus ? savedMoment(stimulus) : PARKED_PLAYBACK
  const input = stimulus ? { ...(view.input as object), footNote: picture.footNote } : view.input
  const state: PlotState<unknown> = { hover: null, highlights: o.highlights, cursor: NO_CURSOR, playback }
  const width = o.width - 2 * o.margin
  const height = o.height - 2 * o.margin
  const still = plotStill(view.kit, input, text, width, height, o.scale, state)
  const placement = still.placement
  if (stimulus) {
    placement.time = playback.time ?? PARKED
    placement.trail = playback.trail > 0 ? playback.trail : Infinity
    if (STIMULUS_SLOT < placement.images.length) placement.images[STIMULUS_SLOT] = picture.pixels
  }
  placement.x = o.margin * o.scale
  placement.y = o.margin * o.scale
  return { scene: still.scene, overlay: still.overlay, placement, size: { width: o.width, height: o.height, margin: o.margin }, scale: o.scale }
}

/** The page as an SVG document on white: marks as elements, text as glyph outlines. */
export function figureSvg(page: FigurePage, font: Font): Promise<string> {
  return toSvg(page.scene, page.placement, font, {
    width: page.size.width, height: page.size.height, scale: page.scale, background: [1, 1, 1, 1], overlay: page.overlay ?? undefined,
  })
}

/** The page painted on opaque white, 8 bits a channel; the raster is a whole number of pixels, this is its size, not a position. */
export function figureRaster(page: FigurePage, font: Font): { rgba: Uint8Array<ArrayBuffer>; width: number; height: number } {
  const width = Math.ceil(page.size.width * page.scale)
  const height = Math.ceil(page.size.height * page.scale)
  // Premultiplied opaque white: the page.
  const raster = { width, height, data: new Float32Array(width * height * 4).fill(1) }
  paint(page.scene, page.placement, font, raster, undefined)
  if (page.overlay) paint(page.overlay, overlayPlacement(page.placement, page.overlay), font, raster, undefined)
  return { rgba: toRgba8(raster), width, height }
}

export async function figurePng(page: FigurePage, font: Font): Promise<Uint8Array<ArrayBuffer>> {
  const { rgba, width, height } = figureRaster(page, font)
  return encodePng(rgba, width, height)
}
