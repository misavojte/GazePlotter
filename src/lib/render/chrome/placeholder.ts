// The placeholder: a plot that cannot draw says why, on its own sheet, so an export carries it.
// The whole sheet is covered edge to edge; nothing of the plot shows through. What it says has three forms,
// one at a time, each under its own fade channel (FADE.PLACEHOLDER_TEXT, _SIGN, _ZOOM):
//
//   text   the warning tint, the message in semibold, then the steps flush left, one block
//          centred on the sheet. Lines wrap at PLACEHOLDER_WRAP content px whatever the size, so
//          the text never reflows while a plot is resized.
//   sign   the warning tint and one warning sign drawn as marks, where the text block does not
//          fit the sheet: never clipped text. The message stays on hover and in the plot's label.
//   zoom   the plain sheet and a magnifier with a plus, where the plot fits its tile at zoom 1
//          and only the board's zoom leaves it too small: "extend the plot" would be wrong advice.
//
// It is a fade, never a geometry change. decide says which form shows at the stepped size: a kit's
// fit guard (fitGuard) for a plot too small to read, the base below for a refused input. The kit
// names the content in its decision (`fit`); the base emits it last, over everything.
//
// A kit built with defineSceneKit refuses an input in decide (refuse); the base then draws the
// reason alone, and the kit's own place, emit, overlay, tint and hit never see that input.
import { ZOOM_IN_MESSAGE, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { noRangePlaceholder } from '$lib/plots/shared/timeRange'
import type { Typesetter } from '../font'
import type { DecideFrame, Decision, HitProbe, PlotKit } from '../kit'
import { FADE_STRIDE, type PlotPlacement } from '../placement'
import {
  FADE_CHANNELS, PLACE_CHANNELS, ROLE, RUN_BYTES, RUN_FIRST_MARK, RUN_STRIDE, RUN_STRING, SEM_FIRST_MARK, SEM_ID, SEM_MARKS, SEM_ROLE,
  SEMANTIC_STRIDE, type Scene, type SceneBuilder,
} from '../scene'
import { fitTitles } from './axes'
import { BARE_FRAME, BOX, declareFrame, FADE, fitFrame, giveWay, placeFrame, type FrameLayout } from './frame'
import type { ChromeTarget, PlotHit, TooltipRow } from './hover'
import { FACE, INK, LINE_PITCH, PLACEHOLDER_SIZE, SHEET_RADIUS, capHeight, emitChromeColors } from './tokens'

export const PLACEHOLDER_WRAP = 240
/** The least room the text keeps from the sheet's edges, content px: closer, the sign shows instead. */
export const PLACEHOLDER_PAD = 16
const STEPS_GAP = 8
const BULLET = '•'
/** The semantic id of the placeholder's ANNOTATION entry: what describes the plot without drawing it reads. */
export const PLACEHOLDER_ID = 0x504c

/** The decision for an input the plot does not draw: its reason shown always, or a bare sheet for null. */
export interface Refusal extends Decision {
  readonly frame: FrameLayout
  readonly refusal: PlotPlaceholderContent | null
}

/** What decide returns instead of the plot: a refusal, nobody selected, nothing to draw (null). */
export function refuse(reason: PlotPlaceholderContent | null): Refusal {
  return { emitKey: 'refusal', fades: new Float32Array(FADE_CHANNELS), frame: BARE_FRAME, refusal: reason }
}

export function isRefusal<D extends Decision>(d: D | Refusal): d is Refusal {
  return 'refusal' in d
}

/** What a scene kit's decision holds: its frame, and what its placeholder says when the plot cannot be read (null for none). */
export interface SceneDecision extends Decision {
  readonly frame: FrameLayout
  readonly fit: PlotPlaceholderContent | null
}

/** A kit's own parts: decide may refuse(), the rest only ever see the kit's own decisions. place defaults to placeFrame. */
export interface SceneKit<I, D extends SceneDecision, H, S> {
  readonly name: string
  decide(input: I, frame: DecideFrame): D | Refusal
  place?(decision: D, width: number, height: number, contentScale: number, boxes: Float32Array, channels: Float32Array): void
  emit(input: I, decision: D, b: SceneBuilder): void
  overlay(input: I, decision: D, state: S, b: SceneBuilder): void
  tint?(input: I, decision: D, state: S, palette: Float32Array): void
  hit(input: I, decision: D, probe: HitProbe): H | null
}

/**
 * The plot kit of `kit`. A refused input is the bare frame with its reason: the chrome palette and
 * the frame's boxes in the scene and the overlay, no tint. The kit's placeholder (`fit`) is emitted
 * after the kit's own scene. Under a placeholder nothing of the plot is hit: it is not there to
 * point at; where the placeholder shows a sign, the pointer anywhere on the sheet finds what it says.
 */
export function defineSceneKit<I, D extends SceneDecision, H, S>(kit: SceneKit<I, D, H, S>): PlotKit<I, D | Refusal, H | PlotHit<ChromeTarget>, S> {
  const refused = isRefusal<D>
  const place = kit.place ?? placeFrame
  const tint = kit.tint
  return {
    name: kit.name,
    decide: (input, frame) => {
      const d = kit.decide(input, frame)
      if (refused(d)) {
        if (d.refusal !== null) showPlaceholder(d.fades, frame.text, d.refusal, frame.width, frame.height, false)
        return d
      }
      const titled = fitTitles(d.frame, frame.width, frame.height, frame.text, d.fades)
      const fit = fitFrame(titled, frame.width, frame.height)
      giveWay(titled, fit, d.fades)
      return { ...d, frame: fit }
    },
    place: (d, width, height, cs, boxes, channels) => (refused(d) ? placeFrame(d, width, height, cs, boxes, channels) : place(d, width, height, cs, boxes, channels)),
    emit: (input, d, b) => {
      if (refused(d)) {
        emitChromeColors(b)
        declareFrame(b)
        if (d.refusal !== null) emitPlaceholder(b, d.refusal)
        return
      }
      kit.emit(input, d, b)
      if (d.fit !== null) emitPlaceholder(b, d.fit)
    },
    overlay: (input, d, state, b) => {
      if (!refused(d)) return kit.overlay(input, d, state, b)
      emitChromeColors(b)
      declareFrame(b)
    },
    tint: tint && ((input, d, state, palette) => (refused(d) ? undefined : tint(input, d, state, palette))),
    hit: (input, d, probe) => {
      const content = refused(d) ? d.refusal : d.fit
      if (content !== null && (d.fades[FADE.PLACEHOLDER_SIGN] === 1 || d.fades[FADE.PLACEHOLDER_ZOOM] === 1)) {
        return { target: { kind: 'placeholder' }, rows: placeholderRows(content, d.fades[FADE.PLACEHOLDER_ZOOM] === 1), x: probe.x, y: probe.y }
      }
      return refused(d) || d.fades[FADE.PLACEHOLDER] === 1 ? null : kit.hit(input, d, probe)
    },
  }
}

/** Why a timeline plot draws nothing: its refusal, else nobody with a time range and the reason. Null when it draws. */
export function timelineReason(refusal: PlotPlaceholderContent | null | undefined, nobody: boolean, leftOut: { readonly reason: string } | null | undefined): PlotPlaceholderContent | null {
  if (refusal) return refusal
  return nobody && leftOut ? noRangePlaceholder(leftOut.reason) : null
}

/**
 * The fit guard, the one for every kit: `cannot(width, height)` says whether the plot cannot be read
 * at a size in content px (its DATA too small, at that size's frame). Sets the placeholder's fades:
 * none where the plot reads at the stepped size; where it does not, the zoom-in sign when it reads
 * at the size it has at zoom 1, else the text where it fits the sheet, else the warning sign.
 */
export function fitGuard(fades: Float32Array, frame: DecideFrame, content: PlotPlaceholderContent, cannot: (width: number, height: number) => boolean): void {
  if (!cannot(frame.width, frame.height)) {
    fades[FADE.PLACEHOLDER] = 0
    fades[FADE.PLACEHOLDER_TEXT] = 0
    fades[FADE.PLACEHOLDER_SIGN] = 0
    fades[FADE.PLACEHOLDER_ZOOM] = 0
    return
  }
  const rest = frame.atZoomOne
  const zoomedOut = rest !== undefined && rest.width >= frame.width && rest.height >= frame.height && (rest.width > frame.width || rest.height > frame.height)
  showPlaceholder(fades, frame.text, content, frame.width, frame.height, zoomedOut && !cannot(rest.width, rest.height))
}

/** The placeholder's fades where it shows on a sheet of width by height content px: the zoom-in sign, the text where it fits, else the warning sign. */
export function showPlaceholder(fades: Float32Array, text: Typesetter, content: PlotPlaceholderContent, width: number, height: number, zoomIn: boolean): void {
  const block = zoomIn ? null : placeholderBlock(text, content)
  const fits = block !== null && block.width + 2 * PLACEHOLDER_PAD <= width && block.height + 2 * PLACEHOLDER_PAD <= height
  fades[FADE.PLACEHOLDER] = 1
  fades[FADE.PLACEHOLDER_TEXT] = fits ? 1 : 0
  fades[FADE.PLACEHOLDER_SIGN] = zoomIn || fits ? 0 : 1
  fades[FADE.PLACEHOLDER_ZOOM] = zoomIn ? 1 : 0
}

/** What the placeholder says as tooltip rows: the zoom-in hint, or the message and each step. */
function placeholderRows(content: PlotPlaceholderContent, zoomIn: boolean): TooltipRow[] {
  if (zoomIn) return [{ key: '', value: ZOOM_IN_MESSAGE }]
  if (typeof content === 'string') return [{ key: '', value: content }]
  return [{ key: '', value: content.message }, ...(content.steps ?? []).map(step => ({ key: '', value: step }))]
}

/** The text block: its lines, the steps' indent, and its size, content px. */
interface Block {
  readonly main: readonly string[]
  readonly steps: readonly (readonly string[])[]
  readonly bulleted: boolean
  readonly indent: number
  readonly width: number
  readonly height: number
}

/** Words into lines no wider than `room` content px; a word wider than the room stands alone. */
function wrap(text: Typesetter, s: string, face: number, room: number): string[] {
  const lines: string[] = []
  for (const paragraph of s.split('\n')) {
    let line = ''
    for (const word of paragraph.split(' ')) {
      const next = line === '' ? word : `${line} ${word}`
      if (line !== '' && text.measure(next, face) * PLACEHOLDER_SIZE > room) {
        lines.push(line)
        line = word
      } else {
        line = next
      }
    }
    lines.push(line)
  }
  return lines
}

function placeholderBlock(text: Typesetter, content: PlotPlaceholderContent): Block {
  const message = typeof content === 'string' ? content : content.message
  const given = typeof content === 'string' ? [] : (content.steps ?? [])
  const bulleted = given.length > 1
  const indent = bulleted ? text.measure(`${BULLET}  `, FACE.REGULAR) * PLACEHOLDER_SIZE : 0
  const main = wrap(text, message, FACE.SEMIBOLD, PLACEHOLDER_WRAP)
  const steps = given.map(step => wrap(text, step, FACE.REGULAR, PLACEHOLDER_WRAP - indent))
  let width = 0
  for (const line of main) width = Math.max(width, text.measure(line, FACE.SEMIBOLD) * PLACEHOLDER_SIZE)
  for (const lines of steps) for (const line of lines) width = Math.max(width, indent + text.measure(line, FACE.REGULAR) * PLACEHOLDER_SIZE)
  const lineCount = main.length + steps.reduce((n, lines) => n + lines.length, 0)
  const height = lineCount * PLACEHOLDER_SIZE * LINE_PITCH + (steps.length > 0 ? STEPS_GAP : 0)
  return { main, steps, bulleted, indent, width, height }
}

/** The warning or error tint over the whole of `box` under a fade channel (0 to FADE_CHANNELS - 1). */
function emitSheetTint(b: SceneBuilder, box: number, ink: number, fade: number): void {
  b.fade(PLACE_CHANNELS + fade)
  b.rect(box, 0, 0, 1, 1, 0, 0, 0, 0, ink, SHEET_RADIUS)
}

/** Half the warning sign's width and its height, and the zoom sign's lens radius, content px. */
const SIGN_HALF = 11
const SIGN_HEIGHT = 19
const LENS = 7

/** The warning sign centred in `box`: a triangle with an exclamation mark cut from it in the tint. */
function emitWarningSign(b: SceneBuilder, box: number, ink: number, tint: number): void {
  const top = -SIGN_HEIGHT / 2
  b.triangle(box, 0.5, 0.5, 0.5, 0.5, -SIGN_HALF, top, SIGN_HALF, top + SIGN_HEIGHT, 3, ink)
  b.line(box, 0.5, 0.5, 0.5, 0.5, 0, top + 7, 0, top + 12.5, 2.2, tint, 0, 0, true)
  b.disc(box, 0.5, 0.5, 0, top + 15.6, 1.3, tint)
}

/** The zoom-in sign centred in `box`: a lens with a plus and its handle. */
function emitZoomSign(b: SceneBuilder, box: number, ink: number): void {
  const c = -2.5
  b.disc(box, 0.5, 0.5, c, c, LENS, ink, 2)
  const arm = 3.2
  b.line(box, 0.5, 0.5, 0.5, 0.5, c - arm, c, c + arm, c, 1.8, ink, 0, 0, true)
  b.line(box, 0.5, 0.5, 0.5, 0.5, c, c - arm, c, c + arm, 1.8, ink, 0, 0, true)
  const from = c + LENS * Math.SQRT1_2 + 0.6
  b.line(box, 0.5, 0.5, 0.5, 0.5, from, from, from + 5.2, from + 5.2, 2.6, ink, 0, 0, true)
}

/**
 * The placeholder over the whole of `box` (the plot's sheet by default), its forms under
 * FADE.PLACEHOLDER to FADE.PLACEHOLDER_ZOOM: the cover, then the text, the warning sign and the
 * zoom-in sign. A bare string is a warning without steps. Emit it last.
 */
export function emitPlaceholder(b: SceneBuilder, content: PlotPlaceholderContent, box: number = BOX.PLOT): void {
  const kind = typeof content === 'string' ? 'warning' : (content.kind ?? 'warning')
  const pitch = PLACEHOLDER_SIZE * LINE_PITCH
  const ink = kind === 'error' ? INK.ERROR_TEXT : INK.WARNING_TEXT
  const tint = kind === 'error' ? INK.ERROR : INK.WARNING
  const block = placeholderBlock(b.text, content)
  const left = -block.width / 2
  // The first line's baseline: its line box's centre, then half a cap down.
  let y = -block.height / 2 + pitch / 2 + (capHeight(b.text, FACE.REGULAR) * PLACEHOLDER_SIZE) / 2

  b.begin(ROLE.ANNOTATION, PLACEHOLDER_ID)
  // The cover: the plain sheet over the plot, under every form.
  b.fade(PLACE_CHANNELS + FADE.PLACEHOLDER)
  b.rect(box, 0, 0, 1, 1, 0, 0, 0, 0, INK.SHEET, SHEET_RADIUS)
  emitSheetTint(b, box, tint, FADE.PLACEHOLDER_TEXT)
  b.clip(box, true)
  for (const line of block.main) {
    b.label(line, FACE.SEMIBOLD, PLACEHOLDER_SIZE, box, 0.5, 0.5, left, y, ink)
    y += pitch
  }
  if (block.steps.length > 0) y += STEPS_GAP
  for (const lines of block.steps) {
    if (block.bulleted) b.label(BULLET, FACE.REGULAR, PLACEHOLDER_SIZE, box, 0.5, 0.5, left, y, ink)
    for (const line of lines) {
      b.label(line, FACE.REGULAR, PLACEHOLDER_SIZE, box, 0.5, 0.5, left + block.indent, y, ink)
      y += pitch
    }
  }
  b.plain()
  emitSheetTint(b, box, tint, FADE.PLACEHOLDER_SIGN)
  emitWarningSign(b, box, ink, tint)
  b.fade(PLACE_CHANNELS + FADE.PLACEHOLDER_ZOOM)
  emitZoomSign(b, box, INK.SCALE)
  b.plain()
  b.end()
}

const decoder = new TextDecoder()

/**
 * What the placeholder of a drawn plot says, for its label to assistive technology: the zoom-in
 * hint, or the text of its message and steps; null while the plot shows. Read from the scene and
 * the placement's fade targets, as the screen shows them once the fades settle.
 */
export function placeholderSaid(scene: Scene, placement: PlotPlacement): string | null {
  const target = (channel: number) => placement.fades[channel * FADE_STRIDE + 1]
  if (target(FADE.PLACEHOLDER) !== 1) return null
  if (target(FADE.PLACEHOLDER_ZOOM) === 1) return ZOOM_IN_MESSAGE
  const S = scene.semantic
  for (let e = 0; e < S.length / SEMANTIC_STRIDE; e++) {
    const at = e * SEMANTIC_STRIDE
    if (S[at + SEM_ROLE] !== ROLE.ANNOTATION || S[at + SEM_ID] !== PLACEHOLDER_ID) continue
    const first = S[at + SEM_FIRST_MARK]
    const end = first + S[at + SEM_MARKS]
    const words: string[] = []
    const R = scene.runs
    for (let r = 0; r < R.length / RUN_STRIDE; r++) {
      const mark = R[r * RUN_STRIDE + RUN_FIRST_MARK]
      if (mark < first || mark >= end) continue
      const from = R[r * RUN_STRIDE + RUN_STRING]
      const text = decoder.decode(scene.strings.subarray(from, from + R[r * RUN_STRIDE + RUN_BYTES]))
      if (text !== BULLET) words.push(text)
    }
    return words.join(' ')
  }
  return null
}
