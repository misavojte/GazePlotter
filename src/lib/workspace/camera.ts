/**
 * The workspace's camera (`$lib/shared/camera`) and how a load opens. By
 * default gestures are cooperative, as in an embedded map: the page keeps
 * the plain wheel and one finger; canvas-first hosts pan with both.
 */
import { clamp } from '$lib/shared/math'
import { Camera, FRAME_INSET } from '$lib/shared/camera/camera.svelte'
import {
  fitZoom,
  type Bounds,
  type View,
} from '$lib/shared/camera/core'
import { FONT_PRIMARY } from '$lib/plots/shared/const'
import { gridBoundsOf, type PixelConfig } from './grid/pixels'

/** Full scale: plots render at 1:1. */
export const ZOOM_MAX = 1
/** A fresh load never opens smaller: below it plots stop being readable. */
export const OPEN_ZOOM_MIN = 0.5
/** The smallest text a plot must keep legible on screen, in CSS px. */
const MIN_READABLE_TEXT_PX = 8
/**
 * Zoom to fit never goes further out: the plots' smallest required text
 * (ticks, axis titles, labels, legends at `FONT_PRIMARY.SIZE`, 12 px) stays
 * at 8 CSS px, a zoom of 2/3. In-cell values are smaller but optional: they
 * hide when their cell is too small. Manual zoom goes further.
 */
export const FIT_ZOOM_MIN = MIN_READABLE_TEXT_PX / FONT_PRIMARY.SIZE

export function createWorkspaceCamera(): Camera {
  return new Camera({
    maxZoom: () => ZOOM_MAX,
    fitZoomMin: FIT_ZOOM_MIN,
    initial: { x: FRAME_INSET.left, y: FRAME_INSET.top, zoom: ZOOM_MAX },
  })
}

/** The whole layout as large as fits (0.5 to 1), centred across, from the top, like a document's first page. A load opens here at once: the splash leaving is the handover, the camera does not move. */
function openView(camera: Camera, bounds: Bounds | null): View {
  const size = camera.size
  const insets = camera.insets
  if (!bounds || !size)
    return { x: insets.left, y: insets.top, zoom: ZOOM_MAX }
  const zoom = clamp(
    fitZoom(bounds, size, insets),
    OPEN_ZOOM_MIN,
    ZOOM_MAX
  )
  const room = size.width - insets.left - insets.right
  const centring = Math.max(0, (room - (bounds.right - bounds.left) * zoom) / 2)
  return {
    zoom,
    x: insets.left + centring - bounds.left * zoom,
    y: insets.top - bounds.top * zoom,
  }
}

export function openLayout(camera: Camera, bounds: Bounds | null): void {
  camera.jump(openView(camera, bounds))
}

/** A closer look at the selected plots: as large as fit, and `camera.comeBack` returns. With none selected nothing moves. */
export function zoomToSelection(grid: { selectedItems: { x: number; y: number; w: number; h: number }[]; config: PixelConfig }, camera: Camera): void {
  const bounds = gridBoundsOf(grid.selectedItems, grid.config)
  if (bounds) camera.visit(bounds)
}
