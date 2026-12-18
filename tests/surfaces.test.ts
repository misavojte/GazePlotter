/**
 * What gaze was measured on: the `screen`, `placement` and `coordinates`
 * operations, the fewest rows that say them (`planScreens`), the checks
 * `inspect` prints with the lines that answer them (`surfaceGroups`), and
 * the analysis replayed from its lines.
 */
import { describe, expect, it } from 'vitest'
import { analysisToOperations, applyOperation } from '$lib/data/analysis/operations'
import { exportAnalysis, inspect } from '$lib/data/analysis'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { GazeFrame, SampleDisplay } from '$lib/data/evidence/types'
import { SampleBuffers } from '$lib/data/evidence/samples'
import { planScreens } from '$lib/data/media/screenChange'
import { surfaceGroups } from '$lib/data/library/surfaces'
import { AnotherScreenTask } from '$lib/prepare/surfaces/anotherScreen.svelte'
import { readingKinds } from '$lib/prepare/surfaces/coordinatesFigure'
import { joinPatch } from '$lib/data/parts/library'
import { inversePatch } from '$lib/data/parts/table'
import { EVERY, type ScreenRecord } from '$lib/data/media/screens'
import { SHARED } from '$lib/data/media/table'
import type { DataType } from '$lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames } from './helpers/libraryTables'
import { evidenceOf } from './helpers/evidenceFixtures'
import { mediaPatch } from './helpers/media'

/** A packed sample record's columns and bytes: gaze at the screen's centre, the eyes 640 mm before it or not recorded. */
async function packed(eyes: boolean, display: SampleDisplay | null) {
  const b = new SampleBuffers()
  b.begin(10, 'both', eyes, false)
  for (let k = 0; k < 10; k++) {
    b.timeUs[k] = k * 50_000
    b.lx[k] = b.rx[k] = 960
    b.ly[k] = b.ry[k] = 540
    if (eyes) b.loz[k] = b.roz[k] = 640
  }
  return b.pack(20, display)
}

const DISPLAY: SampleDisplay = { corners: [0, 0, 0, 531, 0, 0, 0, 299, 0], widthPx: 1920, heightPx: 1080 }

const PACKED = { plain: await packed(false, DISPLAY), eyes: await packed(true, DISPLAY), eyesOnly: await packed(true, null) }

/** One recording: who, on which stimuli one after another, and what its tracker recorded: the display, the eyes, both. */
interface Recorded {
  person: number
  stimuli: readonly number[]
  frame?: GazeFrame
  tracked?: keyof typeof PACKED
  /** Where the person looked; null without a position. */
  point?: readonly [number, number] | null
}

interface Study {
  /** People and stimuli; every person on every stimulus, a recording each, but for `recordings`. */
  people?: number
  stimuli?: number
  recordings?: readonly Recorded[]
  /** The gaze frame by stimulus and person; default a screen. */
  frame?: (stimulus: number, person: number) => GazeFrame
  /** People whose tracker recorded the display, and the distance too. */
  display?: readonly number[]
  eyes?: readonly number[]
  point?: readonly [number, number]
  /** Stimuli without a picture. */
  bare?: readonly number[]
}

/** Stimuli S0, S1, ...: people P0, P1, ...; a picture of 800 x 600 on each stimulus. */
function study({ people = 3, stimuli = 3, frame = () => 'screen', display = [], eyes = [], point = [400, 300], bare = [], recordings }: Study = {}): DataType {
  const range = (n: number) => Array.from({ length: n }, (_, i) => i)
  const trackedOf = (p: number) => (eyes.includes(p) ? (display.includes(p) ? 'eyes' : 'eyesOnly') : display.includes(p) ? 'plain' : undefined)
  const recorded: readonly Recorded[] = recordings ?? range(stimuli).flatMap(s => range(people).map(p => ({ person: p, stimuli: [s], frame: frame(s, p), tracked: trackedOf(p), point })))
  const rows = recorded.map(r => [r.stimuli.flatMap((_, k) => [[k * 1000, k * 1000 + 200, 0], [k * 1000 + 200, k * 1000 + 500, 0]])])
  const evidence = evidenceOf(rows, rows.map((of, i) => of.map(segments => segments.map(() => { const { point: at = point } = recorded[i]; return at && [...at] }))))
  const engine = new DataEngine()
  engine.loadDataset(
    makeDataType([], {
      stimuli: tableOfNames(range(stimuli).map(s => `S${s}`)),
      participants: tableOfNames(range(people).map(p => `P${p}`)),
      evidence: {
        ...evidence,
        recordings: evidence.recordings.map((r, i) => ({
          ...r,
          participant: recorded[i].person,
          clock: 'device',
          originUs: 0,
          durationUs: recorded[i].stimuli.length * 1e6,
          sections: recorded[i].stimuli.map((stimulus, k) => ({ stimulus, startUs: k * 1e6, endUs: (k + 1) * 1e6 })),
          frame: recorded[i].frame ?? 'screen',
        })),
        samples: recorded.flatMap(({ tracked }, recording) => (tracked ? [{ ...PACKED[tracked], recording, importRecord: null }] : [])),
      },
    })
  )
  const pictures = range(stimuli).filter(s => !bare.includes(s))
  if (pictures.length > 0) engine.applyMedia(mediaPatch(pictures.map(stimulus => ({ stimulus, width: 800, height: 600 }))))
  const data = engine.toDataType()
  if (!data) throw new Error('no study')
  return data
}

const joined = (data: DataType, part: number, into: number): DataType => ({ ...data, stimuli: data.stimuli.apply(joinPatch(data.stimuli, [part], into, 'lead')) })

const engineOf = (data: DataType) => {
  const engine = new DataEngine()
  engine.loadDataset(data)
  return engine
}

function play(data: DataType, ...lines: string[]) {
  const said: string[] = []
  const failed: string[] = []
  const normal: string[] = []
  for (const line of lines) {
    const done = applyOperation(data, line)
    data = done.data
    said.push(done.said)
    failed.push(...done.unmatched)
    normal.push(done.normal)
  }
  return { data, said, failed, normal }
}

const rowsOf = (data: DataType): ScreenRecord[] => Array.from({ length: data.media.screenIds }, (_, id) => data.media.screenRecord(id)).filter(r => r !== null)
/** The keys of a study's screen rows: `* *` the study's, `0 *` a stimulus's, `* 2` a recording's. */
const keysOf = (data: DataType) => rowsOf(data).map(r => `${r.stimulus === EVERY ? '*' : r.stimulus} ${r.recording === SHARED ? '*' : r.recording}`).sort()
const surfaceOf = (data: DataType, s: number, p: number) => engineOf(data).cells?.surface(s, p)

const DESK = '1920 x 1080 px, 53.1 x 29.9 cm, 65 cm'
const TABLET = '2048 x 1536 px, 19.7 x 14.8 cm, 40 cm'

describe('screen', () => {
  it('is one row for a study on one screen, and gives degrees', () => {
    const { data, said, failed, normal } = play(study(), `screen = ${DESK}`)
    expect(failed).toEqual([])
    expect(keysOf(data)).toEqual(['* *'])
    expect(said[0]).toBe('set on 3 stimuli, 41.0 px per degree')
    expect(normal[0]).toBe(`screen = ${DESK}`)
    expect(surfaceOf(data, 2, 1)).toMatchObject({ kind: 'screen', widthPx: 1920, widthMm: 531, distanceMm: 650 })
  })

  it('reads mm, commas between names, patterns, and parts in any order', () => {
    const { data, failed, normal } = play(study(), 'screen of S0, S1 = 400 mm, 2048x1536 px, 197 × 148 mm')
    expect(failed).toEqual([])
    expect(normal[0]).toBe(`screen of S0, S1 = ${TABLET}`)
    expect(keysOf(data)).toEqual(['0 *', '1 *'])
    expect(keysOf(play(study(), `screen of S* = ${TABLET}`).data)).toEqual(['0 *', '1 *', '2 *'])
  })

  it('keeps a stimulus on another screen when the study\'s screen is said, in either order', () => {
    const before = play(study(), `screen of S1 = ${TABLET}`, `screen = ${DESK}`)
    const after = play(study(), `screen = ${DESK}`, `screen of S1 = ${TABLET}`)
    expect(before.said[1]).toContain('1 stimulus with a screen of their own keep it')
    for (const { data } of [before, after]) {
      expect(keysOf(data)).toEqual(['* *', '1 *'])
      expect([0, 1, 2].map(s => surfaceOf(data, s, 0)?.widthPx)).toEqual([1920, 2048, 1920])
    }
  })

  it('tells people apart, two labs with one screen each, and some people on one stimulus', () => {
    const labs = play(study(), `screen for P0 P1 = ${DESK}`, `screen for P2 = ${TABLET}`)
    expect(labs.failed).toEqual([])
    expect([0, 1, 2].map(p => surfaceOf(labs.data, 1, p)?.widthPx)).toEqual([1920, 1920, 2048])
    const pair = play(study(), `screen = ${DESK}`, `screen of S1 for P2 = ${TABLET}`)
    expect(rowsOf(pair.data)).toHaveLength(2)
    expect(surfaceOf(pair.data, 1, 2)?.widthPx).toBe(2048)
    expect(surfaceOf(pair.data, 1, 1)?.widthPx).toBe(1920)
    // Said for everyone, it is the stimulus's one row.
    expect(keysOf(play(pair.data, `screen of S1 for P0 P1 = ${TABLET}`).data)).toEqual(['* *', '1 *'])
  })

  it('leaves what the tracker recorded, but replaces it on stimuli shown on another screen', () => {
    const tracked = study({ display: [0, 1, 2], eyes: [0, 1, 2] })
    const typed = play(tracked, `screen = ${TABLET}`)
    expect(typed.said[0]).toContain('what the tracker recorded stays')
    expect(surfaceOf(typed.data, 0, 0)).toMatchObject({ widthPx: 1920, pxFrom: 'tracker', distanceMm: 640 })
    expect(surfaceOf(play(tracked, `screen of S1 = ${TABLET}`).data, 1, 0)).toMatchObject({ widthPx: 2048, pxFrom: 'typed', distanceMm: 400, distanceFrom: 'typed' })
  })

  it('takes the real width of a picture gaze was mapped onto, and refuses its pixels', () => {
    const glasses = study({ frame: () => 'picture' })
    const done = play(glasses, 'screen of S0 = 60 cm wide, 80 cm')
    expect(done.failed).toEqual([])
    expect(surfaceOf(done.data, 0, 1)).toMatchObject({ kind: 'picture', widthPx: 800, widthMm: 600, heightMm: 450, distanceMm: 800 })
    expect(surfaceOf(done.data, 1, 1)?.mmFrom).toBeNull()
    expect(play(glasses, `screen of S0 = ${DESK}`).failed[0]).toContain('write its real width')
    expect(play(glasses, `screen = ${DESK}`).failed[0]).toContain('name them')
    expect(play(study(), 'screen = 60 cm wide').failed[0]).toContain('needs its width and height')
  })

  it('removes what was typed, at every reach', () => {
    const both = play(study(), `screen = ${DESK}`, `screen of S1 = ${TABLET}`).data
    expect(keysOf(play(both, 'remove screen of S1').data)).toEqual(['* *'])
    expect(keysOf(play(both, 'remove screen').data)).toEqual(['1 *'])
    expect(play(study(), 'remove screen').failed).toEqual(['no screen is typed there'])
  })

  it('refuses with what to write instead', () => {
    const data = study()
    const failed = (line: string) => play(data, line).failed.join(' ')
    expect(failed('screen of S9 = 60 cm')).toContain('no stimulus S9. Did you mean S0, S1, S2?')
    expect(failed('screen = 1920 x 1080')).toContain('is no size or distance')
    expect(failed('screen = 60 cm, 70 cm')).toContain('said twice')
    expect(failed('screen = 0 x 1080 px')).toContain('not above 0')
    expect(failed('screen')).toContain('usage: screen')
    expect(failed('screen S1 = 60 cm')).toContain('usage: screen')
    expect(play(data, 'screen = 1920 x 1080 px, 53.1 x 29.9 cm, 6.5 cm').said[0]).toContain('check: 6.5 cm is an unusual distance')
  })
})

describe('placement', () => {
  it('is one rule for the stimuli named; what it rests on is said', () => {
    const { data, said, failed, normal } = play(study(), 'placement of * = fitted')
    expect(failed).toEqual([])
    expect(normal[0]).toBe("placement of * = fitted")
    expect(said[0]).toContain("it rests on the screen's size in px, not known on 3 stimuli")
    expect(data.media.mappingRecord(data.media.mappingAt(0, SHARED))?.fit).toBe('fit')
    const at = play(data, 'placement of S0 = at 320 60 1280 960').data
    expect(at.media.mappingRecord(at.media.mappingAt(0, SHARED))).toMatchObject({ fit: 'custom', x: 320, width: 1280 })
    const gone = play(at, 'remove placement of S0').data
    expect(gone.media.isMapping(gone.media.mappingAt(0, SHARED))).toBe(false)
  })

  it('gives each way pictures were shown once, the most common first, and none while one is open', () => {
    const group = (...lines: string[]) => surfaceGroups(engineOf(play(study(), `screen = ${DESK}`, ...lines).data), names => names.join(' '))[0]
    const shown = (...lines: string[]) => group(...lines).placements
    const mixed = group('placement of S0 = at 320 60 1280 960', 'placement of S1 S2 = centred')
    const ways = mixed.placements
    expect(mixed.checks.find(c => c.key === 'placement')?.value).toBe('2 own size, centred; 1 at a position')
    expect(ways.map(w => w.fit)).toEqual(['centre', 'custom'])
    expect(ways.map(w => w.rect)).toEqual([null, { x: 320, y: 60, width: 1280, height: 960 }])
    expect(shown('placement of S0 = fitted')).toEqual([])
    expect(shown('placement of * = unknown')).toEqual([])
  })

  it('refuses words it does not know, and stimuli whose gaze is on the picture already', () => {
    expect(play(study(), 'placement of S0 = centered').failed[0]).toContain('Did you mean centred?')
    expect(play(study(), 'placement of S0 = at 1 2 3').failed[0]).toContain('four numbers')
    expect(play(study({ frame: () => 'picture' }), 'placement of S0 = fitted').failed[0]).toContain('none of these stimuli')
  })
})

describe('coordinates', () => {
  const shares = () => study({ frame: () => 'unknown', point: [0.4, 0.6] })

  it('takes only what the gaze values allow, as one row for everyone', () => {
    const { data, failed, said } = play(shares(), 'coordinates = share-bottom-left')
    expect(failed).toEqual([])
    expect(said[0]).toContain("they need the screen's size in px too")
    expect(data.media.coordinatesRecord(data.media.coordinatesAt(SHARED))?.coordinates).toBe('share-bottom-left')
    expect(play(shares(), 'coordinates = norm').failed[0]).toContain('which can be share-top-left or share-bottom-left')
    expect(play(study(), 'coordinates = norm').failed[0]).toContain('there is nothing to say')
  })

  it('moves the gaze once the screen is known', () => {
    const { data } = play(shares(), 'coordinates = share-bottom-left', `screen = ${DESK}`)
    const { x, y } = engineOf(data).cells ?? {}
    expect(x?.[0]).toBeCloseTo(0.4 * 1920, 2)
    expect(y?.[0]).toBeCloseTo(0.4 * 1080, 2)
  })
})

describe('the checks inspect prints', () => {
  /** The checks of each surface, `needed` first letter by state, and its lines. */
  const printed = async (data: DataType) => (await inspect(engineOf(data))).surfaces.map(s => ({ checks: s.checks.map(c => `${c.check}: ${c.state}, ${c.value}`), operations: s.operations ?? [] }))
  const fill = (line: string) =>
    line
      .replace('… x … px', '1920 x 1080 px')
      .replace('… x … cm', '53.1 x 29.9 cm')
      .replace('… cm wide', '60 cm wide')
      .replace(/… cm$/, '65 cm')
      .replace(/ = fitted \|.*/, ' = fitted')
      .replace(/ = (share-top-left|norm) \|.*/, ' = $1')

  it('say what is open, in lines that answer all of it', async () => {
    const [surface] = await printed(study())
    expect(surface.checks).toEqual(['Screen: needed, Not known', 'Real size: optional, Not known', 'Eye distance: optional, Not known', 'Placement: needed, Not said'])
    expect(surface.operations).toEqual(['screen = … x … px, … x … cm, … cm', 'placement of * = fitted | centred | top-left | stretched | at x y width height | unknown'])
  })

  it('keep what was typed in the line, and ask nothing the tracker gave', async () => {
    const px = play(study(), 'screen = 1920 x 1080 px', 'placement of * = fitted').data
    expect((await printed(px))[0].operations).toEqual(['screen = 1920 x 1080 px, … x … cm, … cm'])
    const tracked = play(study({ display: [0, 1, 2] }), 'placement of * = centred').data
    expect((await printed(tracked))[0].operations).toEqual(['screen = … cm'])
  })

  it('give each real picture its line, with the width already typed', async () => {
    const glasses = play(study({ frame: () => 'picture', stimuli: 2 }), 'screen of S0 = 60 cm wide').data
    expect(await printed(glasses)).toEqual([
      { checks: ['Measured on: known, 2 real pictures', 'Real size: optional, 1 of 2 known', 'Eye distance: optional, Not known'], operations: ['screen of S0 = 60 cm wide, … cm', 'screen of S1 = … cm wide, … cm'] },
    ])
  })

  it('tell surfaces apart: another screen, two labs, pictures beside a screen', async () => {
    const mixed = study({ frame: s => (s === 2 ? 'picture' : 'screen') })
    const { surfaces } = await inspect(engineOf(play(mixed, `screen = ${DESK}`, 'screen of S1 = 2048 x 1536 px').data))
    expect(surfaces.map(s => s.stimuli)).toEqual([['S0'], ['S1'], ['S2']])
    expect(surfaces.map(s => s.operations?.[0])).toEqual(['placement of S0 = fitted | centred | top-left | stretched | at x y width height | unknown', 'screen of S1 = 2048 x 1536 px, … x … cm, … cm', 'screen of S2 = … cm wide, … cm'])
  })

  const STUDIES: Record<string, Study> = {
    'one screen': {},
    'two labs, one tracked': { display: [0, 1], eyes: [0] },
    'mapped pictures': { frame: () => 'picture' },
    'a screen and pictures': { frame: s => (s === 0 ? 'picture' : 'screen') },
    shares: { frame: () => 'unknown', point: [0.4, 0.6] },
    'some shares': { frame: (_, p) => (p === 2 ? 'unknown' : 'screen'), point: [0.4, 0.6] },
  }
  it.each(Object.entries(STUDIES))('are settled by their own lines, filled in: %s', async (_, given) => {
    let data = study(given)
    for (let round = 0; round < 3; round++) {
      const lines = (await printed(data)).flatMap(s => s.operations).map(fill)
      if (lines.length === 0) break
      const done = play(data, ...lines)
      expect(done.failed).toEqual([])
      data = done.data
    }
    const after = await inspect(engineOf(data))
    expect(after.surfaces.flatMap(s => s.checks.filter(c => c.state !== 'known'))).toEqual([])
    expect(after.surfaces.every(s => s.pxPerDegree !== undefined)).toBe(true)
  })

  it.each(Object.entries(STUDIES))('come back from the analysis as lines: %s', async (_, given) => {
    let data = study(given)
    for (let round = 0; round < 3; round++) data = play(data, ...(await printed(data)).flatMap(s => s.operations).map(fill)).data
    const lines = analysisToOperations(exportAnalysis(data), data)
    const again = play(study(given), ...lines)
    expect(again.failed).toEqual([])
    expect(rowsOf(again.data).length).toBe(rowsOf(data).length)
    expect((await inspect(engineOf(again.data))).surfaces).toEqual((await inspect(engineOf(data))).surfaces)
  })
})

describe('a placement nobody knows', () => {
  it('is said as such, asks nothing more, and takes no gaze off the picture', async () => {
    const { data } = play(study(), `screen = ${DESK}`, 'placement of S0 = unknown', 'placement of S1 S2 = fitted')
    const [surface] = (await inspect(engineOf(data))).surfaces
    expect(surface.checks.find(c => c.check === 'Placement')).toEqual({ check: 'Placement', state: 'unknown', value: 'Not known for 1', stimuli: ['S0'] })
    expect(surface.operations).toBeUndefined()
  })
})

describe('a screen nobody knows', () => {
  const said = (data: DataType, text: string) => applyOperation(data, text)

  it('takes visual angle from named stimuli alone, in place of the screen typed for the study', async () => {
    const base = said(study({ people: 2, stimuli: 2 }), 'screen = 1920 x 1080 px, 53.1 x 29.9 cm, 64 cm').data
    const { data, unmatched, normal } = said(base, 'screen of S0 = unknown')
    expect(unmatched).toEqual([])
    expect(normal).toBe('screen of S0 = unknown')
    const engine = new DataEngine()
    engine.loadDataset(data)
    expect([0, 1].map(s => engine.cells?.hasVisualAngle(s, 0))).toEqual([false, true])
    const { surfaces } = await inspect(engine)
    const unknown = surfaces.find(s => s.stimuli?.includes('S0'))
    expect(unknown?.checks.filter(c => ['Screen', 'Real size', 'Eye distance'].includes(c.check)).map(c => c.state)).toEqual(['unknown', 'unknown', 'unknown'])
    expect(unknown?.operations ?? []).not.toContainEqual(expect.stringMatching(/^screen/))
    expect(analysisToOperations(exportAnalysis(data), data).filter(line => line.startsWith('screen'))).toEqual(['screen = 1920 x 1080 px, 53.1 x 29.9 cm, 64 cm', 'screen of S0 = unknown'])
  })

  it('goes back to the recordings, and needs names', () => {
    const base = said(study({ people: 1, stimuli: 2 }), 'screen of S0 = unknown').data
    expect(said(base, 'remove screen of S0').data.media.screenIds === 0 || !said(base, 'remove screen of S0').data.media.isScreen(0)).toBe(true)
    expect(said(base, 'screen = unknown').unmatched[0]).toMatch(/named stimuli/)
  })
})

describe('mixed studies', () => {
  const printed = async (data: DataType) => (await inspect(engineOf(data))).surfaces.flatMap(s => s.operations ?? []).filter(line => !line.startsWith('placement'))
  const cellsOf = (data: DataType) => {
    const { cells } = engineOf(data)
    if (!cells) throw new Error('no cells')
    return cells
  }
  const distances = (data: DataType, stimuli: number[], people: number[]) => stimuli.map(s => people.map(p => surfaceOf(data, s, p)?.distanceMm))

  it('corrects one value without touching the others typed', () => {
    const data = play(study(), 'screen for P0 = 1920 x 1080 px, 53.1 x 29.9 cm, 65 cm', 'screen for P1 = 1920 x 1080 px, 53.1 x 29.9 cm, 70 cm', 'screen for P2 = 1920 x 1080 px, 53.1 x 29.9 cm').data
    const trials = [0, 1, 2].flatMap(s => [0, 1, 2].map(p => [s, p] as const))
    const screens = planScreens(data.media, cellsOf(data), { trials, values: { widthMm: 600, heightMm: 340 }, as: 'here' })
    const after = { ...data, media: data.media.apply({ screens: screens ?? [] }) }
    expect(distances(after, [0], [0, 1, 2])).toEqual([[650, 700, Number.NaN]])
    expect(surfaceOf(after, 2, 2)?.widthMm).toBe(600)
  })

  it('writes a line for the trials it completes alone: a stimulus said apart on the same size', async () => {
    const data = play(study({ display: [0, 1, 2] }), 'screen of S1 = 1920 x 1080 px, 53.1 x 29.9 cm', 'screen = 60 cm').data
    const lines = await printed(data)
    expect(lines).toEqual(['screen of S1 = 1920 x 1080 px, 53.1 x 29.9 cm, … cm'])
    const after = play(data, lines[0].replace('… cm', '40 cm')).data
    expect(distances(after, [0, 1], [0, 1])).toEqual([[600, 600], [400, 400]])
    expect(await printed(after)).toEqual([])
  })

  it('never reaches beside the trials named by stimulus and person', async () => {
    const data = play(study({ people: 2, stimuli: 2 }), `screen = ${DESK}`, 'screen of S0 for P0 = 800 x 600 px', 'screen of S1 for P1 = 800 x 600 px').data
    const lines = await printed(data)
    expect(lines).toEqual(['screen of S0 for P0 = 800 x 600 px, … x … cm, … cm', 'screen of S1 for P1 = 800 x 600 px, … x … cm, … cm'])
    const after = play(data, ...lines.map(line => line.replace('… x … cm, … cm', '40 x 30 cm, 50 cm'))).data
    expect([surfaceOf(after, 0, 1)?.widthPx, surfaceOf(after, 1, 0)?.widthPx]).toEqual([1920, 1920])
  })

  it('tells the recordings of one person apart, in the lines asked and in the analysis', async () => {
    const before = study({ people: 2, stimuli: 2 })
    const screens = planScreens(before.media, cellsOf(before), { trials: [[0, 0], [0, 1]], values: { widthPx: 800, heightPx: 600, widthMm: 400, heightMm: 300, distanceMm: 500 }, as: 'here' })
    const data = { ...before, media: before.media.apply({ screens: screens ?? [] }) }
    expect(await printed(data)).toEqual(['screen of S1 = … x … px, … x … cm, … cm'])
    const again = play(study({ people: 2, stimuli: 2 }), ...analysisToOperations(exportAnalysis(data), data))
    expect(again.failed).toEqual([])
    expect([0, 1].map(s => surfaceOf(again.data, s, 0)?.widthPx)).toEqual([800, Number.NaN])
  })

  it('asks people whose values count in other units apart, and says whom a choice fits', async () => {
    const data = study({ people: 2, stimuli: 1, recordings: [{ person: 0, stimuli: [0], frame: 'unknown', point: [0.4, 0.6] }, { person: 1, stimuli: [0], frame: 'unknown', point: [-400, -300] }] })
    expect((await printed(data)).filter(line => line.startsWith('coordinates'))).toEqual(['coordinates for P0 = share-top-left | share-bottom-left', 'coordinates for P1 = px-centre-up | px-centre-down'])
    expect(readingKinds(engineOf(data), [0, 1]).map(k => [k.units, k.participants])).toEqual([['share', [0]], ['centred-px', [1]]])
    expect(play(data, 'coordinates = share-top-left').failed[0]).toContain('for the others write coordinates for P0 = share-top-left')
    expect(play(data, 'coordinates of S0 for P0 = share-top-left').failed).toEqual([])
  })

  it('names the people where a stimulus holds gaze on a screen and gaze on its picture', async () => {
    const data = study({ people: 2, stimuli: 1, frame: (_, p) => (p === 1 ? 'picture' : 'screen') })
    const lines = await printed(data)
    expect(lines).toEqual(['screen = … x … px, … x … cm, … cm', 'screen of S0 for P1 = … cm wide, … cm'])
    expect(play(data, lines[1].replace('… cm wide, … cm', '60 cm wide, 80 cm')).failed).toEqual([])
    expect(play(data, 'screen of S0 = 60 cm wide, 80 cm').failed[0]).toContain('one line for P0 and one for P1')
  })

  it('asks nothing more of a picture whose size nobody knows', async () => {
    const data = play(study({ frame: () => 'picture', stimuli: 2 }), 'screen of S0 = unknown').data
    expect(await printed(data)).toEqual(['screen of S1 = … cm wide, … cm'])
    const unknown = (await inspect(engineOf(data))).surfaces.find(s => s.stimuli?.includes('S0'))
    expect(unknown?.checks.map(c => c.state)).toEqual(['known', 'unknown', 'unknown'])
  })

  it('places nothing by a rule that rests on a screen nobody knows', async () => {
    const data = play(study({ people: 1, stimuli: 1 }), 'placement of S0 = fitted', 'screen of S0 = unknown').data
    const [surface] = (await inspect(engineOf(data))).surfaces
    expect(surface.checks.find(c => c.check === 'Placement')?.state).toBe('unknown')
    const engine = engineOf(data)
    expect(engine.cells?.shown(data.media, 0, 0)).toMatchObject({ unplaced: true, region: null })
    // At its own size from the corner it lies in the scene's own pixels: that needs no screen.
    const corner = play(data, 'placement of S0 = top-left').data
    expect(engineOf(corner).cells?.shown(corner.media, 0, 0)?.region).toMatchObject({ x: 0, y: 0, width: 800 })
  })

  it('asks nothing of a study without gaze positions', async () => {
    const data = study()
    const bare = { ...data, evidence: { ...data.evidence, segments: { ...data.evidence.segments, x: null, y: null } } }
    expect((await inspect(engineOf(bare))).surfaces).toEqual([])
  })

  const APART: readonly Recorded[] = [{ person: 0, stimuli: [0] }, { person: 1, stimuli: [1] }]

  it('moves nobody to another screen by a join, and keeps what was typed for each when they part', () => {
    const data = play(study({ people: 2, stimuli: 2, recordings: APART }), `screen of S1 = ${TABLET}`).data
    const join = joinPatch(data.stimuli, [1], 0, 'lead')
    const one = { ...data, stimuli: data.stimuli.apply(join) }
    expect([0, 1].map(p => surfaceOf(one, 0, p)?.widthPx)).toEqual([Number.NaN, 2048])
    const typed = play(one, `screen for P0 = ${DESK}`)
    expect(typed.failed).toEqual([])
    expect([0, 1].map(p => surfaceOf(typed.data, 0, p)?.widthPx)).toEqual([1920, 2048])
    const apart = { ...typed.data, stimuli: typed.data.stimuli.apply(inversePatch(data.stimuli, join)) }
    expect([surfaceOf(apart, 0, 0)?.widthPx, surfaceOf(apart, 1, 1)?.widthPx]).toEqual([1920, 2048])
  })

  it('never reads a screen\'s size as a picture\'s when the two are joined', () => {
    const data = joined(play(study({ people: 2, stimuli: 2, recordings: [APART[0], { ...APART[1], frame: 'picture' }] }), `screen of S0 = ${DESK}`).data, 1, 0)
    expect(surfaceOf(data, 0, 1)).toMatchObject({ kind: 'picture', mmFrom: null, distanceFrom: null })
  })

  it('moves the people picked off a stimulus\'s own screen on that stimulus alone', () => {
    const both = [{ person: 0, stimuli: [0, 1] }, { person: 1, stimuli: [0, 1] }]
    const data = play(study({ people: 2, stimuli: 2, recordings: both }), `screen = ${DESK}`, `screen of S1 = ${TABLET}`).data
    const engine = engineOf(data)
    const groups = surfaceGroups(engine, names => names.join(' '))
    const task = new AnotherScreenTask(groups.find(g => g.px?.width === 2048)?.trials ?? [])
    task.by = 'people'
    task.picked = [0]
    task.typed = { widthPx: 800, heightPx: 600, widthMm: 400, heightMm: 300, distanceMm: 500 }
    const change = task.change(groups)
    if (!change || !engine.cells) throw new Error('no change')
    const after = { ...data, media: data.media.apply({ screens: planScreens(data.media, engine.cells, change) ?? [] }) }
    expect([0, 1].map(s => [0, 1].map(p => surfaceOf(after, s, p)?.widthPx))).toEqual([[1920, 1920], [800, 2048]])
  })

  it('says that a mapped picture is not attached, once its width and distance are known', async () => {
    const data = play(study({ people: 1, stimuli: 1, frame: () => 'picture', bare: [0] }), 'screen of S0 = 60 cm wide, 80 cm').data
    const [surface] = (await inspect(engineOf(data))).surfaces
    expect(surface.operations).toBeUndefined()
    expect(surface.checks.map(c => `${c.state}, ${c.value}`)).toEqual(['optional, 1 real picture, not attached', 'known, 60 cm wide', 'known, 80 cm'])
  })

  it('says whose pictures have no known place where only some were on a screen nobody knows', async () => {
    const data = play(study({ people: 2, stimuli: 1 }), 'placement of S0 = fitted', `screen = ${DESK}`, 'screen of S0 for P1 = unknown').data
    const seen = await inspect(engineOf(data))
    expect(seen.surfaces.map(s => [s.participants, s.checks.find(c => c.check === 'Placement')?.state])).toEqual([[['P0'], 'known'], [['P1'], 'unknown']])
    expect(seen.classification.methods).toContain('so hits of AOIs drawn on it are missing there')
  })

  it('asks for a screen also of a person whose other recording the tracker described', async () => {
    const data = study({ people: 1, stimuli: 2, recordings: [{ person: 0, stimuli: [0], tracked: 'eyes' }, { person: 0, stimuli: [1], tracked: 'eyesOnly' }] })
    expect(await printed(data)).toEqual(['screen = … x … px, … x … cm'])
  })

  it('names every stimulus where one is called *', async () => {
    const data = study({ people: 1, stimuli: 2 })
    const named = { ...data, stimuli: data.stimuli.apply({ items: [{ id: 0, rec: { name: '*', color: '' } }] }) }
    expect((await inspect(engineOf(named))).surfaces[0].operations?.[1]).toContain('placement of * S1 = ')
  })
})

/** Studies and typed lines drawn at random, the same on every run: what the lines of `inspect` promise has to hold for any of them. */
describe('any study', () => {
  const random = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const SIZES = ['1920 x 1080 px', '1920 x 1080 px, 53.1 x 29.9 cm', '800 x 600 px, 40 x 30 cm, 50 cm', '60 cm', '53.1 x 29.9 cm', 'unknown']
  const build = (seed: number) => {
    const next = random(seed)
    const pick = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)]
    const [people, stimuli] = [1 + Math.floor(next() * 3), 1 + Math.floor(next() * 3)]
    const recordings: Recorded[] = []
    for (let person = 0; person < people; person++) {
      const seen = Array.from({ length: stimuli }, (_, s) => s).filter(() => next() < 0.8)
      // In one recording, or a recording each.
      for (const on of next() < 0.5 ? [seen] : seen.map(s => [s])) {
        if (on.length === 0) continue
        const frame = pick(['screen', 'screen', 'picture', 'unknown'] as const)
        recordings.push({ person, stimuli: on, frame, tracked: frame === 'screen' && next() < 0.4 ? pick(['plain', 'eyes'] as const) : undefined, point: pick([[400, 300], [0.4, 0.6], [-400, -300]] as const) })
      }
    }
    if (recordings.length === 0) recordings.push({ person: 0, stimuli: [0] })
    const given: Study = { people, stimuli, recordings }
    const reach = () => `${next() < 0.6 ? ` of S${Math.floor(next() * stimuli)}` : ''}${next() < 0.4 ? ` for P${Math.floor(next() * people)}` : ''}`
    const lines = Array.from({ length: Math.floor(next() * 5) }, () => `screen${reach()} = ${pick(SIZES)}`)
    if (next() < 0.5) lines.push(`placement of S0 = ${pick(['fitted', 'top-left', 'unknown'])}`)
    // Stimuli nobody saw both of may be joined, before or after what is typed.
    const on = (s: number) => new Set(recordings.filter(r => r.stimuli.includes(s)).map(r => r.person))
    const join = stimuli > 1 && on(0).size > 0 && ![...on(0)].some(p => on(1).has(p)) && next() < 0.7
    return { given, lines, join }
  }
  /** The study with its stimuli joined, after the first of its lines. */
  const told = ({ given, lines, join }: ReturnType<typeof build>) => {
    const before = play(study(given), ...lines.slice(0, 2)).data
    return play(join ? joined(before, 1, 0) : before, ...lines.slice(2)).data
  }
  const fill = (line: string) =>
    line
      .replace('… x … px', '1920 x 1080 px')
      .replace('… x … cm', '53.1 x 29.9 cm')
      .replace('… cm wide', '60 cm wide')
      .replace(/… cm$/, '65 cm')
      .replace(/ = ([a-z-]+) \|.*/, ' = $1')
  /** Every known value of every trial, and where it is from. */
  const known = (data: DataType) => {
    const { cells } = engineOf(data)
    return Array.from(data.stimuli.order).flatMap(s => Array.from(data.participants.order).map(p => {
      const at = cells?.surface(s, p)
      return at ? { trial: `S${s} P${p}`, px: at.pxFrom && [at.widthPx, at.heightPx], mm: at.mmFrom && at.kind === 'screen' && [at.widthMm, at.heightMm], wide: at.mmFrom && at.widthMm, distance: at.distanceFrom && at.distanceMm, unknown: at.unknown } : null
    }))
  }
  const seeds = Array.from({ length: 120 }, (_, i) => i + 1)

  it('is settled by the lines asked, none refused and no value that was known changed', async () => {
    for (const seed of seeds) {
      const built = build(seed)
      const { lines } = built
      let data = told(built)
      const story = () => `seed ${seed}: ${lines.join('; ')}`
      let asked: string[] = []
      for (let round = 0; round < 4; round++) {
        asked = (await inspect(engineOf(data))).surfaces.flatMap(s => s.operations ?? []).map(fill)
        if (asked.length === 0) break
        const before = known(data)
        const done = play(data, ...asked)
        expect(done.failed, `${story()} then ${asked.join('; ')}`).toEqual([])
        known(done.data).forEach((now, i) => {
          const was = before[i]
          if (!was) return
          for (const key of ['px', 'mm', 'wide', 'distance'] as const) if (was[key]) expect(now?.[key], `${story()} then ${asked.join('; ')}: ${key} of ${was.trial}`).toEqual(was[key])
          expect(now?.unknown, `${story()} then ${asked.join('; ')}: ${was.trial}`).toBe(was.unknown)
        })
        data = done.data
      }
      expect(asked, story()).toEqual([])
      const open = (await inspect(engineOf(data))).surfaces.flatMap(s => s.checks.filter(c => c.state === 'needed' || c.state === 'optional'))
      expect(open, story()).toEqual([])
    }
  })

  it('comes back from its analysis the same', async () => {
    for (const seed of seeds) {
      const built = build(seed)
      const { given, lines, join } = built
      const data = told(built)
      const said = analysisToOperations(exportAnalysis(data), data)
      const again = play(join ? joined(study(given), 1, 0) : study(given), ...said)
      const story = `seed ${seed}: ${lines.join('; ')} came back as ${said.join('; ')}`
      expect(again.failed, story).toEqual([])
      expect(known(again.data), story).toEqual(known(data))
    }
  })
})
