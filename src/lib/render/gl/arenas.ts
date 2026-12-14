// The shared arenas of the backend: every plot's marks in one set of textures, the data blocks
// (span and grid tables) in two textures, uploaded once per array and counted by the scenes that
// name them, and the palettes in one more. Each arena is rebuilt packed from 0 when it grows and
// when its use falls under a quarter of its capacity, so its size follows the scenes it holds.
import { MARK_F_STRIDE, MARK_I_STRIDE, type SceneBlock } from '../scene'
import { Ranges } from './ranges'
import {
  FORMAT_R32F, FORMAT_R32UI, FORMAT_RGBA32F, FORMAT_RGBA32UI, LINEAR_WIDTH, must, type GpuResources, type TexelFormat,
} from './resources'
import { UNIT } from './shaders/layout'
import type { GpuState, LayerState } from './state'

/** Texels per mark in the float and the integer mark textures. */
const MARK_F_TEXELS = MARK_F_STRIDE / 4
const MARK_I_TEXELS = MARK_I_STRIDE / 4
const MARK_CAPACITY = LINEAR_WIDTH
const BLOCK_CAPACITY = LINEAR_WIDTH * 4
const PALETTE_CAPACITY = LINEAR_WIDTH

interface BlockArena {
  format: TexelFormat
  unit: number
  ranges: Ranges
  texture: WebGLTexture | null
  what: string
}

interface BlockEntry {
  data: SceneBlock
  arena: BlockArena
  offset: number
  refs: number
}

export class Arenas {
  readonly marks = new Ranges(MARK_CAPACITY)
  readonly paletteRanges = new Ranges(PALETTE_CAPACITY)
  private paletteMirror = new Float32Array(PALETTE_CAPACITY * 4)
  private readonly blockU: BlockArena = { format: FORMAT_R32UI, unit: UNIT.BLOCK_U, ranges: new Ranges(BLOCK_CAPACITY), texture: null, what: 'integer block arena' }
  private readonly blockF: BlockArena = { format: FORMAT_R32F, unit: UNIT.BLOCK_F, ranges: new Ranges(BLOCK_CAPACITY), texture: null, what: 'float block arena' }
  private readonly blocks = new Map<SceneBlock, BlockEntry>()
  /** The mark row index, uploaded in chunks of one texture row. */
  private readonly markRowScratch = new Uint32Array(LINEAR_WIDTH)

  /**
   * `layers` visits every live layer with its parameter row; `rowsStale` is called when a rebuild
   * moved something the parameter rows name.
   */
  constructor(
    private readonly res: GpuResources,
    private readonly layers: (visit: (layer: LayerState, row: number) => void) => void,
    private readonly rowsStale: () => void,
  ) {}

  // ----- textures ----------------------------------------------------------------------------

  /** The three mark textures at the present capacity. */
  createMarkTextures(): Pick<GpuState, 'markF' | 'markI' | 'markRow'> {
    const markRows = this.marks.capacity / LINEAR_WIDTH
    const res = this.res
    return {
      markF: res.createStorage(UNIT.MARK_F, LINEAR_WIDTH, markRows * MARK_F_TEXELS, FORMAT_RGBA32F, 'mark arena'),
      markI: res.createStorage(UNIT.MARK_I, LINEAR_WIDTH, markRows * MARK_I_TEXELS, FORMAT_RGBA32UI, 'mark arena'),
      markRow: res.createStorage(UNIT.MARK_ROW, LINEAR_WIDTH, markRows, FORMAT_R32UI, 'mark arena'),
    }
  }

  createPaletteTexture(): WebGLTexture {
    return this.res.createStorage(UNIT.PALETTE, LINEAR_WIDTH, this.paletteRanges.capacity / LINEAR_WIDTH, FORMAT_RGBA32F, 'palette arena')
  }

  createBlockTextures(): void {
    for (const arena of [this.blockU, this.blockF]) {
      arena.texture = this.res.createStorage(arena.unit, LINEAR_WIDTH, arena.ranges.capacity / LINEAR_WIDTH, arena.format, arena.what)
    }
  }

  /** Binds the two block textures for a draw. */
  bindBlocks(): void {
    this.res.bind(UNIT.BLOCK_U, must(this.blockU.texture, 'block texture'))
    this.res.bind(UNIT.BLOCK_F, must(this.blockF.texture, 'block texture'))
  }

  /** The context is gone: drops every texture handle and every block entry without deleting. */
  forget(): void {
    this.blocks.clear()
    this.blockU.texture = null
    this.blockF.texture = null
  }

  /** The context is back: every arena empty at its starting capacity. */
  reset(): void {
    this.marks.reset(MARK_CAPACITY)
    this.paletteRanges.reset(PALETTE_CAPACITY)
    this.paletteMirror = new Float32Array(PALETTE_CAPACITY * 4)
    this.blockU.ranges.reset(BLOCK_CAPACITY)
    this.blockF.ranges.reset(BLOCK_CAPACITY)
  }

  // ----- marks -------------------------------------------------------------------------------

  uploadMarks(state: GpuState, layer: LayerState, row: number): void {
    const { scene, start, count } = layer
    if (count === 0) return
    const res = this.res
    res.bind(UNIT.MARK_F, state.markF)
    res.uploadLinear(FORMAT_RGBA32F, start * MARK_F_TEXELS, count * MARK_F_TEXELS, scene.markF, 0)
    res.bind(UNIT.MARK_I, state.markI)
    res.uploadLinear(FORMAT_RGBA32UI, start * MARK_I_TEXELS, count * MARK_I_TEXELS, scene.markI, 0)
    res.bind(UNIT.MARK_ROW, state.markRow)
    this.markRowScratch.fill(row)
    for (let done = 0; done < count; done += this.markRowScratch.length) {
      res.uploadLinear(FORMAT_R32UI, start + done, Math.min(this.markRowScratch.length, count - done), this.markRowScratch, 0)
    }
  }

  /** Lays every live layer's marks out again from 0 in an arena of `capacity` and uploads them. */
  private rebuildMarks(state: GpuState, capacity: number): void {
    const res = this.res
    res.checkSize(LINEAR_WIDTH, (capacity / LINEAR_WIDTH) * MARK_F_TEXELS, 'mark arena')
    this.marks.reset(capacity)
    this.layers((layer) => {
      layer.start = this.marks.allocate(layer.count)
    })
    res.deleteTexture(state.markF)
    res.deleteTexture(state.markI)
    res.deleteTexture(state.markRow)
    Object.assign(state, this.createMarkTextures())
    this.layers((layer, row) => this.uploadMarks(state, layer, row))
  }

  allocateMarks(state: GpuState, count: number): number {
    const start = this.marks.allocate(count)
    if (start >= 0) return start
    this.rebuildMarks(state, this.marks.grownFor(count))
    return this.marks.allocate(count)
  }

  // ----- blocks ------------------------------------------------------------------------------

  /** Where a block sits in its arena, in elements; 0 for one the backend does not hold. */
  blockOffset(data: SceneBlock): number {
    return this.blocks.get(data)?.offset ?? 0
  }

  /** Lays the blocks of an arena out again from 0 at `capacity`, uploads them and has the rows that name them rewritten. */
  private rebuildBlocks(arena: BlockArena, capacity: number): void {
    const res = this.res
    res.checkSize(LINEAR_WIDTH, capacity / LINEAR_WIDTH, arena.what)
    arena.ranges.reset(capacity)
    if (arena.texture) res.deleteTexture(arena.texture)
    arena.texture = res.createStorage(arena.unit, LINEAR_WIDTH, capacity / LINEAR_WIDTH, arena.format, arena.what)
    for (const entry of this.blocks.values()) {
      if (entry.arena !== arena) continue
      entry.offset = arena.ranges.allocate(entry.data.length)
      res.uploadLinear(arena.format, entry.offset, entry.data.length, entry.data, 0)
    }
    this.rowsStale()
  }

  acquireBlock(data: SceneBlock): void {
    const known = this.blocks.get(data)
    if (known) {
      known.refs++
      return
    }
    const arena = data instanceof Uint32Array ? this.blockU : this.blockF
    let offset = arena.ranges.allocate(data.length)
    if (offset < 0) {
      this.rebuildBlocks(arena, arena.ranges.grownFor(data.length))
      offset = arena.ranges.allocate(data.length)
    }
    this.blocks.set(data, { data, arena, offset, refs: 1 })
    if (data.length > 0) {
      this.res.bind(arena.unit, must(arena.texture, 'block texture'))
      this.res.uploadLinear(arena.format, offset, data.length, data, 0)
    }
  }

  releaseBlock(data: SceneBlock): void {
    const entry = this.blocks.get(data)
    if (!entry) return
    entry.refs--
    if (entry.refs > 0) return
    entry.arena.ranges.release(entry.offset, entry.data.length)
    this.blocks.delete(data)
  }

  // ----- palettes ----------------------------------------------------------------------------

  /** Lays every live layer's palette out again from 0 at `capacity`, uploads it and has the rows rewritten. */
  private rebuildPalette(state: GpuState, capacity: number): void {
    const res = this.res
    res.checkSize(LINEAR_WIDTH, capacity / LINEAR_WIDTH, 'palette arena')
    const old = this.paletteMirror
    const mirror = new Float32Array(capacity * 4)
    this.paletteRanges.reset(capacity)
    this.layers((layer) => {
      const start = this.paletteRanges.allocate(layer.paletteLength)
      mirror.set(old.subarray(layer.paletteStart * 4, (layer.paletteStart + layer.paletteLength) * 4), start * 4)
      layer.paletteStart = start
    })
    this.paletteMirror = mirror
    res.deleteTexture(state.palette)
    state.palette = this.createPaletteTexture()
    res.uploadLinear(FORMAT_RGBA32F, 0, capacity, this.paletteMirror, 0)
    this.rowsStale()
  }

  /** Puts a layer's palette in the arena, uploading only entries that differ from what is there. */
  syncPalette(state: GpuState, layer: LayerState, source: Float32Array): void {
    const length = source.length / 4
    if (length > layer.paletteLength) {
      this.paletteRanges.release(layer.paletteStart, layer.paletteLength)
      layer.paletteStart = 0
      layer.paletteLength = 0
      let start = this.paletteRanges.allocate(length)
      if (start < 0) {
        this.rebuildPalette(state, this.paletteRanges.grownFor(length))
        start = this.paletteRanges.allocate(length)
      }
      layer.paletteStart = start
      layer.paletteLength = length
    }
    const mirror = this.paletteMirror
    const at = layer.paletteStart * 4
    let first = -1
    let last = -1
    for (let i = 0; i < source.length; i++) {
      if (mirror[at + i] === source[i] || (source[i] !== source[i] && mirror[at + i] !== mirror[at + i])) continue
      if (first < 0) first = i
      last = i
    }
    if (first < 0) return
    mirror.set(source, at)
    const t0 = (first - (first % 4)) / 4
    const t1 = (last - (last % 4)) / 4
    this.res.bind(UNIT.PALETTE, state.palette)
    this.res.uploadLinear(FORMAT_RGBA32F, layer.paletteStart + t0, t1 - t0 + 1, mirror, at + t0 * 4)
  }

  // ----- layers ------------------------------------------------------------------------------

  releaseLayer(layer: LayerState): void {
    this.marks.release(layer.start, layer.count)
    this.paletteRanges.release(layer.paletteStart, layer.paletteLength)
    for (const data of layer.blocks) this.releaseBlock(data)
  }

  /** Shrinks each arena whose use fell under a quarter of its capacity. */
  shrink(state: GpuState): void {
    const markCapacity = this.marks.shrunk(MARK_CAPACITY)
    if (markCapacity < this.marks.capacity) this.rebuildMarks(state, markCapacity)
    for (const arena of [this.blockU, this.blockF]) {
      const capacity = arena.ranges.shrunk(BLOCK_CAPACITY)
      if (capacity < arena.ranges.capacity) this.rebuildBlocks(arena, capacity)
    }
    const paletteCapacity = this.paletteRanges.shrunk(PALETTE_CAPACITY)
    if (paletteCapacity < this.paletteRanges.capacity) this.rebuildPalette(state, paletteCapacity)
  }
}
