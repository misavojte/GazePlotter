// What the kit tests share: the app's font, a still of a kit drawn to a PNG and read back, and the
// readers of pixels, boxes, marks and semantic entries.
import { expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { validateScene } from '$lib/render/build/validate'
import { parseCssColor } from '$lib/render/chrome/tokens'
import type { Decision, PlotKit, Still } from '$lib/render/kit'
import { paint, toRgba8 } from '$lib/render/paint/painter'
import { encodePng } from '$lib/render/paint/png'
import { toSvg } from '$lib/render/paint/svg'
import { overlayPlacement } from '$lib/render/placement'
import { plotStill } from '$lib/render/kit/still'
import type { PlotPlacement } from '$lib/render/placement'
import { BOX_STRIDE, HEAD, headKind, MARK_I_STRIDE, SEM_ROLE, SEMANTIC_STRIDE, type Scene } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
export const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
export const text = createTypesetter(font)

/** Set KIT_STILLS to a folder to keep the PNGs the kit tests render. */
export const STILLS = process.env.KIT_STILLS

export function keepStill(name: string, png: Uint8Array): void {
  if (!STILLS) return
  mkdirSync(STILLS, { recursive: true })
  writeFileSync(join(STILLS, `${name}.png`), png)
}

export const WHITE = [1, 1, 1, 1] as const

export interface PaintOptions {
  format: 'png' | 'svg'
  /** Size of the picture in content pixels; the still's placement is in device pixels at `scale`. */
  width: number
  height: number
  scale: number
  /** Painted first: r, g, b, a in encoded sRGB, straight alpha. Default transparent. */
  background?: readonly [number, number, number, number]
  /** Draw the still's overlay over its scene. */
  overlay?: boolean
  /** Fade clock in milliseconds. Default: every fade at its target. */
  clock?: number
  font?: unknown
}

/** A still to the bytes of a PNG or of an SVG document, as the figure export draws it. */
export async function paintStill(s: Still, o: PaintOptions): Promise<Uint8Array> {
  const overlay = o.overlay && s.overlay ? s.overlay : undefined
  if (o.format === 'svg') {
    const svg = await toSvg(s.scene, s.placement, font, { width: o.width, height: o.height, scale: o.scale, background: o.background, overlay, clock: o.clock })
    return new TextEncoder().encode(svg)
  }
  const width = Math.ceil(o.width * o.scale)
  const height = Math.ceil(o.height * o.scale)
  const data = new Float32Array(width * height * 4)
  const bg = o.background
  if (bg && bg[3] > 0) {
    // The raster is premultiplied.
    for (let p = 0; p < data.length; p += 4) data.set([bg[0] * bg[3], bg[1] * bg[3], bg[2] * bg[3], bg[3]], p)
  }
  const raster = { width, height, data }
  paint(s.scene, s.placement, font, raster, o.clock)
  if (overlay) paint(overlay, overlayPlacement(s.placement, overlay), font, raster, o.clock)
  return encodePng(toRgba8(raster), width, height)
}

/** A still checked, drawn to a PNG as the export draws it, kept under `name`, and read back. */
export async function drawStill<S extends Still>(
  name: string, s: S, width: number, height: number, scale: number, background: readonly [number, number, number, number] = WHITE
): Promise<S & { img: Img }> {
  expect(validateScene(s.scene)).toEqual([])
  if (s.overlay) expect(validateScene(s.overlay)).toEqual([])
  const png = await paintStill(s, { format: 'png', width, height, scale, background, overlay: true })
  keepStill(name, png)
  return { ...s, img: decodePng(png) }
}

/** The stills of one kit, in the `rest` state unless told. */
export const stillOf = <I, D extends Decision, H, S>(kit: PlotKit<I, D, H, S>, rest: S) =>
  (name: string, input: I, width: number, height: number, scale = 2, state: S = rest) =>
    drawStill(`${kit.name}-${name}`, plotStill(kit, input, text, width, height, scale, state), width, height, scale)

export interface Img {
  width: number
  height: number
  rgba: Uint8Array
}

/** The pixels of a PNG as the engine writes it: RGBA, rows unfiltered. */
export function decodePng(png: Uint8Array): Img {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let at = 8
  let width = 0
  let height = 0
  const idat: Uint8Array[] = []
  while (at < png.length) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8))
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
    }
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) rgba.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4)
  return { width, height, rgba }
}

export function pixel(img: Img, x: number, y: number): number[] {
  const at = (Math.floor(y) * img.width + Math.floor(x)) * 4
  return Array.from(img.rgba.subarray(at, at + 4))
}

export function cssBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  return Array.from(out, v => Math.round(v * 255))
}

/** Red, green and blue within a tolerance. */
export function near(actual: number[], expected: number[], tolerance: number, what = ''): void {
  for (let k = 0; k < 3; k++) expect(Math.abs(actual[k] - expected[k]), `${what} channel ${k} of ${actual} against ${expected}`).toBeLessThanOrEqual(tolerance)
}

export function boxOf(p: PlotPlacement, b: number): { x: number; y: number; w: number; h: number } {
  const o = b * BOX_STRIDE
  return { x: p.boxes[o], y: p.boxes[o + 1], w: p.boxes[o + 2], h: p.boxes[o + 3] }
}

/** The marks of a kind, by index. */
export function marksOf(scene: Scene, kind: number): number[] {
  return Array.from({ length: scene.markCount }, (_, m) => m).filter(m => headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) === kind)
}

export function semanticCount(scene: Scene, role: number): number {
  let n = 0
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role) n++
  return n
}

export function required<T>(value: T | null | undefined, what = 'a value'): T {
  if (value === null || value === undefined) throw new Error(`${what} is missing`)
  return value
}
