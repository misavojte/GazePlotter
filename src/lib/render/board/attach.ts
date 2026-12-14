// Wires a canvas to a surface: context loss and restore, size and pixel ratio. The only module of
// the board that touches the DOM, and only through the canvas it is given. The backend sets the
// canvas's buffer size; this module only reports the size the canvas is laid out at.
import type { AttachCanvas } from '../surface'

export const attachCanvas: AttachCanvas = (surface, canvas) => {
  const view = canvas.ownerDocument.defaultView
  let cssWidth = canvas.clientWidth
  let cssHeight = canvas.clientHeight
  /** Device pixels of the content box when the browser reports them exactly, else 0. */
  let deviceWidth = 0
  let deviceHeight = 0

  const ratio = (): number => view?.devicePixelRatio ?? 1

  const apply = (): void => {
    const r = ratio()
    // The drawing buffer is a whole number of pixels; this is its size, not a position. The exact
    // device size is taken only when it agrees with the ratio: an emulated ratio (a test browser's
    // device scale factor) reports the CSS size there.
    const exact = (device: number, css: number) => (device > 0 && Math.abs(device - css * r) <= 1 ? device : Math.round(css * r))
    const width = exact(deviceWidth, cssWidth)
    const height = exact(deviceHeight, cssHeight)
    surface.resize(width / r, height / r, r)
    // The new buffer is blank: draw in this task, before the browser paints.
    surface.frame(view?.performance.now() ?? 0)
  }

  const onLost = (event: Event): void => {
    event.preventDefault()
    surface.contextLost()
  }
  const onRestored = (): void => surface.contextRestored()
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const css = entry.contentBoxSize[0]
      if (css !== undefined) {
        cssWidth = css.inlineSize
        cssHeight = css.blockSize
      }
      const device = entry.devicePixelContentBoxSize?.[0]
      deviceWidth = device === undefined ? 0 : device.inlineSize
      deviceHeight = device === undefined ? 0 : device.blockSize
    }
    apply()
  })
  try {
    observer.observe(canvas, { box: 'device-pixel-content-box' })
  } catch {
    observer.observe(canvas, { box: 'content-box' })
  }

  // A pixel ratio change (a move to another display, a browser zoom) that leaves the CSS size alone.
  let media: MediaQueryList | null = null
  const onRatio = (): void => {
    watchRatio()
    apply()
  }
  const watchRatio = (): void => {
    media?.removeEventListener('change', onRatio)
    media = view === null ? null : view.matchMedia(`(resolution: ${ratio()}dppx)`)
    media?.addEventListener('change', onRatio)
  }
  watchRatio()
  apply()

  return () => {
    observer.disconnect()
    media?.removeEventListener('change', onRatio)
    canvas.removeEventListener('webglcontextlost', onLost)
    canvas.removeEventListener('webglcontextrestored', onRestored)
  }
}
