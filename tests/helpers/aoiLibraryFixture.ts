import type { ScreenLane } from '$lib/data/library/ownScreens'
import type { KitSelection } from '$lib/prepare/kit/libraryData'
import type { PrepareHistory, StepFocus, StepLibrary, TakenStep } from '$lib/data/library/stepLog'
import { stepTitle } from '$lib/workspace/commands/historyRouter.svelte'
import type { OutlineShape } from '$lib/data/types'
import type { Track } from '$lib/data/hits/types'
import { nameKey, writtenName } from '$lib/data/parts/table'
import { applyChange, changeOf, isShownAt, shapeAt, stillTrack, trackOf } from '$lib/data/aois/outlines'
import { REFUSE } from '$lib/data/library/words'
import { boundsOf, containsPoint } from '$lib/data/aois/shape'
import { box } from './outlines'
import { defaultColor } from '$lib/data/library/format'
import { renameByPattern } from '$lib/data/library/namedItems'
import { AOI_WORDS, aoiJoinNote, AoiRows, EffectBuilder, planCommand, type Plan, type Study } from '$lib/data/library/commands'
import type { Hit } from '$lib/data/aois/reach'
import { FixationTable } from '$lib/data/library/fixationTable'
import {
  type AoiNumbers,
  type AoiRowNumbers,
  type CountBy,
  type Focus,
  type LibraryAoi,
  type LibraryCommand,
  type LibraryData,
  type LibraryPart,
  type LibraryStimulus,
  type NumbersScope,
  type Outcome,
  type PlanCommand,
  type StimulusHits,
  type StimulusId,
} from '$lib/prepare/aoi-library/libraryData'

/**
 * An in-memory LibraryData at a realistic density, for the tests; the app
 * never uses it. 30 stimuli: 27 shelf pictures, one
 * stimulus without a picture, a 45 s screen video and Shelf 29, a picture
 * whose recordings carry no gaze X and Y (only the export's marks count
 * there). `createFixture(false)` is the variant without gaze X and Y in
 * the whole file. 23 AOIs: 20 from an
 * export (one of them, Logo, joins three file names), 3 drawn (one moving
 * on the video). 30 participants; on Shelf 11 two of them have fixations
 * without a gaze position. A fixation counts in every AOI that covers it,
 * like the data layer: on a picture where its point is, on video in any
 * frame of [t0, t1) where the outline is shown. Every command is one undo
 * step.
 */

// ── Seeded randomness ───────────────────────────────────────────────────────

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gauss(r: () => number): number {
  return Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r())
}

// ── The study ───────────────────────────────────────────────────────────────

const PARTICIPANTS = 30
const SHELVES = 27
const INTRO = 27
const VIDEO = 28
/** A shelf picture whose recordings carry no gaze X and Y: only the export's marks count there. */
const NO_GAZE = 29
const PICTURE = { width: 1280, height: 800 }
const SCREEN = { width: 1280, height: 720 }
const VIDEO_US = 45_000_000
const FRAME_US = 40_000
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
const PRODUCT_TINTS = ['#f6c7a1', '#bfe3c8', '#c6d4f5', '#f5e3a3', '#e5c7ef', '#bde7ec', '#f2c4c4', '#d9e4b5']

const rect = (cx: number, cy: number, width: number, height: number): OutlineShape => box(cx, cy, width, height)

/** Where things really are on one shelf picture: what the export's hits came from. */
interface Item {
  part: string
  shape: OutlineShape
  weight: number
}

function shelfLayout(stimulus: number): Item[] {
  const r = rng(1000 + stimulus)
  const j = () => (r() - 0.5) * 24
  const items: Item[] = [
    { part: 'Header banner', shape: rect(560, 52, 1060, 64), weight: 1 },
    { part: logoFileName(stimulus), shape: rect(118 + j(), 140, 160, 70), weight: 1.4 },
    { part: 'Shelf label', shape: rect(930 + j(), 140, 170, 40), weight: 0.6 },
  ]
  LETTERS.forEach((letter, i) => {
    const cx = 130 + (i % 4) * 230 + j()
    const cy = i < 4 ? 300 : 570
    items.push({ part: `Product ${letter}`, shape: rect(cx, cy, 190, 160), weight: 1.6 })
    items.push({ part: `Price ${letter}`, shape: rect(cx, cy + 112, 110, 36), weight: 0.7 })
  })
  if (stimulus < 12) items.push({ part: 'Women faces', shape: rect(1120, 400, 230, 420), weight: 1.8 })
  return items
}

function logoFileName(stimulus: number): string {
  if (stimulus >= 10 && stimulus < 20) return 'logo'
  if (stimulus >= 20 && stimulus < SHELVES) return 'Logo_1'
  return 'Logo'
}

const CART = rect(1120, 740, 210, 62)
const PROMO: OutlineShape = {
  kind: 'polygon',
  angle: 0,
  points: [760, 690, 840, 670, 880, 720, 840, 770, 760, 760],
}
const VIDEO_LOGO = rect(120, 60, 170, 64)

/** The video's popup, as recorded: it slides in, crosses and hides for a while. */
function popupParts(): Track[] {
  const key = (timeUs: number, cx: number, cy: number) => ({
    timeUs,
    shape: rect(cx, cy, 300, 180),
    interpolation: 'linear' as const,
    source: 0,
  })
  return [trackOf([key(2_000_000, 300, 420), key(10_000_000, 700, 360), key(18_000_000, 980, 300)], [30_000_000, 36_000_000])]
}

function popupTruth(timeUs: number): OutlineShape | null {
  const [part] = popupParts()
  return isShownAt(part.hidden, timeUs) ? shapeAt(part, timeUs) : null
}

interface Fixation {
  key: number
  stimulus: number
  participant: number
  x: number
  y: number
  t0Us: number
  t1Us: number
  /** The export's hit for it, or null. */
  part: string | null
  /** False: the recording gives no gaze position (x and y are not numbers). */
  gaze: boolean
}

function makeFixations(gaze: boolean): Fixation[][] {
  const out: Fixation[][] = []
  let key = 0
  const shelf = (s: number) => {
    const r = rng(77 + s)
    const items = shelfLayout(s)
    const total = items.reduce((sum, item) => sum + item.weight, 0)
    const list: Fixation[] = []
    for (let p = 0; p < PARTICIPANTS; p++) {
      if ((p + s) % 10 === 9 && p > 26) continue
      let t = 0
      const n = 10 + Math.floor(r() * 9)
      for (let k = 0; k < n; k++) {
        let x: number
        let y: number
        if (r() < 0.16) {
          x = r() * (PICTURE.width + 120) - 60
          y = r() * (PICTURE.height + 80) - 40
        } else {
          let pick = r() * total
          let item = items[0]
          for (const it of items) {
            pick -= it.weight
            if (pick <= 0) {
              item = it
              break
            }
          }
          const b = boundsOf(item.shape)
          x = (b.left + b.right) / 2 + gauss(r) * (b.right - b.left) * 0.32
          y = (b.top + b.bottom) / 2 + gauss(r) * (b.bottom - b.top) * 0.32
        }
        const dur = 140_000 + Math.floor(r() * 320_000)
        const hit = items.find(it => containsPoint(it.shape, x, y))
        // Shelf 11: participants 3 and 17 lost tracking for a few fixations; the export still marks them.
        const gaze = !(s === 10 && (p === 3 || p === 17) && k % 4 === 1)
        list.push({ key: key++, stimulus: s, participant: p, x: gaze ? x : NaN, y: gaze ? y : NaN, t0Us: t, t1Us: t + dur, part: hit ? hit.part : null, gaze })
        t += dur + 30_000
      }
    }
    out.push(list)
  }
  for (let s = 0; s < SHELVES; s++) shelf(s)
  // The stimulus without a picture: the export still says where they looked.
  {
    const r = rng(4242)
    const list: Fixation[] = []
    for (let p = 0; p < PARTICIPANTS; p++) {
      let t = 0
      for (let k = 0; k < 6; k++) {
        const dur = 180_000 + Math.floor(r() * 250_000)
        list.push({ key: key++, stimulus: INTRO, participant: p, x: r() * 1000, y: r() * 600, t0Us: t, t1Us: t + dur, part: r() < 0.3 ? 'Logo' : null, gaze: true })
        t += dur + 40_000
      }
    }
    out.push(list)
  }
  // The video.
  {
    const r = rng(9001)
    const list: Fixation[] = []
    for (let p = 0; p < PARTICIPANTS; p++) {
      let t = Math.floor(r() * 200_000)
      while (t < VIDEO_US - 300_000) {
        const dur = 160_000 + Math.floor(r() * 300_000)
        const mid = t + dur / 2
        const popup = popupTruth(mid)
        const roll = r()
        let x: number
        let y: number
        if (popup && roll < 0.45) {
          const b = boundsOf(popup)
          x = (b.left + b.right) / 2 + gauss(r) * 70
          y = (b.top + b.bottom) / 2 + gauss(r) * 45
        } else if (roll < 0.6) {
          x = 120 + gauss(r) * 50
          y = 60 + gauss(r) * 22
        } else {
          x = r() * SCREEN.width
          y = r() * SCREEN.height
        }
        list.push({
          key: key++,
          stimulus: VIDEO,
          participant: p,
          x,
          y,
          t0Us: t,
          t1Us: t + dur,
          part: containsPoint(VIDEO_LOGO, x, y) ? 'Logo' : null,
          gaze: true,
        })
        t += dur + 40_000 + Math.floor(r() * 60_000)
      }
    }
    out.push(list)
  }
  shelf(NO_GAZE)
  // No gaze X and Y: the export still marks the AOIs it hit, from positions the file does not carry.
  const blind = (f: Fixation): Fixation => ({ ...f, x: NaN, y: NaN, gaze: false })
  out[NO_GAZE] = out[NO_GAZE].map(blind)
  return gaze ? out : out.map(list => list.map(blind))
}

// ── Pictures ────────────────────────────────────────────────────────────────

function shelfSvg(stimulus: number): string {
  const items = shelfLayout(stimulus)
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PICTURE.width}" height="${PICTURE.height}" viewBox="0 0 ${PICTURE.width} ${PICTURE.height}">`,
    `<rect width="100%" height="100%" fill="#efe8dc"/>`,
    `<rect x="0" y="392" width="1010" height="14" fill="#b08a63"/>`,
    `<rect x="0" y="662" width="1010" height="14" fill="#b08a63"/>`,
  ]
  for (const item of items) {
    const { left: x, top: y, right, bottom } = boundsOf(item.shape)
    const w = right - x
    const h = bottom - y
    const cx = x + w / 2
    const cy = y + h / 2
    const name = item.part
    if (name === 'Header banner') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#2f4858"/>`)
      parts.push(`<text x="${cx}" y="${cy + 9}" font-family="Helvetica, Arial" font-size="26" fill="#fff" text-anchor="middle">Weekly deals on fresh produce</text>`)
    } else if (name.toLowerCase().startsWith('logo')) {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#c0392b"/>`)
      parts.push(`<text x="${cx}" y="${cy + 10}" font-family="Helvetica, Arial" font-weight="bold" font-size="28" fill="#fff" text-anchor="middle">FreshMart</text>`)
    } else if (name === 'Shelf label') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fffbe6" stroke="#c9b37e"/>`)
      parts.push(`<text x="${cx}" y="${cy + 6}" font-family="Helvetica, Arial" font-size="17" fill="#5b4a1f" text-anchor="middle">Aisle ${3 + (stimulus % 5)}, Snacks</text>`)
    } else if (name.startsWith('Product')) {
      const i = LETTERS.indexOf(name.slice(-1))
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${PRODUCT_TINTS[(i + stimulus) % 8]}" stroke="#00000022"/>`)
      parts.push(`<text x="${cx}" y="${cy + 12}" font-family="Helvetica, Arial" font-size="40" fill="#00000055" text-anchor="middle">${name.slice(-1)}</text>`)
    } else if (name.startsWith('Price')) {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#fff" stroke="#d4c6a8"/>`)
      parts.push(`<text x="${cx}" y="${cy + 7}" font-family="Helvetica, Arial" font-size="20" fill="#333" text-anchor="middle">$${(1.49 + ((LETTERS.indexOf(name.slice(-1)) + stimulus) % 6)).toFixed(2)}</text>`)
    } else if (name === 'Women faces') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#e8d7cf"/>`)
      for (const [fx, fy] of [[1080, 280], [1165, 400], [1080, 520]]) {
        parts.push(`<circle cx="${fx}" cy="${fy}" r="44" fill="#d6a98c"/><circle cx="${fx}" cy="${fy - 30}" r="40" fill="#5a3b2e" opacity=".55"/>`)
      }
    }
  }
  const c = boundsOf(CART)
  parts.push(`<rect x="${c.left}" y="${c.top}" width="${c.right - c.left}" height="${c.bottom - c.top}" rx="31" fill="#1e7a46"/>`)
  parts.push(`<text x="${(c.left + c.right) / 2}" y="${(c.top + c.bottom) / 2 + 8}" font-family="Helvetica, Arial" font-size="22" fill="#fff" text-anchor="middle">Add to cart</text>`)
  parts.push(`<polygon points="${PROMO.kind === 'polygon' ? PROMO.points.join(' ') : ''}" fill="#ffd23f" stroke="#c99a00"/>`)
  parts.push(`<text x="820" y="728" font-family="Helvetica, Arial" font-size="20" font-weight="bold" fill="#7a5600" text-anchor="middle">-20%</text>`)
  parts.push('</svg>')
  return parts.join('')
}

// ── State ───────────────────────────────────────────────────────────────────

interface FxAoi {
  name: string
  color: string
  countBy: CountBy
  /** File names pointing at it, per stimulus. */
  names: Record<number, string[]>
}

interface FxState {
  aois: FxAoi[]
  /** stimulus -> AOI name -> outlines (immutable, shared between states). */
  outlines: Record<number, Record<string, Track[]>>
  selections: { id: number; name: string; members: string[] }[]
  noAoi: { name: string; color: string }
}

/** Where one fixation counts: the AOI indexes that cover it (empty: No AOI), off the picture, or not judged. */
type FxHit = readonly number[] | 'outside' | 'no-gaze'

/** The stimuli an AOI is on in a state: file names there, or an outline there. */
function stimuliOf(state: FxState, aoi: FxAoi): number[] {
  const set = new Set<number>()
  for (const [s, names] of Object.entries(aoi.names)) if (names.length > 0) set.add(Number(s))
  for (const [s, byAoi] of Object.entries(state.outlines)) if ((byAoi[aoi.name] ?? []).length > 0) set.add(Number(s))
  return [...set].sort((a, b) => a - b)
}

/** The default colour of a new AOI: study-wide, as the data layer gives it. */
const freeColor = (state: FxState) => defaultColor(state.aois.map(a => a.color))

function initialState(gaze: boolean): FxState {
  const state: FxState = { aois: [], outlines: {}, selections: [], noAoi: { name: 'No AOI', color: '#9aa5b1' } }
  /** The export's names on shelves [from, to), and on the shelf without gaze X and Y when `blind`. */
  const on = (from: number, to: number, name: (s: number) => string, blind = true) => {
    const names: Record<number, string[]> = {}
    for (let s = from; s < to; s++) names[s] = [name(s)]
    if (blind) names[NO_GAZE] = [name(NO_GAZE)]
    return names
  }
  const put = (s: number, aoi: string, parts: Track[]) => {
    state.outlines[s] ??= {}
    state.outlines[s][aoi] = parts
  }
  const add = (name: string, countBy: CountBy, names: Record<number, string[]>) => {
    state.aois.push({ name, color: freeColor(state), countBy, names })
  }
  const logo = on(0, SHELVES, logoFileName)
  logo[INTRO] = ['Logo']
  logo[VIDEO] = ['Logo']
  add('Logo', 'given', logo)
  add('Header banner', 'given', on(0, SHELVES, () => 'Header banner'))
  add('Shelf label', 'given', on(0, SHELVES, () => 'Shelf label'))
  add('Women faces', 'given', on(0, 12, () => 'Women faces', false))
  for (const letter of LETTERS) add(`Product ${letter}`, 'given', on(0, SHELVES, () => `Product ${letter}`))
  for (const letter of LETTERS) add(`Price ${letter}`, 'given', on(0, SHELVES, () => `Price ${letter}`))
  add('Cart button', 'outline', {})
  add('Promo sticker', 'outline', {})
  add('Popup', 'outline', {})

  const layout0 = shelfLayout(0)
  const logo0 = layout0.find(i => i.part === 'Logo')
  if (logo0) put(0, 'Logo', [stillTrack(logo0.shape)])
  for (let s = 0; s < 10; s++) {
    const faces = shelfLayout(s).find(i => i.part === 'Women faces')
    if (faces) {
      const b = boundsOf(faces.shape)
      put(s, 'Women faces', [stillTrack({ kind: 'ellipse', angle: 0, u0: b.left - 5, v0: b.top - 5, u1: b.right + 5, v1: b.bottom + 5 })])
    }
  }
  for (let s = 0; s < SHELVES; s++) {
    const product = shelfLayout(s).find(i => i.part === 'Product A')
    if (product) put(s, 'Product A', [stillTrack(rect((boundsOf(product.shape).left + boundsOf(product.shape).right) / 2, 300, 200, 170))])
  }
  put(0, 'Cart button', [stillTrack(CART)])
  put(1, 'Promo sticker', [stillTrack(PROMO)])
  put(4, 'Promo sticker', [stillTrack(PROMO)])
  put(VIDEO, 'Popup', popupParts())
  put(VIDEO, 'Logo', [stillTrack(VIDEO_LOGO)])

  state.selections = [
    { id: 1, name: 'Products', members: LETTERS.map(l => `Product ${l}`) },
    { id: 2, name: 'Prices', members: LETTERS.map(l => `Price ${l}`) },
    { id: 3, name: 'Brand', members: ['Logo', 'Header banner'] },
  ]
  if (!gaze) {
    // Without gaze X and Y nothing could be outlined: only the export's AOIs, counting its marks.
    state.outlines = {}
    state.aois = state.aois.filter(a => Object.keys(a.names).length > 0).map(a => ({ ...a, countBy: 'given' }))
  }
  return state
}

/** A copy to change: outlines are immutable, so the copy shares them. */
const clone = (state: FxState): FxState => ({
  aois: state.aois.map(a => ({ ...a, names: structuredClone(a.names) })),
  outlines: Object.fromEntries(Object.entries(state.outlines).map(([s, byAoi]) => [s, { ...byAoi }])),
  selections: state.selections.map(g => ({ ...g, members: [...g.members] })),
  noAoi: { ...state.noAoi },
})
const same = (a: string, b: string) => nameKey(a) === nameKey(b)

interface Entry {
  /** The step's id, as the bus's chain ids: unique for the fixture's life. */
  id: number
  state: FxState
  label: string
  before: Focus
  after: Focus
}

// ── The fixture ─────────────────────────────────────────────────────────────

export class FixtureLibrary implements LibraryData {
  #state: FxState
  #past: Entry[] = []
  #future: Entry[] = []
  #steps = 0
  #version = 0
  readonly #fixations: Fixation[][]
  readonly #stimuli: LibraryStimulus[]
  readonly #pictures = new Map<number, Blob>()
  #counted = new Map<number, FxHit[]>()
  readonly #rows = new AoiRows()

  /** `gaze` false: the whole file has no gaze X and Y (the dataset's capabilities), so no stimulus can carry an outline. */
  constructor(gaze: boolean) {
    this.#state = initialState(gaze)
    this.#fixations = makeFixations(gaze)
    const stimuli: LibraryStimulus[] = []
    for (let s = 0; s < SHELVES; s++) {
      stimuli.push({ id: s, name: `Shelf ${s + 1}`, media: { kind: 'image', ...PICTURE }, hasGazePositions: gaze })
    }
    stimuli.push({ id: INTRO, name: 'Intro text', media: null, hasGazePositions: gaze })
    stimuli.push({
      id: VIDEO,
      name: 'Screen video',
      media: { kind: 'video', ...SCREEN, durationUs: VIDEO_US, frameDurationUs: FRAME_US },
      hasGazePositions: gaze,
    })
    stimuli.push({ id: NO_GAZE, name: `Shelf ${NO_GAZE}`, media: { kind: 'image', ...PICTURE }, hasGazePositions: false })
    this.#stimuli = stimuli
  }

  get version(): number {
    return this.#version
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  stimuli(): readonly LibraryStimulus[] {
    return this.#stimuli
  }

  readonly words = AOI_WORDS
  readonly keepsParts = false

  lockedReason(): string | null {
    return null
  }

  joinNote(ids: readonly number[], into: number): string | null {
    return aoiJoinNote(this.items(), ids, into)
  }

  items(): readonly LibraryAoi[] {
    const state = this.#state
    return this.#rows.items(state.aois.map(aoi => {
      const stimuli = stimuliOf(state, aoi)
      const outlined = stimuli.filter(s => (state.outlines[s]?.[aoi.name] ?? []).length > 0)
      const hasFileHits = Object.entries(aoi.names).some(([s, names]) =>
        (this.#fixations[Number(s)] ?? []).some(f => f.part !== null && names.includes(f.part))
      )
      return { name: aoi.name, color: aoi.color, countBy: aoi.countBy, stimuli, outlined, hasFileHits, keeps: [] }
    }))
  }

  noAoi(): { name: string; color: string } {
    return { ...this.#state.noAoi }
  }

  #media(stimulus: number) {
    return this.#stimuli.find(s => s.id === stimulus)?.media ?? null
  }

  #find(state: FxState, name: string): FxAoi | undefined {
    return state.aois.find(a => same(a.name, name))
  }

  /** Whether a part covers the fixation: on video, in any frame of [t0, t1) where it is shown (the data layer's interval rule). */
  #covers(part: Track, f: Fixation, video: boolean): boolean {
    if (!video) return containsPoint(shapeAt(part, 0), f.x, f.y)
    for (let t = Math.floor(f.t0Us / FRAME_US) * FRAME_US; t < f.t1Us; t += FRAME_US) {
      const at = Math.max(t, f.t0Us)
      if (isShownAt(part.hidden, at) && containsPoint(shapeAt(part, at), f.x, f.y)) return true
    }
    return false
  }

  /** Per fixation of the stimulus: every AOI index that covers it, Outside, or no gaze position. */
  #countsIn(state: FxState, stimulus: number): FxHit[] {
    const fixations = this.#fixations[stimulus] ?? []
    const media = this.#media(stimulus)
    const video = media?.kind === 'video'
    const byAoi = state.outlines[stimulus] ?? {}
    return fixations.map(f => {
      // The export's marks are resolved first, as the data layer does: a fixation without gaze X and Y still counts where they mark it.
      if (!f.gaze) {
        const marked: number[] = []
        state.aois.forEach((aoi, a) => {
          if (aoi.countBy === 'given' && f.part !== null && (aoi.names[stimulus] ?? []).includes(f.part)) marked.push(a)
        })
        return marked.length > 0 ? marked : 'no-gaze'
      }
      if (media && (f.x < 0 || f.y < 0 || f.x > media.width || f.y > media.height)) return 'outside'
      const out: number[] = []
      state.aois.forEach((aoi, a) => {
        const inside =
          aoi.countBy === 'given'
            ? f.part !== null && (aoi.names[stimulus] ?? []).includes(f.part)
            : (byAoi[aoi.name] ?? []).some(part => this.#covers(part, f, video))
        if (inside) out.push(a)
      })
      return out
    })
  }

  #counts(stimulus: number): FxHit[] {
    let got = this.#counted.get(stimulus)
    if (!got) {
      got = this.#countsIn(this.#state, stimulus)
      this.#counted.set(stimulus, got)
    }
    return got
  }

  numbers(scope: NumbersScope) {
    const all = this.#stimuli.map(s => s.id)
    const stimuli = scope === null ? all : typeof scope === 'number' ? [scope] : all.filter(id => id !== scope.except)
    const tally = () => ({ fixations: 0, people: new Set<number>(), stimuli: new Set<number>() })
    const perAoi = this.#state.aois.map(tally)
    const shared = this.#state.aois.map(() => new Map<number, number>())
    const noAoi = tally()
    const outside = tally()
    const noGaze = tally()
    let total = 0
    const add = (t: ReturnType<typeof tally>, f: Fixation) => {
      t.fixations++
      t.people.add(f.participant)
      t.stimuli.add(f.stimulus)
    }
    for (const s of stimuli) {
      const fixations = this.#fixations[s] ?? []
      const counts = this.#counts(s)
      fixations.forEach((f, i) => {
        total++
        const hit = counts[i]
        if (hit === 'outside') add(outside, f)
        else if (hit === 'no-gaze') add(noGaze, f)
        else if (hit.length === 0) add(noAoi, f)
        else {
          for (const a of hit) add(perAoi[a], f)
          // Whole hits of two AOIs on one fixation: they share it.
          for (const a of hit) for (const b of hit) if (a !== b) shared[a].set(b, (shared[a].get(b) ?? 0) + 1)
        }
      })
    }
    const toNumbers = (t: ReturnType<typeof tally>): AoiNumbers => ({ fixations: t.fixations, participants: t.people.size, stimuli: t.stimuli.size })
    const aois = new Map<string, AoiRowNumbers>()
    this.#state.aois.forEach((aoi, i) => {
      const shares = [...shared[i]].map(([b, fixations]) => ({ name: this.#state.aois[b].name, fixations }))
      aois.set(aoi.name, { ...toNumbers(perAoi[i]), shares: shares.sort((x, y) => y.fixations - x.fixations || x.name.localeCompare(y.name)).slice(0, 3) })
    })
    // Outside the stimulus is judged only where there is a picture or video and gaze X and Y.
    const judged = stimuli.some(s => this.#media(s) !== null && this.#stimuli.find(x => x.id === s)?.hasGazePositions === true)
    return { aois, noAoi: toNumbers(noAoi), outside: judged ? toNumbers(outside) : null, noGaze: noGaze.fixations > 0 ? toNumbers(noGaze) : null, total, roster: PARTICIPANTS }
  }

  fileNames(aoi: string): ReadonlyMap<StimulusId, readonly string[]> {
    const found = this.#find(this.#state, aoi)
    const out = new Map<StimulusId, readonly string[]>()
    if (!found) return out
    for (const [s, names] of Object.entries(found.names)) if (names.length > 0) out.set(Number(s), [...names])
    return out
  }

  importedFrom(): string | null {
    return 'Tobii'
  }

  /** The fixture models names in the file only, and drops a deleted AOI's names with it: no name points at no AOI here. */
  parts(aoi: string | null): readonly LibraryPart[] {
    if (aoi === null) return []
    const found = this.#find(this.#state, aoi)
    if (!found) return []
    const index = this.#state.aois.indexOf(found)
    const out = new Map<string, LibraryPart>()
    for (const [s, names] of Object.entries(found.names)) {
      const key = Number(s)
      const counted = this.#counts(key)
      const fixations = this.#fixations[key] ?? []
      for (const name of names) {
        const row = out.get(name) ?? { name, file: true, drawn: false, stimuli: 0, fixations: 0, outlines: 0 }
        row.stimuli++
        fixations.forEach((f, i) => {
          const hit = counted[i]
          if (typeof hit !== 'string' && hit.includes(index) && f.part === name) row.fixations++
        })
        out.set(name, row)
      }
    }
    return [...out.values()]
  }

  outlines(stimulus: StimulusId, aoi: string): readonly Track[] {
    const found = this.#find(this.#state, aoi)
    return found ? (this.#state.outlines[stimulus]?.[found.name] ?? []) : []
  }

  fixations(stimulus: StimulusId, fromUs: number | undefined = undefined, toUs: number | undefined = undefined): FixationTable {
    const fixations = this.#fixations[stimulus] ?? []
    const counts = this.#counts(stimulus)
    const out = new FixationTable()
    fixations.forEach((f, i) => {
      if (fromUs !== undefined && toUs !== undefined && (f.t1Us <= fromUs || f.t0Us >= toUs)) return
      const hit = counts[i]
      // A fixation without gaze X and Y has no place on the picture, even where the export marks it.
      if (hit === 'no-gaze' || !f.gaze) return
      out.push(f.key, f.x, f.y, hit === 'outside' ? -2 : (hit[0] ?? -1))
    })
    return out
  }

  selections(): readonly KitSelection[] {
    return this.#rows.selections(this.#state.selections, this.items())
  }

  named(command: LibraryCommand): PlanCommand {
    return this.#rows.named(command, () => this.items(), this.#state.selections)
  }

  // Every stimulus shows one picture or video for everyone.
  viewing = () => null
  screens(_stimulus: StimulusId): { participant: number; name: string; video: boolean }[] {
    return []
  }
  viewedOn(_stimulus: StimulusId): number | null {
    return null
  }
  peopleGains(_stimulus: StimulusId, _aoi: string, _from: number, _part: number, _to: readonly number[]): number[] {
    return []
  }
  lanes(_stimulus: StimulusId, _aoi: string | null): readonly ScreenLane[] {
    return []
  }
  screenOutlines(_stimulus: StimulusId, _participant: number, _aoi: string): readonly Track[] {
    return []
  }
  clicks(_stimulus: StimulusId, _participant: number): number[] {
    return []
  }
  unchecked(_stimulus: StimulusId, _participant: number): readonly string[] {
    return []
  }

  media(stimulus: StimulusId): Blob | null {
    if (stimulus >= SHELVES && stimulus !== NO_GAZE) return null
    let blob = this.#pictures.get(stimulus)
    if (!blob) {
      blob = new Blob([shelfSvg(stimulus)], { type: 'image/svg+xml' })
      this.#pictures.set(stimulus, blob)
    }
    return blob
  }

  newColor(): string {
    return freeColor(this.#state)
  }

  hitsOn(aoi: string): ReadonlyMap<StimulusId, StimulusHits> {
    const found = this.#find(this.#state, aoi)
    const out = new Map<StimulusId, StimulusHits>()
    if (!found) return out
    for (const s of stimuliOf(this.#state, found)) {
      const names = found.names[s] ?? []
      const file = (this.#fixations[s] ?? []).some(f => f.part !== null && names.includes(f.part))
      const outline = this.insideCounts(s, found.name).some(n => n > 0)
      if (file || outline) out.set(s, { file, outline })
    }
    return out
  }

  insideCounts(stimulus: StimulusId, aoi: string): readonly number[] {
    const found = this.#find(this.#state, aoi)
    const parts = found ? (this.#state.outlines[stimulus]?.[found.name] ?? []) : []
    const video = this.#media(stimulus)?.kind === 'video'
    const fixations = this.#fixations[stimulus] ?? []
    // By the outline's geometry, whatever the AOI counts.
    return parts.map(part => fixations.filter(f => f.gaze && this.#covers(part, f, video)).length)
  }

  // ── Changing ──────────────────────────────────────────────────────────────

  #study(): Study {
    return {
      aois: this.items(),
      stimuli: this.#stimuli,
      noAoi: this.noAoi(),
      outlines: (stimulus, aoi) => this.outlines(stimulus, aoi),
      partNames: aoi => [...new Set([...this.fileNames(aoi).values()].flat())],
      screenOutlines: () => [],
      screensOf: () => [],
      hasVideo: () => false,
      peopleGains: () => [],
      unchecked: () => [],
    }
  }

  /** Makes the change on `state` (a copy). */
  #make(state: FxState, command: PlanCommand): void {
    const aoi = (name: string): FxAoi => {
      const found = this.#find(state, name)
      if (!found) throw new Error(`No AOI named ${name}`)
      return found
    }
    const putParts = (s: number, name: string, parts: readonly Track[]) => {
      state.outlines[s] ??= {}
      if (parts.length === 0) delete state.outlines[s][name]
      else state.outlines[s][name] = [...parts]
    }
    const renameEverywhere = (from: FxAoi, to: string) => {
      const old = from.name
      from.name = to
      for (const byAoi of Object.values(state.outlines)) {
        if (!byAoi[old]) continue
        byAoi[to] = byAoi[old]
        delete byAoi[old]
      }
      for (const g of state.selections) g.members = g.members.map(m => (same(m, old) ? to : m))
    }
    const join = (from: FxAoi, into: FxAoi) => {
      for (const [s, names] of Object.entries(from.names)) {
        const key = Number(s)
        into.names[key] = [...new Set([...(into.names[key] ?? []), ...names])]
      }
      for (const byAoi of Object.values(state.outlines)) {
        const parts = byAoi[from.name]
        if (!parts) continue
        byAoi[into.name] = [...(byAoi[into.name] ?? []), ...parts]
        delete byAoi[from.name]
      }
      state.aois = state.aois.filter(a => a !== from)
      for (const g of state.selections) {
        const members = g.members.map(m => (same(m, from.name) ? into.name : m))
        g.members = members.filter((m, i) => members.findIndex(x => same(x, m)) === i)
      }
    }
    /** The AOI named `name`, made right after `after` when there is none. */
    const target = (name: string, after: FxAoi, countBy: CountBy, color: string | null): FxAoi => {
      const found = this.#find(state, name)
      if (found) return found
      const made: FxAoi = { name: writtenName(name), color: color ?? freeColor(state), countBy, names: {} }
      state.aois.splice(state.aois.indexOf(after) + 1, 0, made)
      return made
    }

    switch (command.kind) {
      case 'create': {
        const name = writtenName(command.name)
        state.aois.push({ name, color: command.color ?? freeColor(state), countBy: 'outline', names: {} })
        putParts(command.stimulus, name, [command.part])
        return
      }
      case 'addOutline': {
        const found = aoi(command.aoi)
        putParts(command.stimulus, found.name, [...(state.outlines[command.stimulus]?.[found.name] ?? []), command.part])
        return
      }
      case 'editOutline': {
        // As the data layer plans it: a key-level change of the outline, or its outlines put again to remove or redraw it.
        const name = aoi(command.aoi).name
        const parts = state.outlines[command.stimulus]?.[name] ?? []
        const outline = parts[command.part]
        if (!outline) throw new Error(`No outline ${command.part}`)
        const { edit } = command
        if (edit.kind === 'remove') putParts(command.stimulus, name, parts.filter((_, i) => i !== command.part))
        else if (edit.kind === 'redraw') putParts(command.stimulus, name, parts.map((o, i) => (i === command.part ? edit.outline : o)))
        else {
          const change = changeOf(outline, edit)
          if (!change) throw new Error('The edit changes nothing')
          putParts(command.stimulus, name, parts.map((o, i) => (i === command.part ? applyChange(o, change) : o)))
        }
        return
      }
      case 'copyOutline': {
        const found = aoi(command.aoi)
        const part = state.outlines[command.from]?.[found.name]?.[command.part]
        if (!part) throw new Error(`No outline ${command.part}`)
        for (const s of command.to) putParts(s, found.name, [...(state.outlines[s]?.[found.name] ?? []), part])
        return
      }
      case 'moveOutline': {
        const from = aoi(command.aoi)
        const s = command.stimulus
        const parts = state.outlines[s]?.[from.name] ?? []
        const part = parts[command.part]
        if (!part) throw new Error(`No outline ${command.part}`)
        const dest = target(command.to, from, 'outline', command.color)
        putParts(s, from.name, parts.filter((_, i) => i !== command.part))
        putParts(s, dest.name, [...(state.outlines[s]?.[dest.name] ?? []), part])
        return
      }
      case 'rename':
        renameEverywhere(aoi(command.aoi), writtenName(command.to))
        return
      case 'join': {
        const into = aoi(command.into)
        for (const name of command.aois) {
          const from = aoi(name)
          if (from !== into) join(from, into)
        }
        return
      }
      case 'recolor':
        aoi(command.aoi).color = command.color
        return
      case 'reorder': {
        const order = command.names.flatMap(n => {
          const found = this.#find(state, n)
          return found ? [found] : []
        })
        state.aois = order
        return
      }
      case 'setCountBy':
        aoi(command.aoi).countBy = command.countBy
        return
      case 'separate': {
        const from = aoi(command.aoi)
        const s = command.stimulus
        const dest = target(command.name, from, from.countBy, command.color)
        const here = from.names[s] ?? []
        delete from.names[s]
        if (here.length > 0) dest.names[s] = [...(dest.names[s] ?? []), ...here]
        const parts = state.outlines[s]?.[from.name] ?? []
        if (parts.length > 0) {
          putParts(s, dest.name, [...(state.outlines[s]?.[dest.name] ?? []), ...parts])
          putParts(s, from.name, [])
        }
        return
      }
      case 'movePart': {
        if (command.from === null) return
        const from = aoi(command.from)
        const reached = Object.entries(from.names).flatMap(([s, names]) => (names.includes(command.part) ? [Number(s)] : []))
        const dest = target(command.to, from, 'given', command.color)
        for (const s of reached) {
          from.names[s] = (from.names[s] ?? []).filter(x => x !== command.part)
          dest.names[s] = [...(dest.names[s] ?? []), command.part]
        }
        return
      }
      case 'deleteAoi': {
        const found = aoi(command.aoi)
        state.aois = state.aois.filter(a => a !== found)
        for (const byAoi of Object.values(state.outlines)) delete byAoi[found.name]
        for (const g of state.selections) g.members = g.members.filter(m => !same(m, found.name))
        return
      }
      case 'rename-names': {
        for (const { row: { name: from }, to } of renameByPattern(state.aois, command.find, command.to).moves) {
          const found = this.#find(state, from)
          if (!found) continue
          const into = state.aois.find(a => a !== found && same(a.name, to))
          if (into) join(found, into)
          else renameEverywhere(found, to)
        }
        return
      }
      case 'selection':
        if (command.after.ok) state.selections = command.after.list.map(g => ({ id: g.id, name: g.name, members: [...g.members] }))
        return
      case 'renameNoAoi':
        state.noAoi = { name: writtenName(command.name), color: command.color }
        return
    }
  }

  /** Where each fixation of the stimulus counts in a state, by AOI name. */
  #hits(state: FxState, counts: readonly FxHit[]): (i: number) => Hit {
    return i => {
      const hit = counts[i]
      if (hit === 'outside') return 'outside'
      if (hit === 'no-gaze') return 'skip'
      return hit.map(a => state.aois[a]?.name ?? '')
    }
  }

  #outcome(command: PlanCommand): { outcome: Outcome; next: FxState | null; plan: Plan | null } {
    const planned = planCommand(command, this.#study())
    if (!planned.ok) return { outcome: planned, next: null, plan: null }
    const { plan } = planned
    const next = clone(this.#state)
    try {
      this.#make(next, command)
    } catch {
      // As the data layer: a change that cannot be made is refused.
      return { outcome: { ok: false, reason: REFUSE.notApplied }, next: null, plan: null }
    }
    const builder = new EffectBuilder(plan, this.#state.selections, next.selections, this.#state.noAoi.name)
    for (const s of plan.reach) {
      const fixations = this.#fixations[s] ?? []
      const before = this.#hits(this.#state, this.#counts(s))
      const after = this.#hits(next, this.#countsIn(next, s))
      fixations.forEach((f, i) => builder.add(s, f.key, before(i), after(i)))
    }
    const effect = builder.finish()
    return { outcome: { ok: true, undoLabel: plan.undoLabel, effect, focus: plan.after }, next, plan }
  }

  preview(command: LibraryCommand): Outcome {
    return this.#outcome(this.named(command)).outcome
  }

  apply(command: LibraryCommand): Outcome {
    const named = this.named(command)
    const { outcome, next, plan } = this.#outcome(named)
    if (!outcome.ok || !next || !plan) return outcome
    this.#rows.carry(named, this.#state.aois)
    this.#past.push({ id: ++this.#steps, state: this.#state, label: outcome.undoLabel, before: plan.before, after: plan.after })
    this.#future = []
    this.#state = next
    this.#changed()
    return outcome
  }

  #changed() {
    this.#counted = new Map()
    this.#version++
  }

  // ── Undo ──────────────────────────────────────────────────────────────────

  readonly library: StepLibrary = 'aois'

  focusOf(focus: StepFocus): Focus | null {
    return typeof focus === 'number' ? null : focus
  }

  /** Prepare's walk, over the fixture's own steps (every one is a Prepare step). */
  readonly history: PrepareHistory = {
    undoHead: () => this.#past.at(-1)?.id ?? null,
    redoHead: () => this.#future.at(-1)?.id ?? null,
    undoLabel: () => stepTitle('Undo', this.#past.at(-1)?.label ?? null),
    redoLabel: () => stepTitle('Redo', this.#future.at(-1)?.label ?? null),
    undo: () => {
      const last = this.#past.pop()
      if (!last) return null
      this.#future.push({ ...last, state: this.#state })
      this.#state = last.state
      this.#changed()
      return this.#taken(last, last.before)
    },
    redo: () => {
      const next = this.#future.pop()
      if (!next) return null
      this.#past.push({ ...next, state: this.#state })
      this.#state = next.state
      this.#changed()
      return this.#taken(next, next.after)
    },
  }

  #taken(entry: Entry, focus: Focus): TakenStep {
    return { chain: entry.id, label: entry.label, library: 'aois', focus }
  }
}

export const FIXTURE_IDS = { SHELVES, INTRO, VIDEO, NO_GAZE, FRAME_US, VIDEO_US }

/** The fixture; `gaze` false is the variant whose whole file has no gaze X and Y. */
export function createFixture(gaze = true): FixtureLibrary {
  return new FixtureLibrary(gaze)
}
