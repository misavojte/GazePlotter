import { describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isPlaceholderEntry } from './refusal'
import { inflateSync } from 'node:zlib'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { PARKED as PARKED_TIME, steppedSize, timedAlpha, type ImagePixels, type PlotPlacement } from '$lib/render/placement'
import { BOX_STRIDE, HEAD, headBox, MARK, MARK_I_STRIDE, ROLE, SEM_ID, SEM_ROLE, SEMANTIC_STRIDE, TIME_TICKS_PER_MS, headKind, type Scene } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE } from '$lib/render/chrome/frame'
import { CHROME_COLOR_COUNT, parseCssColor } from '$lib/render/chrome/tokens'
import { markedFixations, NUMBER_CELL, NUMBER_LEVELS, NUMBER_RUNG0, numbersOf, scanpathSceneKit, type ScanpathState, type ScanpathTarget } from '$lib/plots/scanpath/core/sceneKit'
import type { PlotHit } from '$lib/render/chrome/hover'
import { clockTrail } from '$lib/render/chrome/playback'
import type { ScanpathInput } from '$lib/plots/scanpath/core/view'
import type { ScanpathData, ScanpathFixation, ScanpathPlotSettings } from '$lib/plots/scanpath/types'
import { SCANPATH_LAYOUT } from '$lib/plots/scanpath/const'
import { NONE } from '$lib/data/parts/table'
import { mediaTable } from '../helpers/media'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set KIT_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.KIT_STILLS

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------------------------
// Inputs: four fixations, and a dense recording over a picture in two spans.
// ---------------------------------------------------------------------------------------------

const fixation = (rank: number, x: number, y: number, start: number, duration: number, span = 0): ScanpathFixation => ({ rank, x, y, start, duration, span })

function dataOf(fixations: ScanpathFixation[], spans = Float64Array.of(-Infinity, Infinity)): ScanpathData {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minDuration = Infinity, maxDuration = 0
  for (const f of fixations) {
    minX = Math.min(minX, f.x)
    maxX = Math.max(maxX, f.x)
    minY = Math.min(minY, f.y)
    maxY = Math.max(maxY, f.y)
    minDuration = Math.min(minDuration, f.duration)
    maxDuration = Math.max(maxDuration, f.duration)
  }
  return { window: { start: 0, end: 0 }, spans, fixations, bbox: { minX, maxX, minY, maxY }, minDuration, maxDuration }
}

const SMALL = [
  fixation(1, 100, 100, 0, 200),
  fixation(2, 300, 120, 300, 400),
  fixation(3, 200, 250, 800, 100),
  fixation(4, 350, 260, 1000, 300),
]

function denseFixations(): ScanpathFixation[] {
  const r = rng(11)
  const out: ScanpathFixation[] = []
  let t = 120
  let x = 640
  let y = 360
  let rank = 0
  for (let i = 0; i < 260; i++) {
    rank += r() < 0.1 ? 2 : 1
    x = Math.min(Math.max(x + (r() - 0.5) * 260, 20), 1260)
    y = Math.min(Math.max(y + (r() - 0.5) * 180, 15), 705)
    const duration = 80 + Math.floor(r() * 520)
    out.push(fixation(rank, x, y, t, duration, i < 130 ? 0 : 1))
    t += duration + 20 + Math.floor(r() * 60)
  }
  // One fixation off the picture, so the world grows past it.
  out[200] = { ...out[200], x: 1330 }
  return out
}

const DENSE = denseFixations()
const DENSE_END = DENSE[DENSE.length - 1].start + DENSE[DENSE.length - 1].duration
/** A 1280 by 720 picture at its own pixels; the stills hand it smaller pixels, which the slot stretches. */
const PICTURE = mediaTable([{ stimulus: 0, width: 1280, height: 720 }])

function input(over: Partial<ScanpathInput> = {}, settings: Partial<ScanpathPlotSettings> = {}): ScanpathInput {
  return {
    settings: { participantId: 7, ...settings } as ScanpathPlotSettings,
    participant: 7,
    data: dataOf(SMALL),
    dataEnd: 1300,
    span: { start: 0, end: 0 },
    playbackOff: null,
    covered: null,
    unavailableMessage: null,
    medium: null,
    trailLength: 0,
    ...over,
  }
}

function denseInput(settings: Partial<ScanpathPlotSettings> = {}, over: Partial<ScanpathInput> = {}): ScanpathInput {
  return input({
    data: dataOf(DENSE, Float64Array.of(0, DENSE[130].start - 10, DENSE[130].start - 10, Infinity)),
    dataEnd: DENSE_END,
    medium: PICTURE.shown(0, NONE, null),
    ...over,
  }, settings)
}

const NO_TIMES = { times: [], participants: [] }
const PARKED: ScanpathState = { playback: { time: null, playing: false, trail: 0 }, hover: null, highlights: [], cursor: NO_TIMES }
const DENSE_PARKED = PARKED

function fixationsOf(i: ScanpathInput): ScanpathFixation[] {
  if (i.data === null) throw new Error('no data')
  return i.data.fixations
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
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

type Img = ReturnType<typeof decodePng>

function pixel(img: Img, x: number, y: number): number[] {
  const at = (Math.floor(y) * img.width + Math.floor(x)) * 4
  return Array.from(img.rgba.subarray(at, at + 4))
}

function boxOf(p: PlotPlacement, b: number) {
  const o = b * BOX_STRIDE
  return { x: p.boxes[o], y: p.boxes[o + 1], w: p.boxes[o + 2], h: p.boxes[o + 3] }
}

/** Device px of a gaze point in a placement. */
function deviceAt(p: PlotPlacement, wx: number, wy: number): [number, number] {
  const d = boxOf(p, BOX.DATA)
  return [d.x + ((wx - p.view[0]) / p.view[1]) * d.w, d.y + ((wy - p.view[2]) / p.view[3]) * d.h]
}

/** A still with the playback state's time and trail on its placement, as the driver sets them. */
function stillOf(i: ScanpathInput, width: number, height: number, scale: number, state: ScanpathState = PARKED) {
  const s = plotStill(scanpathSceneKit, i, text, width, height, scale, state)
  s.placement.time = state.playback.time ?? PARKED_TIME
  s.placement.trail = clockTrail(state.playback)
  return { ...s, width, height }
}

function hitAt(i: ScanpathInput, s: ReturnType<typeof stillOf>, x: number, y: number): PlotHit<ScanpathTarget> | null {
  const hit = scanpathSceneKit.hit
  if (!hit) throw new Error('the kit hits')
  const d = scanpathSceneKit.decide(i, { width: steppedSize(s.width), height: steppedSize(s.height), text })
  return hit(i, d, { scene: s.scene, placement: s.placement, text, x, y })
}

/** Marks of a kind in the view. */
function marksOf(scene: Scene, kind: number): number {
  let n = 0
  for (let m = 0; m < scene.markCount; m++) {
    const head = scene.markI[m * MARK_I_STRIDE + HEAD]
    if (headKind(head) === kind && headBox(head) === BOX.DATA) n++
  }
  return n
}

function semanticOf(scene: Scene, role: number): number[] {
  const ids: number[] = []
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) {
    const id = scene.semantic[e * SEMANTIC_STRIDE + SEM_ID]
    if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role && !isPlaceholderEntry(role, id)) ids.push(id)
  }
  return ids
}

function cssBytes(css: string): number[] {
  const out = new Float32Array(4)
  parseCssColor(css, out, 0)
  return Array.from(out, v => Math.round(v * 255))
}

async function png(name: string, i: ScanpathInput, width: number, height: number, state: ScanpathState = PARKED, image: ImagePixels | null = null) {
  const s = stillOf(i, width, height, 2, state)
  expect(validateScene(s.scene)).toEqual([])
  if (image !== null) s.placement.images[0] = image
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const bytes = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale: 2, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), bytes)
  }
  return { img: decodePng(bytes), ...s }
}

/** A soft synthetic picture: a sky-to-grass gradient with a dark square, as the stimulus's pixels. */
function picture(): ImagePixels {
  const width = 160
  const height = 90
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const t = y / height
      const square = x > 100 && x < 130 && y > 20 && y < 50
      data[at] = square ? 40 : 120 + 80 * t
      data[at + 1] = square ? 50 : 170 - 30 * t
      data[at + 2] = square ? 60 : 230 - 150 * t
      data[at + 3] = 255
    }
  }
  return { width, height, data }
}

// ---------------------------------------------------------------------------------------------

describe('scanpath kit: the rules', { timeout: 60000 }, () => {
  it('keeps every kit rule: time colours with the colour bar and playback', () => {
    expect(checkKit(scanpathSceneKit, input(), text)).toEqual([])
  })

  it('keeps every kit rule: a dense recording over a picture in two spans, dimmed', () => {
    expect(checkKit(scanpathSceneKit, denseInput({ background: 'dimmed' }), text)).toEqual([])
  })

  it('keeps every kit rule: solid colour, no order line, no numbers, no playback', () => {
    expect(checkKit(scanpathSceneKit, input({ dataEnd: null }, { colorMode: 'solid', solidColor: '#3e63dd', showFixationOrder: false, showNumbers: false }), text)).toEqual([])
  })

  it('keeps every kit rule: a thin extent held at 3:1, and the data placeholder', () => {
    const thin = [fixation(1, 0, 100, 0, 100), fixation(2, 900, 102, 200, 300), fixation(3, 1800, 101, 600, 200)]
    expect(checkKit(scanpathSceneKit, input({ data: dataOf(thin) }), text)).toEqual([])
    const none = input({ data: null, dataEnd: null, unavailableMessage: { message: 'No fixations in the selected time range.', steps: ['Widen the Time range', 'Pick another Participant or Stimulus'] } })
    expect(checkKit(scanpathSceneKit, none, text)).toEqual([])
  })
})

describe('scanpath kit: what it draws', () => {
  it('draws every fixation, every order segment inside a span and nothing between spans', () => {
    const s = stillOf(denseInput(), 1200, 760, 1)
    const n = DENSE.length
    // Fill, outline and white ring per fixation.
    expect(marksOf(s.scene, MARK.DISC)).toBe(3 * n)
    let joined = 0
    for (let k = 1; k < n; k++) if (DENSE[k].span === DENSE[k - 1].span) joined++
    expect(joined).toBe(n - 2)
    // A halo and a line per segment.
    expect(marksOf(s.scene, MARK.LINE)).toBe(2 * joined)
    // One semantic data entry per fixation, its id the index + 1.
    expect(semanticOf(s.scene, ROLE.DATA).filter(id => id > 0)).toEqual(DENSE.map((_, k) => k + 1))
    // Numbers placed at some rung are drawn, each on one glow.
    const numbers = semanticOf(s.scene, ROLE.ANNOTATION).filter(id => id > 0)
    expect(numbers.length).toBeGreaterThan(n / 3)
    expect(marksOf(s.scene, MARK.SHADOW)).toBe(numbers.length)
    // The picture's slot.
    expect(marksOf(s.scene, MARK.IMAGE)).toBe(1)
    expect(s.scene.images.length / 2).toBe(1)
  })

  it('draws the order line and numbers only when asked, and no picture without a medium', () => {
    const s = stillOf(input({}, { showFixationOrder: false, showNumbers: false }), 600, 450, 1)
    expect(marksOf(s.scene, MARK.LINE)).toBe(0)
    expect(semanticOf(s.scene, ROLE.ANNOTATION).filter(id => id > 0)).toEqual([])
    expect(marksOf(s.scene, MARK.DISC)).toBe(3 * SMALL.length)
    expect(marksOf(s.scene, MARK.IMAGE)).toBe(0)
    expect(marksOf(stillOf(denseInput({ background: 'none' }), 600, 450, 1).scene, MARK.IMAGE)).toBe(0)
  })

  it('shows every number of a small recording, and thins a dense one by fades only', () => {
    // Once on each ladder, parked and playing.
    const small = stillOf(input(), 600, 450, 1)
    expect(semanticOf(small.scene, ROLE.ANNOTATION).filter(id => id > 0).sort((a, b) => a - b)).toEqual([1, 1, 2, 2, 3, 3, 4, 4])
    const i = denseInput()
    const decide = (w: number, h: number) => scanpathSceneKit.decide(i, { width: w, height: h, text })
    const on = (w: number, h: number) => Array.from(decide(w, h).fades.subarray(FADE.KIT, FADE.KIT + NUMBER_LEVELS)).filter(v => v === 1).length
    expect(on(360, 260)).toBeLessThan(on(1200, 760))
    // The levels on are a prefix: a larger plot only adds numbers.
    const f = decide(720, 480).fades
    for (let k = FADE.KIT + 1; k < FADE.KIT + NUMBER_LEVELS; k++) if (f[k] === 1) expect(f[k - 1]).toBe(1)
    // The scene does not change with the size.
    expect(decide(360, 260).emitKey).toBe(decide(1200, 760).emitKey)
  })

  it('keys the onset colour bar: title and ends in seconds; solid colour has none', () => {
    const s = stillOf(input(), 600, 450, 1)
    const values: number[] = []
    for (let e = 0; e * SEMANTIC_STRIDE < s.scene.semantic.length; e++) if (s.scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === ROLE.TICK_LABEL) values.push(s.scene.semanticValues[e])
    expect(values).toEqual([SMALL[0].start / 1000, SMALL[3].start / 1000])
    expect(semanticOf(s.scene, ROLE.TITLE).length).toBe(1)
    const solid = stillOf(input({}, { colorMode: 'solid' }), 600, 450, 1)
    expect(boxOf(solid.placement, BOX.COLORBAR).h).toBe(0)
  })

  it('shows the data placeholder alone, and the fit placeholder under its fade when the data is too small', () => {
    const none = stillOf(input({ data: null, dataEnd: null, unavailableMessage: 'Missing spatial coordinate data:' }), 400, 300, 1)
    expect(marksOf(none.scene, MARK.DISC)).toBe(0)
    expect(none.scene.markCount).toBeGreaterThan(10)
    const decide = (w: number, h: number) => scanpathSceneKit.decide(input(), { width: w, height: h, text })
    expect(decide(80, 64).fades[FADE.PLACEHOLDER]).toBe(1)
    expect(decide(400, 300).fades[FADE.PLACEHOLDER]).toBe(0)
    // Too small for the text: the sign, and the message on hover.
    const tiny = stillOf(input(), 80, 64, 1)
    expect(hitAt(input(), tiny, 40, 20)?.target).toEqual({ kind: 'placeholder' })
  })

  it('has no control of its own: the playback stands under the sheet', () => {
    expect(stillOf(input(), 600, 450, 1).scene.hitI.length).toBe(0)
    expect(stillOf(input({ dataEnd: null }), 600, 450, 1).scene.hitI.length).toBe(0)
  })

  it('publishes the old hover\'s cursor: the participant, with a fixation\'s midpoint', () => {
    const i = input()
    const s = stillOf(i, 600, 450, 1)
    const [x, y] = deviceAt(s.placement, SMALL[1].x, SMALL[1].y)
    const onFixation = hitAt(i, s, x, y)
    expect(onFixation?.target).toEqual({ kind: 'fixation', index: 1 })
    expect(onFixation?.cursor).toEqual({ times: [SMALL[1].start + SMALL[1].duration / 2], participants: [7] })
    expect(onFixation?.toggle).toBeUndefined()
    const d = boxOf(s.placement, BOX.DATA)
    const onPanel = hitAt(i, s, d.x + 2, d.y + d.h - 2)
    expect(onPanel?.target).toEqual({ kind: 'panel' })
    expect(onPanel?.cursor).toEqual({ participants: [7] })
  })
})

describe('scanpath kit: numbers while playing', () => {
  /** The collision cells of number i at rung k, as the kit's ladder takes them. */
  function cellsAt(i: ScanpathInput, s: ReturnType<typeof stillOf>, k: number, f: number): Set<number> {
    const nb = numbersOf(i, text)
    const [vx, vw, vy, vh] = s.placement.view
    const z = (NUMBER_RUNG0 * Math.pow(2, k / 2)) / Math.max(vw, vh)
    const fx = fixationsOf(i)[f]
    const tx = (fx.x - vx) * z + nb.dx[f]
    const ty = (fx.y - vy) * z + nb.dy[f]
    const half = SCANPATH_LAYOUT.numberFontSize / 2
    const out = new Set<number>()
    for (let cx = Math.floor(tx / NUMBER_CELL); cx <= (tx + nb.width[f]) / NUMBER_CELL; cx++) {
      for (let cy = Math.floor((ty - half) / NUMBER_CELL); cy <= (ty + half) / NUMBER_CELL; cy++) out.add(cx * 100003 + cy)
    }
    return out
  }

  for (const trail of [0, 3000]) it(`gives way only to a number on screen with it, older or shown at a smaller size: trail ${trail}`, () => {
    const i = denseInput({}, { trailLength: trail })
    const s = stillOf(i, 720, 480, 1)
    const { playing } = numbersOf(i, text)
    const until = (j: number) => DENSE[j].start + DENSE[j].duration + (trail > 0 ? trail : Infinity)
    const meet = (a: number, b: number) => DENSE[a].start < until(b) && DENSE[b].start < until(a)
    for (let k = 0; k < NUMBER_LEVELS; k++) {
      const shown = (j: number) => playing[j] >= 0 && playing[j] <= k
      for (let f = 0; f < DENSE.length; f++) {
        if (shown(f)) continue
        const mine = cellsAt(i, s, k, f)
        let blocked = false
        for (let j = 0; j < DENSE.length && !blocked; j++) {
          if (j === f || !shown(j) || !(j < f || playing[j] < k) || !meet(j, f)) continue
          for (const c of cellsAt(i, s, k, j)) if (mine.has(c)) blocked = true
        }
        expect(blocked, `number ${f} at rung ${k}`).toBe(true)
      }
    }
  })


  it('numbers more of the discs on screen during playback than the parked ladder would', () => {
    const i = denseInput()
    const d = scanpathSceneKit.decide(i, { width: 720, height: 480, text })
    const { parked, playing } = numbersOf(i, text)
    const on = (level: number) => level >= 0 && d.fades[FADE.KIT + level] === 1
    // At each moment with all of the past shown, the discs on screen are a prefix.
    let more = 0
    for (let m = 20; m < DENSE.length; m += 20) {
      let a = 0
      let b = 0
      for (let f = 0; f < m; f++) {
        if (on(playing[f])) a++
        if (on(parked[f])) b++
      }
      expect(a, `first ${m}`).toBeGreaterThanOrEqual(b)
      if (a > b) more++
    }
    expect(more).toBeGreaterThan(5)
  })

  it('swaps the ladders by tint: parked shows the parked ladder, a moment the playing one', () => {
    const i = input()
    const parked = stillOf(i, 600, 450, 1)
    const playing = stillOf(i, 600, 450, 1, { ...PARKED, playback: { time: 1100, playing: true, trail: 0 } })
    const first = CHROME_COLOR_COUNT
    const shown = (p: PlotPlacement) => [0, 1, 2, 3].map(k => p.palette[(first + k) * 4 + 3] > 0)
    expect(shown(parked.placement)).toEqual([true, true, false, false])
    expect(shown(playing.placement)).toEqual([false, false, true, true])
    expect(playing.placement.palette[(first + 2) * 4 + 3]).toBe(parked.placement.palette[first * 4 + 3])
  })
})

describe('scanpath kit: framing, hits, marks and trails', () => {
  it('frames the padded extent of the fixations: the data rect takes its aspect', () => {
    const s = stillOf(input(), 600, 450, 1)
    // The padded extent: 87.5, 92, 275 by 176.
    expect(s.placement.view[0]).toBeCloseTo(87.5, 9)
    expect(s.placement.view[1]).toBeCloseTo(275, 9)
    expect(s.placement.view[2]).toBeCloseTo(92, 9)
    expect(s.placement.view[3]).toBeCloseTo(176, 9)
    const d = boxOf(s.placement, BOX.DATA)
    expect(d.w / d.h).toBeCloseTo(275 / 176, 5)
    // The picture grown to the fixation off it, at x 1330.
    const media = stillOf(denseInput(), 600, 450, 1)
    expect(media.placement.view[0]).toBeCloseTo(0, 9)
    expect(media.placement.view[1]).toBeCloseTo(1330, 9)
  })

  /** The tooltip rows of a fixation of SMALL. */
  const smallRows = (f: ScanpathFixation) => [
    { key: 'Fixation order', value: String(f.rank) },
    { key: 'Start', value: `${f.start} ms` },
    { key: 'End', value: `${f.start + f.duration} ms` },
    { key: 'Duration', value: `${f.duration} ms` },
    { key: 'Position (x, y)', value: `${f.x}, ${f.y}` },
  ]
  const DENSE_ROWS: Record<number, { key: string; value: string }[]> = {
    126: [
      { key: 'Fixation order', value: '143' }, { key: 'Start', value: '48070 ms' }, { key: 'End', value: '48199 ms' },
      { key: 'Duration', value: '129 ms' }, { key: 'Position (x, y)', value: '123, 15' },
    ],
    142: [
      { key: 'Fixation order', value: '161' }, { key: 'Start', value: '54452 ms' }, { key: 'End', value: '54868 ms' },
      { key: 'Duration', value: '416 ms' }, { key: 'Position (x, y)', value: '136, 192' },
    ],
  }

  // Probes (gaze x, gaze y, the fixation hit or null) at each fixation's centre and around it,
  // clear of any grab edge, with the tooltip anchor's offset below the disc centre (content px).
  // Trails whose start falls between two fixations.
  const denseTime = DENSE[150].start + DENSE[150].duration + 5
  for (const [name, make, playTime, trail, probes, anchors] of [
    ['small, parked', () => input(), null, 0, [[100, 100, 0], [100, 90.9, null], [97.2, 100, 0], [100, 102.8, 0], [88.6, 100, null], [100, 111.4, null], [106.8, 106.8, null], [92, 92, null], [300, 120, 1], [305.7, 120, 1], [297.2, 120, 1], [300, 122.8, 1], [288.6, 120, null], [300, 131.4, null], [292, 112, null], [200, 250, 2], [200, 240.9, null], [197.2, 250, 2], [200, 252.8, 2], [188.6, 250, null], [200, 261.4, null], [206.8, 256.8, null], [192, 242, null], [350, 260, 3], [355.7, 260, 3], [347.2, 260, 3], [350, 262.8, 3], [338.6, 260, null], [350, 271.4, null], [342, 252, null], [88.5, 93, null]], { 0: 11.778, 1: 15, 2: 9.5, 3: 13.526 }],
    ['small, in a trail', () => input(), 900, 700, [[100, 100, null], [100, 90.9, null], [97.2, 100, null], [100, 102.8, null], [88.6, 100, null], [100, 111.4, null], [106.8, 106.8, null], [92, 92, null], [300, 120, 1], [305.7, 120, 1], [297.2, 120, 1], [300, 122.8, 1], [288.6, 120, null], [300, 131.4, null], [292, 112, null], [200, 250, 2], [200, 240.9, null], [197.2, 250, 2], [200, 252.8, 2], [188.6, 250, null], [200, 261.4, null], [206.8, 256.8, null], [192, 242, null], [350, 260, null], [355.7, 260, null], [350, 250.9, null], [347.2, 260, null], [350, 262.8, null], [338.6, 260, null], [350, 271.4, null], [356.8, 266.8, null], [342, 252, null], [88.5, 93, null]], { 1: 15, 2: 9.5 }],
    ['small, mid-dwell', () => input(), 1100, 0, [[100, 100, 0], [100, 90.9, null], [97.2, 100, 0], [100, 102.8, 0], [88.6, 100, null], [100, 111.4, null], [106.8, 106.8, null], [92, 92, null], [300, 120, 1], [305.7, 120, 1], [297.2, 120, 1], [300, 122.8, 1], [288.6, 120, null], [300, 131.4, null], [292, 112, null], [200, 250, 2], [200, 240.9, null], [197.2, 250, 2], [200, 252.8, 2], [188.6, 250, null], [200, 261.4, null], [206.8, 256.8, null], [192, 242, null], [350, 260, 3], [350, 250.9, null], [347.2, 260, 3], [350, 262.8, 3], [338.6, 260, null], [350, 271.4, null], [356.8, 266.8, null], [342, 252, null], [88.5, 93, null]], { 0: 11.778, 1: 15, 2: 9.5, 3: 9.5 }],
    ['dense, parked', () => denseInput(), null, 0, [[647.8, 379.5, 0], [647.8, 335.5, null], [272, 536.4, 9], [272, 492.4, null], [20, 705, 18], [230.8, 661, 28], [717.3, -29, null], [803, 154.6, null], [775.5, 110.6, null], [318.5, 15, 90], [318.5, -29, null], [485.7, 143, 99], [369.9, 200.3, 117], [123.3, 15, 126], [123.3, -29, null], [59.9, 23.2, 135], [59.9, -20.7, null], [114.6, 434.1, null], [369, 462, 189], [503.2, 437.7, 234], [948.5, 217.8, 252], [948.5, 173.8, null]], { 0: 9.785, 9: 9.351, 18: 9.581, 28: 10.709, 90: 9.453, 99: 9.679, 117: 10.854, 126: 6.938, 135: 6.923, 189: 7.931, 234: 10.274, 252: 8.733 }],
    ['dense, in a trail', () => denseInput(), denseTime, denseTime - (DENSE[120].start - 5), [[647.8, 379.5, null], [647.8, 335.5, null], [272, 536.4, null], [272, 492.4, null], [20, 705, null], [230.8, 661, null], [312, 419.4, null], [717.3, -29, null], [803, 154.6, null], [775.5, 110.6, null], [318.5, 15, null], [318.5, -29, null], [485.7, 143, null], [485.7, 99, null], [369.9, 200.3, null], [123.3, 15, 126], [123.3, -29, null], [59.9, 23.2, 135], [59.9, -20.7, null], [114.6, 478.1, null], [142, 478.1, null], [114.6, 434.1, null], [147.6, 288.6, null], [131.9, 183.8, 142], [456.7, 176.4, null], [369, 462, null], [191.2, 210, null], [163.8, 166, 128], [503.2, 437.7, null], [530.7, 437.7, null], [594.9, 204, null], [948.5, 217.8, null], [976, 217.8, null], [948.5, 173.8, null]], { 126: 6.938, 128: 10.217, 135: 6.923, 142: 10.042 }],
  ] as [string, () => ScanpathInput, number | null, number, [number, number, number | null][], Record<number, number>][]) {
    it(`hit-tests the fixation under the pointer: ${name}`, () => {
      const i = make()
      const state: ScanpathState = { ...PARKED, playback: { time: playTime, playing: false, trail } }
      const s = stillOf(i, 600, 450, 1, state)
      const fx = fixationsOf(i)
      const small = fx.length === SMALL.length
      for (const [wx, wy, expected] of probes) {
        const [nx, ny] = deviceAt(s.placement, wx, wy)
        const hit = hitAt(i, s, nx, ny)
        const index = hit !== null && hit.target.kind === 'fixation' ? hit.target.index : null
        expect(index, `at ${wx}, ${wy}`).toBe(expected)
        if (hit === null || index === null) continue
        if (small) expect(hit.rows).toEqual(smallRows(fx[index]))
        else if (index in DENSE_ROWS) expect(hit.rows).toEqual(DENSE_ROWS[index])
        // The tooltip's anchor: under the disc by its radius.
        const [ax, ay] = deviceAt(s.placement, fx[index].x, fx[index].y)
        expect(hit.x).toBeCloseTo(ax, 3)
        expect(hit.y - ay).toBeCloseTo(anchors[index], 2)
      }
    })
  }

  it('marks the fixations at the cursor times and at a playing clock', () => {
    const i = input()
    for (const [times, marked] of [[[350], '1'], [[350, 360], '1'], [[250], ''], [[], ''], [[50, 850, 1100], '0,2,3']] as const) {
      expect(markedFixations(i, { ...PARKED, cursor: { times: [...times], participants: [] } }).join(','), `times ${times}`).toBe(marked)
    }
    const state: ScanpathState = { ...PARKED, playback: { time: 1100, playing: true, trail: 0 } }
    expect(markedFixations(i, state)).toEqual([3])
    // The hovered one is marked too; a fixation the trail left behind is not marked by a cursor.
    expect(markedFixations(i, { ...PARKED, hover: { kind: 'fixation', index: 2 } })).toEqual([2])
    expect(markedFixations(i, { ...PARKED, hover: { kind: 'panel' } })).toEqual([])
    const trail: ScanpathState = { ...PARKED, playback: { time: 900, playing: false, trail: 700 }, cursor: { times: [100], participants: [] } }
    expect(markedFixations(i, trail)).toEqual([])
  })

  it('shows every fixation the 1.x trail showed, and parked shows all', () => {
    // The ranks the 1.x kit showed at each time and trail.
    const cases: [number, number, number[]][] = [[900, 700, [2, 3]], [350, 0, [1, 2]], [1250, 200, []], [100, 50, []]]
    for (const [time, trail, ranks] of cases) {
      const t = clockTrail({ time, playing: false, trail })
      const shown = SMALL.filter(f => f.start <= time && f.start + f.duration + t > time).map(f => f.rank)
      for (const rank of ranks) expect(shown, `at ${time} trail ${trail}`).toContain(rank)
    }
    expect(SMALL.every(f => timedAlpha(f.start * TIME_TICKS_PER_MS, (f.start + f.duration) * TIME_TICKS_PER_MS, PARKED_TIME, Infinity) === 1)).toBe(true)
  })
})

// The painter in Node takes seconds for the large dense still; other suites may share the machine.
describe('scanpath kit: stills', { timeout: 60000 }, () => {
  const sizes = [[360, 260], [720, 480], [1200, 760]] as const

  for (const [w, h] of sizes) {
    it(`draws the small recording at ${w} by ${h}`, async () => {
      const { img, placement } = await png(`small-${w}x${h}`, input(), w, h)
      // The newest fixation's centre: the warm end of the ramp.
      const [x, y] = deviceAt(placement, SMALL[3].x, SMALL[3].y)
      const p = pixel(img, x, y)
      expect(p[0]).toBeGreaterThan(120)
      expect(p[2]).toBeLessThan(120)
      // Nothing in the data's bottom left corner, away from every disc.
      const d = boxOf(placement, BOX.DATA)
      expect(pixel(img, d.x + 2, d.y + d.h - 2)).toEqual([255, 255, 255, 255])
    })

    it(`draws the dense recording over its picture at ${w} by ${h}`, async () => {
      const { img, placement } = await png(`dense-${w}x${h}`, denseInput(), w, h, DENSE_PARKED, picture())
      // The picture's lower right corner, where the gradient ends: no fixation covers it.
      const [x, y] = deviceAt(placement, 1272, 714)
      const p = pixel(img, x, y)
      expect(p[0]).toBeGreaterThan(170)
      expect(p[2]).toBeLessThan(110)
    })
  }

  it('draws a moment of playback with its trail, and the hovered fixation\'s mark', async () => {
    const i = denseInput({}, { trailLength: 3000 })
    const time = DENSE[90].start + DENSE[90].duration / 2
    const state: ScanpathState = { ...PARKED, playback: { time, playing: true, trail: 3000 }, hover: { kind: 'fixation', index: 88 } }
    const { img, placement } = await png('dense-playing-720x480', i, 720, 480, state, picture())
    // The hovered fixation, inside the trail, is drawn: ink at its centre.
    const [x, y] = deviceAt(placement, DENSE[88].x, DENSE[88].y)
    expect(Math.min(...pixel(img, x, y).slice(0, 3))).toBeLessThan(230)
  })

  it('grows a disc in playback as a finished fixation of the elapsed dwell', async () => {
    // Fixation 4 (1000 ms, 300 ms long) at 1100 ms: it is drawn at 4 + 11 * sqrt(100 / 400) = 9.5 content px;
    // growing from 0 it would be 13.53 * sqrt(1 / 3) = 7.8, with its outline at 8 px.
    const state: ScanpathState = { ...PARKED, playback: { time: 1100, playing: false, trail: 0 } }
    const { img, placement } = await png('small-growing-720x480', input(), 720, 480, state)
    const [x, y] = deviceAt(placement, SMALL[3].x, SMALL[3].y)
    const inner = pixel(img, x, y + 2 * 2)
    const at8 = pixel(img, x, y + 8 * 2)
    for (let k = 0; k < 3; k++) expect(Math.abs(at8[k] - inner[k])).toBeLessThanOrEqual(2)
    // Past the outline (9.5 + 0.75) the white ring, then the sheet.
    expect(pixel(img, x, y + 11 * 2).slice(0, 3)).toEqual([255, 255, 255])
  })

  it('draws the solid colour variant and the data placeholder', async () => {
    await png('small-solid-720x480', input({}, { colorMode: 'solid', solidColor: '#3e63dd' }), 720, 480)
    const none = input({ data: null, dataEnd: null, unavailableMessage: { message: 'No fixations in the selected time range.', steps: ['Widen the Time range', 'Pick another Participant or Stimulus'] } })
    const { img } = await png('placeholder-360x260', none, 360, 260)
    expect(pixel(img, 40, 4).slice(0, 3)).toEqual(cssBytes('#fff5d6').slice(0, 3))
  })
})
