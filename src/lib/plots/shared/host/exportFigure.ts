/**
 * A plot view to an image file in the browser: the page `figure.ts` draws (the
 * same scene the board draws, on white with the margin around it, no GL read
 * back, the same as the command line), with the stimulus decoded here.
 */
import type { PlotView } from '$lib/plots/definePlot'
import { NONE } from '$lib/data/parts/table'
import { FrameSource } from '$lib/media/source/frameSource.svelte'
import type { ImagePixels } from '$lib/render/placement'
import { loadText } from '$lib/render/text/load'
import { mediaNote, type StimulusInput } from '../stimulusSpace'
import { figurePage, figurePng, figureRaster, figureSvg, savedMoment, type Picture } from './figure'

export interface ExportFigureOptions {
  /** The page in CSS px at 96 dpi, margin included. */
  width: number
  height: number
  margin: number
  /** Pixels per CSS px of the page, 96 dpi = 1; a vector file has no resolution and ignores it. */
  dpi: number
  /** The plot's highlights, drawn as on the board. */
  highlights: readonly number[]
  mime: 'image/png' | 'image/jpeg' | 'image/svg+xml'
  /** JPEG quality, 0 to 1. */
  quality?: number
  /** The media files a stimulus is drawn from (the engine's store). */
  files: { getBlob(file: number): Blob | null }
}

/** The stimulus at the moment drawn, as pixels; null without one or when it cannot be decoded. */
async function stimulusPixels(stimulus: StimulusInput, time: number | null, files: ExportFigureOptions['files']): Promise<ImagePixels | null> {
  const medium = stimulus.medium
  if (!medium || medium.file === NONE) return null
  const blob = files.getBlob(medium.file)
  if (!blob) return null
  let source: ImageBitmap
  if (medium.kind === 'video') {
    const us = ((time ?? 0) - medium.startUs / 1000) * 1000
    source = await FrameSource.read(blob, (frames) => frames.frameAt(us))
  } else {
    source = await createImageBitmap(blob)
  }
  const canvas = new OffscreenCanvas(source.width, source.height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(source, 0, 0)
  if (medium.kind !== 'video') source.close()
  const data = context.getImageData(0, 0, source.width, source.height).data
  return { width: canvas.width, height: canvas.height, data }
}

export async function exportFigure(view: PlotView, o: ExportFigureOptions): Promise<Blob> {
  const vector = o.mime === 'image/svg+xml'
  const { font, text } = await loadText()
  const stimulus = view.stimulus ?? null
  const picture: Picture = { pixels: null, footNote: null }
  if (stimulus) {
    try {
      picture.pixels = await stimulusPixels(stimulus, savedMoment(stimulus).time, o.files)
    } catch {
      picture.footNote = mediaNote(stimulus.medium?.kind === 'video' ? 'video' : 'image')
    }
  }
  const page = figurePage(view, { width: o.width, height: o.height, margin: o.margin, scale: vector ? 1 : o.dpi / 96, highlights: o.highlights }, text, picture)
  if (vector) return new Blob([await figureSvg(page, font)], { type: o.mime })
  if (o.mime === 'image/png') return new Blob([await figurePng(page, font)], { type: 'image/png' })
  const { rgba, width, height } = figureRaster(page, font)
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The figure could not be encoded as JPEG: no 2D canvas.')
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0)
  return canvas.convertToBlob({ type: o.mime, quality: o.quality })
}
