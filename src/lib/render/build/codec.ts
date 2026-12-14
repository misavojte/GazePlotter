// The scene container of scene.ts: encode, open in place, validate.
import {
  BANDS_LINES, BANDS_PALETTE_BASE, BANDS_POINTS, BANDS_XS, BANDS_YS, BLOCK_F32, BLOCK_STRIDE, BLOCK_U32, BOX_LIMIT,
  BOX_STRIDE, CHANNEL_COUNT, FIELD_BANDS, FIELD_FLAGS, FIELD_GRID, FIELD_LIMIT, FIELD_SPANS, FIELD_STRIDE, GRID_COLS,
  GRID_POOL, GRID_PYRAMID, GRID_RAMP, GRID_ROWS, GRID_SMOOTH, GRID_VALUES, HEAD, HIT_BOX, HIT_F_STRIDE, HIT_I_STRIDE,
  IMAGE_LIMIT, IMAGE_STRIDE, MARK, MARK_F_STRIDE, MARK_I_STRIDE, NONE32, NONE8, P0, P1, P2, PALETTE_STRIDE, RAMP_LIMIT,
  RAMP_STRIDE, RUN_BYTES, RUN_FIRST_MARK, RUN_GLYPHS, RUN_STRIDE, RUN_STRING, SCALE_STRIDE, SCENE_HEADER_BYTES,
  SCENE_MAGIC, SCENE_VERSION, SECTION, SECTION_ALIGN, SECTION_ENTRY_BYTES, SEM_BOX, SEM_FIRST_MARK, SEM_MARKS, SEM_RUN,
  SEMANTIC_STRIDE, SPAN_CUM_STEP, SPAN_PART_STRIDE, SPAN_ROW_STRIDE, SPAN_STYLE_BITS_LIMIT, SPAN_VALUE_ENTRY,
  SPAN_WEIGHT_STEPS, SPANS_CUM, SPANS_CUM_STEP, SPANS_META, SPANS_PALETTE_BASE, SPANS_ROW_COUNT, SPANS_ROWS,
  SPANS_SLOT_COUNT, SPANS_SLOT_LISTS, SPANS_STARTS, SPANS_STYLE_BITS, SPANS_STYLE_COUNT, SPANS_STYLES, SPANS_VALUES,
  STYLE, headBox, headClip, headKind, STILL_FRAME, STILL_IMAGE_STRIDE, stylePalette, styleFade, styleTurn,
  type EncodeScene, type OpenScene, type OpenStill, type Scene, type SceneBlock, type ValidateScene, PLACE_CHANNELS,
  FADE_CHANNELS,
} from '../scene'
import { levelCount, levelOffset } from './pyramid'
import { FADE_STRIDE, type ImagePixels, type PlotPlacement } from '../placement'

type Section = Uint8Array | Uint32Array | Float32Array | Float64Array

interface Entry {
  kind: number
  data: Section
  stride: number
}

function align(n: number): number {
  return Math.ceil(n / SECTION_ALIGN) * SECTION_ALIGN
}

function entries(scene: Scene): Entry[] {
  return [
    { kind: SECTION.BOXES, data: scene.boxes, stride: BOX_STRIDE },
    { kind: SECTION.SCALES, data: scene.scales, stride: SCALE_STRIDE },
    { kind: SECTION.PALETTE, data: scene.palette, stride: PALETTE_STRIDE },
    { kind: SECTION.RAMPS, data: scene.ramps, stride: RAMP_STRIDE },
    { kind: SECTION.MARK_F, data: scene.markF, stride: MARK_F_STRIDE },
    { kind: SECTION.MARK_I, data: scene.markI, stride: MARK_I_STRIDE },
    { kind: SECTION.MARK_ID, data: scene.markId, stride: 1 },
    { kind: SECTION.FIELDS, data: scene.fields, stride: FIELD_STRIDE },
    { kind: SECTION.IMAGES, data: scene.images, stride: IMAGE_STRIDE },
    { kind: SECTION.RUNS, data: scene.runs, stride: RUN_STRIDE },
    { kind: SECTION.STRINGS, data: scene.strings, stride: 1 },
    { kind: SECTION.SEMANTIC, data: scene.semantic, stride: SEMANTIC_STRIDE },
    { kind: SECTION.SEMANTIC_VALUES, data: scene.semanticValues, stride: 1 },
    { kind: SECTION.HIT_F, data: scene.hitF, stride: HIT_F_STRIDE },
    { kind: SECTION.HIT_I, data: scene.hitI, stride: HIT_I_STRIDE },
  ]
}

function bytesOf(data: Section): Uint8Array {
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

interface Part {
  kind: number
  bytes: number
  count: number
  write: (out: Uint8Array, at: number) => void
}

/** The STILL sections of a placement (scene.ts). Throws when the placement does not fit the scene. */
function stillParts(scene: Scene, p: PlotPlacement): Part[] {
  const scaleCount = scene.scales.length / SCALE_STRIDE
  const rampCount = scene.ramps.length / RAMP_STRIDE
  const slots = scene.images.length / IMAGE_STRIDE
  if (p.view.length !== scaleCount * 2) throw new RangeError(`placement has ${p.view.length / 2} windows for ${scaleCount} scales`)
  if (p.palette.length !== scene.palette.length) throw new RangeError('placement palette is not as long as the scene palette')
  if (p.ramps.length !== rampCount * 2) throw new RangeError(`placement has ${p.ramps.length / 2} ramp domains for ${rampCount} ramps`)
  if (p.boxes.length !== BOX_LIMIT * BOX_STRIDE || p.channels.length !== PLACE_CHANNELS || p.fades.length !== FADE_CHANNELS * FADE_STRIDE) {
    throw new RangeError('placement boxes, channels or fades have the wrong length')
  }
  const f64 = new Float64Array(STILL_FRAME + p.view.length)
  f64.set([p.x, p.y, p.width, p.height, p.contentScale, p.opacity, p.time, p.trail])
  f64.set(p.view, STILL_FRAME)
  const f32 = new Float32Array(p.boxes.length + p.channels.length + p.fades.length + p.palette.length + p.ramps.length)
  let k = 0
  for (const part of [p.boxes, p.channels, p.fades, p.palette, p.ramps]) {
    f32.set(part, k)
    k += part.length
  }
  const table = new Uint32Array(slots * STILL_IMAGE_STRIDE)
  const pixels: Uint8Array[] = []
  let pixelBytes = 0
  for (let slot = 0; slot < slots; slot++) {
    const image = slot < p.images.length ? p.images[slot] : null
    const at = slot * STILL_IMAGE_STRIDE
    if (!image) {
      table[at + 2] = NONE32
      continue
    }
    if (image.data.length !== image.width * image.height * 4) throw new RangeError(`image ${slot} has ${image.data.length} bytes for ${image.width} by ${image.height}`)
    table[at] = image.width
    table[at + 1] = image.height
    table[at + 2] = pixelBytes
    pixels.push(new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength))
    pixelBytes = align(pixelBytes + image.data.byteLength)
  }
  const parts: Part[] = [
    { kind: SECTION.STILL_F64, bytes: f64.byteLength, count: 1, write: (out, at) => out.set(bytesOf(f64), at) },
    { kind: SECTION.STILL_F32, bytes: f32.byteLength, count: 1, write: (out, at) => out.set(bytesOf(f32), at) },
  ]
  if (slots > 0) parts.push({ kind: SECTION.STILL_IMAGES, bytes: table.byteLength, count: slots, write: (out, at) => out.set(bytesOf(table), at) })
  if (pixelBytes > 0) {
    parts.push({
      kind: SECTION.STILL_PIXELS, bytes: pixelBytes, count: 0,
      write: (out, at) => {
        let j = 0
        for (let slot = 0; slot < slots; slot++) {
          if (table[slot * STILL_IMAGE_STRIDE + 2] === NONE32) continue
          out.set(pixels[j++], at + table[slot * STILL_IMAGE_STRIDE + 2])
        }
      },
    })
  }
  return parts
}

export const encodeScene: EncodeScene = (scene, still) => {
  const blockCount = scene.blocks.length
  const list: Part[] = still ? stillParts(scene, still) : []
  for (const e of entries(scene)) {
    if (e.data.length === 0) continue
    const data = e.data
    list.push({ kind: e.kind, bytes: data.byteLength, count: Math.floor(data.length / e.stride), write: (out, at) => out.set(bytesOf(data), at) })
  }
  // Blocks: table plus payload, both placed below once the payload offset is known.
  const blockTable = new Uint32Array(blockCount * BLOCK_STRIDE)
  let payloadBytes = 0
  const payloadOffsets: number[] = []
  for (const b of scene.blocks) {
    payloadOffsets.push(payloadBytes)
    payloadBytes = align(payloadBytes + b.byteLength)
  }
  if (blockCount > 0) {
    list.push({ kind: SECTION.BLOCKS, bytes: blockTable.byteLength, count: blockCount, write: (out, at) => out.set(bytesOf(blockTable), at) })
    list.push({
      kind: SECTION.BLOCK_DATA, bytes: payloadBytes, count: 0,
      write: (out, at) => {
        scene.blocks.forEach((b, k) => out.set(bytesOf(b), at + payloadOffsets[k]))
      },
    })
  }
  list.sort((a, b) => a.kind - b.kind)

  let at = align(SCENE_HEADER_BYTES + list.length * SECTION_ENTRY_BYTES)
  const offsets: number[] = []
  for (const s of list) {
    offsets.push(at)
    at = align(at + s.bytes)
  }
  const total = at
  list.forEach((s, k) => {
    if (s.kind === SECTION.BLOCK_DATA) {
      scene.blocks.forEach((b, j) => {
        blockTable[j * BLOCK_STRIDE] = b instanceof Float32Array ? BLOCK_F32 : BLOCK_U32
        blockTable[j * BLOCK_STRIDE + 1] = offsets[k] + payloadOffsets[j]
        blockTable[j * BLOCK_STRIDE + 2] = b.length
        blockTable[j * BLOCK_STRIDE + 3] = 0
      })
    }
  })

  const out = new Uint8Array(new ArrayBuffer(total))
  const view = new DataView(out.buffer)
  view.setUint32(0, SCENE_MAGIC, true)
  view.setUint32(4, SCENE_VERSION, true)
  view.setUint32(8, total, true)
  view.setUint32(12, list.length, true)
  view.setUint32(16, 0, true)
  view.setUint32(20, scene.font, true)
  list.forEach((s, k) => {
    const e = SCENE_HEADER_BYTES + k * SECTION_ENTRY_BYTES
    view.setUint32(e, s.kind, true)
    view.setUint32(e + 4, offsets[k], true)
    view.setUint32(e + 8, s.bytes, true)
    view.setUint32(e + 12, s.count, true)
  })
  list.forEach((s, k) => s.write(out, offsets[k]))
  return out
}

interface Opened {
  bytes: Uint8Array
  length: number
  font: number
  found: Map<number, { offset: number; bytes: number }>
}

/** Header and section table, checked. */
function openContainer(input: Uint8Array): Opened {
  const bytes = input.byteOffset % SECTION_ALIGN === 0 ? input : input.slice()
  if (bytes.byteLength < SCENE_HEADER_BYTES) throw new Error('scene is shorter than its header')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== SCENE_MAGIC) throw new Error('not a scene: wrong magic')
  const version = view.getUint32(4, true)
  if (version !== SCENE_VERSION) throw new Error(`scene version ${version} is not ${SCENE_VERSION}`)
  const length = view.getUint32(8, true)
  if (length > bytes.byteLength) throw new Error(`scene says ${length} bytes but has ${bytes.byteLength}`)
  const count = view.getUint32(12, true)
  const flags = view.getUint32(16, true)
  if (flags !== 0) throw new Error(`scene has flags ${flags.toString(16)} that a version ${SCENE_VERSION} reader does not know`)
  if (SCENE_HEADER_BYTES + count * SECTION_ENTRY_BYTES > length) throw new Error(`scene section table of ${count} entries lies outside the scene`)
  const found = new Map<number, { offset: number; bytes: number }>()
  for (let k = 0; k < count; k++) {
    const e = SCENE_HEADER_BYTES + k * SECTION_ENTRY_BYTES
    const kind = view.getUint32(e, true)
    const offset = view.getUint32(e + 4, true)
    const size = view.getUint32(e + 8, true)
    if (offset % SECTION_ALIGN !== 0 || offset + size > length) throw new Error(`section ${kind} lies outside the scene`)
    found.set(kind, { offset, bytes: size })
  }
  return { bytes, length, font: view.getUint32(20, true), found }
}

export const openScene: OpenScene = (input) => {
  const { bytes, length, font, found } = openContainer(input)
  const buffer = bytes.buffer
  const base = bytes.byteOffset
  const u8 = (kind: number) => {
    const s = found.get(kind)
    return s ? new Uint8Array(buffer, base + s.offset, s.bytes) : new Uint8Array(0)
  }
  const u32 = (kind: number) => {
    const s = found.get(kind)
    return s ? new Uint32Array(buffer, base + s.offset, Math.floor(s.bytes / 4)) : new Uint32Array(0)
  }
  const f32 = (kind: number) => {
    const s = found.get(kind)
    return s ? new Float32Array(buffer, base + s.offset, Math.floor(s.bytes / 4)) : new Float32Array(0)
  }
  const f64 = (kind: number) => {
    const s = found.get(kind)
    return s ? new Float64Array(buffer, base + s.offset, Math.floor(s.bytes / 8)) : new Float64Array(0)
  }
  const table = u32(SECTION.BLOCKS)
  const blocks: SceneBlock[] = []
  for (let k = 0; k + BLOCK_STRIDE <= table.length; k += BLOCK_STRIDE) {
    const type = table[k]
    const offset = table[k + 1]
    const n = table[k + 2]
    if (offset % 4 !== 0 || offset + n * 4 > length) throw new Error(`block ${k / BLOCK_STRIDE} lies outside the scene`)
    if (type === BLOCK_F32) blocks.push(new Float32Array(buffer, base + offset, n))
    else if (type === BLOCK_U32) blocks.push(new Uint32Array(buffer, base + offset, n))
    else throw new Error(`block ${k / BLOCK_STRIDE} has unknown type ${type}`)
  }
  const markI = u32(SECTION.MARK_I)
  return {
    font,
    boxes: u8(SECTION.BOXES),
    scales: f64(SECTION.SCALES),
    palette: f32(SECTION.PALETTE),
    ramps: f32(SECTION.RAMPS),
    markF: f32(SECTION.MARK_F),
    markI,
    markId: u32(SECTION.MARK_ID),
    markCount: Math.floor(markI.length / MARK_I_STRIDE),
    fields: u32(SECTION.FIELDS),
    blocks,
    images: u32(SECTION.IMAGES),
    runs: u32(SECTION.RUNS),
    strings: u8(SECTION.STRINGS),
    semantic: u32(SECTION.SEMANTIC),
    semanticValues: f64(SECTION.SEMANTIC_VALUES),
    hitF: f32(SECTION.HIT_F),
    hitI: u32(SECTION.HIT_I),
  }
}

export const openStill: OpenStill = (input, scene) => {
  const { bytes, found } = openContainer(input)
  const f64 = found.get(SECTION.STILL_F64)
  const f32 = found.get(SECTION.STILL_F32)
  if (!f64 || !f32) throw new Error('the scene holds no placement: it is not a still')
  const scaleCount = scene.scales.length / SCALE_STRIDE
  const rampCount = scene.ramps.length / RAMP_STRIDE
  const slots = scene.images.length / IMAGE_STRIDE
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const frame = new Float64Array(STILL_FRAME + scaleCount * 2)
  if (f64.bytes !== frame.byteLength) throw new Error(`still frame has ${f64.bytes} bytes, expected ${frame.byteLength} for ${scaleCount} scales`)
  for (let k = 0; k < frame.length; k++) frame[k] = view.getFloat64(f64.offset + k * 8, true)
  const sizes = [BOX_LIMIT * BOX_STRIDE, PLACE_CHANNELS, FADE_CHANNELS * FADE_STRIDE, scene.palette.length, rampCount * 2]
  const floats = sizes.reduce((a, b) => a + b, 0)
  if (f32.bytes !== floats * 4) throw new Error(`still placement has ${f32.bytes / 4} floats, expected ${floats} for this scene`)
  const parts = sizes.map(() => new Float32Array(0))
  let at = f32.offset
  sizes.forEach((n, k) => {
    const part = new Float32Array(n)
    for (let i = 0; i < n; i++) part[i] = view.getFloat32(at + i * 4, true)
    parts[k] = part
    at += n * 4
  })
  const images: (ImagePixels | null)[] = []
  const table = found.get(SECTION.STILL_IMAGES)
  const pixels = found.get(SECTION.STILL_PIXELS)
  if (slots > 0 && (!table || table.bytes !== slots * STILL_IMAGE_STRIDE * 4)) throw new Error(`still image table does not list the scene's ${slots} image slots`)
  for (let slot = 0; slot < slots && table; slot++) {
    const e = table.offset + slot * STILL_IMAGE_STRIDE * 4
    const offset = view.getUint32(e + 8, true)
    if (offset === NONE32) {
      images.push(null)
      continue
    }
    const width = view.getUint32(e, true)
    const height = view.getUint32(e + 4, true)
    const n = width * height * 4
    if (!pixels || offset + n > pixels.bytes) throw new Error(`still image ${slot} lies outside its pixels`)
    images.push({ width, height, data: new Uint8Array(bytes.buffer, bytes.byteOffset + pixels.offset + offset, n) })
  }
  return {
    x: frame[0], y: frame[1], width: frame[2], height: frame[3], contentScale: frame[4], opacity: frame[5], time: frame[6], trail: frame[7],
    view: frame.slice(STILL_FRAME),
    boxes: parts[0], channels: parts[1], fades: parts[2], palette: parts[3], ramps: parts[4],
    images,
  }
}

function blockIs(scene: Scene, index: number, type: 'u32' | 'f32'): SceneBlock | null {
  const b = index < scene.blocks.length ? scene.blocks[index] : undefined
  if (b === undefined) return null
  if (type === 'u32' ? b instanceof Uint32Array : b instanceof Float32Array) return b
  return null
}

function validateSpans(scene: Scene, f: number, w: Uint32Array, paletteSize: number, rampCount: number, faults: string[]): void {
  const at = f * FIELD_STRIDE
  const name = `span field ${f}`
  const values = (w[at + FIELD_FLAGS] & SPANS_VALUES) !== 0
  const starts = blockIs(scene, w[at + SPANS_STARTS], 'u32')
  const meta = blockIs(scene, w[at + SPANS_META], 'u32')
  const cum = blockIs(scene, w[at + SPANS_CUM], values ? 'f32' : 'u32')
  const rows = blockIs(scene, w[at + SPANS_ROWS], 'u32')
  const styles = blockIs(scene, w[at + SPANS_STYLES], 'f32')
  const lists = values ? new Uint32Array(0) : blockIs(scene, w[at + SPANS_SLOT_LISTS], 'u32')
  if (!(starts instanceof Uint32Array) || !(meta instanceof Uint32Array) || cum === null || !(rows instanceof Uint32Array) || !(styles instanceof Float32Array) || !(lists instanceof Uint32Array)) {
    faults.push(`${name} names a block that is missing or of the wrong type`)
    return
  }
  const styleCount = values ? 0 : w[at + SPANS_STYLE_COUNT]
  const slotCount = values ? 0 : w[at + SPANS_SLOT_COUNT]
  const styleBits = values ? 0 : w[at + SPANS_STYLE_BITS]
  const cumStep = w[at + SPANS_CUM_STEP]
  const rowCount = w[at + SPANS_ROW_COUNT]
  if (values) {
    if (w[at + SPANS_PALETTE_BASE] >= rampCount) faults.push(`${name} names ramp ${w[at + SPANS_PALETTE_BASE]} of ${rampCount}`)
  } else {
    if (w[at + SPANS_PALETTE_BASE] + slotCount > paletteSize) faults.push(`${name} has slots past the palette`)
    if (styleBits > SPAN_STYLE_BITS_LIMIT || styleCount > 2 ** styleBits) faults.push(`${name} has ${styleCount} looks in ${styleBits} style bits`)
  }
  if (cumStep === 0 || cumStep > SPAN_CUM_STEP) faults.push(`${name} has a cumulative step of ${cumStep}, outside 1 to ${SPAN_CUM_STEP}`)
  if (rows.length < rowCount * SPAN_ROW_STRIDE) faults.push(`${name} has a rows table shorter than its ${rowCount} rows`)
  if (styles.length < styleCount * 2) faults.push(`${name} has a looks block shorter than its ${styleCount} looks`)
  for (let s = 0; s < styleCount && styles.length >= styleCount * 2; s++) {
    const first = styles[s * 2]
    const parts = styles[s * 2 + 1]
    if (styleCount * 2 + (first + parts) * SPAN_PART_STRIDE > styles.length) {
      faults.push(`${name} look ${s} has parts past the looks block`)
      continue
    }
    let weight = 0
    for (let p = 0; p < parts; p++) {
      const part = styleCount * 2 + (first + p) * SPAN_PART_STRIDE
      const slot = styles[part]
      if (!(slot >= 0 && slot < slotCount)) faults.push(`${name} look ${s} uses slot ${slot} of ${slotCount}`)
      if (!(styles[part + 3] >= 1)) faults.push(`${name} look ${s} has a part of weight ${styles[part + 3]}`)
      weight += styles[part + 3]
    }
    if (weight !== SPAN_WEIGHT_STEPS) faults.push(`${name} look ${s} has weights summing to ${weight}, not ${SPAN_WEIGHT_STEPS}`)
  }
  const styleMask = 2 ** styleBits - 1
  const rowsHere = Math.min(rowCount, Math.floor(rows.length / SPAN_ROW_STRIDE))
  for (let r = 0; r < rowsHere; r++) {
    const first = rows[r * SPAN_ROW_STRIDE]
    const n = rows[r * SPAN_ROW_STRIDE + 1]
    const cumFirst = rows[r * SPAN_ROW_STRIDE + 2]
    const listFirst = rows[r * SPAN_ROW_STRIDE + 3]
    const rowSlots = values ? 0 : rows[r * SPAN_ROW_STRIDE + 4]
    if (first + n > starts.length || first + n > meta.length || (values && first + n > styles.length)) {
      faults.push(`${name} row ${r} has segments past the starts, meta or values block`)
      continue
    }
    if (!values) {
      if (listFirst + rowSlots > lists.length) {
        faults.push(`${name} row ${r} has slots past the slot lists`)
        continue
      }
      for (let k = 0; k < rowSlots; k++) {
        const slot = lists[listFirst + k]
        if (slot >= slotCount || (k > 0 && slot <= lists[listFirst + k - 1])) faults.push(`${name} row ${r} has slot list entry ${slot}, not ascending below ${slotCount}`)
      }
    }
    for (let k = first; k < first + n; k++) {
      const style = meta[k] & styleMask
      if (!values && style >= styleCount) faults.push(`${name} row ${r} segment ${k} has look ${style} of ${styleCount}`)
      if (k > first && starts[k] < starts[k - 1] + Math.floor(meta[k - 1] / 2 ** styleBits)) faults.push(`${name} row ${r} segment ${k} is not ascending or overlaps the one before`)
      if (!values && style < styleCount) {
        const firstPart = styles[style * 2], parts = styles[style * 2 + 1]
        for (let p = 0; p < parts; p++) {
          const slot = styles[styleCount * 2 + (firstPart + p) * SPAN_PART_STRIDE]
          let found = false
          for (let q = 0; q < rowSlots && !found; q++) found = lists[listFirst + q] === slot
          if (!found) {
            faults.push(`${name} row ${r} segment ${k} draws slot ${slot}, which is not in the row's slot list`)
            break
          }
        }
      }
    }
    if (cumStep > 0) {
      const entries = Math.ceil(n / cumStep) + 1
      const words = values ? entries * SPAN_VALUE_ENTRY : entries * rowSlots * 2
      if (cumFirst + words > cum.length) faults.push(`${name} row ${r} needs a longer cumulative block`)
    }
  }
}

function validateBands(scene: Scene, f: number, w: Uint32Array, paletteSize: number, faults: string[]): void {
  const at = f * FIELD_STRIDE
  const name = `band field ${f}`
  const xs = blockIs(scene, w[at + BANDS_XS], 'f32')
  const ys = blockIs(scene, w[at + BANDS_YS], 'f32')
  if (xs === null || ys === null) {
    faults.push(`${name} names a block that is missing or not Float32`)
    return
  }
  const n = w[at + BANDS_POINTS], lines = w[at + BANDS_LINES]
  if (n < 2 || lines < 2 || xs.length < n || ys.length < n * lines) faults.push(`${name} has ${n} points and ${lines} lines, more than its blocks hold`)
  if (w[at + BANDS_PALETTE_BASE] + lines - 1 > paletteSize) faults.push(`${name} has layers past the palette`)
  for (let i = 1; i < Math.min(n, xs.length); i++) {
    if (!(xs[i] >= xs[i - 1])) {
      faults.push(`${name} has x positions that do not ascend at point ${i}`)
      break
    }
  }
}

export const validateScene: ValidateScene = (scene) => {
  const faults: string[] = []
  const strides: [string, { length: number }, number][] = [
    ['boxes', scene.boxes, BOX_STRIDE], ['scales', scene.scales, SCALE_STRIDE], ['palette', scene.palette, PALETTE_STRIDE],
    ['ramps', scene.ramps, RAMP_STRIDE], ['markF', scene.markF, MARK_F_STRIDE], ['markI', scene.markI, MARK_I_STRIDE],
    ['fields', scene.fields, FIELD_STRIDE], ['images', scene.images, IMAGE_STRIDE], ['runs', scene.runs, RUN_STRIDE],
    ['semantic', scene.semantic, SEMANTIC_STRIDE], ['hitF', scene.hitF, HIT_F_STRIDE], ['hitI', scene.hitI, HIT_I_STRIDE],
  ]
  for (const [name, data, stride] of strides) {
    if (data.length % stride !== 0) faults.push(`${name} has ${data.length} elements, not a multiple of ${stride}`)
  }
  const markCount = scene.markCount
  if (scene.markF.length / MARK_F_STRIDE !== markCount || scene.markI.length / MARK_I_STRIDE !== markCount || scene.markId.length !== markCount) {
    faults.push(`mark planes disagree: ${scene.markF.length / MARK_F_STRIDE} float records, ${scene.markI.length / MARK_I_STRIDE} word records, ${scene.markId.length} ids, count ${markCount}`)
  }
  if (scene.semanticValues.length * SEMANTIC_STRIDE !== scene.semantic.length) faults.push('semantic values are not one per semantic entry')
  if (scene.hitF.length / HIT_F_STRIDE !== scene.hitI.length / HIT_I_STRIDE) faults.push('hit planes disagree in count')

  const boxCount = Math.min(Math.floor(scene.boxes.length / BOX_STRIDE), BOX_LIMIT)
  const scaleCount = Math.floor(scene.scales.length / SCALE_STRIDE)
  const paletteSize = Math.floor(scene.palette.length / PALETTE_STRIDE)
  const rampCount = Math.floor(scene.ramps.length / RAMP_STRIDE)
  const fieldCount = Math.floor(scene.fields.length / FIELD_STRIDE)
  const imageCount = Math.floor(scene.images.length / IMAGE_STRIDE)
  const runCount = Math.floor(scene.runs.length / RUN_STRIDE)

  if (rampCount > RAMP_LIMIT) faults.push(`${rampCount} ramps, the limit is ${RAMP_LIMIT}`)
  if (fieldCount > FIELD_LIMIT) faults.push(`${fieldCount} fields, the limit is ${FIELD_LIMIT}`)
  if (imageCount > IMAGE_LIMIT) faults.push(`${imageCount} image slots, the limit is ${IMAGE_LIMIT}`)
  for (let b = 0; b < boxCount; b++) {
    for (let axis = 0; axis < 2; axis++) {
      const s = scene.boxes[b * BOX_STRIDE + axis]
      if (s !== NONE8 && s >= scaleCount) faults.push(`box ${b} names scale ${s} of ${scaleCount}`)
    }
  }
  for (let r = 0; r < rampCount; r++) {
    const first = scene.ramps[r * RAMP_STRIDE]
    const n = scene.ramps[r * RAMP_STRIDE + 1]
    if (!(n >= 2) || first + n > paletteSize) faults.push(`ramp ${r} covers palette entries past ${paletteSize}`)
    for (let k = 2; k <= 4; k++) {
      const e = scene.ramps[r * RAMP_STRIDE + k]
      if (e !== -1 && !(e >= 0 && e < paletteSize)) faults.push(`ramp ${r} names palette entry ${e} of ${paletteSize}`)
    }
  }
  for (let f = 0; f < fieldCount; f++) {
    const at = f * FIELD_STRIDE
    const kind = scene.fields[at]
    if (kind === FIELD_GRID) {
      const values = blockIs(scene, scene.fields[at + GRID_VALUES], 'f32')
      if (values === null) faults.push(`grid field ${f} names block ${scene.fields[at + GRID_VALUES]}, missing or not Float32`)
      else if (values.length < scene.fields[at + GRID_COLS] * scene.fields[at + GRID_ROWS]) faults.push(`grid field ${f} has fewer values than cells`)
      if (scene.fields[at + GRID_RAMP] >= rampCount) faults.push(`grid field ${f} names ramp ${scene.fields[at + GRID_RAMP]} of ${rampCount}`)
      const flags = scene.fields[at + FIELD_FLAGS]
      if (flags !== 0 && flags !== GRID_SMOOTH && flags !== GRID_POOL) faults.push(`grid field ${f} has flags ${flags}`)
      const cols = scene.fields[at + GRID_COLS], rows = scene.fields[at + GRID_ROWS]
      if (flags === GRID_POOL && cols * rows > 1) {
        const pyramid = blockIs(scene, scene.fields[at + GRID_PYRAMID], 'f32')
        if (pyramid === null || pyramid.length < levelOffset(cols, rows, levelCount(cols, rows) + 1)) faults.push(`grid field ${f} has no pyramid of its size`)
      }
    } else if (kind === FIELD_SPANS) {
      validateSpans(scene, f, scene.fields, paletteSize, rampCount, faults)
    } else if (kind === FIELD_BANDS) {
      validateBands(scene, f, scene.fields, paletteSize, faults)
    } else {
      faults.push(`field ${f} has unknown kind ${kind}`)
    }
  }

  const records = Math.min(markCount, Math.floor(scene.markF.length / MARK_F_STRIDE), Math.floor(scene.markI.length / MARK_I_STRIDE))
  for (let m = 0; m < records; m++) {
    const i = m * MARK_I_STRIDE
    const f = m * MARK_F_STRIDE
    const head = scene.markI[i + HEAD]
    const style = scene.markI[i + STYLE]
    const kind = headKind(head)
    const box = headBox(head)
    const clip = headClip(head)
    if (kind > MARK.IMAGE) faults.push(`mark ${m} has unknown kind ${kind}`)
    if (box >= boxCount) faults.push(`mark ${m} names box ${box} of ${boxCount}`)
    if (clip !== NONE8 && clip >= boxCount) faults.push(`mark ${m} clips to box ${clip} of ${boxCount}`)
    if (kind !== MARK.FIELD && kind !== MARK.IMAGE && stylePalette(style) >= paletteSize) faults.push(`mark ${m} names palette entry ${stylePalette(style)} of ${paletteSize}`)
    const fade = styleFade(style)
    if (fade !== NONE8 && fade >= CHANNEL_COUNT) faults.push(`mark ${m} fades by channel ${fade} of ${CHANNEL_COUNT}`)
    const turn = styleTurn(style)
    if (turn !== NONE8 && turn + 1 >= CHANNEL_COUNT) faults.push(`mark ${m} turns by channel ${turn}, whose next channel is past ${CHANNEL_COUNT}`)
    for (let k = 0; k < MARK_F_STRIDE; k++) {
      if (Number.isNaN(scene.markF[f + k])) {
        faults.push(`mark ${m} has NaN at float ${k}`)
        break
      }
    }
    if (kind === MARK.FIELD) {
      const field = scene.markF[f + P0]
      if (!(field >= 0 && field < fieldCount)) faults.push(`mark ${m} names field ${field} of ${fieldCount}`)
      else if (scene.fields[field * FIELD_STRIDE] === FIELD_SPANS && !(scene.markF[f + P1] < scene.fields[field * FIELD_STRIDE + SPANS_ROW_COUNT])) faults.push(`mark ${m} names row ${scene.markF[f + P1]} past its span field`)
      else if (scene.fields[field * FIELD_STRIDE] === FIELD_BANDS && !(scene.markF[f + P1] >= 0 && scene.markF[f + P2] >= 0 && scene.markF[f + P1] + scene.markF[f + P2] < scene.fields[field * FIELD_STRIDE + BANDS_LINES])) faults.push(`mark ${m} names band layers past its field`)
    }
    if (kind === MARK.IMAGE && !(scene.markF[f + P0] >= 0 && scene.markF[f + P0] < imageCount)) faults.push(`mark ${m} names image slot ${scene.markF[f + P0]} of ${imageCount}`)
    if (kind === MARK.IMAGE && stylePalette(style) >= paletteSize && scene.markF[f + P2] !== 0) faults.push(`mark ${m} dims toward palette entry ${stylePalette(style)} of ${paletteSize}`)
  }

  for (let r = 0; r < runCount; r++) {
    const at = r * RUN_STRIDE
    const first = scene.runs[at + RUN_FIRST_MARK]
    const glyphs = scene.runs[at + RUN_GLYPHS]
    if (first + glyphs > records) faults.push(`run ${r} has marks past the mark count`)
    else {
      for (let m = first; m < first + glyphs; m++) {
        if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) !== MARK.GLYPH) {
          faults.push(`run ${r} covers mark ${m}, which is not a glyph`)
          break
        }
      }
    }
    if (scene.runs[at + RUN_STRING] + scene.runs[at + RUN_BYTES] > scene.strings.length) faults.push(`run ${r} has a string range past the strings`)
  }

  const entries = Math.floor(scene.semantic.length / SEMANTIC_STRIDE)
  for (let e = 0; e < entries; e++) {
    const at = e * SEMANTIC_STRIDE
    if (scene.semantic[at + SEM_FIRST_MARK] + scene.semantic[at + SEM_MARKS] > records) faults.push(`semantic entry ${e} covers marks past the mark count`)
    const run = scene.semantic[at + SEM_RUN]
    if (run !== NONE32 && run >= runCount) faults.push(`semantic entry ${e} names run ${run} of ${runCount}`)
    const box = scene.semantic[at + SEM_BOX]
    if (box !== NONE32 && box >= boxCount) faults.push(`semantic entry ${e} names box ${box} of ${boxCount}`)
  }
  const hits = Math.floor(scene.hitI.length / HIT_I_STRIDE)
  for (let h = 0; h < hits; h++) {
    const box = scene.hitI[h * HIT_I_STRIDE + HIT_BOX]
    if (box >= boxCount) faults.push(`hit region ${h} names box ${box} of ${boxCount}`)
  }
  return faults
}
