import { vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { AoiLibraryData } from '$lib/data/library/aoiLibraryData'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { stillTrack, trackOf } from '$lib/data/aois/outlines'
import { defaultColor } from '$lib/data/library/format'
import type { CatalogEntry } from '$lib/data/aois/catalog'
import type { OutlineShape } from '$lib/data/types'
import type { Track } from '$lib/data/hits/types'
import { aoisFromRows } from './aoiTable'
import { makeDataType } from './dataTypeFixtures'
import { evidenceOf } from './evidenceFixtures'
import { tableOfNames } from './libraryTables'
import { mediaTable } from './media'
import { box, key, polygon } from './outlines'
import { createMockGridStore } from './workspaceCommandFixtures'

/**
 * A study at a realistic density, loaded into a real engine. 30 stimuli: 27
 * shelf pictures, one stimulus without a picture, a 45 s screen video and
 * Shelf 29, a picture whose recordings carry no gaze X and Y. 23 AOIs: 20
 * from a Tobii export (Logo joins three file names), 3 drawn (Popup moves on
 * the video). Every one of the 30 participants looks once, for 100 ms, at
 * the centre of each thing on a stimulus, and the export marks it there; so
 * a file name counts 30 fixations on each stimulus it is on.
 */

const PARTICIPANTS = 30
const SHELVES = 27
const INTRO = 27
const VIDEO = 28
const NO_GAZE = 29
const FRAME_US = 40_000
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
export const FIXTURE_IDS = { INTRO, VIDEO, NO_GAZE, FRAME_US }

/** A look at one thing: where, the export's mark for it (file name, AOI), and when it starts, ms. */
interface Look {
  x: number
  y: number
  mark?: [file: string, aoi: string]
  startMs?: number
}

/** The centre of Product A on a shelf: another place on each, so no two shelves share an outline. */
const productX = (shelf: number): number => 130 + shelf

const logoFile = (stimulus: number): string => (stimulus >= 10 && stimulus < 20 ? 'logo' : stimulus >= 20 && stimulus < SHELVES ? 'Logo_1' : 'Logo')

function looksOn(stimulus: number): Look[] {
  const logo = (x: number, y: number): Look => ({ x, y, mark: [logoFile(stimulus), 'Logo'] })
  if (stimulus === INTRO) return [logo(400, 300)]
  // The popup is at (700, 360) at 10 s.
  if (stimulus === VIDEO) return [logo(120, 60), { x: 700, y: 360, startMs: 10_000 }]
  const thing = (name: string, x: number, y: number): Look => ({ x, y, mark: [name, name] })
  const looks = [logo(118, 140), thing('Header banner', 560, 52), thing('Shelf label', 930, 140)]
  if (stimulus < 12) looks.push(thing('Women faces', 1120, 400))
  // The cart button, which the export does not mark.
  if (stimulus === 0) looks.push({ x: 1120, y: 740 })
  LETTERS.forEach((letter, i) => {
    const x = productX(stimulus) + (i % 4) * 230
    const y = i < 4 ? 300 : 570
    looks.push(thing(`Product ${letter}`, x, y), thing(`Price ${letter}`, x, y + 112))
  })
  return looks
}

const CART = stillTrack(box(1120, 740, 210, 62))
const PROMO = stillTrack(polygon([760, 690, 840, 670, 880, 720, 840, 770, 760, 760]))
const POPUP = trackOf([key(2_000_000, box(300, 420, 300, 180)), key(10_000_000, box(700, 360, 300, 180)), key(18_000_000, box(980, 300, 300, 180))], [30_000_000, 36_000_000])
const FACES: OutlineShape = { kind: 'ellipse', angle: 0, u0: 1000, v0: 185, u1: 1240, v1: 615 }

/** The outlines per stimulus; Women faces stay undrawn on two of their shelves. */
function outlinesOn(stimulus: number): Record<string, Track[]> {
  if (stimulus === VIDEO) return { Popup: [POPUP], Logo: [stillTrack(box(120, 60, 170, 64))] }
  if (stimulus >= SHELVES) return {}
  return {
    'Product A': [stillTrack(box(productX(stimulus), 300, 200, 170))],
    ...(stimulus < 10 ? { 'Women faces': [stillTrack(FACES)] } : {}),
    ...(stimulus === 0 ? { Logo: [stillTrack(box(118, 140, 160, 70))], 'Cart button': [CART] } : {}),
    ...(stimulus === 1 || stimulus === 4 ? { 'Promo sticker': [PROMO] } : {}),
  }
}

/** The AOI library on that study, its history empty. Without `gaze` the file has no gaze X and Y anywhere, so nothing is drawn. */
export function createFixture(gaze = true): AoiLibraryData {
  const stimuli = Array.from({ length: NO_GAZE + 1 }, (_, s) => s)
  const everyone = <T>(value: T): T[] => Array.from({ length: PARTICIPANTS }, () => value)
  const looks = stimuli.map(looksOn)
  const rows = looks.map(list => list.flatMap(l => (l.mark ? [l.mark] : [])))
  const segments = looks.map((list, s) =>
    everyone(
      list.map((l, i) => {
        const start = l.startMs ?? i * 100
        return [start, start + 100, 0, ...(l.mark ? [rows[s].indexOf(l.mark)] : [])]
      })
    )
  )
  const points = gaze ? looks.map((list, s) => everyone(list.map(l => (s === NO_GAZE ? null : [l.x, l.y])))) : null

  const products = LETTERS.map(l => `Product ${l}`)
  const prices = LETTERS.map(l => `Price ${l}`)
  const catalog: CatalogEntry[] = []
  const add = (countBy: CatalogEntry['countBy'], names: string[]) => names.forEach(name => catalog.push({ name, color: defaultColor(catalog.map(e => e.color)), countBy }))
  add('given', ['Logo', 'Header banner', 'Shelf label', 'Women faces', ...products, ...prices])
  if (gaze) add('outline', ['Cart button', 'Promo sticker', 'Popup'])

  const pictured = stimuli.filter(s => s !== INTRO)
  const { aois, evidence } = aoisFromRows(rows, [], evidenceOf(segments, points), {
    catalog,
    selections: [
      { id: 1, name: 'Products', members: products },
      { id: 2, name: 'Prices', members: prices },
      { id: 3, name: 'Brand', members: ['Logo', 'Header banner'] },
    ],
    outlines: gaze ? Object.fromEntries(pictured.map((s, medium) => [medium, outlinesOn(s)])) : {},
  })
  const engine = new DataEngine()
  engine.loadDataset(
    makeDataType([], {
      stimuli: tableOfNames(stimuli.map(s => (s === INTRO ? 'Intro text' : s === VIDEO ? 'Screen video' : s === NO_GAZE ? 'Shelf 29' : `Shelf ${s + 1}`))),
      participants: tableOfNames(Array.from({ length: PARTICIPANTS }, (_, p) => `P${p + 1}`)),
      aois,
      evidence: { ...evidence, importRecords: evidence.importRecords.map(r => ({ ...r, files: [{ name: 'shelves.tsv', bytes: 0 }], format: 'tobii', software: 'Tobii Pro Lab' })) },
      media: mediaTable(
        pictured.map(stimulus =>
          stimulus === VIDEO
            ? { stimulus, kind: 'video', width: 1280, height: 720, frameUs: FRAME_US, frameSource: 'file', lengthUs: 45_000_000 }
            : { stimulus, width: 1280, height: 800 }
        )
      ),
    })
  )
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  return new AoiLibraryData(engine, bus)
}
