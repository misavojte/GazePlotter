// What the backend holds per plot and on the GPU. Types only.
import type { PlotPlacement } from '../placement'
import type { Scene, SceneBlock } from '../scene'

export interface LayerState {
  scene: Scene
  /** First mark in the mark arena. */
  start: number
  count: number
  /** Distinct blocks of the scene, each holding one reference. */
  blocks: SceneBlock[]
  paletteStart: number
  paletteLength: number
}

export interface ImageState {
  texture: WebGLTexture
  width: number
  height: number
}

export interface SlotState {
  layers: (LayerState | null)[]
  placement: PlotPlacement | null
  images: (ImageState | null)[]
}

export interface Locations {
  target: WebGLUniformLocation | null
  clock: WebGLUniformLocation | null
  fontLayout: WebGLUniformLocation | null
  markStart: WebGLUniformLocation | null
}

export interface GpuState {
  program: WebGLProgram
  vertexArray: WebGLVertexArrayObject
  locations: Locations
  markF: WebGLTexture
  markI: WebGLTexture
  markRow: WebGLTexture
  rowF: WebGLTexture
  rowI: WebGLTexture
  palette: WebGLTexture
  font: WebGLTexture
  fontLayout: [number, number]
  /** Bound to the image units of plots without images, so every sampler is complete. */
  emptyImage: WebGLTexture
}
