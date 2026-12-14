import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { createSceneBuilder } from '$lib/render/build/builder'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import type { HitProbe } from '$lib/render/kit'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { isRefusal } from '$lib/render/chrome/placeholder'
import { drawn, inPlaceholder } from './refusal'
import { channelValue, markPoints, type PlotPlacement } from '$lib/render/placement'
import {
  BOX_STRIDE, HEAD, MARK, MARK_I_STRIDE, NONE8, ROLE, SEMANTIC_STRIDE, SEM_ROLE, STYLE, headBox, headKind, styleFade, type Scene,
} from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE } from '$lib/render/chrome/frame'
import { CHROME_COLOR_COUNT } from '$lib/render/chrome/tokens'
import type { BeeswarmInput } from '$lib/plots/shared/distribution/beeswarm/input'
import { beeswarmSceneKit, type BeeswarmDecision, type BeeswarmState } from '$lib/plots/shared/distribution/beeswarm/sceneKit'
import { NO_CURSOR } from '$lib/render/chrome/hover'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { prepareSwarm } from '$lib/plots/shared/distribution/beeswarm/scenePacking'
import { computeSummaryStatistics } from '$lib/plots/shared/distribution/summaryStatistics'
import type { CategoryDistribution } from '$lib/plots/shared/distribution/types'
import { timelineDomain } from '$lib/plots/shared/timelineUtils'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/placeholderContent'
import { highlightRef, type HighlightRef } from '$lib/data/highlightRef'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set BEESWARM_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.BEESWARM_STILLS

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

const COLORS = ['#e5484d', '#f7851b', '#f5c518', '#a3d64a', '#30a46c', '#3cc0e0', '#3e63dd', '#8e4ec6', '#d6409f', '#8c2a3c', '#a8703f', '#8a8f2a']
const aoi = (id: number) => highlightRef('aoi', id)

function slot(label: string, values: number[], color: string, id?: HighlightRef, names?: string[]): CategoryDistribution {
  return {
    value: values.reduce((a, b) => a + b, 0) / (values.length || 1),
    ...(id === undefined ? {} : { id }),
    label,
    color,
    stats: values.length ? computeSummaryStatistics(values, names) : null,
    individualValues: values,
    individualParticipantNames: names ?? values.map((_, i) => `P${i + 1}`),
  }
}

/** Skewed values, as dwell and fixation times are. */
function skewed(r: () => number, count: number, scale: number): number[] {
  return Array.from({ length: count }, () => {
    const g = (r() + r() + r() + r() - 2) * 1.2
    return Math.round(scale * Math.exp(g) * 10) / 10
  })
}

function small(over: Partial<BeeswarmInput> = {}): BeeswarmInput {
  const r = rng(3)
  const data = [
    slot('AOI A', skewed(r, 14, 300), COLORS[0], aoi(1)),
    slot('AOI B', skewed(r, 14, 600), COLORS[6], aoi(2)),
    slot('AOI C', skewed(r, 14, 150), COLORS[4], aoi(3)),
  ]
  const hi = Math.max(...data.flatMap(d => d.individualValues ?? []))
  return {
    data, timeline: timelineDomain(0, hi), axisLabel: 'Dwell time / ms', orientation: 'horizontal',
    statisticalOverlay: 'meanCi95', unit: 'ms', itemTooltipKey: 'AOI', cannotFitHints: ['Merge some AOIs'], ...over,
  }
}

/** 20 slots with long names; several values per participant, up to 400 values in a row. */
function dense(over: Partial<BeeswarmInput> = {}): BeeswarmInput {
  const r = rng(11)
  const data = Array.from({ length: 20 }, (_, i) => {
    const count = 20 + Math.floor(r() * (i % 5 === 0 ? 380 : 120))
    const values = skewed(r, count, 150 + 40 * (i % 7))
    const names = values.map((_, k) => `Participant ${(k % 37) + 1}`)
    const label = i % 4 === 0 ? `Product shelf ${i + 1} with the long promotional banner` : `AOI ${i + 1}`
    return slot(label, values, COLORS[i % COLORS.length], aoi(i + 1), names)
  })
  const hi = Math.max(...data.flatMap(d => d.individualValues ?? []))
  return {
    data, timeline: timelineDomain(0, hi), axisLabel: 'Fixation duration / ms (per fixation)', orientation: 'horizontal',
    statisticalOverlay: 'boxplot', unit: 'ms', itemTooltipKey: 'AOI', cannotFitHints: ['Merge some AOIs'], ...over,
  }
}

function proportion(over: Partial<BeeswarmInput> = {}): BeeswarmInput {
  const r = rng(5)
  const data = Array.from({ length: 6 }, (_, i) => {
    const values = Array.from({ length: 30 }, () => (r() < 0.2 + i * 0.12 ? 100 : 0))
    return slot(`AOI ${i + 1}`, values, COLORS[i * 2])
  })
  return { ...small(), data, timeline: timelineDomain(0, 100), axisLabel: 'Noticed / %', proportion: true, unit: '%', ...over }
}

const IDLE: BeeswarmState = { hover: null, highlights: [], cursor: NO_CURSOR, playback: PARKED_PLAYBACK }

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

async function still(name: string, input: BeeswarmInput, width: number, height: number, scale = 2, state: BeeswarmState = IDLE) {
  const s = plotStill(beeswarmSceneKit, input, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement, scene: s.scene }
}

/** Sum of the opacity weights of every disc: one per value when nothing is dropped or doubled. */
function discWeight(scene: Scene, placement: PlotPlacement): number {
  let sum = 0
  for (let m = 0; m < scene.markCount; m++) {
    if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) !== MARK.DISC) continue
    sum += channelValue(placement, styleFade(scene.markI[m * MARK_I_STRIDE + STYLE]), 0)
  }
  return sum
}

function semanticCount(scene: Scene, role: number): number {
  let n = 0
  for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) if (scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE] === role) n++
  return n
}

function placed(input: BeeswarmInput, width: number, height: number, scale: number, state: BeeswarmState = IDLE) {
  return plotStill(beeswarmSceneKit, input, text, width, height, scale, state)
}

function decideAt(input: BeeswarmInput, width: number, height: number): BeeswarmDecision {
  return drawn(beeswarmSceneKit.decide(input, { width, height, text }))
}

function anyHit(input: BeeswarmInput, d: BeeswarmDecision, probe: HitProbe) {
  const hit = beeswarmSceneKit.hit
  if (hit === undefined) throw new Error('the kit has no hit')
  return hit(input, d, probe)
}

/** The data hit: the row and the tooltip rows; null for none or for chrome. */
function newHit(input: BeeswarmInput, d: BeeswarmDecision, probe: HitProbe) {
  const h = anyHit(input, d, probe)
  return h !== null && h.target.kind === 'slot' ? { rowIndex: h.target.rowIndex, content: h.rows } : null
}

/** The visible discs' centres in mark order, device px, and how many discs are emitted at all. */
function visibleDiscs(scene: Scene, placement: PlotPlacement): { centres: number[]; partial: number } {
  const out = new Float64Array(4)
  const centres: number[] = []
  let partial = 0
  for (let m = 0; m < scene.markCount; m++) {
    if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) !== MARK.DISC) continue
    const a = channelValue(placement, styleFade(scene.markI[m * MARK_I_STRIDE + STYLE]), 0)
    if (a !== 0 && a !== 1) partial++
    if (a !== 1) continue
    markPoints(scene, placement, m, out)
    centres.push(out[0], out[1])
  }
  return { centres, partial }
}

// ---------------------------------------------------------------------------------------------

describe('beeswarm scene kit: the rules', () => {
  it('keeps every kit rule, horizontal with the mean and CI', () => {
    expect(checkKit(beeswarmSceneKit, small(), text)).toEqual([])
  })
  it('keeps every kit rule with 20 long-named rows and a boxplot', () => {
    expect(checkKit(beeswarmSceneKit, dense(), text)).toEqual([])
  })
  it('keeps every kit rule vertical with the mean and SD', () => {
    expect(checkKit(beeswarmSceneKit, dense({ orientation: 'vertical', statisticalOverlay: 'meanSd' }), text)).toEqual([])
  })
  it('keeps every kit rule with no summary', () => {
    expect(checkKit(beeswarmSceneKit, small({ statisticalOverlay: 'none', orientation: 'vertical' }), text)).toEqual([])
  })
  it('keeps every kit rule with proportional bars, either way', () => {
    expect(checkKit(beeswarmSceneKit, proportion(), text)).toEqual([])
    expect(checkKit(beeswarmSceneKit, proportion({ orientation: 'vertical' }), text)).toEqual([])
  })
  it('keeps every kit rule as a data placeholder', () => {
    expect(checkKit(beeswarmSceneKit, small({ data: [] }), text)).toEqual([])
  })
})

describe('beeswarm scene kit: marks against the input', () => {
  it('draws every value once, at stepped and at exact sizes, at every content scale', () => {
    for (const input of [small(), dense(), dense({ orientation: 'vertical' })]) {
      const total = input.data.reduce((n, d) => n + (d.individualValues?.length ?? 0), 0)
      for (const [w, h, s] of [[720, 480, 1], [723.3, 485.7, 1], [727.1, 487.3, 1], [361.9, 263.2, 2], [1207.5, 766.25, 0.85]]) {
        const st = placed(input, w, h, s)
        // The weights are Float32 place channels.
        expect(Math.abs(discWeight(st.scene, st.placement) - total)).toBeLessThan(total * 1e-6)
      }
    }
  })

  it('draws every value as one opaque disc at rest, at every size inside a decide step', () => {
    for (const input of [dense(), dense({ orientation: 'vertical' })]) {
      const total = input.data.reduce((n, d) => n + (d.individualValues?.length ?? 0), 0)
      for (const [w, h] of [[720, 480], [727.9, 487.9], [725.5, 486], [361.9, 263.2]]) {
        const st = placed(input, w, h, 1)
        const { centres, partial } = visibleDiscs(st.scene, st.placement)
        expect(partial).toBe(0)
        expect(centres.length / 2).toBe(total)
      }
    }
  })

  it('moves no dot across a decide step of the rows: the offsets are continuous in the thickness', () => {
    for (const [input, before, after] of [
      [dense(), [720, 487.999], [720, 488]],
      [dense({ orientation: 'vertical' }), [727.999, 480], [728, 480]],
    ] as const) {
      const a = placed(input, before[0], before[1], 1)
      const b = placed(input, after[0], after[1], 1)
      const pa = visibleDiscs(a.scene, a.placement).centres
      const pb = visibleDiscs(b.scene, b.placement).centres
      expect(pb.length).toBe(pa.length)
      let worst = 0
      for (let k = 0; k < pa.length; k++) worst = Math.max(worst, Math.abs(pa[k] - pb[k]))
      expect(worst).toBeLessThan(0.01)
    }
  })

  it('keeps the old cell grouping in the new scene where the level changes, so it fades out in time', () => {
    const input = dense()
    let w = 400
    while (decideAt(input, w, 480).swarm?.level === decideAt(input, w + 8, 480).swarm?.level) w += 8
    const before = placed(input, w + 7.999, 480, 1)
    const after = placed(input, w + 8, 480, 1)
    // The moment of the switch: the new scene, the fades still where the old decision left them.
    after.placement.fades.set(before.placement.fades)
    const pa = visibleDiscs(before.scene, before.placement).centres
    const pb = visibleDiscs(after.scene, after.placement).centres
    expect(pb.length).toBe(pa.length)
    let worst = 0
    for (let k = 0; k < pa.length; k++) worst = Math.max(worst, Math.abs(pa[k] - pb[k]))
    // Along the axis the dots follow the width (8 thousandths of a pixel of it at most).
    expect(worst).toBeLessThan(0.02)
  })

  it('puts every dot at its value: the axis position is the data', () => {
    const input = small()
    const st = placed(input, 720, 480, 1)
    const prep = prepareSwarm(input)
    const out = new Float64Array(4)
    const data = boxOf(st.placement, BOX.DATA)
    const span = input.timeline.maxValue - input.timeline.minValue
    // Weight of the discs at each value against the values drawn: one per value, whatever the copies.
    const weight = new Map<number, number>()
    for (let m = 0; m < st.scene.markCount; m++) {
      if (headKind(st.scene.markI[m * MARK_I_STRIDE + HEAD]) !== MARK.DISC || inPlaceholder(st.scene, m)) continue
      markPoints(st.scene, st.placement, m, out)
      const value = input.timeline.minValue + ((out[0] - data.x) / data.w) * span
      const known = Array.from(weight.keys()).find(v => Math.abs(v - value) < span * 1e-6) ?? value
      weight.set(known, (weight.get(known) ?? 0) + channelValue(st.placement, styleFade(st.scene.markI[m * MARK_I_STRIDE + STYLE]), 0))
    }
    const expected = new Map<number, number>()
    for (const v of prep.drawn) expected.set(v, (expected.get(v) ?? 0) + 1)
    expect(weight.size).toBe(expected.size)
    for (const [v, w] of weight) {
      const match = Array.from(expected.keys()).find(e => Math.abs(e - v) < span * 1e-6)
      expect(match).toBeDefined()
      expect(w).toBeCloseTo(expected.get(match ?? NaN) ?? -1, 4)
    }
  })

  it('emits one name per slot, the summary per slot, ticks, and one bar per slot for a rate', () => {
    const st = placed(small(), 720, 480, 1)
    expect(semanticCount(st.scene, ROLE.TICK_LABEL)).toBe(3)
    expect(semanticCount(st.scene, ROLE.DATA)).toBe(3)
    // A summary per slot, and the cannot-fit placeholder under its fade.
    expect(semanticCount(st.scene, ROLE.ANNOTATION)).toBe(4)
    expect(semanticCount(st.scene, ROLE.TICK)).toBeGreaterThan(2)
    const bars = placed(proportion(), 720, 480, 1)
    let rects = 0
    let discs = 0
    for (let m = 0; m < bars.scene.markCount; m++) {
      const head = bars.scene.markI[m * MARK_I_STRIDE + HEAD]
      if (headKind(head) === MARK.DISC && !inPlaceholder(bars.scene, m)) discs++
      if (headKind(head) === MARK.RECT && headBox(head) === BOX.DATA) rects++
    }
    expect(discs).toBe(0)
    expect(rects).toBe(6)
  })

})

describe('beeswarm scene kit: placeholders', () => {
  it('says why the plot does not draw, refusal first', () => {
    const say = (input: BeeswarmInput) => {
      const d = beeswarmSceneKit.decide(input, { width: 600, height: 400, text })
      return isRefusal(d) ? d.refusal : null
    }
    expect(say(small())).toBeNull()
    const missing = METRIC_MISSING_MESSAGE
    expect(say(small({ refusal: METRIC_MISSING_MESSAGE, noParticipants: true, data: [] }))).toBe(missing)
    expect(say(small({ noParticipants: true, data: [] }))).toMatchObject({ message: 'No participants in this selection have data on this stimulus.' })
    expect(say(small({ data: [], emptyPlaceholder: { message: 'No AOIs to show on this stimulus.' } }))).toMatchObject({ message: 'No AOIs to show on this stimulus.' })
    expect(say(small({ data: [] }))).toBe('Nothing to compare on this stimulus')
  })

  it('fades in the cannot-fit text when a row holds fewer than four dot pitches, and stops hitting', () => {
    const tight = small({ data: Array.from({ length: 80 }, (_, i) => slot(`AOI ${i}`, [i], COLORS[i % 12])), timeline: timelineDomain(0, 80) })
    const d = decideAt(tight, 600, 400)
    expect(d.fades[FADE.PLACEHOLDER]).toBe(1)
    expect(d.fit).toMatchObject({ message: 'The plot cannot fit the current height. Either:', steps: expect.arrayContaining(['Merge some AOIs']) })
    const st = placed(tight, 600, 400, 1)
    const data = boxOf(st.placement, BOX.DATA)
    expect(newHit(tight, d, { scene: st.scene, placement: st.placement, text, x: data.x + 10, y: data.y + 10 })).toBeNull()
    expect(decideAt(small(), 600, 400).fades[FADE.PLACEHOLDER]).toBe(0)
    expect(decideAt(small({ orientation: 'vertical' }), 600, 400).fit).toMatchObject({ message: 'The plot cannot fit the current width. Either:' })
  })
})

/** A recorded answer: probe index, row, tooltip rows. */
type Answer = [number, number, { key: string; value: string }[]]
const STATS_SMALL_C = [
  { key: 'AOI', value: 'AOI C' }, { key: 'At pointer', value: '3176 ms' }, { key: 'Stats', value: 'n = 14' }, { key: '', value: 'Mean = 138 ms' },
  { key: '', value: 'Median = 135 ms' }, { key: '', value: 'SD = 76.7 ms' }, { key: '', value: '95% CI = ±44.3 ms' },
]
const STATS_DENSE_16 = [
  { key: 'AOI', value: 'AOI 16' }, { key: 'At pointer', value: '2872 ms' }, { key: 'Stats', value: 'n = 286 (37 participants)' }, { key: '', value: 'Mean = 235 ms' },
  { key: '', value: 'Median = 194 ms' }, { key: '', value: 'SD = 166 ms' }, { key: '', value: '95% CI = ±17.3 ms' },
]
const STATS_RATE_5 = [
  { key: 'AOI', value: 'AOI 5' }, { key: 'At pointer', value: '98.7 %' }, { key: 'Stats', value: 'n = 30' }, { key: '', value: 'Mean = 73.3 %' },
  { key: '', value: 'Median = 100 %' }, { key: '', value: 'SD = 45.0 %' }, { key: '', value: '95% CI = ±16.8 %' },
]
/**
 * Per input and orientation: how many probes are answered, how many of them name dots nearby
 * (the rest give the row's stats), and the first answer of each kind, recorded from the canvas
 * kit this one replaced, which answered every probe alike.
 */
/** Half the widest value label of the dense horizontal input, which the frame held past DATA's right end when RECORDED was taken, px. */
const RECORDED_END_LABEL = 14.886474609375

const RECORDED: Record<string, { compared: number; nearby: number; answers: Answer[] }> = {
  'horizontal small': { compared: 284, nearby: 102, answers: [
    [0, 0, [{ key: 'AOI', value: 'AOI A' }, { key: 'At pointer', value: '291 ms' }, { key: 'Nearby', value: 'P5' }]],
    [1, 2, STATS_SMALL_C],
  ] },
  'horizontal dense': { compared: 174, nearby: 29, answers: [
    [0, 1, [{ key: 'AOI', value: 'AOI 2' }, { key: 'At pointer', value: '673 ms' }, { key: 'Nearby', value: 'Participant 8' }]],
    [1, 15, STATS_DENSE_16],
    [20, 2, [{ key: 'AOI', value: 'AOI 3' }, { key: 'At pointer', value: '499 ms' }, { key: 'Nearby', value: 'Participant 23 × 1' }, { key: '', value: 'Participant 24 × 1' }]],
  ] },
  'horizontal proportion': { compared: 200, nearby: 0, answers: [[1, 4, STATS_RATE_5]] },
  'vertical small': { compared: 254, nearby: 82, answers: [
    [1, 2, STATS_SMALL_C],
    [2, 1, [{ key: 'AOI', value: 'AOI B' }, { key: 'At pointer', value: '3113 ms' }, { key: 'Nearby', value: 'P8' }]],
  ] },
  'vertical dense': { compared: 148, nearby: 16, answers: [
    [0, 1, [{ key: 'AOI', value: 'AOI 2' }, { key: 'At pointer', value: '673 ms' }, { key: 'Nearby', value: 'Participant 8' }]],
    [1, 15, STATS_DENSE_16],
    [228, 16, [
      { key: 'AOI', value: 'Product shelf 17 with the long promotional banner' }, { key: 'At pointer', value: '702 ms' },
      { key: 'Nearby', value: 'Participant 14 × 1' }, { key: '', value: 'Participant 8 × 1' },
    ]],
  ] },
  'vertical proportion': { compared: 200, nearby: 0, answers: [[1, 4, STATS_RATE_5]] },
}

describe('beeswarm scene kit: hit', () => {
  for (const orientation of ['horizontal', 'vertical'] as const) {
    for (const make of [small, dense, proportion]) {
      it(`answers every probe in its row with the recorded rows, ${orientation}, ${make.name}`, () => {
        const input = make({ orientation })
        const horizontal = orientation === 'horizontal'
        // DATA as large as when these answers were recorded at 720 by 520: the frame's pads and gaps
        // have grown by 16 across and the axis title's gap by 2; down, the sheet no longer holds a foot;
        // across, the value axis no longer holds half its widest label past DATA's right end.
        const [W, H] = horizontal ? [736 - RECORDED_END_LABEL, 509] : [738, 507]
        const st = placed(input, W, H, 1)
        const d = decideAt(input, W, H)
        const data = boxOf(st.placement, BOX.DATA)
        const r = rng(19)
        const n = input.data.length
        const lo = input.timeline.minValue
        const span = input.timeline.maxValue - lo
        const length = horizontal ? data.w : data.h
        const answers = new Map<number, { rowIndex: number; content: readonly { key: string; value: string }[] }>()
        let nearby = 0
        for (let probe = 0; probe < 400; probe++) {
          const row = Math.floor(r() * n)
          // Half the probes on a dot's value, half anywhere along the axis.
          const values = input.data[row].individualValues ?? []
          const ratio = probe % 2 === 0 && values.length > 0 ? (values[Math.floor(r() * values.length)] - lo) / span : r()
          const acrossUnit = (row + 0.2 + 0.6 * r()) / n
          const x = horizontal ? data.x + ratio * data.w : data.x + acrossUnit * data.w
          const y = horizontal ? data.y + acrossUnit * data.h : data.y + (1 - ratio) * data.h
          // Skip a probe whose answer turns on a value within a pixel and a half of the dot radius.
          const near = (v: number) => Math.abs(Math.abs(((v - lo) / span - ratio) * length) - 2) < 1.5
          const exact = (v: number) => Math.abs(((v - lo) / span - ratio) * length) < 1.5
          if (values.some(input.proportion ? exact : near)) continue
          const mine = newHit(input, d, { scene: st.scene, placement: st.placement, text, x, y })
          expect(mine, `probe ${probe}`).not.toBeNull()
          if (mine === null) continue
          expect(mine.rowIndex, `probe ${probe}`).toBe(row)
          if (mine.content[2]?.key === 'Nearby') nearby++
          answers.set(probe, mine)
        }
        const recorded = RECORDED[`${orientation} ${make.name}`]
        expect(answers.size).toBe(recorded.compared)
        expect(nearby).toBe(recorded.nearby)
        for (const [probe, rowIndex, content] of recorded.answers) expect(answers.get(probe)).toEqual({ rowIndex, content })
      })
    }
  }

  it('lists Nearby and Stats rows on fixed probes', () => {
    const input: BeeswarmInput = {
      data: [slot('AOI A', [10, 20, 30, 40], '#336699'), slot('AOI B', [50, 60, 70], '#336699')],
      timeline: timelineDomain(0, 100), axisLabel: 'Dwell time / ms', orientation: 'horizontal',
      statisticalOverlay: 'meanCi95', unit: 'ms', itemTooltipKey: 'AOI',
    }
    const st = placed(input, 600, 400, 1)
    const d = decideAt(input, 600, 400)
    const data = boxOf(st.placement, BOX.DATA)
    const y = data.y + data.h / 4
    const probe = (x: number, yy: number) => newHit(input, d, { scene: st.scene, placement: st.placement, text, x, y: yy })
    const onDot = probe(data.x + data.w * 0.2, y)
    // A dot toggles nothing and publishes no cursor.
    const raw = anyHit(input, d, { scene: st.scene, placement: st.placement, text, x: data.x + data.w * 0.2, y })
    expect(raw?.toggle).toBeUndefined()
    expect(raw?.cursor).toBeUndefined()
    expect(onDot?.rowIndex).toBe(0)
    expect(onDot?.content[0]).toEqual({ key: 'AOI', value: 'AOI A' })
    expect(onDot?.content[1]).toEqual({ key: 'At pointer', value: '20 ms' })
    expect(onDot?.content[2]).toEqual({ key: 'Nearby', value: 'P2' })
    const empty = probe(data.x + data.w * 0.9, y)
    expect(empty?.content[2]).toEqual({ key: 'Stats', value: 'n = 4' })
    expect(empty?.content.find(row => row.value.startsWith('Mean'))?.value).toBe('Mean = 25 ms')
    expect(probe(data.x + 10, data.y + data.h + 5)).toBeNull()
  })

  it('answers a name with a highlight toggle, and a name without a ref with the name alone', () => {
    for (const orientation of ['horizontal', 'vertical'] as const) {
      for (const anonymous of [false, true]) {
        const base = small({ orientation })
        const input = anonymous ? { ...base, data: base.data.map(d => ({ ...d, id: undefined })) } : base
        const st = placed(input, 720, 480, 1)
        const d = decideAt(input, 720, 480)
        const data = boxOf(st.placement, BOX.DATA)
        const band = boxOf(st.placement, orientation === 'horizontal' ? BOX.LEFT : BOX.BOTTOM)
        // The middle of the second name: along LEFT at row 1, or down BOTTOM under column 1.
        const name = (i: number) => {
          for (let t = 0; t <= 1; t += 0.02) {
            const x = orientation === 'horizontal' ? band.x + band.w * 0.25 : data.x + ((i + 0.5) / 3) * data.w
            const y = orientation === 'horizontal' ? data.y + ((i + 0.5) / 3) * data.h : band.y + t * band.h
            const h = anyHit(input, d, { scene: st.scene, placement: st.placement, text, x, y })
            if (h !== null && h.target.kind === 'name') return h
          }
          return null
        }
        const b = name(1)
        expect(b?.target).toEqual({ kind: 'name', axis: 0, item: 1 })
        if (anonymous) {
          expect(b?.toggle).toBeUndefined()
          expect(b?.rows).toEqual([{ key: '', value: 'AOI B' }])
          expect(name(0)?.rows).toEqual([{ key: '', value: 'AOI A' }])
        } else {
          // The host says Highlight or Dehighlight from the toggle and the state's highlights.
          expect(b?.toggle).toEqual({ ref: aoi(2), name: 'AOI B' })
          expect(name(0)?.toggle).toEqual({ ref: aoi(1), name: 'AOI A' })
        }
      }
    }
  })
})

describe('beeswarm scene kit: tint and overlay', () => {
  it('dims the slots off the highlight, marker and name too, and nothing for a highlight it does not draw', () => {
    const input = small()
    const n = input.data.length
    const plain = placed(input, 720, 480, 1, IDLE).placement.palette
    const lit = placed(input, 720, 480, 1, { ...IDLE, highlights: [aoi(1), aoi(9)] }).placement.palette
    const at = (p: Float32Array, i: number) => Array.from(p.subarray(i * 4, i * 4 + 4))
    for (const base of [CHROME_COLOR_COUNT, CHROME_COLOR_COUNT + n, CHROME_COLOR_COUNT + 2 * n]) {
      expect(at(lit, base)).toEqual(at(plain, base))
      const before = at(plain, base + 1)
      const after = at(lit, base + 1)
      for (let k = 0; k < 3; k++) expect(after[k]).toBeCloseTo(before[k] + (1 - before[k]) * 0.85, 5)
    }
    const other = placed(input, 720, 480, 1, { ...IDLE, highlights: [aoi(9)] }).placement.palette
    expect(Array.from(other)).toEqual(Array.from(plain))
  })

  it('marks the hovered row and the pointer value in the overlay', async () => {
    const input = small()
    const { img, placement } = await still('small-hover-720x480', input, 720, 480, 2, { ...IDLE, hover: { kind: 'slot', rowIndex: 1, value: 400 } })
    const data = boxOf(placement, BOX.DATA)
    const x = data.x + (400 / input.timeline.maxValue) * data.w
    // The strip tints row 1 blue; row 0 stays clear at the same x away from its dots.
    let blue = 0
    for (let y = data.y + data.h / 3 + 4; y < data.y + (2 * data.h) / 3 - 4; y++) {
      const q = pixel(img, x + 30, y)
      if (q[2] > q[0] + 20) blue++
    }
    expect(blue).toBeGreaterThan(20)
  })
})

describe('beeswarm scene kit: stills', () => {
  const sizes: [number, number][] = [[360, 260], [720, 480], [1200, 760]]
  const variants: [string, () => BeeswarmInput][] = [
    ['small', () => small()],
    ['dense', () => dense()],
    ['dense-vertical', () => dense({ orientation: 'vertical', statisticalOverlay: 'meanSd' })],
    ['small-vertical', () => small({ orientation: 'vertical', statisticalOverlay: 'boxplot' })],
    ['proportion', () => proportion()],
    ['proportion-vertical', () => proportion({ orientation: 'vertical' })],
  ]
  for (const [name, make] of variants) {
    for (const [w, h] of sizes) {
      it(`renders ${name} at ${w} by ${h}`, async () => {
        const input = make()
        const { img, placement, scene } = await still(`${name}-${w}x${h}`, input, w, h, 2)
        // The bottom right corner is plain sheet, tinted with the rest under the cannot-fit text.
        const fits = decideAt(input, w, h).fades[FADE.PLACEHOLDER] === 0
        expect(pixel(img, placement.width - 40, placement.height - 2).join() === '255,255,255,255').toBe(fits)
        if (!fits || input.proportion) return
        // A dot drawn alone and opaque shows its slot's colour at its centre (or a dot over it).
        const out = new Float64Array(4)
        let matched = 0
        let tried = 0
        for (let m = 0; m < scene.markCount && tried < 40; m++) {
          const i = m * MARK_I_STRIDE
          if (headKind(scene.markI[i + HEAD]) !== MARK.DISC || styleFade(scene.markI[i + STYLE]) !== NONE8) continue
          tried++
          markPoints(scene, placement, m, out)
          const c = (scene.markI[i + STYLE] & 0xffff) * 4
          const p = pixel(img, out[0], out[1])
          const dist = Math.abs(p[0] - scene.palette[c] * 255) + Math.abs(p[1] - scene.palette[c + 1] * 255) + Math.abs(p[2] - scene.palette[c + 2] * 255)
          // The summary's ink runs along the row's centre and may lie over the dot.
          if (dist < 30 || p[0] + p[1] + p[2] < 250) matched++
        }
        expect(matched).toBeGreaterThan(tried / 2)
      })
    }
  }

  it('renders the data placeholder, a highlight and the vertical hover', async () => {
    await still('placeholder-720x480', small({ data: [], emptyPlaceholder: { message: 'No AOIs to show on this stimulus.' } }), 720, 480)
    await still('dense-highlight-1200x760', dense(), 1200, 760, 2, { ...IDLE, highlights: [aoi(5)] })
    await still('small-vertical-hover-720x480', small({ orientation: 'vertical' }), 720, 480, 2, { ...IDLE, hover: { kind: 'slot', rowIndex: 2, value: 200 } })
  })

  it('writes an SVG with the value axis, ticks and the names', async () => {
    const s = plotStill(beeswarmSceneKit, small(), text, 640, 420, 1, IDLE)
    const svg = new TextDecoder().decode(await render(encodeScene(s.scene, s.placement), { format: 'svg', width: 640, height: 420, scale: 1, font, background: WHITE }))
    expect(svg).toContain('data-role="axis-x"')
    expect(svg).toContain('data-role="axis-y"')
    expect(svg).toContain('data-role="tick-label"')
    expect(svg).toContain('aria-label="Dwell time / ms"')
    expect(svg).toContain('aria-label="AOI B"')
  })

  it('builds the same scene twice from the same input', () => {
    const input = dense()
    const d = decideAt(input, 720, 480)
    const a = createSceneBuilder(text)
    beeswarmSceneKit.emit(input, d, a)
    const b = createSceneBuilder(text)
    beeswarmSceneKit.emit(input, d, b)
    expect(encodeScene(a.finish())).toEqual(encodeScene(b.finish()))
  })
})
