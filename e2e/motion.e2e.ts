import { test, expect, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { installMotionProbe } from './motionProbe.mjs'

/**
 * Motion check: what the board paints, frame by frame, while it zooms, pans,
 * resizes, drags and loads. Two boards (the demo the app opens with, and the
 * demo grown to 50 plots with every plot type), one run per project of
 * playwright.motion.config.ts (device scale factor and CPU slowdown).
 *
 * Every scenario is played from inside the page, one input per animation
 * frame, and sampled at the end of each frame (e2e/motionProbe.mjs). One
 * WebGL canvas draws the whole board; each plot has a mirror element over
 * the place it is drawn. Each scenario runs twice: a timing pass that reads
 * only boxes and styles (frame times, geometry, rest), then an ink pass that
 * also reads the board back under every visible mirror (drawn edges).
 * Reading the board back slows its frames, so all timing passes of a page
 * come before its first ink pass.
 *
 * The spec measures everything, prints one table per board and run, writes
 * the numbers as JSON, and only then fails with the list of thresholds broken.
 */

// Pass thresholds.
/** A mirror edge may stand this far from where the rest layout puts it, as a share of the sheet. */
const GEOMETRY_TOLERANCE = 0.01
/** Frames in which some visible mirror is off by more than GEOMETRY_TOLERANCE. */
const MAX_GEOMETRY_MISMATCH_FRAMES = 0
/** A drawn edge stepping against the zoom's direction by more than this, in device px, is a backward step. */
const BACKWARD_STEP_PX = 0.5
/** Backward steps in the slow zoom. */
const MAX_BACKWARD_STEPS = 0
/** Frame gaps counted as long, in ms. */
const LONG_FRAME_MS = 25
const VERY_LONG_FRAME_MS = 50
/** Frames over LONG_FRAME_MS at full CPU speed. */
const MAX_LONG_FRAMES_FULL_SPEED = 0
/** On a slowed CPU: the 95th percentile and the longest frame gap, in ms. */
const MAX_P95_FRAME_MS_SLOWED = 33
const MAX_FRAME_MS_SLOWED = 50
/** Board bitmap pixels per screen pixel at rest: 1, within the rounding of a measured box. */
const REST_BITMAP_RATIO = 1
const REST_BITMAP_RATIO_TOLERANCE = 0.0005
/** The largest step of a drawn edge after the motion has stopped, in device px. */
const MAX_SETTLE_SHIFT_PX = 0.5

/**
 * The browser's own frame gap with nothing to do, in ms: 60 Hz or faster.
 * On a low battery (seen under 20 % with Low Power Mode) or with the display
 * asleep the window is painted at 30 Hz and every frame time doubles; the
 * run is then not valid.
 */
const MAX_IDLE_FRAME_MS = 18

// The scenarios.
/** Where the wheel acts: a fixed point of the window, inside the board's frame. */
const POINT = { x: 900, y: 500 }
/** The camera's zoom per wheel pixel (WHEEL_RATE in src/lib/shared/camera/camera.svelte.ts); each zoom scenario checks the zoom it reached. */
const WHEEL_RATE = 0.002
/** Every scenario starts here: plots at 1:1. */
const HOME_ZOOM = 1
/** The first tile's distance from the frame's top left corner at home, in CSS px. */
const HOME_INSET = 60
/** Frames without input before the first one: the rest the motion is compared with. */
const LEAD_FRAMES = 3
const SLOW_ZOOM_TO = 0.5
/** About 6 s at 60 Hz. */
const SLOW_ZOOM_FRAMES = 360
const VIOLENT_ZOOM_TO = 0.3
/** Out and back in 24 frames: 400 ms at 60 Hz. */
const VIOLENT_ZOOM_FRAMES_EACH_WAY = 12
const PAN_FRAMES_EACH_WAY = 45
const PAN_STEP = { x: 8, y: 12 }
const HAND_FRAMES_EACH_WAY = 40
const HAND_STEP = { x: 4, y: 3 }
/** The large board's size. */
const LARGE_BOARD_PLOTS = 50
/** A drag keeps this far from the frame's edges: nearer, the board pans by itself. */
const EDGE_ROOM = 40

const RESULTS = 'node_modules/.motion.noindex/results'

type Row = number[]
interface Frame { t: number; z: number; busy: boolean; tiles: Row[] }
interface Recording { names: string[]; frames: Frame[]; inputFrames: number; settled: boolean }
type Input =
  | { type: 'wheel'; x: number; y: number; dx?: number; dy?: number; ctrl?: boolean }
  | { type: 'pointerdown' | 'pointermove' | 'pointerup'; x: number; y: number; target?: string }
  | null
interface Box { left: number; top: number; width: number; height: number }
interface Look {
  zoom: number
  x: number
  y: number
  frame: Box
  ratio: number
  tiles: { name: string; selected: boolean; tile: Box; header: Box }[]
}
interface RecordOptions { inputs?: Input[]; ink?: boolean; load?: boolean; maxSettleMs?: number }
interface MotionProbe {
  record(options?: RecordOptions): Promise<Recording>
  look(): Look
  dispatch(input: Input): void
  loaded: Promise<Recording>
}
declare global {
  interface Window {
    __motion: MotionProbe
    __savedWorkspace?: Blob
    showSaveFilePicker?: unknown
  }
}

/** A worst case: how far, and on which plot. */
interface Worst { value: number; tile: string; frame: number }
interface Measures {
  scenario: string
  frames: number
  /** The board's zoom: at the start, the smallest reached, at the end. */
  zoom: { start: number; min: number; end: number }
  /** False when the scenario did not run as designed (zoom not reached, board not back where it started). */
  ran: string | null
  geometry: { mismatchFrames: number; tilesChecked: number; worst: Worst; worstShare: string }
  frameMs: { over25: number; over50: number; median: number; p95: number; max: number }
  /** Null where the scenario has no trend to step against. */
  backward: { steps: number; worst: Worst; gated: boolean } | null
  rest: { settled: boolean; settleMs: number; settleShift: Worst | null; bitmapRatioOff: Worst }
  /** The ink pass's own frame gaps: how far reading the board back slowed it. */
  inkPassFrameMs: { p95: number; max: number } | null
}

// Column indices of a sampled tile row (see motionProbe.mjs).
const INDEX = 0, SHEET_LEFT = 1, SHEET_TOP = 2, SHEET_WIDTH = 3, SHEET_HEIGHT = 4
const MIRROR_LEFT = 5, MIRROR_TOP = 6, MIRROR_WIDTH = 7, MIRROR_HEIGHT = 8
const BITMAP_WIDTH = 9, BITMAP_HEIGHT = 10, INK = 11
const EDGES = ['left', 'right', 'top', 'bottom']

const none = (): Worst => ({ value: 0, tile: '', frame: -1 })
const round = (v: number, digits = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** digits) / 10 ** digits : v)

/** Mirror edges against sheet edges, in CSS px: left, top, right, bottom. */
function pads(row: Row): number[] {
  return [
    row[MIRROR_LEFT] - row[SHEET_LEFT],
    row[MIRROR_TOP] - row[SHEET_TOP],
    row[SHEET_LEFT] + row[SHEET_WIDTH] - row[MIRROR_LEFT] - row[MIRROR_WIDTH],
    row[SHEET_TOP] + row[SHEET_HEIGHT] - row[MIRROR_TOP] - row[MIRROR_HEIGHT],
  ]
}

const sameNumber = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b))
function sameFrame(a: Frame, b: Frame): boolean {
  if (!sameNumber(a.z, b.z) || a.tiles.length !== b.tiles.length) return false
  return a.tiles.every((row, i) => row.length === b.tiles[i].length && row.every((v, k) => sameNumber(v, b.tiles[i][k])))
}

/** Where a recording's measured part starts: at once, or for a load at the first frame the new board is up. */
function startOf(rec: Recording, load: boolean): number {
  if (!load) return 0
  let start = 0
  rec.frames.forEach((f, i) => {
    if (f.busy || f.tiles.length === 0) start = i + 1
  })
  return Math.min(start, rec.frames.length - 1)
}

/** The last frame that differs from the one before it, or `from` when none does. */
function lastChange(rec: Recording, from: number): number {
  for (let i = rec.frames.length - 1; i > from; i--) if (!sameFrame(rec.frames[i], rec.frames[i - 1])) return i
  return from
}

interface Scenario {
  name: string
  inputs: Input[]
  /** Frame ranges with one direction of zoom each: drawn edges are checked against the trend inside each. */
  phases: [number, number][]
  /** Backward steps break the check (the slow zoom); elsewhere they are reported. */
  gated: boolean
  load: boolean
  /** The zoom the scenario must reach, or null. */
  reaches: number | null
  /** The view must be back where it started. */
  returns: boolean
}

function analyse(scenario: Scenario, timing: Recording, ink: Recording | null, ratio: number): Measures {
  const { frames, names } = timing
  const start = startOf(timing, scenario.load)
  const last = frames[frames.length - 1]
  const motionEnd = scenario.load ? start : Math.min(frames.length - 1, Math.max(0, timing.inputFrames - 1))

  // Geometry: each tile's mirror against its sheet, compared with the same tile at rest.
  // The rest is the frame before the first input, else the last frame (a load has only that).
  const rest = new Map<number, { zoom: number; pads: number[] }>()
  for (const row of last.tiles) rest.set(row[INDEX], { zoom: last.z, pads: pads(row) })
  if (!scenario.load) for (const row of frames[0].tiles) rest.set(row[INDEX], { zoom: frames[0].z, pads: pads(row) })
  let mismatchFrames = 0
  let worstGeometry = none()
  let worstShare = ''
  for (let i = start; i < frames.length; i++) {
    let off = false
    for (const row of frames[i].tiles) {
      const at = rest.get(row[INDEX])
      if (!at) continue
      const scale = frames[i].z / at.zoom
      const now = pads(row)
      const size = [row[SHEET_WIDTH], row[SHEET_HEIGHT], row[SHEET_WIDTH], row[SHEET_HEIGHT]]
      const dev = Math.max(...now.map((pad, side) => Math.abs(pad - at.pads[side] * scale) / size[side]))
      if (dev > GEOMETRY_TOLERANCE) off = true
      if (dev > worstGeometry.value) {
        worstGeometry = { value: dev, tile: names[row[INDEX]], frame: i }
        const share = (mirror: number, sheet: number) => `${Math.round((mirror / sheet) * 100)} %`
        const expected = (sheet: number, a: number, b: number) => `${Math.round((1 - ((at.pads[a] + at.pads[b]) * scale) / sheet) * 100)} %`
        worstShare =
          `mirror ${share(row[MIRROR_WIDTH], row[SHEET_WIDTH])} x ${share(row[MIRROR_HEIGHT], row[SHEET_HEIGHT])} of the sheet, ` +
          `at rest ${expected(row[SHEET_WIDTH], 0, 2)} x ${expected(row[SHEET_HEIGHT], 1, 3)}`
      }
    }
    if (off) mismatchFrames++
  }

  // Frame times: gaps between animation frames.
  const gaps: number[] = []
  for (let i = start + 1; i < frames.length; i++) gaps.push(frames[i].t - frames[i - 1].t)
  const frameMs = gapStats(gaps)

  // Rest: board bitmap pixels per screen pixel in the last frame, across each mirror.
  let ratioOff = none()
  for (const row of last.tiles) {
    const off = Math.max(
      Math.abs(row[BITMAP_WIDTH] / (row[MIRROR_WIDTH] * ratio) - REST_BITMAP_RATIO),
      Math.abs(row[BITMAP_HEIGHT] / (row[MIRROR_HEIGHT] * ratio) - REST_BITMAP_RATIO)
    )
    if (off > ratioOff.value) ratioOff = { value: off, tile: names[row[INDEX]], frame: frames.length - 1 }
  }
  let settleMs = frames[lastChange(timing, motionEnd)].t - frames[motionEnd].t

  // Drawn edges, from the ink pass.
  let backward: Measures['backward'] = null
  let settleShift: Worst | null = null
  let inkPassFrameMs: Measures['inkPassFrameMs'] = null
  let settled = timing.settled
  if (ink) {
    const inkEnd = Math.min(ink.frames.length - 1, Math.max(0, ink.inputFrames - 1))
    settleMs = Math.max(settleMs, ink.frames[lastChange(ink, inkEnd)].t - ink.frames[inkEnd].t)
    settled = settled && ink.settled
    const inkGaps: number[] = []
    for (let i = 1; i < ink.frames.length; i++) inkGaps.push(ink.frames[i].t - ink.frames[i - 1].t)
    const stats = gapStats(inkGaps)
    inkPassFrameMs = { p95: stats.p95, max: stats.max }

    // Each tile's edges by frame.
    const series = new Map<number, Map<number, Row>>()
    ink.frames.forEach((frame, i) => {
      for (const row of frame.tiles) {
        let of = series.get(row[INDEX])
        if (!of) series.set(row[INDEX], (of = new Map()))
        of.set(i, row)
      }
    })
    const step = (of: Map<number, Row>, i: number, edge: number): number => {
      const a = of.get(i - 1)
      const b = of.get(i)
      if (!a || !b) return NaN
      return (b[INK + edge] - a[INK + edge]) * ratio
    }
    if (scenario.phases.length > 0) {
      let steps = 0
      let worst = none()
      for (const [tile, of] of series) {
        for (const [from, to] of scenario.phases) {
          for (let edge = 0; edge < 4; edge++) {
            let first = NaN
            let final = NaN
            for (let i = from; i <= to; i++) {
              const v = of.get(i)?.[INK + edge] ?? NaN
              if (!Number.isFinite(v)) continue
              if (Number.isNaN(first)) first = v
              final = v
            }
            const trend = Math.sign(final - first)
            for (let i = from + 1; i <= to; i++) {
              const d = step(of, i, edge)
              if (!Number.isFinite(d) || Math.abs(d) <= BACKWARD_STEP_PX || Math.sign(d) === trend) continue
              steps++
              if (Math.abs(d) > worst.value) worst = { value: Math.abs(d), tile: `${ink.names[tile]} ${EDGES[edge]}`, frame: i }
            }
          }
        }
      }
      backward = { steps, worst, gated: scenario.gated }
    }
    settleShift = none()
    for (const [tile, of] of series) {
      for (let i = inkEnd + 1; i < ink.frames.length; i++) {
        for (let edge = 0; edge < 4; edge++) {
          const d = Math.abs(step(of, i, edge))
          if (Number.isFinite(d) && d > settleShift.value) settleShift = { value: d, tile: `${ink.names[tile]} ${EDGES[edge]}`, frame: i }
        }
      }
    }
  }

  const zooms = frames.slice(start).map(f => f.z).filter(Number.isFinite)
  const zoom = { start: zooms[0], min: Math.min(...zooms), end: last.z }
  let ran: string | null = null
  if (scenario.reaches !== null && Math.abs(zoom.min - scenario.reaches) > 0.005) ran = `zoom reached ${round(zoom.min, 3)}, not ${scenario.reaches}`
  if (scenario.returns) {
    const before = new Map(frames[0].tiles.map(row => [row[INDEX], row]))
    const moved = Math.max(
      Math.abs(last.z - frames[0].z) * 1000,
      ...last.tiles.map(row => {
        const was = before.get(row[INDEX])
        return was ? Math.max(...[SHEET_LEFT, SHEET_TOP, SHEET_WIDTH, SHEET_HEIGHT].map(k => Math.abs(row[k] - was[k]))) : 0
      })
    )
    if (moved > 1) ran = `the board did not return to where it started (off by ${round(moved)} px)`
  }

  return {
    scenario: scenario.name,
    frames: frames.length - start,
    zoom,
    ran,
    geometry: { mismatchFrames, tilesChecked: rest.size, worst: worstGeometry, worstShare },
    frameMs,
    backward,
    rest: { settled, settleMs, settleShift, bitmapRatioOff: ratioOff },
    inkPassFrameMs,
  }
}

function gapStats(gaps: number[]): Measures['frameMs'] {
  const sorted = [...gaps].sort((a, b) => a - b)
  const at = (share: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0)
  return {
    over25: gaps.filter(g => g > LONG_FRAME_MS).length,
    over50: gaps.filter(g => g > VERY_LONG_FRAME_MS).length,
    median: at(0.5),
    p95: at(0.95),
    max: sorted.length ? sorted[sorted.length - 1] : 0,
  }
}

/** The thresholds a scenario breaks, each as one line. */
function broken(m: Measures, cpu: number): string[] {
  const out: string[] = []
  const say = (text: string) => out.push(`${m.scenario}: ${text}`)
  if (m.ran) say(`did not run as designed: ${m.ran}`)
  if (m.geometry.mismatchFrames > MAX_GEOMETRY_MISMATCH_FRAMES)
    say(`geometry: ${m.geometry.mismatchFrames} frames with a mirror off its sheet by over ${GEOMETRY_TOLERANCE * 100} % (worst ${round(m.geometry.worst.value * 100, 1)} % of the sheet, ${m.geometry.worst.tile}, frame ${m.geometry.worst.frame}: ${m.geometry.worstShare})`)
  if (m.backward?.gated && m.backward.steps > MAX_BACKWARD_STEPS)
    say(`backward steps: ${m.backward.steps} over ${BACKWARD_STEP_PX} device px (largest ${round(m.backward.worst.value)} px, ${m.backward.worst.tile}, frame ${m.backward.worst.frame})`)
  if (cpu === 1) {
    if (m.frameMs.over25 > MAX_LONG_FRAMES_FULL_SPEED)
      say(`frame times: ${m.frameMs.over25} frames over ${LONG_FRAME_MS} ms (${m.frameMs.over50} over ${VERY_LONG_FRAME_MS} ms, longest ${round(m.frameMs.max, 1)} ms)`)
  } else {
    if (m.frameMs.p95 > MAX_P95_FRAME_MS_SLOWED) say(`frame times: p95 ${round(m.frameMs.p95, 1)} ms, over ${MAX_P95_FRAME_MS_SLOWED} ms`)
    if (m.frameMs.max > MAX_FRAME_MS_SLOWED) say(`frame times: longest ${round(m.frameMs.max, 1)} ms, over ${MAX_FRAME_MS_SLOWED} ms`)
  }
  if (!m.rest.settled) say('rest: the board was still changing when the recording ended')
  if (m.rest.bitmapRatioOff.value > REST_BITMAP_RATIO_TOLERANCE)
    say(`rest: bitmap pixels per screen pixel ${round(REST_BITMAP_RATIO + m.rest.bitmapRatioOff.value, 4)} or its inverse, not ${REST_BITMAP_RATIO} (${m.rest.bitmapRatioOff.tile}, zoom ${round(m.zoom.end, 3)})`)
  if (m.rest.settleShift && m.rest.settleShift.value > MAX_SETTLE_SHIFT_PX)
    say(`settle: a drawn edge moved ${round(m.rest.settleShift.value)} device px after the motion stopped (${m.rest.settleShift.tile})`)
  return out
}

function table(title: string, rows: Measures[]): string {
  const head = ['scenario', 'frames', 'zoom', 'geom', 'worst %', 'back', 'max px', '>25ms', '>50ms', 'p95', 'max', 'settle ms', 'shift px', 'ratio off', 'ink p95']
  const body = rows.map(m => [
    m.scenario,
    String(m.frames),
    `${round(m.zoom.start)}>${round(m.zoom.min)}>${round(m.zoom.end)}`,
    String(m.geometry.mismatchFrames),
    String(round(m.geometry.worst.value * 100, 1)),
    m.backward ? `${m.backward.steps}${m.backward.gated ? '' : '*'}` : '-',
    m.backward ? String(round(m.backward.worst.value)) : '-',
    String(m.frameMs.over25),
    String(m.frameMs.over50),
    String(round(m.frameMs.p95, 1)),
    String(round(m.frameMs.max, 1)),
    `${Math.round(m.rest.settleMs)}${m.rest.settled ? '' : '+'}`,
    m.rest.settleShift ? String(round(m.rest.settleShift.value)) : '-',
    String(round(m.rest.bitmapRatioOff.value, 4)),
    m.inkPassFrameMs ? String(round(m.inkPassFrameMs.p95, 1)) : '-',
  ])
  const widths = head.map((h, i) => Math.max(h.length, ...body.map(r => r[i].length)))
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ')
  return [
    title,
    line(head),
    ...body.map(line),
    'geom: frames with a plot mirror off its sheet; worst %: of the sheet. back: drawn edge steps against the zoom over 0.5 device px (* reported, not gated).',
    'ratio off: board bitmap pixels per screen pixel at rest, distance from 1. ink p95: frame gap of the ink pass, which reads the board back (its edges are valid, its pace is slower).',
    'settle ms: last change after the last input (+ never rested). shift px: largest edge step while settling, device px.',
  ].join('\n')
}

// Driving the page.

async function studyIdle(page: Page) {
  await expect(page.locator('[data-study]')).toHaveAttribute('aria-busy', 'false', { timeout: 120_000 })
}

const look = (page: Page) => page.evaluate(() => window.__motion.look())
const record = (page: Page, options: RecordOptions) => page.evaluate(o => window.__motion.record(o), options)
const lead = (): Input[] => Array.from({ length: LEAD_FRAMES }, () => null)
const zoomStep = (dy: number): Input => ({ type: 'wheel', ...POINT, dy, ctrl: true })

/**
 * The view every scenario starts from, at rest: HOME_ZOOM, with the board's
 * first tile HOME_INSET inside the frame's top left corner, so that tile lies
 * whole in view. The first call finds that view; later calls return to it.
 */
async function goHome(page: Page, home: Look | null): Promise<Look> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = await look(page)
    let input: Input = null
    if (Math.abs(now.zoom - HOME_ZOOM) > 1e-9) {
      input = zoomStep(Math.log(now.zoom / HOME_ZOOM) / WHEEL_RATE)
    } else {
      const first = now.tiles.length > 0 ? now.tiles[0].tile : null
      const off = home
        ? { x: now.x - home.x, y: now.y - home.y }
        : first
          ? { x: first.left - now.frame.left - HOME_INSET, y: first.top - now.frame.top - HOME_INSET }
          : { x: 0, y: 0 }
      // The board's origin sits on a whole device pixel: under one, it is home.
      const near = home ? 0.01 : 1
      if (Math.abs(off.x) > near || Math.abs(off.y) > near) input = { type: 'wheel', ...POINT, dx: off.x, dy: off.y }
    }
    if (!input) return now
    await record(page, { inputs: [input] })
  }
  return look(page)
}

/** The scenarios; the pan heads `toward` (1 or -1 on each axis), the hand scenarios need the selected tile's two grips. */
function scenarios(toward: { x: number; y: number }, hand: { header: { x: number; y: number }; corner: { x: number; y: number } } | null): Scenario[] {
  const slow = Math.log(HOME_ZOOM / SLOW_ZOOM_TO) / WHEEL_RATE / SLOW_ZOOM_FRAMES
  const violent = Math.log(HOME_ZOOM / VIOLENT_ZOOM_TO) / WHEEL_RATE / VIOLENT_ZOOM_FRAMES_EACH_WAY
  const each = <T,>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i))
  const list: Scenario[] = [
    {
      name: 'slow zoom',
      inputs: [...lead(), ...each(SLOW_ZOOM_FRAMES, () => zoomStep(slow))],
      phases: [[LEAD_FRAMES, LEAD_FRAMES + SLOW_ZOOM_FRAMES - 1]],
      gated: true,
      load: false,
      reaches: SLOW_ZOOM_TO,
      returns: false,
    },
    {
      name: 'violent zoom',
      inputs: [...lead(), ...each(VIOLENT_ZOOM_FRAMES_EACH_WAY, () => zoomStep(violent)), ...each(VIOLENT_ZOOM_FRAMES_EACH_WAY, () => zoomStep(-violent))],
      phases: [
        [LEAD_FRAMES, LEAD_FRAMES + VIOLENT_ZOOM_FRAMES_EACH_WAY - 1],
        [LEAD_FRAMES + VIOLENT_ZOOM_FRAMES_EACH_WAY - 1, LEAD_FRAMES + 2 * VIOLENT_ZOOM_FRAMES_EACH_WAY - 1],
      ],
      gated: false,
      load: false,
      reaches: VIOLENT_ZOOM_TO,
      returns: true,
    },
    {
      name: 'pan',
      inputs: [
        ...lead(),
        ...each(PAN_FRAMES_EACH_WAY, (): Input => ({ type: 'wheel', ...POINT, dx: toward.x * PAN_STEP.x, dy: toward.y * PAN_STEP.y })),
        ...each(PAN_FRAMES_EACH_WAY, (): Input => ({ type: 'wheel', ...POINT, dx: -toward.x * PAN_STEP.x, dy: -toward.y * PAN_STEP.y })),
      ],
      // No zoom: any step of a drawn edge against its sheet is counted.
      phases: [[LEAD_FRAMES, LEAD_FRAMES + 2 * PAN_FRAMES_EACH_WAY - 1]],
      gated: false,
      load: false,
      reaches: null,
      returns: true,
    },
  ]
  if (!hand) return list
  const path = (from: { x: number; y: number }, sign: number, target?: string): Input[] => [
    ...lead(),
    { type: 'pointerdown', ...from, target },
    ...each(HAND_FRAMES_EACH_WAY, (i): Input => ({ type: 'pointermove', x: from.x + sign * HAND_STEP.x * (i + 1), y: from.y + sign * HAND_STEP.y * (i + 1) })),
    ...each(HAND_FRAMES_EACH_WAY, (i): Input => ({
      type: 'pointermove',
      x: from.x + sign * HAND_STEP.x * (HAND_FRAMES_EACH_WAY - 1 - i),
      y: from.y + sign * HAND_STEP.y * (HAND_FRAMES_EACH_WAY - 1 - i),
    })),
    { type: 'pointerup', ...from },
  ]
  list.push(
    // The bottom right corner pulled into the tile and back out.
    { name: 'resize', inputs: path(hand.corner, -1, '.corner-handle.bottom-right'), phases: [], gated: false, load: false, reaches: null, returns: true },
    // The tile carried by its header, away and back.
    { name: 'drag', inputs: path(hand.header, 1), phases: [[LEAD_FRAMES, LEAD_FRAMES + 2 * HAND_FRAMES_EACH_WAY + 1]], gated: false, load: false, reaches: null, returns: true }
  )
  return list
}

/** The first tile that lies whole inside the frame, with room around the hand's path: the one resized and dragged. */
function tileInHand(view: Look) {
  const { frame } = view
  const inside = (x: number, y: number) =>
    x > frame.left + EDGE_ROOM && x < frame.left + frame.width - EDGE_ROOM && y > frame.top + EDGE_ROOM && y < frame.top + frame.height - EDGE_ROOM
  const reach = { x: HAND_STEP.x * HAND_FRAMES_EACH_WAY, y: HAND_STEP.y * HAND_FRAMES_EACH_WAY }
  return (
    view.tiles.find(({ tile, header }) => {
      const grip = { x: header.left + 40, y: header.top + header.height / 2 }
      return inside(tile.left, tile.top) && inside(tile.left + tile.width, tile.top + tile.height) && inside(grip.x + reach.x, grip.y + reach.y)
    }) ?? null
  )
}

/** Plots added through the Add plot menu, each type in turn, until the board holds `count`. Returns the menu's plot types. */
async function growBoard(page: Page, count: number): Promise<string[]> {
  const add = page.getByRole('button', { name: /^Add plot/ })
  await add.click()
  const types = await page.locator('[role="menuitem"][data-label]').evaluateAll(items => items.map(item => item.getAttribute('data-label') ?? ''))
  await page.keyboard.press('Escape')
  const tiles = page.locator('.grid-item')
  for (let i = 0, have = await tiles.count(); have < count; i++, have++) {
    await add.click()
    await page.locator(`[role="menuitem"][data-label="${types[i % types.length]}"]`).click()
    await expect(tiles).toHaveCount(have + 1)
    await page.keyboard.press('Escape')
  }
  return types
}

/** The workspace as the file Save writes, base64. The page's save picker is the init script's stand-in. */
async function savedWorkspace(page: Page): Promise<string> {
  await page.keyboard.press('ControlOrMeta+s')
  await page.waitForFunction(() => window.__savedWorkspace !== undefined, undefined, { timeout: 60_000 })
  return page.evaluate(async () => {
    const blob = window.__savedWorkspace
    if (!blob) return ''
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
  })
}

/** Starts a load recording, then drops the workspace file on the board like a user's file. */
function loadWorkspace(page: Page, base64: string): Promise<Recording> {
  return page.evaluate(file => {
    const recording = window.__motion.record({ load: true })
    const bytes = Uint8Array.from(atob(file), c => c.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'motion-board.gazeplotter'))
    const target = document.querySelector('.workspace-container')
    if (!target) throw new Error('No workspace to drop on')
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
    return recording
  }, base64)
}

const LOAD: Scenario = { name: 'load', inputs: [], phases: [], gated: false, load: true, reaches: null, returns: false }

for (const board of ['demo', 'large'] as const) {
  test(`motion on the ${board} board`, async ({ browser }, info) => {
    const cpu = Number(info.project.metadata.cpu ?? 1)
    const context = await browser.newContext(info.project.use)
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.addInitScript(installMotionProbe)
    await page.addInitScript(() => {
      // Save goes to memory instead of a file picker.
      window.showSaveFilePicker = async (options: { suggestedName?: string }) => ({
        name: options.suggestedName ?? 'motion-board.gazeplotter',
        createWritable: async () => ({
          write: async (content: BlobPart) => void (window.__savedWorkspace = new Blob([content])),
          close: async () => {},
          abort: async () => {},
        }),
        getFile: async () => new File([window.__savedWorkspace ?? new Blob()], 'motion-board.gazeplotter'),
      })
    })
    const devtools = await context.newCDPSession(page)
    const slow = (rate: number) => devtools.send('Emulation.setCPUThrottlingRate', { rate })

    // The large board is built and saved at full speed, then loaded like any workspace file.
    let types: string[] = []
    let file = ''
    if (board === 'large') {
      await page.goto('/')
      await studyIdle(page)
      await page.evaluate(() => window.__motion.loaded)
      types = await growBoard(page, LARGE_BOARD_PLOTS)
      file = await savedWorkspace(page)
    }

    // Load: the demo as the app opens, the large board from its file.
    await slow(cpu)
    await page.goto('/')
    let loaded = await page.evaluate(() => window.__motion.loaded)
    await studyIdle(page)
    if (board === 'large') loaded = await loadWorkspace(page, file)
    const opened = await look(page)
    const ratio = opened.ratio
    const results: Measures[] = [analyse(LOAD, loaded, null, ratio)]

    const home = await goHome(page, null)
    const inHand = tileInHand(home)
    const idle = await record(page, { inputs: Array.from({ length: 60 }, () => null) })
    const clock = gapStats(idle.frames.slice(1).map((f, i) => f.t - idle.frames[i].t)).median
    // The pan heads for the middle of the board, away from the wall that stops the camera at the board's edge.
    const middle = (side: 'left' | 'top', size: 'width' | 'height') => {
      const starts = home.tiles.map(t => t.tile[side])
      const ends = home.tiles.map(t => t.tile[side] + t.tile[size])
      return (Math.min(...starts) + Math.max(...ends)) / 2 > home.frame[side] + home.frame[size] / 2 ? 1 : -1
    }
    const toward = { x: middle('left', 'width'), y: middle('top', 'height') }

    /** Selects the tile in hand (its corner grips show) and gives the hand's two starting points, read once the board rests. */
    const takeInHand = async () => {
      const grip = (header: Box) => ({ x: header.left + 40, y: header.top + header.height / 2 })
      const before = (await look(page)).tiles.find(t => t.name === inHand?.name)
      if (!before) return null
      const press = grip(before.header)
      await page.mouse.click(press.x, press.y)
      const corner = page.locator('.corner-handle.bottom-right')
      await expect(corner).toBeVisible()
      await record(page, {})
      const selected = (await look(page)).tiles.find(t => t.selected)
      const box = await corner.boundingBox()
      if (!selected || selected.name !== before.name || !box) return null
      return { header: grip(selected.header), corner: { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
    }
    const letGo = async () => {
      await page.keyboard.press('Escape')
      // Off the page: a pointer resting on the panel or on a plot would hover it.
      await page.mouse.move(-50, -50)
      await record(page, {})
    }

    // Every timing pass first, then every ink pass (see the head of this file).
    const timings = new Map<string, Recording>()
    const unrun = new Set<string>()
    let plan: Scenario[] = []
    for (const ink of [false, true]) {
      for (const name of ['slow zoom', 'violent zoom', 'pan', 'resize', 'drag']) {
        await goHome(page, home)
        const byHand = name === 'resize' || name === 'drag'
        const hand = byHand ? await takeInHand() : null
        const scenario = scenarios(toward, hand).find(s => s.name === name)
        if (byHand && !hand) unrun.add(name)
        if (scenario) {
          const recording = await record(page, { inputs: scenario.inputs, ink })
          if (!ink) {
            timings.set(name, recording)
            plan.push(scenario)
          } else {
            const timing = timings.get(name)
            if (timing) results.push(analyse(scenario, timing, recording, ratio))
          }
        }
        if (byHand) await letGo()
      }
    }
    plan = plan.filter(s => !results.some(m => m.scenario === s.name))
    await context.close()

    const run = info.project.name
    const title = `${board} board, ${opened.tiles.length} plots, run ${run} (device scale factor ${ratio}, CPU ${cpu}x), opened at zoom ${round(opened.zoom, 3)}, idle frame ${round(clock, 1)} ms, tile in hand: ${inHand?.name ?? 'none'}`
    const failures = results.flatMap(m => broken(m, cpu))
    if (clock > MAX_IDLE_FRAME_MS)
      failures.unshift(`frame clock: an idle frame takes ${round(clock, 1)} ms, over ${MAX_IDLE_FRAME_MS} ms. The machine is saving power (low battery, display asleep) or the window is throttled: no frame time of this run is valid`)
    if (!inHand) failures.push('resize, drag: not run, no tile lies whole inside the frame at the home zoom')
    else for (const name of unrun) failures.push(`${name}: not run in one pass, the tile could not be selected`)
    for (const s of plan) failures.push(`${s.name}: no ink pass`)
    for (const error of errors) failures.push(`page error: ${error}`)
    if (board === 'large') {
      const missing = types.filter(type => !opened.tiles.some(t => t.name.startsWith(`${type} #`)))
      if (missing.length > 0) failures.push(`board: no ${missing.join(', ')}`)
      if (opened.tiles.length !== LARGE_BOARD_PLOTS) failures.push(`board: ${opened.tiles.length} plots, not ${LARGE_BOARD_PLOTS}`)
    }
    const text = table(title, results)
    console.log(`\n${text}\n${failures.length ? `Thresholds broken (${failures.length}):\n  ${failures.join('\n  ')}` : 'Every threshold holds.'}\n`)
    mkdirSync(RESULTS, { recursive: true })
    writeFileSync(
      `${RESULTS}/${run}-${board}.json`,
      JSON.stringify(
        {
          board,
          run,
          plots: opened.tiles.length,
          plotTypes: types,
          deviceScaleFactor: ratio,
          cpu,
          headless: process.env.MOTION_HEADLESS === '1',
          openedAtZoom: opened.zoom,
          idleFrameMs: clock,
          tileInHand: inHand?.name ?? null,
          thresholds: {
            GEOMETRY_TOLERANCE, MAX_GEOMETRY_MISMATCH_FRAMES, BACKWARD_STEP_PX, MAX_BACKWARD_STEPS, LONG_FRAME_MS, VERY_LONG_FRAME_MS,
            MAX_LONG_FRAMES_FULL_SPEED, MAX_P95_FRAME_MS_SLOWED, MAX_FRAME_MS_SLOWED, REST_BITMAP_RATIO, REST_BITMAP_RATIO_TOLERANCE, MAX_SETTLE_SHIFT_PX, MAX_IDLE_FRAME_MS,
          },
          scenarios: results,
          failures,
        },
        null,
        2
      )
    )
    writeFileSync(`${RESULTS}/${run}-${board}.txt`, text)
    expect(failures, `Thresholds broken:\n${failures.join('\n')}`).toEqual([])
  })
}

/**
 * The check checked: one plot mirror is shrunk for exactly one frame, and the
 * geometry measure must report exactly one frame, on that plot. A sampler
 * that reads before the frame is laid out, or a measure that averages, fails here.
 */
test('the check sees a mirror off its sheet for one frame', async ({ browser }, info) => {
  const context = await browser.newContext(info.project.use)
  const page = await context.newPage()
  await page.addInitScript(installMotionProbe)
  await page.goto('/')
  await page.evaluate(() => window.__motion.loaded)
  const still: Scenario = { name: 'one frame fault', inputs: Array.from({ length: 12 }, () => null), phases: [], gated: false, load: false, reaches: null, returns: false }
  const recording = await page.evaluate(inputs => {
    const mirror = document.querySelector<HTMLElement>('.grid-item .plot-mirror')
    if (!mirror) throw new Error('No plot mirror')
    const before = mirror.style.transform
    let frame = 0
    const step = () => {
      frame++
      if (frame === 5) mirror.style.transform = 'scale(0.86)'
      if (frame === 6) mirror.style.transform = before
      if (frame < 6) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
    return window.__motion.record({ inputs })
  }, still.inputs)
  const ratio = (await look(page)).ratio
  await context.close()
  const measures = analyse(still, recording, null, ratio)
  expect(measures.geometry.mismatchFrames, measures.geometry.worstShare).toBe(1)
  expect(measures.geometry.worst.value).toBeGreaterThan(0.05)
})
