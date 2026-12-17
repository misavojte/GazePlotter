/**
 * What every recording lane of the libraries shares: the grey of a
 * recording's band, a canvas at the screen's density and a channel's
 * occurrences drawn on it.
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
