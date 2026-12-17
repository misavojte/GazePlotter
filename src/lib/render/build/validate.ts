// validateScene: every broken invariant of a scene, in words (scene.ts).
import {
  BANDS_LINES, BANDS_PALETTE_BASE, BANDS_POINTS, BANDS_XS, BANDS_YS, BOX_LIMIT, BOX_STRIDE, CHANNEL_COUNT,
  FIELD_BANDS, FIELD_FLAGS, FIELD_GRID, FIELD_LIMIT, FIELD_SPANS, FIELD_STRIDE, GRID_COLS, GRID_POOL, GRID_PYRAMID,
  GRID_RAMP, GRID_ROWS, GRID_SMOOTH, GRID_VALUES, HEAD, HIT_BOX, HIT_F_STRIDE, HIT_I_STRIDE, IMAGE_LIMIT,
  IMAGE_STRIDE, MARK, MARK_F_STRIDE, MARK_I_STRIDE, NONE32, NONE8, P0, P1, P2, PALETTE_STRIDE, RAMP_LIMIT,
  RAMP_STRIDE, RUN_BYTES, RUN_FIRST_MARK, RUN_GLYPHS, RUN_STRIDE, RUN_STRING, SCALE_STRIDE, SEM_BOX, SEM_FIRST_MARK,
  SEM_MARKS, SEM_RUN, SEMANTIC_STRIDE, SPAN_CUM_STEP, SPAN_PART_STRIDE, SPAN_ROW_STRIDE, SPAN_STYLE_BITS_LIMIT,
  SPAN_VALUE_ENTRY, SPAN_WEIGHT_STEPS, SPANS_CUM, SPANS_CUM_STEP, SPANS_META, SPANS_PALETTE_BASE, SPANS_ROW_COUNT,
  SPANS_ROWS, SPANS_SLOT_COUNT, SPANS_SLOT_LISTS, SPANS_STARTS, SPANS_STYLE_BITS, SPANS_STYLE_COUNT, SPANS_STYLES,
  SPANS_VALUES, STYLE, headBox, headClip, headKind, stylePalette, styleFade, styleTurn, type Scene, type SceneBlock,
  type ValidateScene,
} from '../scene'
import { levelCount, levelOffset } from './pyramid'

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
