// checkKit: every rule of KIT_RULES run against one kit and one input. The rules are checked on
// what the kit produces (boxes over sweeps of sizes, the emitted scene, the source of place), so
// a kit cannot pass by naming things differently.
import { createSceneBuilder } from '../build/builder'
import { encodeScene, validateScene } from '../build/codec'
import type { Typesetter } from '../font'
import {
  ABUT_LIMIT, PLACE_FORBIDDEN, PLACE_SLOPE_LIMIT, PLACE_SWEEP_STEP,
  type CheckKit, type CheckKitOptions, type Decision, type KitRule, type KitViolation, type PlotKit,
} from '../kit'
import { contentScaleAt, DECIDE_STEP, decideSize } from '../placement'
import { paint } from '../paint/painter'
import type { Raster } from '../render'
import {
  BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, HEAD, HIT_BOX, HIT_I_STRIDE, MARK, MARK_F_STRIDE, MARK_I_STRIDE, NONE8,
  O0X, O0Y, O1X, O1Y, PLACE_CHANNELS, STYLE, U0X, U0Y, U1X, U1Y, X0, X1, Y0, Y1,
  headBox, headClip, headKind, styleFade, type Scene,
} from '../scene'
import { plotStill } from './still'

const DEFAULT_SIZES: readonly (readonly [number, number])[] = [[240, 160], [480, 320], [1200, 800]]
const DEFAULT_SCALES: readonly number[] = [1, 2]
/**
 * Each sweep moves the size by this many content pixels, centred on its start size: five
 * DECIDE_STEPs, so every sweep crosses several decide boundaries, and a value that moves at all
 * moves by tens of device pixels.
 */
const SWEEP_CONTENT_PIXELS = 5 * DECIDE_STEP
/** The zoom sweeps run around these zooms: where the content scale moves with the zoom, and across zoom 1, where it stops. */
const SWEEP_ZOOMS: readonly number[] = [0.75, 1]
const BOX_VALUES = BOX_LIMIT * BOX_STRIDE
/** Float32 boxes hold about 7 digits: a change smaller than this share of a value is storage noise. */
const F32_NOISE = 4 * Math.pow(2, -23)
/**
 * A value that moves over a sweep takes at least this share of the distinct values a continuous
 * function would (one per step, or one per Float32 step of its range, whichever is fewer).
 */
const DISTINCT_SHARE = 0.25
/** Below this many expected distinct values the count says nothing. */
const DISTINCT_MIN = 16

/**
 * The ladder of still-centred: board zooms from the camera's smallest (ZOOM_MIN, 0.25) to 1, in this
 * many equal steps. Dense on purpose: a plot is shown at every one of them, standing still.
 */
const STILL_ZOOM_MIN = 0.25
const STILL_STEPS = 60
/** The ink's centre may lie this share of the plot area's width, or of its height, off the area's centre. */
const STILL_CENTRE = 0.04
/** A pixel is ink where, over white, some channel is darker than this: the zoom check's own threshold (e2e/zoom.e2e.ts, 224 of 255). */
const INK_CHANNEL = 224 / 255
/** Ink over less than this share of the area is a placeholder's sign alone: no centre to judge. */
const SIGN_INK = 0.05

/** The decision for a plot of a size in content pixels at zoom 1, on the board at a zoom. */
function frameFor<I, D extends Decision, H, S>(kit: PlotKit<I, D, H, S>, input: I, text: Typesetter, width: number, height: number, zoom = 1): D {
  return kit.decide(input, { ...decideSize(width, height, zoom), text })
}

/** Spacing of Float32 values next to x. */
function float32Ulp(x: number): number {
  const a = Math.abs(x)
  return a < Math.pow(2, -126) ? Math.pow(2, -149) : Math.pow(2, Math.floor(Math.log2(a)) - 23)
}

function sameBytes(a: ArrayBufferView, b: ArrayBufferView): boolean {
  if (a.byteLength !== b.byteLength) return false
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
  const y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

/** One sweep: per step a size (device pixels), the content scale, and what decide is given: the size at zoom 1 (content pixels) and the zoom. */
interface Sweep {
  name: string
  steps: number
  at(k: number, out: Float64Array): void
}

function sweeps(options: CheckKitOptions | undefined): Sweep[] {
  const sizes = options?.sizes ?? DEFAULT_SIZES
  const scales = options?.contentScales ?? DEFAULT_SCALES
  const out: Sweep[] = []
  for (const [w, h] of sizes) {
    for (const cs of scales) {
      // Device pixels a sweep moves the size by; at a content scale below cs the content size moves further.
      const span = SWEEP_CONTENT_PIXELS * cs
      const steps = Math.ceil(span / PLACE_SWEEP_STEP)
      out.push({
        name: `width ${w - span / 2} to ${w + span / 2} at ${h}, content scale ${cs}`,
        steps,
        at(k, o) { o[0] = w - span / 2 + k * PLACE_SWEEP_STEP; o[1] = h; o[2] = cs; o[3] = o[0] / cs; o[4] = h / cs; o[5] = 1 },
      })
      out.push({
        name: `height ${h - span / 2} to ${h + span / 2} at ${w}, content scale ${cs}`,
        steps,
        at(k, o) { o[0] = w; o[1] = h - span / 2 + k * PLACE_SWEEP_STEP; o[2] = cs; o[3] = w / cs; o[4] = o[1] / cs; o[5] = 1 },
      })
      // Board zoom: the plot is w by h device pixels at zoom 1 and pixel ratio cs. The zoom step
      // moves the longer side by one sweep step.
      const longer = Math.max(w, h)
      const dz = PLACE_SWEEP_STEP / longer
      for (const zoom of SWEEP_ZOOMS) {
        const z0 = zoom - (span / 2) / longer
        out.push({
          name: `zoom from ${z0.toFixed(4)} of ${w} by ${h} at pixel ratio ${cs}`,
          steps,
          at(k, o) {
            const z = z0 + k * dz
            o[0] = w * z
            o[1] = h * z
            o[2] = contentScaleAt(z) * cs
            o[3] = w / cs
            o[4] = h / cs
            o[5] = z
          },
        })
      }
    }
  }
  return out
}

/** Box indices the scene's marks and hit regions use, clip boxes included. */
function usedBoxes(scene: Scene): Set<number> {
  const used = new Set<number>()
  for (let m = 0; m < scene.markCount; m++) {
    const head = scene.markI[m * MARK_I_STRIDE + HEAD]
    used.add(headBox(head))
    const clip = headClip(head)
    if (clip !== NONE8) used.add(clip)
  }
  for (let r = 0; r * HIT_I_STRIDE < scene.hitI.length; r++) used.add(scene.hitI[r * HIT_I_STRIDE + HIT_BOX])
  return used
}

/**
 * Longest chain of RECT marks in one box, with one clip and one fade, where each rect starts
 * exactly where the one before ends on one axis and both share their extent on the other.
 */
function longestAbuttingChain(scene: Scene): { length: number; box: number } {
  const F = scene.markF
  const I = scene.markI
  let best = { length: 0, box: 0 }
  for (const axis of [0, 1] as const) {
    const [u0, o0, t0, u1, o1, t1] = axis === 0 ? [U0X, O0X, X0, U1X, O1X, X1] : [U0Y, O0Y, Y0, U1Y, O1Y, Y1]
    const [v0, p0, s0, v1, p1, s1] = axis === 0 ? [U0Y, O0Y, Y0, U1Y, O1Y, Y1] : [U0X, O0X, X0, U1X, O1X, X1]
    const byStart = new Map<string, number[]>()
    const keys: string[] = []
    const ends: string[] = []
    for (let m = 0; m < scene.markCount; m++) {
      const f = m * MARK_F_STRIDE
      const i = m * MARK_I_STRIDE
      const head = I[i + HEAD]
      if (headKind(head) !== MARK.RECT) {
        keys.push('')
        ends.push('')
        continue
      }
      const group = `${headBox(head)}|${headClip(head)}|${styleFade(I[i + STYLE])}|${F[f + v0]},${F[f + p0]},${I[i + s0]},${F[f + v1]},${F[f + p1]},${I[i + s1]}`
      const a = `${F[f + u0]},${F[f + o0]},${I[i + t0]}`
      const b = `${F[f + u1]},${F[f + o1]},${I[i + t1]}`
      const start = `${group}|${a}`
      keys.push(start)
      ends.push(`${group}|${b}`)
      const list = byStart.get(start)
      if (list) list.push(m)
      else byStart.set(start, [m])
    }
    const chain = new Int32Array(scene.markCount)
    // Chain length from a mark onward, memoised; a cycle (a zero-width rect) counts once.
    const length = (m: number, seen: Set<number>): number => {
      if (chain[m] > 0) return chain[m]
      if (seen.has(m)) return 0
      seen.add(m)
      let next = 0
      for (const n of byStart.get(ends[m]) ?? []) if (n !== m) next = Math.max(next, length(n, seen))
      chain[m] = next + 1
      return chain[m]
    }
    for (let m = 0; m < scene.markCount; m++) {
      if (keys[m] === '') continue
      const l = length(m, new Set())
      if (l > best.length) best = { length: l, box: headBox(I[m * MARK_I_STRIDE + HEAD]) }
    }
  }
  return best
}

/** The bounding box of the ink of a premultiplied raster over white, in pixels, and the share of the pixels that are ink; null without ink. */
function inkBox(raster: Raster): { x0: number; x1: number; y0: number; y1: number; share: number } | null {
  const { width, height, data } = raster
  let x0 = width
  let x1 = -1
  let y0 = height
  let y1 = -1
  let count = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const gap = 1 - data[i + 3]
      if (data[i] + gap >= INK_CHANNEL && data[i + 1] + gap >= INK_CHANNEL && data[i + 2] + gap >= INK_CHANNEL) continue
      count++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return count === 0 ? null : { x0, x1, y0, y1, share: count / (width * height) }
}

export const checkKit: CheckKit = <I, D extends Decision, H, S>(
  kit: PlotKit<I, D, H, S>, input: I, text: Typesetter, options?: CheckKitOptions,
): KitViolation[] => {
  const violations: KitViolation[] = []
  const report = (rule: KitRule, detail: string) => {
    violations.push({ rule, detail })
  }
  const sizes = options?.sizes ?? DEFAULT_SIZES
  const scales = options?.contentScales ?? DEFAULT_SCALES
  const [medW, medH] = sizes[Math.floor(sizes.length / 2)]
  const medCs = scales[0]

  // place-arithmetic-only
  // Comments are not code: a word in one is no violation.
  const source = kit.place.toString().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  for (const pattern of PLACE_FORBIDDEN) {
    const match = new RegExp(pattern).exec(source)
    if (match) report('place-arithmetic-only', `place holds "${match[0]}" (${pattern})`)
  }

  // decide-deterministic
  const decision = frameFor(kit, input, text, medW / medCs, medH / medCs)
  const again = frameFor(kit, input, text, medW / medCs, medH / medCs)
  if (decision.emitKey !== again.emitKey) report('decide-deterministic', `emitKey "${decision.emitKey}" then "${again.emitKey}"`)
  if (!sameBytes(decision.fades, again.fades)) report('decide-deterministic', 'fade targets differ between two calls')
  for (let c = 0; c < decision.fades.length; c++) {
    const v = decision.fades[c]
    if (v !== 0 && v !== 1) {
      report('decide-deterministic', `fade target ${c} is ${v}, not 0 or 1`)
      break
    }
  }
  if (decision.fades.length > FADE_CHANNELS) report('decide-deterministic', `${decision.fades.length} fade targets, the limit is ${FADE_CHANNELS}`)

  // emit-deterministic and emit-valid
  const emitted = (() => {
    const b = createSceneBuilder(text)
    kit.emit(input, decision, b)
    if (b.missing.length > 0) {
      const chars = b.missing.map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`).join(', ')
      report('emit-glyphs', `the font has no glyph for ${chars}`)
    }
    return b.finish()
  })()
  const second = (() => {
    const b = createSceneBuilder(text)
    kit.emit(input, decision, b)
    return b.finish()
  })()
  if (!sameBytes(encodeScene(emitted), encodeScene(second))) report('emit-deterministic', 'two emits with the same input and decision encode differently')
  for (const problem of validateScene(emitted)) report('emit-valid', problem)

  const boxes = new Float32Array(BOX_VALUES)
  const channels = new Float32Array(PLACE_CHANNELS)
  boxes.fill(NaN)
  kit.place(decision, medW, medH, medCs, boxes, channels)
  for (const box of usedBoxes(emitted)) {
    if (box >= BOX_LIMIT) continue
    for (let k = 0; k < BOX_STRIDE; k++) {
      if (Number.isNaN(boxes[box * BOX_STRIDE + k])) {
        report('emit-valid', `the scene uses box ${box}, which place does not write`)
        break
      }
    }
  }

  // no-abutting-rects
  const chain = longestAbuttingChain(emitted)
  if (chain.length > ABUT_LIMIT) report('no-abutting-rects', `box ${chain.box} holds a chain of ${chain.length} abutting rects; a tiling is a field`)

  // place-box-zero and place-stateless
  const firstBoxes = new Float32Array(BOX_VALUES)
  const firstChannels = new Float32Array(PLACE_CHANNELS)
  kit.place(decision, medW, medH, medCs, firstBoxes, firstChannels)
  if (firstBoxes[0] !== 0 || firstBoxes[1] !== 0 || firstBoxes[2] !== Math.fround(medW) || firstBoxes[3] !== Math.fround(medH)) {
    report('place-box-zero', `box 0 is ${firstBoxes[0]}, ${firstBoxes[1]}, ${firstBoxes[2]}, ${firstBoxes[3]} at ${medW} by ${medH}`)
  }
  for (const [w, h] of sizes) for (const cs of scales) kit.place(decision, w * 1.37, h * 0.81, cs, boxes, channels)
  const laterBoxes = new Float32Array(BOX_VALUES)
  const laterChannels = new Float32Array(PLACE_CHANNELS)
  kit.place(decision, medW, medH, medCs, laterBoxes, laterChannels)
  if (!sameBytes(firstBoxes, laterBoxes) || !sameBytes(firstChannels, laterChannels)) {
    report('place-stateless', `place at ${medW} by ${medH} wrote other values after calls at other sizes`)
  }

  // place-continuous over the sweeps. decide runs again whenever the stepped size changes, as on
  // the board; a new decision may move a box (the board morphs it), so a step is judged against
  // the last one only under one decision.
  const at = new Float64Array(6)
  const cur = new Float32Array(BOX_VALUES)
  // Per box value over one sweep: the last value, changes, first and last step of a change, the way
  // travelled under one decision and the largest magnitude.
  const p1 = new Float64Array(BOX_VALUES)
  const changes = new Int32Array(BOX_VALUES)
  const firstChange = new Int32Array(BOX_VALUES)
  const lastChange = new Int32Array(BOX_VALUES)
  const path = new Float64Array(BOX_VALUES)
  const most = new Float64Array(BOX_VALUES)
  const describe = (v: number) => `box ${v >> 2} ${['x', 'y', 'width', 'height'][v & 3]}`
  for (const sweep of sweeps(options)) {
    sweep.at(0, at)
    let decided = frameFor(kit, input, text, at[3], at[4], at[5])
    let stepped = decideSize(at[3], at[4], at[5])
    let lastW = at[0]
    let lastH = at[1]
    let jumped = false
    let zeroWrong = false
    p1.fill(NaN)
    changes.fill(0)
    firstChange.fill(-1)
    lastChange.fill(-1)
    path.fill(0)
    most.fill(0)
    for (let k = 0; k <= sweep.steps; k++) {
      sweep.at(k, at)
      const next = decideSize(at[3], at[4], at[5])
      if (next.width !== stepped.width || next.height !== stepped.height) {
        stepped = next
        decided = frameFor(kit, input, text, at[3], at[4], at[5])
        p1.fill(NaN)
      }
      cur.fill(NaN)
      kit.place(decided, at[0], at[1], at[2], cur, channels)
      if (!zeroWrong && (cur[0] !== 0 || cur[1] !== 0 || cur[2] !== Math.fround(at[0]) || cur[3] !== Math.fround(at[1]))) {
        zeroWrong = true
        report('place-box-zero', `box 0 is ${cur[0]}, ${cur[1]}, ${cur[2]}, ${cur[3]} at ${at[0]} by ${at[1]}`)
      }
      const step = Math.max(Math.abs(at[0] - lastW), Math.abs(at[1] - lastH), PLACE_SWEEP_STEP)
      for (let v = 0; v < BOX_VALUES; v++) {
        const value = cur[v]
        const before = p1[v]
        if (Number.isNaN(value)) {
          p1[v] = NaN
          continue
        }
        most[v] = Math.max(most[v], Math.abs(value))
        if (!Number.isNaN(before)) {
          const move = Math.abs(value - before)
          if (move !== 0) {
            changes[v]++
            path[v] += move
            if (firstChange[v] < 0) firstChange[v] = k
            lastChange[v] = k
          }
          // A jump: faster than any slope a layout has.
          if (!jumped && move > PLACE_SLOPE_LIMIT * step + F32_NOISE * Math.abs(value)) {
            jumped = true
            report('place-continuous', `${sweep.name}: ${describe(v)} moved ${move} over a step of ${step} at ${at[0]} by ${at[1]}`)
          }
        }
        p1[v] = value
      }
      lastW = at[0]
      lastH = at[1]
    }
    if (jumped) continue
    for (let v = 0; v < BOX_VALUES; v++) {
      if (firstChange[v] < 0) continue
      // Distinct values while it moves, against what a continuous function would take there.
      const span = lastChange[v] - firstChange[v] + 2
      const expected = Math.min(span, path[v] / float32Ulp(most[v]))
      if (expected >= DISTINCT_MIN && changes[v] + 1 < DISTINCT_SHARE * expected) {
        report('place-continuous', `${sweep.name}: ${describe(v)} takes ${changes[v] + 1} values where a continuous value takes about ${Math.round(expected)}: a staircase of some grid`)
        break
      }
    }
  }

  // still-centred: the plot painted standing still at every zoom of the ladder, as the board shows it.
  let worst = 0
  let worstAt = ''
  let bad = 0
  for (let k = 0; k <= STILL_STEPS; k++) {
    const zoom = STILL_ZOOM_MIN + (k * (1 - STILL_ZOOM_MIN)) / STILL_STEPS
    const { scene, placement } = plotStill(kit, input, text, medW / medCs, medH / medCs, medCs, undefined, zoom)
    const width = Math.ceil(placement.width)
    const height = Math.ceil(placement.height)
    const target: Raster = { width, height, data: new Float32Array(width * height * 4) }
    paint(scene, placement, text.font, target)
    const ink = inkBox(target)
    if (ink === null || ink.share < SIGN_INK) continue
    const dx = ((ink.x0 + ink.x1 + 1) / 2 - placement.width / 2) / placement.width
    const dy = ((ink.y0 + ink.y1 + 1) / 2 - placement.height / 2) / placement.height
    const off = Math.max(Math.abs(dx), Math.abs(dy))
    if (off <= STILL_CENTRE) continue
    bad++
    if (off > worst) {
      worst = off
      worstAt = `zoom ${zoom.toFixed(3)} (${placement.width.toFixed(0)} by ${placement.height.toFixed(0)}): the ink's centre is ${(Math.abs(dx) * 100).toFixed(1)} % of the width ${dx < 0 ? 'left' : 'right'} and ${(Math.abs(dy) * 100).toFixed(1)} % of the height ${dy < 0 ? 'above' : 'below'} the area's centre`
    }
  }
  if (bad > 0) report('still-centred', `${bad} of ${STILL_STEPS + 1} zooms off centre by more than ${STILL_CENTRE * 100} %; the worst at ${worstAt}`)
  return violations
}
