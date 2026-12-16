// Matrix sweep: every matrix plot of real studies, at the sizes a board shows it, measured over a
// fine zoom sweep and a resize sweep as the board would place it (decide at the stepped content
// size, place at the exact size). Skipped unless MATRIX_SWEEP=1.
//
//   MATRIX_SWEEP=1 MATRIX_SWEEP_RUN=before npx vitest run tests/render/matrixSweep.test.ts
//
// Per sweep it reports what a user sees as jumping: how often the layout changes, how far the
// cells move at a change (share of the plot area), how often the cells' share of the area turns
// back, on which side of the cells the colour bar stands, and ink outside the plot area. Filmstrips
// show each plot at a ladder of zooms, each painted at the same width, so a move of the cells
// inside the tile shows as a move in the strip; the plot area is white, the board grey around it.
import { describe, it } from 'vitest'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { getStimuli } from '$lib/data/engine/selectors'
import { getColorForValue, smoothRamp, type ColorRamp } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine'
import type { PlotView } from '$lib/plots/definePlot'
import { CELLS, matrixSceneKit } from '$lib/plots/shared/matrix/sceneKit'
import { deriveItemView } from '$lib/modals/export/export-figures/view'
import { getWorkspaceCanvasExportDimensions } from '$lib/modals/export/shared/helpers'
import { DEFAULT_GRID_CONFIG } from '$lib/workspace/grid/const'
import { createGridItem } from '$lib/workspace/grid/itemFactory'
import type { AllGridTypes } from '$lib/workspace/grid/types'
import { plotStill } from '$lib/render/kit/still'
import { decideSize } from '$lib/render/placement'
import { paint, toRgba8 } from '$lib/render/paint/painter'
import { encodePng } from '$lib/render/paint/png'
import type { Raster } from '$lib/render/render'
import { BOX_STRIDE } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX, FADE, fitFrame, frameBoxes, type FrameLayout } from '$lib/render/chrome/frame'
import { isRefusal } from '$lib/render/chrome/placeholder'
import { load } from '../../src/cli/load'
import { OPTIONS, type Values } from '../../src/cli/options'
import { stressFiles } from '../../e2e/stress.mjs'

const ON = process.env.MATRIX_SWEEP === '1'
/** MATRIX_SWEEP_SIZES: a regex on the size names the zoom sweep runs at (tile, small, large, wide, tall). */
const SIZES = new RegExp(process.env.MATRIX_SWEEP_SIZES || '.')
const RUN = process.env.MATRIX_SWEEP_RUN || 'before'
/** Only the plots whose `study-kind` matches this pattern (e.g. demo-transition|stress-metric). */
const ONLY = new RegExp(process.env.MATRIX_SWEEP_ONLY || '.')
const OUT = join(process.env.MATRIX_SWEEP_OUT || join(tmpdir(), 'matrix-sweep'), RUN)

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)

/** Board zooms of the sweep: the camera's least (0.25) to 1.5, in steps of 1/320. */
const ZOOM_MIN = 0.25
const ZOOM_MAX = 1.5
const ZOOM_STEPS = 400
/** Zooms of a filmstrip. */
const FILM_ZOOMS = [0.25, 0.3, 0.35, 0.42, 0.5, 0.6, 0.7, 0.85, 1, 1.2, 1.5]
/** Filmstrip frame width in px and the board's margin around the plot area. */
const FILM_W = 250
const FILM_PAD = 14
const FILM_PER_ROW = 6
/**
 * Resize sweeps at each of RESIZE_ZOOMS: the width (then the height) from this share to this share
 * of the tile's, in CSS px steps, the other side kept: stretching a tile wide or tall.
 */
const RESIZE_FROM = 0.4
const RESIZE_TO = 3
const RESIZE_STEP = 2
const RESIZE_ZOOMS = [0.5, 0.75, 1]
/** Shares of the tile's width (then height) a resize filmstrip shows, at zoom 1. */
const RESIZE_FILM = [0.5, 0.75, 1, 1.4, 1.9, 2.5, 3]
/** A resize filmstrip's frames are this many px on the side kept. */
const RESIZE_FILM_SIDE = 300
/** A move of the cells at one step above this share of the plot area counts as a jump. */
const JUMP = 0.02
/** A change of the cells' share of the area below this is no turn. */
const TURN = 0.005
/** Ink is any channel below this over white (the zoom check's threshold). */
const INK = 224 / 255
/** Device px around the plot area searched for ink that spills out. */
const SPILL_PAD = 40

const BOARD = [0xe6 / 255, 0xe7 / 255, 0xeb / 255]

interface Item { study: string; kind: string; item: AllGridTypes; view: PlotView; rows: number; cols: number }
interface Size { name: string; width: number; height: number }

interface Frame {
  zoom: number
  width: number
  height: number
  key: string
  /** Cells (or DATA) box as shares of the plot area: x, y, width, height. */
  cells: [number, number, number, number]
  bar: 'below' | 'right' | 'left' | 'above' | 'none'
  /** Ink pixels outside the plot area, CSS px at pixel ratio 1. */
  spill: number
  /** Ink centre off the area centre, share of the larger offset axis. */
  off: number
  /** One AOI under two cut strings (isSplit). */
  split: boolean
  /** The drawn length of the row names and of the column names, content px (shownRun). */
  shown: [number, number]
  read: number
  /** A band of names stands cut. */
  clipped: boolean
}

interface SweepResult {
  study: string
  kind: string
  size: string
  sweep: string
  steps: number
  layouts: number
  jumps: number
  maxJump: number
  maxJumpAt: string
  turns: number
  /** The largest turn: how much of a fall of that share the next rise gives back, jumps apart. */
  turnMax: number
  /** The most the cells' share falls back over steps that are no jump, and where. */
  shrinkMax: number
  shrinkAt: string
  barSides: string[]
  barSwitches: number
  jumpsAt: string[]
  /** Steps where growth took something back: a band or the legend gone, a coarser stride, a shorter cut, a header lower on the ladder, smaller values, a narrower gutter. */
  /** Steps at which one AOI stands under two cut strings. */
  splits: number
  reversals: number
  reversalsAt: string[]
  spillMax: number
  spillAt: string
  spillFrames: number
  shareMin: number
  shareMedian: number
  /** How much of the names' whole run stands on average, both axes, 0 to 1. */
  read: number
  unkeyed: number
  half: number
  nameless: number
  clipped: number
  offMax: number
  offAt: string
  dip: number
  dipAt: string
}

function quietValues(): Values {
  return Object.fromEntries(Object.entries(OPTIONS).map(([name, option]) => [name, 'default' in option ? option.default : undefined])) as Values
}

const KINDS = [
  { type: 'transitionMatrix', label: 'transition', settings: {} },
  { type: 'metricMatrix', label: 'metric', settings: {} },
  { type: 'scanpathSimilarity', label: 'similarity', settings: { view: 'matrix' } },
  { type: 'metricCorrelation', label: 'correlation', settings: {} },
  { type: 'recurrencePlot', label: 'recurrence', settings: {} },
] as const

function matrixCounts(view: PlotView): { rows: number; cols: number } {
  if (view.kit !== matrixSceneKit) return { rows: 0, cols: 0 }
  const m = view.input as { labels?: string[]; rowLabels?: string[]; colLabels?: string[] }
  return { rows: (m.rowLabels ?? m.labels ?? []).length, cols: (m.colLabels ?? m.labels ?? []).length }
}

function itemsOf(study: string, engine: DataEngine): Item[] {
  // The stimuli with the most and the fewest AOIs, as a transition matrix counts them (No AOI and
  // Outside included, so a stimulus without AOIs is a 2 by 2 matrix).
  let most = { id: -1, n: -1 }
  let fewest = { id: -1, n: Infinity }
  for (const st of getStimuli(engine).slice(0, 60)) {
    const view = deriveItemView(engine, createGridItem('transitionMatrix', { type: 'transitionMatrix', settings: { stimulusId: st.id } }))
    // A stimulus whose AOIs share fixations draws the refusal: no layout to measure.
    const refused = !view || isRefusal(view.kit.decide(view.input, { width: 600, height: 600, text }))
    const n = view && !refused ? matrixCounts(view).rows : 0
    if (n > most.n) most = { id: st.id, n }
    if (n > 0 && n < fewest.n) fewest = { id: st.id, n }
  }
  const out: Item[] = []
  const add = (stimulusId: number, kinds: readonly (typeof KINDS)[number][], suffix: string) => {
    for (const k of kinds) {
      const item = createGridItem(k.type, { type: k.type, settings: { stimulusId, ...k.settings } as never })
      const view = deriveItemView(engine, item)
      if (!view) {
        note(`sweep: ${study} ${k.label}${suffix}: nothing to draw, skipped`)
        continue
      }
      out.push({ study, kind: `${k.label}${suffix}`, item, view, ...matrixCounts(view) })
    }
  }
  add(most.id, KINDS, '')
  note(`sweep: ${study}: most AOIs ${most.n} (stimulus ${most.id}), fewest ${fewest.n} (stimulus ${fewest.id})`)
  if (fewest.id >= 0 && fewest.id !== most.id) add(fewest.id, KINDS.filter(k => k.label === 'transition' || k.label === 'recurrence'), '-few')
  return out
}

function sizesOf(item: AllGridTypes): Size[] {
  const s = getWorkspaceCanvasExportDimensions(item, DEFAULT_GRID_CONFIG, 0)
  return [
    { name: 'tile', width: s.width, height: s.height },
    { name: 'small', width: Math.round(s.width * 0.65), height: Math.round(s.height * 0.65) },
    { name: 'large', width: Math.round(s.width * 1.6), height: Math.round(s.height * 1.6) },
    { name: 'wide', width: Math.round(s.width * 1.8), height: Math.round(s.height * 0.8) },
    { name: 'tall', width: Math.round(s.width * 0.8), height: Math.round(s.height * 1.8) },
  ]
}

/** Layouts only, nothing painted: no spill and no off-centre. */
const QUICK = process.env.MATRIX_QUICK !== undefined

/** The length of a band's names as drawn, all together: how much of them a reader sees. */
function shownRun(b: FrameLayout['rows']): number {
  return b === null || b.cut === 0 ? 0 : b.drawn(b.cut).widths.reduce((sum, w) => sum + w, 0)
}

/** The share of a band's names, whole, that stands. */
function readShare(b: FrameLayout['rows']): number {
  return b === null ? 0 : shownRun(b) / b.widths.reduce((sum, w) => sum + w, 0)
}

/** Whether one AOI stands under two cut strings: both bands cut the same names, at cuts that draw them differently. */
function isSplit(f: FrameLayout): boolean {
  const r = f.rows
  const c = f.columns
  if (r === null || c === null || r.cut === 0 || c.cut === 0 || r.form === 2 || c.form === 2 || r.cut >= r.whole || c.cut >= c.whole) return false
  const a = r.drawn(r.cut).widths
  const b = c.drawn(c.cut).widths
  return a.length === b.length && r.widths.every((w, i) => w === c.widths[i]) && a.some((w, i) => w !== b[i] && w < r.widths[i] && b[i] < c.widths[i])
}

/** The plot at board zoom `zoom` of a plot area width by height CSS px, painted at pixel ratio `ratio` with `pad` device px around it. */
function still(view: PlotView, width: number, height: number, zoom: number, ratio: number, pad: number) {
  const kit = view.kit
  const size = decideSize(width, height, zoom)
  const decision = kit.decide(view.input, { ...size, text })
  const { scene, placement } = plotStill(kit, view.input, text, width, height, ratio, undefined, zoom)
  placement.x = pad
  placement.y = pad
  const W = Math.ceil(placement.width) + 2 * pad
  const H = Math.ceil(placement.height) + 2 * pad
  const raster: Raster = QUICK ? { width: 0, height: 0, data: new Float32Array(0) } : { width: W, height: H, data: new Float32Array(W * H * 4) }
  if (!QUICK) paint(scene, placement, font, raster)
  const fades = Array.from(decision.fades).join('')
  const fit = 'frame' in decision ? fitFrame(decision.frame as FrameLayout, size.width, size.height) : null
  return { raster, placement, key: `${decision.emitKey}|${fades}`, split: fit !== null && isSplit(fit), shown: [shownRun(fit?.rows ?? null), shownRun(fit?.columns ?? null)] as [number, number], read: (readShare(fit?.rows ?? null) + readShare(fit?.columns ?? null)) / 2, clipped: [fit?.rows, fit?.columns].some(b => b && b.cut > 0 && b.cut < b.whole) }
}

function boxShare(boxes: Float32Array, box: number, pw: number, ph: number): [number, number, number, number] {
  const o = box * BOX_STRIDE
  return [boxes[o] / pw, boxes[o + 1] / ph, boxes[o + 2] / pw, boxes[o + 3] / ph]
}

function measureFrame(view: PlotView, width: number, height: number, zoom: number): Frame {
  const { raster, placement, key, split, shown, read, clipped } = still(view, width, height, zoom, 1, SPILL_PAD)
  const pw = placement.width
  const ph = placement.height
  const cellsBox = view.kit === matrixSceneKit ? CELLS : BOX.DATA
  const cells = boxShare(placement.boxes, cellsBox, pw, ph)
  const bar = boxShare(placement.boxes, BOX.COLORBAR, pw, ph)
  let side: Frame['bar'] = 'none'
  if (Number.isFinite(bar[0]) && bar[2] > 0 && bar[3] > 0) {
    if (bar[1] >= cells[1] + cells[3] - 1e-3) side = 'below'
    else if (bar[0] >= cells[0] + cells[2] - 1e-3) side = 'right'
    else if (bar[1] + bar[3] <= cells[1] + 1e-3) side = 'above'
    else side = 'left'
  }
  const { width: W, height: H, data } = raster
  let spill = 0
  let x0 = W
  let x1 = -1
  let y0 = H
  let y1 = -1
  const left = SPILL_PAD
  const top = SPILL_PAD
  const right = SPILL_PAD + pw
  const bottom = SPILL_PAD + ph
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const gap = 1 - data[i + 3]
      if (data[i] + gap >= INK && data[i + 1] + gap >= INK && data[i + 2] + gap >= INK) continue
      if (x + 0.5 < left || x + 0.5 > right || y + 0.5 < top || y + 0.5 > bottom) spill++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  // The cells count as ink whole, an empty one too: the measure is of the layout, not the data.
  if (Number.isFinite(cells[0]) && cells[2] > 0) {
    x0 = Math.min(x0, Math.floor(SPILL_PAD + cells[0] * pw))
    x1 = Math.max(x1, Math.ceil(SPILL_PAD + (cells[0] + cells[2]) * pw) - 1)
    y0 = Math.min(y0, Math.floor(SPILL_PAD + cells[1] * ph))
    y1 = Math.max(y1, Math.ceil(SPILL_PAD + (cells[1] + cells[3]) * ph) - 1)
  }
  const off = x1 < 0 ? 0 : Math.max(Math.abs((x0 + x1 + 1) / 2 - (left + right) / 2) / pw, Math.abs((y0 + y1 + 1) / 2 - (top + bottom) / 2) / ph)
  return { zoom, width: pw, height: ph, key, cells, bar: side, spill, off, split, shown, read, clipped }
}

/** The ladder rank of a column form (0 upright one line, 1 two lines, 2 turned, 3 steep). */
const LADDER = [2, 0, 1, 3]

/** What growth from `p` to `f` took back, or '' for nothing. */
function reversal(p: Frame, f: Frame): string {
  const parts = (key: string) => key.split('|')
  const names = (part: string) => {
    const w = part.split(' ')
    return { stride: Number(w[1]), cut: Number(w[2]), form: Number(w[3]), count: Number(w[4]) }
  }
  const a = parts(p.key)
  const b = parts(f.key)
  if (a.length < 5 || b.length < 5) return ''
  const out: string[] = []
  if (p.bar !== 'none' && f.bar === 'none') out.push('legend gone')
  if (f.bar !== 'none' && a[5]?.[FADE.TITLE_COLORBAR] === '1' && b[5]?.[FADE.TITLE_COLORBAR] === '0') out.push('legend words')
  if (a[4]?.endsWith(' line') && b[4]?.endsWith(' under')) out.push('legend stacked')
  if (Number(b[0]) < Number(a[0])) out.push(`values ${a[0]}>${b[0]}`)
  if (Number(b[1]) < Number(a[1])) out.push(`gutter ${a[1]}>${b[1]}`)
  for (const [i, side] of [[3, 'rows'], [4, 'cols']] as const) {
    const x = names(a[i])
    const y = names(b[i])
    if (x.stride > 0 && y.stride === 0) out.push(`${side} gone`)
    if (x.stride > 0 && y.stride > x.stride) out.push(`${side} stride ${x.stride}>${y.stride}`)
    if (y.stride > 0 && y.stride === x.stride && y.count < x.count) out.push(`${side} names ${x.count}>${y.count}`)
    if (x.stride > 0 && y.stride > 0 && x.form === y.form && f.shown[i - 3] < p.shown[i - 3] - 1) out.push(`${side} cut ${x.cut}>${y.cut}`)
    if (side === 'cols' && x.stride > 0 && y.stride > 0 && LADDER[y.form] > LADDER[x.form]) out.push(`header ${x.form}>${y.form}`)
  }
  return out.join(', ')
}

function summarise(it: Item, size: Size, sweep: string, frames: Frame[], label: (f: Frame) => string): SweepResult {
  const reversalsAt: string[] = []
  let layouts = 1
  let jumps = 0
  const jumpsAt: string[] = []
  let maxJump = 0
  let maxJumpAt = ''
  let turns = 0
  let shrink = 0
  let shrinkMax = 0
  let shrinkAt = ''
  let turnMax = 0
  let fell = 0
  let rose = 0
  let lastDir = 0
  let barSwitches = 0
  let spillMax = 0
  let spillAt = ''
  let spillFrames = 0
  let offMax = 0
  let offAt = ''
  const shares: number[] = []
  for (let k = 0; k < frames.length; k++) {
    const f = frames[k]
    const share = f.cells[2] * f.cells[3]
    if (Number.isFinite(share)) shares.push(share)
    if (f.spill > 0) spillFrames++
    if (f.spill > spillMax) {
      spillMax = f.spill
      spillAt = label(f)
    }
    if (f.off > offMax) {
      offMax = f.off
      offAt = `${label(f)} ${f.key}`
    }
    if (k === 0) continue
    const p = frames[k - 1]
    if (f.key !== p.key) layouts++
    if (f.bar !== p.bar) barSwitches++
    const back = reversal(p, f)
    if (back !== '') reversalsAt.push(`${label(f)} ${back}`)
    // Edges of the cells as shares of the area: a layout that only grows moves each edge a little per step.
    const move = Math.max(
      Math.abs(f.cells[0] - p.cells[0]),
      Math.abs(f.cells[1] - p.cells[1]),
      Math.abs(f.cells[0] + f.cells[2] - p.cells[0] - p.cells[2]),
      Math.abs(f.cells[1] + f.cells[3] - p.cells[1] - p.cells[3]),
    )
    if (Number.isFinite(move)) {
      if (move > JUMP) {
        jumps++
        const layout = (key: string) => key.split('|').slice(0, 5).join('|')
        jumpsAt.push(`${label(f)} ${move.toFixed(3)} cells ${p.cells.map(v => v.toFixed(2)).join(',')} > ${f.cells.map(v => v.toFixed(2)).join(',')} [${layout(p.key)}] > [${layout(f.key)}]`)
      }
      if (move > maxJump) {
        maxJump = move
        maxJumpAt = `${label(p)} to ${label(f)}`
      }
    }
    const d = share - p.cells[2] * p.cells[3]
    // How much the cells give back over steps that are no jump: a drift the reader sees as a pulse.
    shrink = move > JUMP || d > 0 ? Math.max(shrink - Math.max(d, 0), 0) : shrink - d
    if (move > JUMP) shrink = 0
    const step = move > JUMP ? NaN : share - p.cells[2] * p.cells[3]
    if (!Number.isFinite(step)) fell = rose = 0
    else if (step < 0) {
      if (rose > 0) fell = rose = 0
      fell -= step
    } else if (fell > 0) {
      rose += step
      turnMax = Math.max(turnMax, Math.min(fell, rose))
    }
    if (shrink > shrinkMax) {
      shrinkMax = shrink
      shrinkAt = label(f)
    }
    if (Math.abs(d) > TURN) {
      const dir = Math.sign(d)
      if (lastDir !== 0 && dir !== lastDir) turns++
      lastDir = dir
    }
  }
  shares.sort((a, b) => a - b)
  return {
    study: it.study,
    kind: `${it.kind}${it.rows ? ` ${it.rows}x${it.cols}` : ''}`,
    size: `${size.name} ${size.width}x${size.height}`,
    sweep,
    steps: frames.length,
    layouts,
    jumps,
    maxJump: round(maxJump),
    maxJumpAt,
    jumpsAt,
    splits: frames.filter(f => f.split).length,
    reversals: reversalsAt.length,
    reversalsAt,
    turns,
    turnMax,
    shrinkMax,
    shrinkAt,
    barSides: [...new Set(frames.map(f => f.bar))],
    barSwitches,
    spillMax,
    spillAt,
    spillFrames,
    shareMin: round(shares[0] ?? 0),
    shareMedian: round(shares[Math.floor(shares.length / 2)] ?? 0),
    read: round(frames.reduce((sum, f) => sum + f.read, 0) / frames.length),
    // Shares of the steps whose colour has neither a scale nor values, that name one axis alone, and none.
    unkeyed: round(frames.filter(f => f.bar === 'none' && f.key.startsWith('0|')).length / frames.length),
    half: round(frames.filter(f => (f.shown[0] > 0) !== (f.shown[1] > 0)).length / frames.length),
    nameless: round(frames.filter(f => f.shown[0] === 0 && f.shown[1] === 0).length / frames.length),
    clipped: round(frames.filter(f => f.clipped).length / frames.length),
    offMax: round(offMax),
    offAt,
    ...dipOf(frames, label),
  }
}

/** Growth a person makes in one go: a loss of size won back within it reads as a hiccup. */
const SOON = 1.15

/** The most the cells' share of the tile falls between two sizes SOON apart that both hold more, and where. */
function dipOf(frames: Frame[], label: (f: Frame) => string): { dip: number; dipAt: string } {
  const last = frames[frames.length - 1]
  const at = (f: Frame) => (f.zoom !== last.zoom || frames[0].zoom !== last.zoom ? f.zoom : frames[0].width !== last.width ? f.width : f.height)
  const share = frames.map(f => f.cells[2] * f.cells[3])
  let dip = 0
  let dipAt = ''
  for (let i = 0; i < frames.length; i++) {
    let before = share[i]
    let after = share[i]
    for (let j = i - 1; j >= 0 && at(frames[i]) / at(frames[j]) <= SOON; j--) before = Math.max(before, share[j])
    for (let j = i + 1; j < frames.length && at(frames[j]) / at(frames[i]) <= SOON; j++) after = Math.max(after, share[j])
    const d = Math.min(before, after) - share[i]
    if (d > dip) {
      dip = d
      dipAt = label(frames[i])
    }
  }
  return { dip: round(dip), dipAt }
}

const notes: string[] = []
const note = (line: string) => {
  notes.push(line)
  console.log(line)
}

const round = (v: number) => Math.round(v * 1000) / 1000

/** One filmstrip: the plot at FILM_ZOOMS, each frame painted FILM_W px wide on the board's grey. */
async function filmstrip(it: Item, size: Size, file: string) {
  if (QUICK) return
  const frames = FILM_ZOOMS.map(zoom => {
    const ratio = FILM_W / (size.width * zoom)
    return still(it.view, size.width, size.height, zoom, ratio, FILM_PAD)
  })
  const cellW = FILM_W + 2 * FILM_PAD
  const cellH = Math.max(...frames.map(f => f.raster.height))
  const rows = Math.ceil(frames.length / FILM_PER_ROW)
  const W = cellW * Math.min(FILM_PER_ROW, frames.length) + 8 * (FILM_PER_ROW + 1)
  const H = (cellH + 8) * rows + 8
  const out = new Uint8Array(W * H * 4).fill(255)
  frames.forEach((f, n) => {
    const ox = 8 + (n % FILM_PER_ROW) * (cellW + 8)
    const oy = 8 + Math.floor(n / FILM_PER_ROW) * (cellH + 8)
    const rgba = toRgba8(f.raster)
    const { width: fw, height: fh } = f.raster
    const pw = f.placement.width
    const ph = f.placement.height
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const inside = x >= FILM_PAD && x < FILM_PAD + pw && y >= FILM_PAD && y < FILM_PAD + ph
        const bg = inside ? [1, 1, 1] : BOARD
        const i = (y * fw + x) * 4
        const a = rgba[i + 3] / 255
        const o = ((oy + y) * W + ox + x) * 4
        for (let c = 0; c < 3; c++) out[o + c] = Math.round((rgba[i + c] / 255) * a * 255 + bg[c] * (1 - a) * 255)
        out[o + 3] = 255
      }
    }
  })
  writeFileSync(file, await encodePng(out, W, H))
}

/**
 * One resize filmstrip: the tile stretched along `axis` to each share of RESIZE_FILM at zoom 1, the
 * other side painted RESIZE_FILM_SIDE px, the frames side by side (wide) or in a row of columns (tall).
 */
async function resizeFilm(it: Item, tile: Size, axis: 'width' | 'height', file: string) {
  const kept = axis === 'width' ? tile.height : tile.width
  const ratio = RESIZE_FILM_SIDE / kept
  const frames = RESIZE_FILM.map(share => {
    const w = axis === 'width' ? Math.round(tile.width * share) : tile.width
    const h = axis === 'height' ? Math.round(tile.height * share) : tile.height
    return still(it.view, w, h, 1, ratio, FILM_PAD)
  })
  const W = frames.reduce((sum, f) => sum + f.raster.width + 8, 8)
  const H = Math.max(...frames.map(f => f.raster.height)) + 16
  const out = new Uint8Array(W * H * 4).fill(255)
  let ox = 8
  for (const f of frames) {
    const rgba = toRgba8(f.raster)
    const { width: fw, height: fh } = f.raster
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const inside = x >= FILM_PAD && x < FILM_PAD + f.placement.width && y >= FILM_PAD && y < FILM_PAD + f.placement.height
        const bg = inside ? [1, 1, 1] : BOARD
        const i = (y * fw + x) * 4
        const a = rgba[i + 3] / 255
        const o = ((8 + y) * W + ox + x) * 4
        for (let c = 0; c < 3; c++) out[o + c] = Math.round((rgba[i + c] / 255) * a * 255 + bg[c] * (1 - a) * 255)
        out[o + 3] = 255
      }
    }
    ox += fw + 8
  }
  writeFileSync(file, await encodePng(out, W, H))
}

function table(rows: SweepResult[]): string {
  const head = 'study     kind               size          sweep   layouts jumps maxJump turns bar          spill(frames) share min/med off'
  const lines = rows.map(r =>
    [
      r.study.padEnd(9), r.kind.padEnd(18), r.size.padEnd(13), r.sweep.padEnd(7),
      String(r.layouts).padStart(7), String(r.jumps).padStart(5), r.maxJump.toFixed(3).padStart(7), String(r.turns).padStart(5),
      `${r.barSides.join('/')}${r.barSwitches ? ` x${r.barSwitches}` : ''}`.padEnd(12),
      `${r.spillMax}(${r.spillFrames})`.padStart(13), `${r.shareMin.toFixed(2)}/${r.shareMedian.toFixed(2)}`.padStart(10), r.offMax.toFixed(3).padStart(6),
    ].join(' ')
  )
  return [head, ...lines].join('\n')
}

async function studies(): Promise<{ key: string; engine: DataEngine }[]> {
  const out: { key: string; engine: DataEngine }[] = []
  const quiet = { stdout: () => {}, stderr: () => {} }
  const files = [
    { key: 'demo', paths: [resolve(process.cwd(), 'static/data/demo.gazeplotter')] },
    { key: 'blazkova', paths: [join(homedir(), 'Downloads/DP-2020-Blazkova-FINAL-[575861cf-b3fd-4039-b256-1b65788cc1eb].gazeplotter')] },
  ]
  // The layout check's stress study: 45 people with long names, 30 AOIs.
  const stressDir = join(OUT, '..', 'stress-study')
  mkdirSync(stressDir, { recursive: true })
  const stressPaths = stressFiles().map((f: { name: string; text: string }) => {
    const path = join(stressDir, f.name)
    writeFileSync(path, f.text)
    return path
  })
  files.push({ key: 'stress', paths: stressPaths })
  for (const f of files) {
    if (!f.paths.every(p => existsSync(p))) {
      note(`sweep: ${f.key} not found, skipped`)
      continue
    }
    try {
      const loaded = await load(f.paths, quietValues(), quiet)
      out.push({ key: f.key, engine: loaded.engine })
    } catch (error) {
      note(`sweep: ${f.key} did not load: ${String(error).slice(0, 200)}`)
    }
  }
  return out
}

/** Close-up stills at pixel ratio 2 (MATRIX_STILLS=1): the tile at these zooms, for judging the look. */
const STILL_ZOOMS = [0.5, 0.75, 1]

async function closeUp(it: Item, size: Size, zoom: number, file: string) {
  const f = still(it.view, size.width, size.height, zoom, 2, 24)
  const rgba = toRgba8(f.raster)
  const { width: W, height: H } = f.raster
  const out = new Uint8Array(W * H * 4)
  const pw = f.placement.width
  const ph = f.placement.height
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inside = x >= 24 && x < 24 + pw && y >= 24 && y < 24 + ph
      const bg = inside ? [1, 1, 1] : BOARD
      const i = (y * W + x) * 4
      const a = rgba[i + 3] / 255
      for (let c = 0; c < 3; c++) out[i + c] = Math.round((rgba[i + c] / 255) * a * 255 + bg[c] * (1 - a) * 255)
      out[i + 3] = 255
    }
  }
  writeFileSync(file, await encodePng(out, W, H))
}

describe.skipIf(process.env.MATRIX_STILLS !== '1')('matrix stills', () => {
  it('paints each matrix plot close up', { timeout: 3_600_000 }, async () => {
    mkdirSync(join(OUT, 'stills'), { recursive: true })
    for (const { key, engine } of await studies()) {
      for (const it of itemsOf(key, engine)) {
        if (!ONLY.test(`${key}-${it.kind}`)) continue
        const [tile, , , wide, tall] = sizesOf(it.item)
        for (const zoom of STILL_ZOOMS) await closeUp(it, tile, zoom, join(OUT, 'stills', `${key}-${it.kind}-z${zoom}.png`))
        for (const size of [wide, tall]) await closeUp(it, size, 1, join(OUT, 'stills', `${key}-${it.kind}-${size.name}.png`))
      }
    }
  })
})

/** Review strips (MATRIX_REVIEW=1): one per shape, its zooms across, the shape's longer side REVIEW_CELL px at zoom 1. */
const REVIEW_ZOOMS = [0.35, 0.5, 0.65, 0.8, 1, 1.25]
const REVIEW_CELL = 420

describe.skipIf(process.env.MATRIX_REVIEW !== '1')('matrix review grids', () => {
  it('paints each matrix plot at every shape and zoom', { timeout: 3_600_000 }, async () => {
    mkdirSync(join(OUT, 'review'), { recursive: true })
    for (const { key, engine } of await studies()) {
      for (const it of itemsOf(key, engine)) {
        if (!ONLY.test(`${key}-${it.kind}`)) continue
        const [tile] = sizesOf(it.item)
        const shapes: Size[] = [
          tile,
          { name: 'narrow', width: Math.round(tile.width * 0.55), height: tile.height },
          { name: 'short', width: tile.width, height: Math.round(tile.height * 0.55) },
          { name: 'wide', width: Math.round(tile.width * 2.2), height: tile.height },
          { name: 'tall', width: tile.width, height: Math.round(tile.height * 2.2) },
          { name: 'big', width: Math.round(tile.width * 1.8), height: Math.round(tile.height * 1.8) },
        ]
        const rows = shapes.map(size => REVIEW_ZOOMS.map(zoom => {
          // Every frame at the same scale per shape: the shape's longer side REVIEW_CELL px at zoom 1.
          const ratio = REVIEW_CELL / Math.max(size.width, size.height)
          return still(it.view, size.width, size.height, zoom, ratio, 6)
        }))
        // One strip per shape: its zooms side by side, each frame at its own size.
        for (let ri = 0; ri < rows.length; ri++) {
          const r = rows[ri]
          const W = 8 + r.reduce((sum, f) => sum + f.raster.width + 8, 0)
          const H = 16 + Math.max(...r.map(f => f.raster.height))
          const out = new Uint8Array(W * H * 4).fill(255)
          let ox = 8
          for (const f of r) {
            const rgba = toRgba8(f.raster)
            const { width: fw, height: fh } = f.raster
            for (let y = 0; y < fh; y++) {
              for (let x = 0; x < fw; x++) {
                const inside = x >= 6 && x < 6 + f.placement.width && y >= 6 && y < 6 + f.placement.height
                const bg = inside ? [1, 1, 1] : BOARD
                const i = (y * fw + x) * 4
                const a = rgba[i + 3] / 255
                const o = ((8 + y) * W + ox + x) * 4
                for (let c = 0; c < 3; c++) out[o + c] = Math.round((rgba[i + c] / 255) * a * 255 + bg[c] * (1 - a) * 255)
                out[o + 3] = 255
              }
            }
            ox += fw + 8
          }
          writeFileSync(join(OUT, 'review', `${key}-${it.kind}-${ri + 1}-${shapes[ri].name}.png`), await encodePng(out, W, H))
        }
      }
    }
  })
})

/** A ramp recipe: its colours, a floor for zero, and a square-root mapping of value to colour. */
interface RampRecipe { colors: string[]; floor?: string; sqrt?: boolean }

/** The recipe as a smooth ramp over the kit's linear position: 257 stops, the floor first, each at base(sqrt(p)) or base(p). */
function sampledRamp(r: RampRecipe): ColorRamp {
  const baseRamp = smoothRamp(r.colors)
  const n = 257
  const stops: string[] = []
  for (let i = 0; i < n; i++) {
    const p = i / (n - 1)
    stops.push(i === 0 && r.floor ? r.floor : getColorForValue(r.sqrt ? Math.sqrt(p) : p, 0, 1, baseRamp))
  }
  return smoothRamp(stops)
}

/**
 * Variants (MATRIX_VARIANTS=<json file>): the transition matrix of each study, one close-up per
 * variant at the tile's size and zoom 1, each variant an override of the kit's input
 * ({ "name": ..., "input": { ... } }; a colorRamp is given as { "colors": [...] }).
 */
describe.skipIf(!process.env.MATRIX_VARIANTS)('matrix variants', () => {
  it('paints each variant of the transition matrix', { timeout: 3_600_000 }, async () => {
    const variants = JSON.parse(readFileSync(process.env.MATRIX_VARIANTS ?? '', 'utf8')) as { name: string; zoom?: number; input: Record<string, unknown>; ramp?: RampRecipe }[]
    mkdirSync(join(OUT, 'variants'), { recursive: true })
    for (const { key, engine } of await studies()) {
      for (const it of itemsOf(key, engine)) {
        if (!ONLY.test(`${key}-${it.kind}`)) continue
        const tile = sizesOf(it.item)[0]
        for (const v of variants) {
          const base = it.view.input as Record<string, unknown>
          const over = { ...v.input }
          if (over.colorRamp && typeof over.colorRamp === 'object') over.colorRamp = { ...(base.colorRamp as object), ...(over.colorRamp as object) }
          if (v.ramp) over.colorRamp = sampledRamp(v.ramp)
          const view = { ...it.view, input: { ...base, ...over } } as PlotView
          await closeUp({ ...it, view }, tile, v.zoom ?? 1, join(OUT, 'variants', `${key}-${it.kind}-${v.name}.png`))
        }
      }
    }
  })
})

describe.skipIf(!ON)('matrix sweep', () => {
  it('measures every matrix plot over zoom and resize sweeps', { timeout: 3_600_000 }, async () => {
    mkdirSync(join(OUT, 'film'), { recursive: true })
    const results: SweepResult[] = []
    const films: string[] = []
    for (const { key, engine } of await studies()) {
      for (const it of itemsOf(key, engine)) {
        if (!ONLY.test(`${key}-${it.kind}`)) continue
        const sizes = sizesOf(it.item)
        for (const size of sizes.filter(z => SIZES.test(z.name))) {
          const zoomFrames: Frame[] = []
          for (let k = 0; k <= ZOOM_STEPS; k++) {
            const zoom = ZOOM_MIN + (k * (ZOOM_MAX - ZOOM_MIN)) / ZOOM_STEPS
            zoomFrames.push(measureFrame(it.view, size.width, size.height, zoom))
          }
          results.push(summarise(it, size, 'zoom', zoomFrames, f => `zoom ${f.zoom.toFixed(3)}`))
          const file = join(OUT, 'film', `${key}-${it.kind}-${size.name}.png`)
          await filmstrip(it, size, file)
          films.push(file)
        }
        // Resize from the tile's own size at each zoom: the width, then the height.
        const tile = sizes[0]
        for (const axis of ['width', 'height'] as const) {
          for (const zoom of RESIZE_ZOOMS) {
            const frames: Frame[] = []
            const base = tile[axis]
            for (let v = Math.round(base * RESIZE_FROM); v <= base * RESIZE_TO; v += RESIZE_STEP) {
              const w = axis === 'width' ? v : tile.width
              const h = axis === 'height' ? v : tile.height
              frames.push(measureFrame(it.view, w, h, zoom))
            }
            results.push(summarise(it, tile, `${axis[0]}@${zoom}`, frames, f => `${Math.round(f.width)}x${Math.round(f.height)}`))
          }
          const file = join(OUT, 'film', `${key}-${it.kind}-${axis}.png`)
          await resizeFilm(it, tile, axis, file)
          films.push(file)
        }
      }
    }
    writeFileSync(join(OUT, 'sweep.json'), JSON.stringify(results, null, 1))
    const report = `${notes.join('\n')}\n\n${table(results)}\n\nfilmstrips:\n${films.join('\n')}\n`
    writeFileSync(join(OUT, 'sweep.txt'), report)
    console.log(report)
  })
})

describe.skipIf(process.env.MATRIX_DEBUG === undefined)('matrix debug', () => {
  it('prints the fitted frame', { timeout: 600_000 }, async () => {
    const [study, kind, shape, zooms] = (process.env.MATRIX_DEBUG ?? '').split(':')
    const lines: string[] = []
    const log = (...a: unknown[]) => lines.push(a.map(String).join(' '))
    for (const { key, engine } of await studies()) {
      if (key !== study) continue
      for (const it of itemsOf(key, engine)) {
        if (it.kind !== kind) continue
        const [tile] = sizesOf(it.item)
        const [sw, sh] = shape.split('x').map(Number)
        for (const zoom of zooms.split(',').map(Number)) {
          const { width: w, height: h } = decideSize(tile.width * sw, tile.height * sh, zoom)
          const d = it.view.kit.decide(it.view.input, { width: w, height: h, text })
          if (isRefusal(d)) { log(zoom, 'refused'); continue }
          const layout = 'frame' in d ? (d.frame as FrameLayout) : null
          if (layout === null) continue
          const f = fitFrame(layout, w, h)
          const b = frameBoxes(layout, w, h)
          log(zoom, w, h, d.emitKey, 'cb', f.colorbar !== null, 'rows', f.rows?.cut, 'cols', f.columns?.cut, f.columns?.form, f.columns?.depth, 'left', f.left, 'top', f.top, 'data', Array.from(b.slice(BOX.DATA * BOX_STRIDE, BOX.DATA * BOX_STRIDE + 4)).map(Math.round))
        }
      }
    }
    writeFileSync(join(OUT, '..', 'debug.txt'), lines.join('\n'))
  })
})
