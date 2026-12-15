import { placeTooltip, useTooltip, type TooltipRow } from '$lib/tooltip'

/**
 * What every recording lane of the libraries shares: the grey of a
 * recording's band, a canvas at the screen's density, a channel's
 * occurrences drawn on it, and the app tooltip on a part of a lane (a
 * cell, a person's mark) that is no element of its own.
 */

/** The grey band a recording is drawn as, as long as it ran: dark enough to stand off Prepare's grey surface. */
export const BAND = '#d2d5de'

/** The lane's 2D context, `w` by `h` CSS px at the screen's density, cleared and drawing in CSS px; null without one. */
export function laneContext(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  return ctx
}

/** A channel's occurrences, `[start, end, ...]`, centred on `mid`: an instant a thin upright mark, a duration a bar. */
export function drawOccurrences(ctx: CanvasRenderingContext2D, spans: Float64Array, X: (ms: number) => number, mid: number, colour: string): void {
  ctx.fillStyle = colour
  for (let i = 0; i < spans.length; i += 2) {
    const a = X(spans[i])
    const len = X(spans[i + 1]) - a
    if (len < 1.5) ctx.fillRect(a, mid - 6, 1.2, 12)
    else ctx.fillRect(a, mid - 4, len, 8)
  }
}

/** The app tooltip over a part of a lane; create at component init. It moves only when the part under the pointer changes. */
export class LaneTip {
  private tooltip = useTooltip()
  private shown: string | null = null

  /** Describe the part `key` above `anchor`, its box in the viewport. */
  show(key: string, anchor: DOMRect, content: TooltipRow[]): void {
    if (key === this.shown) return
    this.shown = key
    this.tooltip.update(placeTooltip(anchor, { content }))
  }

  hide(): void {
    if (this.shown === null) return
    this.shown = null
    this.tooltip.update(null)
  }
}
