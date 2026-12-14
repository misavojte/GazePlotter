/**
 * The workspace's camera (`$lib/shared/camera`) and how a load opens. By
 * default gestures are cooperative, as in an embedded map: the page keeps
 * the plain wheel and one finger; canvas-first hosts pan with both.
 */
import { clamp } from '$lib/shared/math'
import { Camera, easeInOutCubic } from '$lib/shared/camera/camera.svelte'
import {
  fitZoom,
  zoomAround,
  type Bounds,
  type Insets,
  type View,
} from '$lib/shared/camera/core'
import { FONT_PRIMARY } from '$lib/plots/shared/const'
import { PANE_WIDTH } from './pane/transition'
import { gridBoundsOf, type PixelConfig } from './grid/pixels'

/** Clear of the field's edges where nothing floats over it. */
const EDGE = 24
/** The bar floating at the top: its 12 px offset, 44 px height and a gap. */
export const BAR_INSET = 72
/** The corner attribution's line and its gap. */
const CORNER_INSET = 40

/** The room the chrome floating over the field takes now. */
export function workspaceInsets(chrome: { bar: boolean; corner: boolean; pane: boolean }): Insets {
  return {
    top: chrome.bar ? BAR_INSET : EDGE,
    right: EDGE + (chrome.pane ? PANE_WIDTH : 0),
    bottom: chrome.corner ? CORNER_INSET : EDGE,
    left: EDGE,
  }
}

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

/**
 * `insets`: the room the chrome floating over the field takes (the bars at
 * the top, the attribution at the bottom, the settings pane on the right
 * while it is open). Fits and reveals keep the plots clear of it.
 */
export function createWorkspaceCamera(insets: () => Insets): Camera {
  const start = insets()
  return new Camera({
    maxZoom: () => ZOOM_MAX,
    fitZoomMin: FIT_ZOOM_MIN,
    insets,
    initial: { x: start.left, y: start.top, zoom: ZOOM_MAX },
  })
}

/** The whole layout as large as fits (0.5 to 1), centred across, from the top, like a document's first page. */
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

/** The open view, reached by pulling back from 1:1 around the layout's centre: the entrance after a load. */
export function enterLayout(camera: Camera, bounds: Bounds | null): void {
  const to = openView(camera, bounds)
  const size = camera.size
  if (!bounds || !size || to.zoom >= ZOOM_MAX) return camera.jump(to)
  const anchor = {
    x: Math.min(
      size.width,
      to.x + ((bounds.left + bounds.right) / 2) * to.zoom
    ),
    y: Math.min(
      size.height,
      to.y + ((bounds.top + bounds.bottom) / 2) * to.zoom
    ),
  }
  camera.jump(zoomAround(to, ZOOM_MAX, anchor))
  camera.animateTo(to, 700, easeInOutCubic)
}

/** The selected plots as large as fit beside the chrome; with none selected nothing moves. */
export function zoomToSelection(grid: { selectedItems: { x: number; y: number; w: number; h: number }[]; config: PixelConfig }, camera: Camera): void {
  const bounds = gridBoundsOf(grid.selectedItems, grid.config)
  if (bounds) camera.fit(bounds)
}
