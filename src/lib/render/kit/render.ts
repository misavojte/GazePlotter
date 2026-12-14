// render: the bytes of a still to a PNG or an SVG document, with no screen.
import { openScene, openStill, validateScene } from '../build/codec'
import { paint, toRgba8 } from '../paint/painter'
import { encodePng } from '../paint/png'
import { toSvg } from '../paint/svg'
import { overlayPlacement } from '../placement'
import type { Render, RenderOptions } from '../render'
import type { Scene } from '../scene'

/** Opens bytes from outside: the font must be the one the scene was made with, and every record must be sound. */
function openChecked(bytes: Uint8Array, options: RenderOptions, what: string): Scene {
  const scene = openScene(bytes)
  if (scene.font !== options.font.id) {
    throw new Error(`the ${what} was made with font tables ${hex(scene.font)}, but the font given is ${hex(options.font.id)}`)
  }
  const faults = validateScene(scene)
  if (faults.length > 0) throw new Error(`the ${what} is not sound: ${faults[0]}${faults.length > 1 ? ` (and ${faults.length - 1} more)` : ''}`)
  return scene
}

function hex(id: number): string {
  return id.toString(16).padStart(8, '0')
}

export const render: Render = async (bytes, options) => {
  const scene = openChecked(bytes, options, 'scene')
  const placement = openStill(bytes, scene)
  const overlay = options.overlay ? openChecked(options.overlay, options, 'overlay') : undefined
  if (options.format === 'svg') {
    const svg = await toSvg(scene, placement, options.font, {
      width: options.width, height: options.height, scale: options.scale,
      background: options.background, overlay, clock: options.clock,
    })
    return new TextEncoder().encode(svg)
  }
  const width = Math.ceil(options.width * options.scale)
  const height = Math.ceil(options.height * options.scale)
  const data = new Float32Array(width * height * 4)
  const bg = options.background
  if (bg && bg[3] > 0) {
    // The raster is premultiplied.
    const a = bg[3]
    for (let p = 0; p < data.length; p += 4) {
      data[p] = bg[0] * a
      data[p + 1] = bg[1] * a
      data[p + 2] = bg[2] * a
      data[p + 3] = a
    }
  }
  const raster = { width, height, data }
  paint(scene, placement, options.font, raster, options.clock)
  if (overlay) paint(overlay, overlayPlacement(placement, overlay), options.font, raster, options.clock)
  return encodePng(toRgba8(raster), width, height)
}
