// The WebGL2 backend: the API of a board's plots over one context, and the context's loss and
// restore. A plot's draw is a range of the shared mark arena, and plots whose ranges follow each
// other draw in one call. The arenas (marks, data blocks, palettes) are in arenas.ts, the per-plot
// parameter rows in rows.ts, and the pieces of the program in shaders/.
//
// Touches the context it is given (and its canvas, for the drawing buffer size) and nothing else of the browser.
import type { ImagePixels } from '../placement'
import {
  FIELD_LIMIT, FIELD_STRIDE, IMAGE_LIMIT, RAMP_LIMIT, RAMP_STRIDE, SCALE_LIMIT, SCALE_STRIDE, type Scene, type SceneBlock,
} from '../scene'
import { FONT_BANDS, type Font } from '../font'
import {
  LAYER_MAIN, LAYER_OVERLAY, type Backend, type BackendStats, type CreateWebGLBackend, type ImageSource, type OpenWebGLContext,
} from '../surface'
import { Arenas } from './arenas'
import { ContextLostError, FORMAT_RGBA32F, FORMAT_RGBA8, GLC, GpuResources, LINEAR_WIDTH, must, type GL } from './resources'
import { LAYERS, ParameterRows, SLOT_CAPACITY } from './rows'
import { FRAGMENT_SHADER } from './shaders/fragment'
import { FONT_BAND_TEXELS, UNIT } from './shaders/layout'
import { VERTEX_SHADER } from './shaders/vertex'
import type { GpuState, LayerState, Locations, SlotState } from './state'

/**
 * Largest side of the drawing buffer in device pixels, below the context's own limits. A
 * full-screen 6K display (6016 by 3384 device pixels) fits; past it the buffer's memory (four
 * bytes a pixel, held about three times by the browser) costs more than the sharpness gives.
 */
export const BUFFER_SIDE_LIMIT = 8192

/**
 * The context attributes of the board. No antialiasing, depth or stencil: coverage is exact in the
 * shader and marks are painted in order. Premultiplied alpha is what the blend function writes.
 * Low power on purpose: the board's load fits an integrated GPU (the spike held 60 Hz there), it
 * saves battery, and on a laptop with two GPUs it avoids the switch to the discrete one, which
 * itself loses the context.
 */
export const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: true,
  powerPreference: 'low-power',
}

export const openWebGLContext: OpenWebGLContext = (canvas) => {
  const gl = 'transferControlToOffscreen' in canvas
    ? canvas.getContext('webgl2', CONTEXT_ATTRIBUTES)
    : canvas.getContext('webgl2', CONTEXT_ATTRIBUTES)
  if (gl === null) throw new Error('WebGL2 is not available: the browser or the GPU does not offer it, or the canvas already has another kind of context')
  return gl
}
function isPixels(source: ImageSource): source is ImagePixels {
  return 'data' in source
}

function sourceSize(source: TexImageSource): [number, number] {
  if ('displayWidth' in source) return [source.displayWidth, source.displayHeight]
  if ('videoWidth' in source) return [source.videoWidth, source.videoHeight]
  if ('naturalWidth' in source) return [source.naturalWidth, source.naturalHeight]
  return [source.width, source.height]
}
 
export function createBackend(gl: GL): Backend {
  const res = new GpuResources(gl)
  let lost = false
  let spent = false
  let gpu: GpuState | null = null
  let font: Font | null = null
  let targetWidth = 1
  let targetHeight = 1
  let maxSize = BUFFER_SIDE_LIMIT
  let drawCalls = 0
  let lastUploaded = 0

  const slots: (SlotState | null)[] = []
  const rows = new ParameterRows(res, (data) => arenas.blockOffset(data))
  const arenas = new Arenas(res, liveLayers, rewriteAllRows)

  function rowsFor(texels: number): number {
    return Math.max(1, Math.ceil(texels / LINEAR_WIDTH))
  }

  function liveLayers(visit: (layer: LayerState, row: number) => void): void {
    slots.forEach((slot, s) => {
      slot?.layers.forEach((layer, l) => {
        if (layer) visit(layer, s * LAYERS + l)
      })
    })
  }

  /** Writes a slot's two parameter rows into the mirror. */
  function writeRows(slot: number): void {
    rows.write(slot, slots[slot] ?? null)
  }

  function rewriteAllRows(): void {
    for (let slot = 0; slot < slots.length; slot++) if (slots[slot]) writeRows(slot)
  }

  /** Gives the row mirrors (and the row textures, with a context) room for `capacity` slots. */
  function resizeSlots(capacity: number): void {
    rows.resize(capacity, gpu !== null && !lost && !spent ? gpu : null)
  }

  // ----- creation and restore ----------------------------------------------------------------

  function createGpu(): GpuState {
    gl.pixelStorei(GLC.UNPACK_ALIGNMENT, 4)
    gl.pixelStorei(GLC.UNPACK_FLIP_Y_WEBGL, 0)
    gl.pixelStorei(GLC.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(GLC.PACK_ALIGNMENT, 4)
    const program = res.createProgram(VERTEX_SHADER, FRAGMENT_SHADER)
    const vertexArray = res.createVertexArray()
    gl.useProgram(program)
    const samplers: [string, number][] = [
      ['uMarkF', UNIT.MARK_F], ['uMarkI', UNIT.MARK_I], ['uMarkRow', UNIT.MARK_ROW], ['uRowF', UNIT.ROW_F],
      ['uRowI', UNIT.ROW_I], ['uPalette', UNIT.PALETTE], ['uFont', UNIT.FONT], ['uBlockU', UNIT.BLOCK_U],
      ['uBlockF', UNIT.BLOCK_F],
    ]
    for (let k = 0; k < IMAGE_LIMIT; k++) samplers.push([`uImage${k}`, UNIT.IMAGE + k])
    for (const [name, unit] of samplers) gl.uniform1i(gl.getUniformLocation(program, name), unit)
    const locations: Locations = {
      target: gl.getUniformLocation(program, 'uTarget'),
      clock: gl.getUniformLocation(program, 'uClock'),
      fontLayout: gl.getUniformLocation(program, 'uFontLayout'),
      markStart: gl.getUniformLocation(program, 'uMarkStart'),
    }
    const markTextures = arenas.createMarkTextures()
    const rowTextures = rows.createTextures()
    const state: GpuState = {
      program,
      vertexArray,
      locations,
      ...markTextures,
      ...rowTextures,
      palette: arenas.createPaletteTexture(),
      font: res.createStorage(UNIT.FONT, LINEAR_WIDTH, 1, FORMAT_RGBA32F, 'font tables'),
      fontLayout: [0, 0],
      emptyImage: res.createStorage(UNIT.IMAGE, 1, 1, FORMAT_RGBA8, 'empty image'),
    }
    arenas.createBlockTextures()
    return state
  }

  function uploadFont(state: GpuState, f: Font): void {
    const glyphs = f.faceCount * f.glyphCount
    const segments = f.segments.length / 4
    const texels = glyphs * (1 + FONT_BAND_TEXELS) + segments
    const data = new Float32Array(rowsFor(texels) * LINEAR_WIDTH * 4)
    data.set(f.bbox.subarray(0, glyphs * 4), 0)
    const bandsAt = glyphs * 4
    const bandWords = glyphs * FONT_BANDS * 2
    for (let i = 0; i < bandWords; i++) data[bandsAt + i] = f.bands[i]
    data.set(f.segments, (glyphs * (1 + FONT_BAND_TEXELS)) * 4)
    const texture = res.createStorage(UNIT.FONT, LINEAR_WIDTH, rowsFor(texels), FORMAT_RGBA32F, 'font tables')
    res.deleteTexture(state.font)
    state.font = texture
    res.bind(UNIT.FONT, texture)
    res.uploadLinear(FORMAT_RGBA32F, 0, rowsFor(texels) * LINEAR_WIDTH, data, 0)
    state.fontLayout = [glyphs, glyphs * (1 + FONT_BAND_TEXELS)]
  }

  /** Forgets every GPU object without deleting it. */
  function forgetGpu(): void {
    res.forget()
    gpu = null
    arenas.forget()
  }

  /** Builds the programs and tables. A context lost before or during the build leaves the backend lost. */
  function init(): void {
    if (gl.isContextLost()) {
      lost = true
      return
    }
    try {
      const [viewportWidth, viewportHeight] = res.readLimits()
      maxSize = Math.min(BUFFER_SIDE_LIMIT, res.maxTextureSize, viewportWidth, viewportHeight)
      if (LINEAR_WIDTH > res.maxTextureSize) {
        throw new RangeError(`WebGL backend: this GPU allows textures of ${res.maxTextureSize} texels per side; the backend needs ${LINEAR_WIDTH}`)
      }
      gpu = createGpu()
      if (font) uploadFont(gpu, font)
    } catch (error) {
      if (!(error instanceof ContextLostError)) throw error
      forgetGpu()
      lost = true
    }
  }

  function slotState(slot: number): SlotState {
    return must(slots[slot], `plot in slot ${slot}`)
  }

  function checkScene(scene: Scene): void {
    if (scene.scales.length / SCALE_STRIDE > SCALE_LIMIT) throw new RangeError(`WebGL backend: more than ${SCALE_LIMIT} scales`)
    if (scene.ramps.length / RAMP_STRIDE > RAMP_LIMIT) throw new RangeError(`WebGL backend: more than ${RAMP_LIMIT} ramps in one scene`)
    if (scene.fields.length / FIELD_STRIDE > FIELD_LIMIT) throw new RangeError(`WebGL backend: more than ${FIELD_LIMIT} fields in one scene`)
    if (scene.images.length / 2 > IMAGE_LIMIT) throw new RangeError(`WebGL backend: more than ${IMAGE_LIMIT} image slots in one scene`)
  }

  function deleteImages(s: SlotState): void {
    for (const image of s.images) if (image) res.deleteTexture(image.texture)
    s.images = []
  }

  // ----- the backend -------------------------------------------------------------------------

  const backend: Backend = {
    get lost() {
      return lost
    },

    get maxSize() {
      return maxSize
    },

    resize(width, height, out) {
      if (lost || spent) return
      // The buffer is a whole number of pixels; this is its size, not a position.
      const w = Math.min(Math.max(Math.round(width), 1), maxSize)
      const h = Math.min(Math.max(Math.round(height), 1), maxSize)
      // Setting a canvas size clears it even when the size is the same, so only a change is set.
      const canvas = gl.canvas
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      out[0] = gl.drawingBufferWidth
      out[1] = gl.drawingBufferHeight
      targetWidth = Math.max(out[0], 1)
      targetHeight = Math.max(out[1], 1)
      gl.viewport(0, 0, out[0], out[1])
    },

    setFont(f) {
      if (spent) return
      if (f === font && gpu && gpu.fontLayout[0] > 0) return
      font = f
      if (lost || !gpu) return
      uploadFont(gpu, f)
    },

    createPlot() {
      let slot = slots.indexOf(null)
      if (slot < 0) slot = slots.length
      if (slot >= rows.capacity) {
        let capacity = rows.capacity * 2
        while (slot >= capacity) capacity *= 2
        resizeSlots(capacity)
      }
      slots[slot] = { layers: [null, null], placement: null, images: [] }
      return slot
    },

    destroyPlot(slot) {
      const s = slots[slot]
      if (!s) return
      if (!lost && !spent) {
        for (const layer of s.layers) if (layer) arenas.releaseLayer(layer)
        deleteImages(s)
      }
      slots[slot] = null
      writeRows(slot)
      while (slots.length > 0 && slots[slots.length - 1] === null) slots.pop()
      if (lost || spent || !gpu) return
      let capacity = rows.capacity
      while (capacity > SLOT_CAPACITY && slots.length <= capacity / 4) capacity /= 2
      if (capacity < rows.capacity) resizeSlots(capacity)
      arenas.shrink(gpu)
    },

    setScene(slot, layerIndex, scene) {
      if (lost || spent || !gpu) return
      if (layerIndex !== LAYER_MAIN && layerIndex !== LAYER_OVERLAY) throw new RangeError(`WebGL backend: no layer ${layerIndex}`)
      const state = gpu
      const s = slotState(slot)
      const old = s.layers[layerIndex]
      if (scene) checkScene(scene)
      if (!scene) {
        if (old) arenas.releaseLayer(old)
        s.layers[layerIndex] = null
        writeRows(slot)
        arenas.shrink(state)
        return
      }
      // The old marks go first, so a rebuild below does not lay them out again; the old palette
      // range is taken over; the old blocks are released only after the new ones are held, so an
      // array both scenes name is neither freed nor uploaded again.
      s.layers[layerIndex] = null
      if (old) arenas.marks.release(old.start, old.count)
      const acquired: SceneBlock[] = []
      let next: LayerState | null = null
      try {
        const distinct = [...new Set(scene.blocks)]
        for (const data of distinct) {
          arenas.acquireBlock(data)
          acquired.push(data)
        }
        const start = arenas.allocateMarks(state, scene.markCount)
        next = {
          scene, start, count: scene.markCount, blocks: distinct,
          paletteStart: old ? old.paletteStart : 0,
          paletteLength: old ? old.paletteLength : 0,
        }
        s.layers[layerIndex] = next
        arenas.uploadMarks(state, next, slot * LAYERS + layerIndex)
        const palette = layerIndex === LAYER_MAIN && s.placement ? s.placement.palette : scene.palette
        arenas.syncPalette(state, next, palette)
      } catch (error) {
        // The layer is left empty, holding nothing.
        if (next) {
          arenas.marks.release(next.start, next.count)
          arenas.paletteRanges.release(next.paletteStart, next.paletteLength)
        } else if (old) {
          arenas.paletteRanges.release(old.paletteStart, old.paletteLength)
        }
        s.layers[layerIndex] = null
        for (const data of acquired) arenas.releaseBlock(data)
        throw error
      } finally {
        if (old) for (const data of old.blocks) arenas.releaseBlock(data)
        writeRows(slot)
      }
    },

    setPlacement(slot, placement) {
      if (lost || spent || !gpu) return
      const s = slotState(slot)
      s.placement = placement
      const main = s.layers[LAYER_MAIN]
      if (main) arenas.syncPalette(gpu, main, placement.palette)
      writeRows(slot)
    },

    setOrigin(slot, x, y) {
      if (lost || spent || !gpu) return
      const s = slotState(slot)
      if (!s.placement) return
      s.placement.x = x
      s.placement.y = y
      for (let l = 0; l < LAYERS; l++) {
        if (!s.layers[l]) continue
        rows.setOrigin(slot * LAYERS + l, x, y)
      }
    },

    setImage(slot, image, source) {
      if (lost || spent || !gpu) return
      if (image < 0 || image >= IMAGE_LIMIT) throw new RangeError(`WebGL backend: image slot ${image} past ${IMAGE_LIMIT}`)
      const s = slotState(slot)
      const held = s.images[image] ?? null
      if (!source) {
        if (held) res.deleteTexture(held.texture)
        s.images[image] = null
        return
      }
      const [width, height] = isPixels(source) ? [source.width, source.height] : sourceSize(source)
      if (width <= 0 || height <= 0) return
      let state = held
      if (!state || state.width !== width || state.height !== height) {
        const texture = res.createStorage(UNIT.IMAGE, width, height, FORMAT_RGBA8, 'image')
        if (state) res.deleteTexture(state.texture)
        state = { texture, width, height }
        s.images[image] = state
        res.bind(UNIT.IMAGE, texture)
      } else {
        res.bind(UNIT.IMAGE, state.texture)
      }
      if (isPixels(source)) {
        gl.texSubImage2D(GLC.TEXTURE_2D, 0, 0, 0, width, height, GLC.RGBA, GLC.UNSIGNED_BYTE, source.data)
      } else {
        gl.texSubImage2D(GLC.TEXTURE_2D, 0, 0, 0, GLC.RGBA, GLC.UNSIGNED_BYTE, source)
      }
      res.uploaded += width * height * 4
    },

    draw(order, count, clock, background) {
      if (lost || spent || !gpu) return
      const state = gpu
      rows.upload(state)
      const [r, g, b, a] = background
      gl.disable(GLC.DEPTH_TEST)
      gl.disable(GLC.SCISSOR_TEST)
      gl.clearColor(r * a, g * a, b * a, a)
      gl.clear(GLC.COLOR_BUFFER_BIT)
      gl.enable(GLC.BLEND)
      gl.blendFunc(GLC.ONE, GLC.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(state.program)
      gl.bindVertexArray(state.vertexArray)
      res.bind(UNIT.MARK_F, state.markF)
      res.bind(UNIT.MARK_I, state.markI)
      res.bind(UNIT.MARK_ROW, state.markRow)
      res.bind(UNIT.ROW_F, state.rowF)
      res.bind(UNIT.ROW_I, state.rowI)
      res.bind(UNIT.PALETTE, state.palette)
      res.bind(UNIT.FONT, state.font)
      arenas.bindBlocks()
      for (let k = 0; k < IMAGE_LIMIT; k++) res.bind(UNIT.IMAGE + k, state.emptyImage)
      gl.uniform2f(state.locations.target, targetWidth, targetHeight)
      gl.uniform1f(state.locations.clock, clock)
      gl.uniform2i(state.locations.fontLayout, state.fontLayout[0], state.fontLayout[1])

      let calls = 0
      let runStart = 0
      let runEnd = 0
      const flush = (): void => {
        if (runEnd > runStart) {
          gl.uniform1i(state.locations.markStart, runStart)
          gl.drawArraysInstanced(GLC.TRIANGLE_STRIP, 0, 4, runEnd - runStart)
          calls++
        }
        runStart = 0
        runEnd = 0
      }
      const add = (layer: LayerState | null): void => {
        if (!layer || layer.count === 0) return
        if (runEnd > runStart && layer.start === runEnd) {
          runEnd += layer.count
          return
        }
        flush()
        runStart = layer.start
        runEnd = layer.start + layer.count
      }
      for (let i = 0; i < count; i++) {
        const s = slots[order[i]]
        if (!s) continue
        if (s.images.some((image) => image !== null)) {
          // A plot with images binds its own textures and draws on its own.
          flush()
          for (let k = 0; k < IMAGE_LIMIT; k++) res.bind(UNIT.IMAGE + k, s.images[k]?.texture ?? state.emptyImage)
          add(s.layers[LAYER_MAIN])
          add(s.layers[LAYER_OVERLAY])
          flush()
          continue
        }
        add(s.layers[LAYER_MAIN])
        add(s.layers[LAYER_OVERLAY])
      }
      flush()
      drawCalls = calls
      lastUploaded = res.uploaded
      res.uploaded = 0
    },

    contextLost() {
      if (spent) return
      lost = true
      forgetGpu()
      for (const s of slots) {
        if (!s) continue
        s.layers = [null, null]
        s.placement = null
        s.images = []
      }
    },

    contextRestored() {
      if (spent) return
      lost = false
      arenas.reset()
      rows.reset()
      res.uploaded = 0
      init()
    },

    readPixels(x, y, width, height, out) {
      if (lost || spent) return
      gl.readPixels(x, targetHeight - y - height, width, height, GLC.RGBA, GLC.UNSIGNED_BYTE, out)
      // The context's rows run from the bottom.
      const stride = width * 4
      const swap = new Uint8Array(stride)
      for (let top = 0, bottom = height - 1; top < bottom; top++, bottom--) {
        swap.set(out.subarray(top * stride, top * stride + stride))
        out.copyWithin(top * stride, bottom * stride, bottom * stride + stride)
        out.set(swap, bottom * stride)
      }
    },

    stats(): BackendStats {
      const c = res.counts()
      return { bytes: c.bytes, textures: c.textures, buffers: c.buffers, programs: c.programs, drawCalls, uploaded: lastUploaded }
    },

    dispose() {
      if (spent) return
      spent = true
      if (!lost) res.deleteAll()
      else res.forget()
      gpu = null
      arenas.forget()
      slots.length = 0
    },
  }

  init()
  return backend
}

export const createWebGLBackend: CreateWebGLBackend = (gl) => createBackend(gl)
