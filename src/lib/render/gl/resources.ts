// The single owner of every GPU object the WebGL backend makes. Creation and deletion go through
// here, so the counts and bytes in stats() are the backend's own ledger, a context loss can forget
// every handle at once, and dispose deletes each object exactly once.
//
// Takes the context as an argument and touches nothing else of the browser.

/** The members of a WebGL2 context the backend uses. A test implements exactly these. */
export type GL = GLMembers & {
  /** The canvas of the context (HTMLCanvasElement or OffscreenCanvas): the backend sets its size. */
  readonly canvas: { width: number; height: number }
}

type GLMembers = Pick<
  WebGL2RenderingContext,
  | 'isContextLost'
  | 'getParameter'
  | 'drawingBufferWidth'
  | 'drawingBufferHeight'
  | 'createTexture'
  | 'deleteTexture'
  | 'bindTexture'
  | 'activeTexture'
  | 'texStorage2D'
  | 'texImage2D'
  | 'texSubImage2D'
  | 'texParameteri'
  | 'pixelStorei'
  | 'createShader'
  | 'shaderSource'
  | 'compileShader'
  | 'getShaderParameter'
  | 'getShaderInfoLog'
  | 'deleteShader'
  | 'createProgram'
  | 'attachShader'
  | 'detachShader'
  | 'linkProgram'
  | 'getProgramParameter'
  | 'getProgramInfoLog'
  | 'deleteProgram'
  | 'useProgram'
  | 'getUniformLocation'
  | 'uniform1i'
  | 'uniform1f'
  | 'uniform2f'
  | 'uniform2i'
  | 'createVertexArray'
  | 'deleteVertexArray'
  | 'bindVertexArray'
  | 'viewport'
  | 'clearColor'
  | 'clear'
  | 'enable'
  | 'disable'
  | 'blendFunc'
  | 'drawArrays'
  | 'readPixels'
>

/** WebGL enums, fixed by the specification, so the narrow context needs no constant members. */
export const GLC = {
  TEXTURE_2D: 0x0de1,
  TEXTURE0: 0x84c0,
  TEXTURE_MIN_FILTER: 0x2801,
  TEXTURE_MAG_FILTER: 0x2800,
  TEXTURE_WRAP_S: 0x2802,
  TEXTURE_WRAP_T: 0x2803,
  NEAREST: 0x2600,
  CLAMP_TO_EDGE: 0x812f,
  RGBA32F: 0x8814,
  RGBA32UI: 0x8d70,
  R32F: 0x822e,
  R32UI: 0x8236,
  RGBA8: 0x8058,
  RGBA: 0x1908,
  RGBA_INTEGER: 0x8d99,
  RED: 0x1903,
  RED_INTEGER: 0x8d94,
  FLOAT: 0x1406,
  UNSIGNED_INT: 0x1405,
  UNSIGNED_BYTE: 0x1401,
  VERTEX_SHADER: 0x8b31,
  FRAGMENT_SHADER: 0x8b30,
  COMPILE_STATUS: 0x8b81,
  LINK_STATUS: 0x8b82,
  COLOR_BUFFER_BIT: 0x4000,
  BLEND: 0x0be2,
  DEPTH_TEST: 0x0b71,
  SCISSOR_TEST: 0x0c11,
  ONE: 1,
  ONE_MINUS_SRC_ALPHA: 0x0303,
  TRIANGLES: 0x0004,
  UNPACK_ALIGNMENT: 0x0cf5,
  PACK_ALIGNMENT: 0x0d05,
  UNPACK_FLIP_Y_WEBGL: 0x9240,
  UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
  MAX_TEXTURE_SIZE: 0x0d33,
  MAX_VIEWPORT_DIMS: 0x0d3a,
} as const

/** A texel format: internal format, upload format and type, components per texel, bytes per texel. */
export interface TexelFormat {
  internal: number
  format: number
  type: number
  components: number
  bytes: number
}

export const FORMAT_RGBA32F: TexelFormat = { internal: GLC.RGBA32F, format: GLC.RGBA, type: GLC.FLOAT, components: 4, bytes: 16 }
export const FORMAT_RGBA32UI: TexelFormat = { internal: GLC.RGBA32UI, format: GLC.RGBA_INTEGER, type: GLC.UNSIGNED_INT, components: 4, bytes: 16 }
export const FORMAT_R32F: TexelFormat = { internal: GLC.R32F, format: GLC.RED, type: GLC.FLOAT, components: 1, bytes: 4 }
export const FORMAT_R32UI: TexelFormat = { internal: GLC.R32UI, format: GLC.RED_INTEGER, type: GLC.UNSIGNED_INT, components: 1, bytes: 4 }
export const FORMAT_RGBA8: TexelFormat = { internal: GLC.RGBA8, format: GLC.RGBA, type: GLC.UNSIGNED_BYTE, components: 4, bytes: 4 }

/** Width of every linearly addressed texture: texel t sits at (t mod 4096, t div 4096). */
export const LINEAR_WIDTH = 4096

/** Thrown when the context was lost while the backend built something; the backend then waits for a restore. */
export class ContextLostError extends Error {
  constructor() {
    super('WebGL backend: the context was lost')
  }
}

export function must<T>(value: T | null | undefined, what: string, gl?: GL): T {
  if (value === null || value === undefined) {
    if (gl?.isContextLost()) throw new ContextLostError()
    throw new Error(`WebGL backend: no ${what}`)
  }
  return value
}

export interface ResourceCounts {
  bytes: number
  textures: number
  buffers: number
  programs: number
  vertexArrays: number
}

export class GpuResources {
  private readonly textures = new Map<WebGLTexture, number>()
  private readonly programs = new Set<WebGLProgram>()
  private readonly arrays = new Set<WebGLVertexArrayObject>()
  /** Bytes uploaded since the counter was last reset. */
  uploaded = 0
  /** MAX_TEXTURE_SIZE of the context, read again by readLimits after a restore. */
  maxTextureSize = LINEAR_WIDTH

  constructor(readonly gl: GL) {}

  /** Binds a texture to a unit. */
  bind(unit: number, texture: WebGLTexture): void {
    this.gl.activeTexture(GLC.TEXTURE0 + unit)
    this.gl.bindTexture(GLC.TEXTURE_2D, texture)
  }

  /** Reads the context's texture limit. Returns MAX_VIEWPORT_DIMS, width and height. */
  readLimits(): [number, number] {
    const gl = this.gl
    const size: unknown = gl.getParameter(GLC.MAX_TEXTURE_SIZE)
    if (typeof size === 'number' && size > 0) this.maxTextureSize = size
    const dims: unknown = gl.getParameter(GLC.MAX_VIEWPORT_DIMS)
    if (dims instanceof Int32Array && dims.length >= 2) return [dims[0], dims[1]]
    return [this.maxTextureSize, this.maxTextureSize]
  }

  /** Throws a RangeError naming `what` when a texture of this size is past the context's limit. */
  checkSize(width: number, height: number, what: string): void {
    const max = this.maxTextureSize
    if (width <= max && height <= max) return
    throw new RangeError(`WebGL backend: the ${what} would need a texture of ${width} by ${height} texels; this GPU allows ${max} per side`)
  }

  /** A texture with nearest sampling and clamped edges, bound to the given unit. */
  createTexture(unit: number): WebGLTexture {
    const gl = this.gl
    const texture = must(gl.createTexture(), 'texture', gl)
    this.textures.set(texture, 0)
    gl.activeTexture(GLC.TEXTURE0 + unit)
    gl.bindTexture(GLC.TEXTURE_2D, texture)
    gl.texParameteri(GLC.TEXTURE_2D, GLC.TEXTURE_MIN_FILTER, GLC.NEAREST)
    gl.texParameteri(GLC.TEXTURE_2D, GLC.TEXTURE_MAG_FILTER, GLC.NEAREST)
    gl.texParameteri(GLC.TEXTURE_2D, GLC.TEXTURE_WRAP_S, GLC.CLAMP_TO_EDGE)
    gl.texParameteri(GLC.TEXTURE_2D, GLC.TEXTURE_WRAP_T, GLC.CLAMP_TO_EDGE)
    return texture
  }

  /** An immutable texture of a size, zero-filled by the context. Left bound to `unit`. Checks the size first (checkSize). */
  createStorage(unit: number, width: number, height: number, format: TexelFormat, what: string): WebGLTexture {
    this.checkSize(width, height, what)
    const texture = this.createTexture(unit)
    this.gl.texStorage2D(GLC.TEXTURE_2D, 1, format.internal, width, height)
    this.textures.set(texture, width * height * format.bytes)
    return texture
  }

  /** Records the size of a texture specified by texImage2D. */
  setTextureBytes(texture: WebGLTexture, bytes: number): void {
    if (this.textures.has(texture)) this.textures.set(texture, bytes)
  }

  deleteTexture(texture: WebGLTexture): void {
    if (!this.textures.delete(texture)) return
    this.gl.deleteTexture(texture)
  }

  /**
   * Compiles and links; the shaders are deleted once linked, so only the program is owned. Throws
   * with the info log on failure, or ContextLostError when the failure is a lost context.
   */
  createProgram(vertexSource: string, fragmentSource: string): WebGLProgram {
    const gl = this.gl
    const vs = this.compile(GLC.VERTEX_SHADER, vertexSource)
    const fs = this.compile(GLC.FRAGMENT_SHADER, fragmentSource)
    const program = must(gl.createProgram(), 'program', gl)
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    const linked = Boolean(gl.getProgramParameter(program, GLC.LINK_STATUS))
    gl.detachShader(program, vs)
    gl.detachShader(program, fs)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!linked) {
      const log = gl.getProgramInfoLog(program) ?? ''
      gl.deleteProgram(program)
      if (gl.isContextLost()) throw new ContextLostError()
      throw new Error(`WebGL backend: program did not link: ${log}`)
    }
    this.programs.add(program)
    return program
  }

  private compile(kind: number, source: string): WebGLShader {
    const gl = this.gl
    const shader = must(gl.createShader(kind), 'shader', gl)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, GLC.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? ''
      gl.deleteShader(shader)
      if (gl.isContextLost()) throw new ContextLostError()
      throw new Error(`WebGL backend: ${kind === GLC.VERTEX_SHADER ? 'vertex' : 'fragment'} shader did not compile: ${log}`)
    }
    return shader
  }

  deleteProgram(program: WebGLProgram): void {
    if (!this.programs.delete(program)) return
    this.gl.deleteProgram(program)
  }

  createVertexArray(): WebGLVertexArrayObject {
    const array = must(this.gl.createVertexArray(), 'vertex array', this.gl)
    this.arrays.add(array)
    return array
  }

  deleteVertexArray(array: WebGLVertexArrayObject): void {
    if (!this.arrays.delete(array)) return
    this.gl.deleteVertexArray(array)
  }

  /**
   * Uploads `texelCount` texels from `data` (starting at element `srcOffset`) to a linearly
   * addressed texture bound on the active unit, from texel `texelStart`: a partial first row, the
   * whole rows, a partial last row.
   */
  uploadLinear(format: TexelFormat, texelStart: number, texelCount: number, data: ArrayBufferView, srcOffset: number): void {
    const gl = this.gl
    let texel = texelStart
    let src = srcOffset
    let left = texelCount
    while (left > 0) {
      const x = texel % LINEAR_WIDTH
      const y = (texel - x) / LINEAR_WIDTH
      let count: number
      if (x !== 0 || left < LINEAR_WIDTH) {
        count = Math.min(LINEAR_WIDTH - x, left)
        gl.texSubImage2D(GLC.TEXTURE_2D, 0, x, y, count, 1, format.format, format.type, data, src)
      } else {
        const rows = (left - (left % LINEAR_WIDTH)) / LINEAR_WIDTH
        count = rows * LINEAR_WIDTH
        gl.texSubImage2D(GLC.TEXTURE_2D, 0, 0, y, LINEAR_WIDTH, rows, format.format, format.type, data, src)
      }
      texel += count
      src += count * format.components
      left -= count
    }
    this.uploaded += texelCount * format.bytes
  }

  /** Uploads a rectangle of whole rows (parameter rows). */
  uploadRows(format: TexelFormat, width: number, row: number, rows: number, data: ArrayBufferView, srcOffset: number): void {
    this.gl.texSubImage2D(GLC.TEXTURE_2D, 0, 0, row, width, rows, format.format, format.type, data, srcOffset)
    this.uploaded += width * rows * format.bytes
  }

  counts(): ResourceCounts {
    let bytes = 0
    for (const b of this.textures.values()) bytes += b
    return { bytes, textures: this.textures.size, buffers: 0, programs: this.programs.size, vertexArrays: this.arrays.size }
  }

  /** The context is gone with everything in it: drop the handles without deleting. */
  forget(): void {
    this.textures.clear()
    this.programs.clear()
    this.arrays.clear()
  }

  /** Deletes every object still owned, once. */
  deleteAll(): void {
    const gl = this.gl
    for (const texture of this.textures.keys()) gl.deleteTexture(texture)
    for (const program of this.programs) gl.deleteProgram(program)
    for (const array of this.arrays) gl.deleteVertexArray(array)
    this.forget()
  }
}
