import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { encodeScene, validateScene } from '$lib/render/build/codec'
import type { HitProbe } from '$lib/render/kit'
import { render } from '$lib/render/kit/render'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { drawn, inPlaceholder, isPlaceholderEntry } from './refusal'
import type { Refusal } from '$lib/render/chrome/placeholder'
import { BOX_STRIDE, PALETTE_STRIDE, HEAD, MARK, MARK_I_STRIDE, ROLE, RUN_STRIDE, SEMANTIC_STRIDE, SEM_ID, SEM_ROLE, headKind, type Scene } from '$lib/render/scene'
import type { PlotPlacement } from '$lib/render/placement'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE } from '$lib/render/chrome/frame'
import {
  CH, LINK_ID, NAME_FADE0, nodeRadius, scangraphCounts, scangraphSceneKit, type ScangraphDecision, type ScangraphState,
} from '$lib/plots/scanpath-similarity/core/sceneKit'
import { buildScangraphData, scangraphCliques } from '$lib/plots/scanpath-similarity/core/transformer'
import type { ScangraphInput } from '$lib/plots/scanpath-similarity/core/view'
import type { ScangraphData, ScanpathSimilarityData, ScanpathSimilaritySettings } from '$lib/plots/scanpath-similarity/types'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/placeholderContent'
import { highlightRef } from '$lib/data/highlightRef'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
const WHITE = [1, 1, 1, 1] as const
/** Set SCANGRAPH_STILLS to a folder to keep the PNGs this file renders. */
const STILLS = process.env.SCANGRAPH_STILLS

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

const participant = (id: number) => highlightRef('participant', id)

/** Four participants: a triangle 0-1-2 and an isolated 3. */
function smallGraph(): ScangraphData {
  return {
    nodes: [
      { id: 0, label: 'P1', group: 0 },
      { id: 1, label: 'P2', group: 0 },
      { id: 2, label: 'P3', group: 0 },
      { id: 3, label: 'P4', group: 0 },
    ],
    links: [
      { source: 0, target: 1, value: 0.9 },
      { source: 1, target: 2, value: 0.6 },
      { source: 0, target: 2, value: 0.7 },
    ],
  }
}

function small(over: Partial<ScangraphInput> = {}): ScangraphInput {
  return {
    settings: { threshold: 0.5 } as ScanpathSimilaritySettings,
    threshold: 0.5,
    data: smallGraph(),
    refusal: null,
    cliqueMembers: [],
    participantIds: [10, 20, 30, 40],
    ...over,
  }
}

const NAMES = ['Anna Novakova', 'Bohumil Svoboda (second session)', 'Cecilie Dvorakova', 'David Cerny', 'Eliska Prochazkova-Kucerova', 'Frantisek Vesely', 'Gabriela Horakova', 'Hynek Nemec']

/** 28 participants in three loose groups with long names, a seeded similarity matrix. */
const denseSim: ScanpathSimilarityData = (() => {
  const r = rng(11)
  const n = 28
  const group = (i: number) => i % 3
  const matrix = new Float64Array(n * n)
  for (let i = 0; i < n; i++) {
    matrix[i * n + i] = 1
    for (let j = 0; j < i; j++) {
      const v = (group(i) === group(j) ? 0.45 : 0.2) + r() * 0.35
      matrix[i * n + j] = v
      matrix[j * n + i] = v
    }
  }
  const labels = Array.from({ length: n }, (_, i) => `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`)
  return { labels, participantIds: labels.map((_, i) => 100 + i), matrix, size: n }
})()
const DENSE_THRESHOLD = 0.62
const denseData = buildScangraphData(denseSim, DENSE_THRESHOLD)

function dense(over: Partial<ScangraphInput> = {}): ScangraphInput {
  return {
    settings: { threshold: DENSE_THRESHOLD } as ScanpathSimilaritySettings,
    threshold: DENSE_THRESHOLD,
    data: denseData,
    refusal: null,
    cliqueMembers: [],
    participantIds: denseSim.participantIds,
    ...over,
  }
}

function largestClique(): number[] {
  const cliques = scangraphCliques(denseSim, DENSE_THRESHOLD) ?? []
  return cliques.length > 0 ? cliques[0].nodeIndices : []
}

function decideAt(input: ScangraphInput, width: number, height: number): ScangraphDecision {
  return drawn(scangraphSceneKit.decide(input, { width, height, text }))
}

function hitNew(input: ScangraphInput, d: ScangraphDecision | Refusal, probe: HitProbe) {
  const hit = scangraphSceneKit.hit
  if (hit === undefined) throw new Error('the kit has no hit')
  return hit(input, d, probe)
}

// ---------------------------------------------------------------------------------------------
// The force layout, recorded: each node's centre in units of the data box, at a canvas of 720 by 480
// ---------------------------------------------------------------------------------------------

const SMALL_UNITS: readonly (readonly [number, number])[] = [
  [0.782309, 0.2235],
  [0.748267, 0.447235],
  [0.542187, 0.284688],
  [0.074584, 0.92535],
]
const DENSE_UNITS: readonly (readonly [number, number])[] = [
  [0.203452, 0.261309],
  [0.620351, 0.939844],
  [0.751509, 0.056243],
  [0.06654, 0.204991],
  [0.685204, 0.943705],
  [0.844758, 0.263992],
  [0.143419, 0.191633],
  [0.73342, 0.880545],
  [0.943985, 0.147635],
  [0.135837, 0.338337],
  [0.829179, 0.895274],
  [0.854321, 0.057429],
  [0.055511, 0.1179],
  [0.638291, 0.859044],
  [0.868803, 0.135361],
  [0.056519, 0.282561],
  [0.699929, 0.811487],
  [0.767647, 0.150534],
  [0.057646, 0.397498],
  [0.761608, 0.9445],
  [0.826572, 0.187135],
  [0.172135, 0.12313],
  [0.531556, 0.935443],
  [0.909152, 0.213218],
  [0.133832, 0.264085],
  [0.78964, 0.81173],
  [0.944252, 0.276856],
  [0.262224, 0.196452],
]

/** A node's centre in a placement, device px, from its recorded unit position. */
function nodeAt(p: PlotPlacement, units: readonly (readonly [number, number])[], i: number): [number, number] {
  const o = BOX.DATA * BOX_STRIDE
  return [p.boxes[o] + units[i][0] * p.boxes[o + 2], p.boxes[o + 1] + units[i][1] * p.boxes[o + 3]]
}

// ---------------------------------------------------------------------------------------------
// PNG helpers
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

/** The driver's state, written out so the test does not lean on the host's constants. */
function state(over: Partial<ScangraphState> = {}): ScangraphState {
  return { hover: null, highlights: [], cursor: { times: [], participants: [] }, playback: { time: null, playing: false, trail: 0 }, ...over }
}
const PARKED = state()

async function still(name: string, input: ScangraphInput, width: number, height: number, state: ScangraphState = PARKED) {
  const scale = 2
  const s = plotStill(scangraphSceneKit, input, text, width, height, scale, state)
  expect(validateScene(s.scene)).toEqual([])
  const overlay = s.overlay === null ? undefined : encodeScene(s.overlay)
  const png = await render(encodeScene(s.scene, s.placement), { format: 'png', width, height, scale, font, background: WHITE, overlay })
  if (STILLS) {
    mkdirSync(STILLS, { recursive: true })
    writeFileSync(join(STILLS, `${name}-${width}x${height}.png`), png)
  }
  return { img: decodePng(png), placement: s.placement }
}

/** Lines and discs of the plot, the placeholder's apart. */
function countKinds(scene: Scene): { lines: number; discs: number } {
  let lines = 0
  let discs = 0
  for (let m = 0; m < scene.markCount; m++) {
    const kind = headKind(scene.markI[m * MARK_I_STRIDE + HEAD])
    if (inPlaceholder(scene, m)) continue
    if (kind === MARK.LINE) lines++
    if (kind === MARK.DISC) discs++
  }
  return { lines, discs }
}

// ---------------------------------------------------------------------------------------------

describe('scangraph kit: the rules', () => {
  it('keeps every kit rule for a small graph, a dense one, highlights with a clique, and the placeholders', () => {
    expect(checkKit(scangraphSceneKit, small(), text)).toEqual([])
    expect(checkKit(scangraphSceneKit, dense(), text)).toEqual([])
    expect(checkKit(scangraphSceneKit, dense({ cliqueMembers: largestClique() }), text)).toEqual([])
    expect(checkKit(scangraphSceneKit, small({ refusal: METRIC_MISSING_MESSAGE }), text)).toEqual([])
    expect(checkKit(scangraphSceneKit, small({ data: { nodes: [], links: [] } }), text)).toEqual([])
  })
})

describe('scangraph kit: marks against the input', () => {
  it('draws every link once, every node once as rim and fill, and names every node', () => {
    for (const input of [small(), dense(), dense({ cliqueMembers: largestClique() })]) {
      const { scene } = plotStill(scangraphSceneKit, input, text, 720, 480, 1)
      const counts = scangraphCounts(input)
      expect(counts.links).toBe(input.data.links.length)
      expect(counts.nodes).toBe(input.data.nodes.length)
      expect(countKinds(scene)).toEqual({ lines: counts.links, discs: counts.nodes * 2 })
      // One text run per name (the placeholder's lines come after, under its fade).
      expect(scene.runs.length / RUN_STRIDE).toBeGreaterThanOrEqual(counts.nodes)
      // The semantic table: one entry per link with its similarity, one per node, one per name.
      const links: number[] = []
      const nodes: number[] = []
      const names: number[] = []
      for (let e = 0; e * SEMANTIC_STRIDE < scene.semantic.length; e++) {
        const role = scene.semantic[e * SEMANTIC_STRIDE + SEM_ROLE]
        const id = scene.semantic[e * SEMANTIC_STRIDE + SEM_ID]
        if (role === ROLE.DATA && id >= LINK_ID) links.push(scene.semanticValues[e])
        else if (role === ROLE.DATA && id > 0) nodes.push(id)
        else if (role === ROLE.ANNOTATION && id > 0 && !isPlaceholderEntry(role, id)) names.push(id)
      }
      expect(links.sort()).toEqual(input.data.links.map(l => l.value).sort())
      expect(nodes).toHaveLength(counts.nodes)
      expect(names.sort((a, b) => a - b)).toEqual(input.data.nodes.map((_, i) => i + 1))
    }
  })

  it('counts the emphasis links of the scene: inside the clique', () => {
    const clique = largestClique()
    expect(clique.length).toBeGreaterThanOrEqual(3)
    const input = dense({ cliqueMembers: clique })
    const inClique = new Set(clique)
    const expected = input.data.links.filter(l => inClique.has(l.source) && inClique.has(l.target)).length
    expect(scangraphCounts(input).emphasised).toBe(expected)
  })

  it('emits only the placeholder for a refusal and for nobody selected, and answers no hit', () => {
    for (const input of [small({ refusal: METRIC_MISSING_MESSAGE }), small({ data: { nodes: [], links: [] } })]) {
      const { scene, placement } = plotStill(scangraphSceneKit, input, text, 360, 260, 1)
      expect(countKinds(scene).discs).toBe(0)
      expect(scene.runs.length).toBeGreaterThan(0)
      expect(hitNew(input, scangraphSceneKit.decide(input, { width: 360, height: 256, text }), { scene, placement, text, x: 100, y: 100 })).toBeNull()
    }
  })

  it('shows the fit placeholder below a node spacing of 3 content px (min side over 1.2 per node), and answers no node under it', () => {
    const input = dense()
    // 28 nodes need a data box of 3 * 1.2 * 28 = 100.8 content px; the frame takes 28 px of height
    // (the top pad 14 and the bottom pad 14).
    expect(decideAt(input, 400, 128).fades[FADE.PLACEHOLDER]).toBe(1)
    expect(decideAt(input, 400, 136).fades[FADE.PLACEHOLDER]).toBe(0)
    const tight = decideAt(input, 400, 120)
    const s = plotStill(scangraphSceneKit, input, text, 400, 120, 1)
    const [x, y] = nodeAt(s.placement, DENSE_UNITS, 0)
    // No node answers: the placeholder's own message does, where it stands.
    expect(hitNew(input, tight, { scene: s.scene, placement: s.placement, text, x, y })?.target ?? null).toEqual({ kind: 'placeholder' })
  })

  it('follows the radius rule (min side over 1.2 per node, 3 to 8 px) continuously through the size channels', () => {
    // Canvas height and the radius there, to 0.1 px; the radius drawn is not rounded.
    for (const [h, radius] of [[170, 4.2], [198.5, 5.1], [226, 5.9], [270.25, 7.2], [310, 8]]) {
      const s = plotStill(scangraphSceneKit, dense(), text, 360, h, 1)
      const fill = s.placement.channels[CH.FILL] + 0.75
      expect(Math.abs(fill - radius)).toBeLessThanOrEqual(0.05 + 1e-6)
      expect(s.placement.channels[CH.RIM] - s.placement.channels[CH.FILL]).toBeCloseTo(1.5, 6)
    }
    // Data 360 - 2 * 20 = 320 wide and 226 - 14 - 14 = 198 high; 198 / (1.2 * 28) = 5.893.
    const mid = plotStill(scangraphSceneKit, dense(), text, 360, 226, 1)
    expect(mid.placement.channels[CH.FILL] + 0.75).toBeCloseTo(nodeRadius(320, 198, 28), 4)
  })

  it('fades each name on its own channel; the shown set never changes the emitKey', () => {
    const input = dense()
    const a = decideAt(input, 700, 480)
    const b = decideAt(input, 1200, 760)
    expect(a.emitKey).toBe(b.emitKey)
    const shownA = Array.from(a.fades.subarray(NAME_FADE0, NAME_FADE0 + 28))
    const shownB = Array.from(b.fades.subarray(NAME_FADE0, NAME_FADE0 + 28))
    expect(shownA.every(v => v === 0 || v === 1)).toBe(true)
    expect(shownA).not.toEqual(shownB)
    expect(shownB.reduce((x, y) => x + y, 0)).toBeGreaterThan(shownA.reduce((x, y) => x + y, 0))
  })
})

describe('scangraph kit: hit', () => {
  /**
   * Answers recorded at 720 by 480: per fixed probe (on each node, beside it, a third along each
   * link and beside its middle) the node `n<i>`, link `e<s>-<t>` or nothing `-`; how often 400
   * seeded probes in the data box hit each; and the rows of the nodes and links listed.
   */
  interface Recorded {
    units: readonly (readonly [number, number])[]
    fixed: string
    random: Record<string, number>
    nodeRows: Record<number, { key: string; value: string }[]>
    edgeRows: Record<string, { key: string; value: string }[]>
  }
  const cases: [string, () => ScangraphInput, Recorded][] = [
    ['small', () => small(), {
      units: SMALL_UNITS,
      fixed: [
          'n0 n0 n1 n1 n2 n2 n3 n3 e0-1 e0-1 e1-2 e1-2 e0-2 e0-2',
        ].join(' '),
      random: { '-': 388, 'e0-1': 2, 'e0-2': 2, 'e1-2': 2, 'n0': 3, 'n1': 1, 'n3': 2 },
      nodeRows: {
          0: [{ key: 'Participant', value: 'P1' }, { key: 'Connections', value: '0.900 P2' }, { key: '', value: '0.700 P3' }],
          1: [{ key: 'Participant', value: 'P2' }, { key: 'Connections', value: '0.900 P1' }, { key: '', value: '0.600 P3' }],
          2: [{ key: 'Participant', value: 'P3' }, { key: 'Connections', value: '0.700 P1' }, { key: '', value: '0.600 P2' }],
          3: [{ key: 'Participant', value: 'P4' }],
        },
      edgeRows: {
          '0-1': [{ key: 'Participants', value: 'P1 ↔ P2' }, { key: 'Similarity', value: '0.900' }],
          '1-2': [{ key: 'Participants', value: 'P2 ↔ P3' }, { key: 'Similarity', value: '0.600' }],
          '0-2': [{ key: 'Participants', value: 'P1 ↔ P3' }, { key: 'Similarity', value: '0.700' }],
        },
    }],
    ['dense', () => dense({ cliqueMembers: largestClique() }), {
      units: DENSE_UNITS,
      fixed: [
          'n0 n0 n1 n1 n2 n2 n3 n3 n4 n4 n5 n5 n6 n6 n7 n7 n8 n8 n9 n9 n10 n10 n11 n11 n12 n12 n13',
          'n13 n14 n14 n15 n15 n16 n16 n17 n17 n18 n18 n19 n19 n20 n20 n21 n21 n22 n22 n23 n23 n24',
          'n24 n25 n25 n26 n26 n27 n27 e0-3 e6-24 e0-9 e0-9 e0-15 n24 e0-21 e6-27 e0-24 e0-24 e0-27',
          'e0-27 e4-22 e4-22 e1-7 e1-7 e1-13 e1-13 e1-16 e13-19 e1-19 n4 e2-11 e2-11 e2-14 e2-14',
          'e2-17 e2-17 e3-9 e15-24 e3-12 e3-12 n3 e3-15 e3-21 e3-21 e3-24 e6-15 e4-7 e13-19 e4-10 n19',
          'e4-13 e4-13 e4-16 e4-16 e4-19 e4-19 n1 n1 e5-8 n23 e5-14 e20-23 e5-17 e5-17 e5-20 e5-20',
          'e5-23 e5-23 e5-26 e5-26 n24 n24 e6-12 e6-12 e6-15 e3-24 e6-21 e6-21 n6 e6-9 e6-27 e6-27',
          'e7-10 e7-10 e7-13 e7-13 e7-16 e7-16 e7-25 e7-25 e8-11 e8-11 e8-14 e8-14 e8-20 e8-20 e8-23',
          'e8-23 e8-26 e8-26 e9-15 e9-15 n9 e6-9 e10-16 e10-16 e10-19 e10-19 e10-25 e10-25 n11 e11-14',
          'e11-17 e11-17 e11-20 e11-20 e12-15 n3 e13-19 e13-19 e13-22 e13-22 e13-25 e13-25 e14-17',
          'e14-17 e14-26 e14-26 e14-26 n23 e15-18 e15-18 e15-24 e15-24 e16-25 e16-25 e17-20 e17-20',
          'n20 n20 e18-24 e18-24 e19-25 e19-25 e20-23 e20-23 e21-24 n6 e23-26 e14-26 e24-27 e24-27',
        ].join(' '),
      random: { '-': 361, 'e1-7': 1, 'e10-19': 1, 'e13-19': 1, 'e13-22': 1, 'e14-17': 1, 'e2-11': 1, 'e2-14': 2, 'e24-27': 2, 'e3-12': 1, 'e3-9': 1, 'e4-10': 1, 'e4-22': 2, 'e5-26': 1, 'e5-8': 1, 'e6-12': 1, 'e7-13': 1, 'e7-25': 1, 'e8-20': 1, 'n10': 1, 'n12': 1, 'n13': 1, 'n17': 1, 'n18': 1, 'n2': 2, 'n20': 1, 'n22': 1, 'n23': 1, 'n24': 1, 'n26': 2, 'n4': 1, 'n5': 1, 'n6': 1, 'n7': 1, 'n9': 1 },
      nodeRows: {
          0: [{ key: 'Participant', value: 'Anna Novakova 1' }, { key: 'Connections', value: '0.784 David Cerny 4' }, { key: '', value: '0.710 Bohumil Svoboda (…' }, { key: '', value: '0.678 Hynek Nemec 2' }, { key: '', value: '0.657 David Cerny 1' }, { key: '', value: '+ 2 connections …' }],
          1: [{ key: 'Participant', value: 'Bohumil Svoboda (second session) 1' }, { key: 'Connections', value: '0.689 David Cerny 3' }, { key: '', value: '0.670 Frantisek Vesely 2' }, { key: '', value: '0.659 Hynek Nemec 1' }, { key: '', value: '0.636 Eliska Prochazkov…' }, { key: '', value: '+ 1 connection …' }],
          2: [{ key: 'Participant', value: 'Cecilie Dvorakova 1' }, { key: 'Connections', value: '0.672 David Cerny 2' }, { key: '', value: '0.670 Bohumil Svoboda (…' }, { key: '', value: '0.641 Gabriela Horakova…' }],
        },
      edgeRows: {
          '0-3': [{ key: 'Participants', value: 'Anna Novakova 1 ↔ David Cerny 1' }, { key: 'Similarity', value: '0.657' }],
          '6-24': [{ key: 'Participants', value: 'Gabriela Horakova… ↔ Anna Novakova 4' }, { key: 'Similarity', value: '0.764' }],
          '0-9': [{ key: 'Participants', value: 'Anna Novakova 1 ↔ Bohumil Svoboda (…' }, { key: 'Similarity', value: '0.710' }],
        },
    }],
  ]
  for (const [name, make, recorded] of cases) {
    it(`answers each node, link and empty space as recorded (${name})`, () => {
      const input = make()
      // DATA 696 by 439 content px, as when these answers were recorded: the frame's pads take 40 by 28.
      const s = plotStill(scangraphSceneKit, input, text, 736, 467, 1)
      const d = decideAt(input, 736, 467)
      expect(s.placement.channels[CH.FILL] + 0.75).toBe(8)
      const o = BOX.DATA * BOX_STRIDE
      expect(Array.from(s.placement.boxes.subarray(o + 2, o + 4))).toEqual([696, 439])
      const [x0, y0, w, h] = [s.placement.boxes[o], s.placement.boxes[o + 1], s.placement.boxes[o + 2], s.placement.boxes[o + 3]]
      const probes: [number, number][] = []
      for (let i = 0; i < recorded.units.length; i++) {
        const [x, y] = nodeAt(s.placement, recorded.units, i)
        probes.push([x, y], [x + 9, y + 5])
      }
      for (const link of input.data.links) {
        const [ax, ay] = nodeAt(s.placement, recorded.units, link.source)
        const [bx, by] = nodeAt(s.placement, recorded.units, link.target)
        probes.push([(ax * 2 + bx) / 3, (ay * 2 + by) / 3], [(ax + bx) / 2 + 2, (ay + by) / 2])
      }
      const fixed = probes.length
      const r = rng(5)
      for (let k = 0; k < 400; k++) probes.push([x0 + r() * w, y0 + r() * h])
      const codes: string[] = []
      for (const [x, y] of probes) {
        const after = hitNew(input, d, { scene: s.scene, placement: s.placement, text, x, y })
        expect(after, `at ${x}, ${y}`).not.toBeNull()
        const target = after?.target ?? null
        if (target?.kind === 'node') {
          codes.push(`n${target.node}`)
          const [cx, cy] = nodeAt(s.placement, recorded.units, target.node)
          expect(after?.x).toBeCloseTo(cx + 10, 2)
          expect(after?.y).toBeCloseTo(cy, 2)
          const pid = input.participantIds[target.node]
          expect(after?.toggle).toEqual({ ref: participant(pid), name: input.data.nodes[target.node].label })
          expect(after?.cursor).toEqual({ participants: [pid] })
          if (target.node in recorded.nodeRows) expect(after?.rows).toEqual(recorded.nodeRows[target.node])
        } else if (target?.kind === 'edge') {
          codes.push(`e${target.source}-${target.target}`)
          expect(after?.toggle).toBeUndefined()
          // The pair, sorted.
          const pair = [input.participantIds[target.source], input.participantIds[target.target]].sort((a, b) => a - b)
          expect(after?.cursor).toEqual({ participants: pair })
          const key = `${target.source}-${target.target}`
          if (key in recorded.edgeRows) expect(after?.rows).toEqual(recorded.edgeRows[key])
        } else {
          codes.push('-')
          expect(after?.rows).toEqual([])
          expect(after?.cursor).toBeUndefined()
        }
      }
      expect(codes.slice(0, fixed).join(' ')).toBe(recorded.fixed)
      const random: Record<string, number> = {}
      for (const code of codes.slice(fixed)) random[code] = (random[code] ?? 0) + 1
      expect(random).toEqual(recorded.random)
    })
  }

  it('measures the hit in content px at any content scale', () => {
    const input = small()
    const one = plotStill(scangraphSceneKit, input, text, 720, 480, 1)
    const two = plotStill(scangraphSceneKit, input, text, 720, 480, 2)
    const d = decideAt(input, 720, 480)
    const [x, y] = nodeAt(one.placement, SMALL_UNITS, 1)
    // 11 content px right of the centre: inside the 8 + 4 px node hit radius at both scales.
    expect(hitNew(input, d, { scene: one.scene, placement: one.placement, text, x: x + 11, y })?.target).toEqual({ kind: 'node', node: 1 })
    expect(hitNew(input, d, { scene: two.scene, placement: two.placement, text, x: (x + 11) * 2, y: y * 2 })?.target).toEqual({ kind: 'node', node: 1 })
  })
})

describe('scangraph kit: overlay', () => {
  function overlayCounts(input: ScangraphInput, state: ScangraphState) {
    const s = plotStill(scangraphSceneKit, input, text, 720, 480, 1, state)
    if (s.overlay === null) throw new Error('no overlay')
    return countKinds(s.overlay)
  }

  it('marks nothing when nothing is designated', () => {
    expect(overlayCounts(small(), PARKED)).toEqual({ lines: 0, discs: 0 })
  })

  it('marks a node, its links and its neighbours; the cursor reaches the same marks', () => {
    const node = overlayCounts(small(), state({ hover: { kind: 'node', node: 0 } }))
    expect(overlayCounts(small(), state({ cursor: { times: [], participants: [10] } }))).toEqual(node)
    // Node 0 and its two neighbours: a ring (edge and inside), then the node (rim and fill).
    expect(node).toEqual({ lines: 2, discs: 3 * 4 })
  })

  it('marks a pair as its one link and two endpoints, no neighbour tier', () => {
    const pair = overlayCounts(small(), state({ hover: { kind: 'edge', source: 0, target: 1, value: 0.9 } }))
    expect(pair).toEqual({ lines: 1, discs: 2 * 4 })
  })

  it('draws the highlights from the state: their links in the emphasis colour, then every node again', () => {
    const input = dense({ cliqueMembers: largestClique() })
    const touching = input.data.links.filter(l => l.source === 3 || l.target === 3).length
    expect(touching).toBeGreaterThan(0)
    expect(overlayCounts(input, state({ highlights: [participant(103)] }))).toEqual({ lines: touching, discs: input.data.nodes.length * 2 })
    // A highlight of someone off the graph marks nothing.
    expect(overlayCounts(input, state({ highlights: [participant(9999)] }))).toEqual({ lines: 0, discs: 0 })
    // The scene does not change with the highlights.
    expect(scangraphCounts(input).emphasised).toBe(scangraphCounts(dense({ cliqueMembers: largestClique() })).emphasised)
  })

  it('brings back the name a clique dimmed when a highlight emphasises its node', () => {
    const clique = largestClique()
    const input = dense({ cliqueMembers: clique })
    const outside = input.data.nodes.findIndex((_, i) => !clique.includes(i))
    const lit = plotStill(scangraphSceneKit, input, text, 720, 480, 1, state({ highlights: [participant(100 + outside)] }))
    const plain = plotStill(scangraphSceneKit, input, text, 720, 480, 1, PARKED)
    const a = Array.from(lit.placement.palette)
    const b = Array.from(plain.placement.palette)
    const changed: number[] = []
    for (let e = 0; e < a.length / PALETTE_STRIDE; e++) {
      if (a.slice(e * PALETTE_STRIDE, (e + 1) * PALETTE_STRIDE).some((v, k) => v !== b[e * PALETTE_STRIDE + k])) changed.push(e)
    }
    // The highlighted node's name and those of its neighbours outside the clique; nothing else.
    const neighbours = new Set<number>([outside])
    for (const l of input.data.links) {
      if (l.source === outside) neighbours.add(l.target)
      if (l.target === outside) neighbours.add(l.source)
    }
    const revived = [...neighbours].filter(i => !clique.includes(i))
    expect(changed).toHaveLength(revived.length)
  })
})

describe('scangraph kit: stills', () => {
  const sizes: [number, number][] = [[360, 260], [720, 480], [1200, 760]]

  it('renders the small and the dense graph at three sizes', async () => {
    for (const [w, h] of sizes) {
      for (const [name, input] of [['small', small()], ['dense', dense()]] as const) {
        const { img, placement } = await still(name, input, w, h)
        // Every node centre is the node's blue, or the grey of an isolated node.
        const units = name === 'small' ? SMALL_UNITS : DENSE_UNITS
        for (let i = 0; i < units.length; i++) {
          const p = pixel(img, ...nodeAt(placement, units, i))
          expect(p[2], `${name} node ${i} at ${w}x${h}`).toBeGreaterThanOrEqual(p[0])
          expect(p[0], `${name} node ${i} at ${w}x${h}`).toBeLessThan(200)
        }
        // The foot stays white.
        expect(pixel(img, 4, placement.height - 4)).toEqual([255, 255, 255, 255])
      }
    }
  })

  it('renders highlights, a clique and a hover', async () => {
    const clique = largestClique()
    const input = dense({ cliqueMembers: clique })
    for (const [w, h] of sizes) {
      const { img, placement } = await still('emphasis', input, w, h, state({ hover: { kind: 'node', node: clique[1] }, highlights: [participant(100 + clique[0])] }))
      // A clique member is amber, the hovered one too: its halo lies under it.
      for (const k of [0, 1, 2]) {
        const p = pixel(img, ...nodeAt(placement, DENSE_UNITS, clique[k]))
        expect(p[0], `member ${k} at ${w}x${h}`).toBeGreaterThan(200)
        expect(p[2], `member ${k} at ${w}x${h}`).toBeLessThan(120)
      }
    }
  })

  it('renders the placeholders', async () => {
    await still('refusal', small({ refusal: METRIC_MISSING_MESSAGE }), 360, 260)
    const { img } = await still('fit', dense(), 360, 112)
    // The warning tint.
    expect(pixel(img, 40, 4)[2]).toBeLessThan(230)
  })
})
