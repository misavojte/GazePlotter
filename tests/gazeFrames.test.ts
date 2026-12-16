/**
 * Gaze frames (`data/media/placement.ts`, `data/media/screens.ts`): a
 * picture's placement as a rule per stimulus, read on each recording's own
 * screen; the screen a recording's gaze was measured on, from the tracker
 * first and typed values after; gaze coordinates moved into GazePlotter's
 * frame; the geometry a classifier measures angles on when only a size and
 * a distance are typed; the typed screens in the file form; and Pro Lab's
 * placements read as rules.
 */
import { describe, expect, it } from 'vitest'
import { placedRegion, fitOf } from '$lib/data/media/placement'
import { geometryOf, hasVisualAngle, pxPerDegree, resolveScreen, screenDegrees, toOwnFrame, unitsLike, type RecordingScreen, type ScreenRecord } from '$lib/data/media/screens'
import { MediaTable, SHARED, inverseMediaPatch, readMedia, writeMedia } from '$lib/data/media/table'
import { tobiiPlacement } from '$lib/data/ingest/formats/tobiiProject/format'
import type { SampleDisplay, SampleRecord } from '$lib/data/evidence/types'
import type { TobiiPlacement } from '$lib/data/ingest/formats/tobiiProject/experiment'
import { SampleBuffers, originColumns } from '$lib/data/evidence/samples'
import { implausible } from '$lib/prepare/screenPage'
import { planPlacement, planScreen } from '$lib/data/media/mediaChange'

const FULL_HD = { width: 1920, height: 1080 }

describe('placement rules', () => {
  it('fits a tall picture to the screen height, centred, proportions kept', () => {
    expect(placedRegion('fit', null, 1000, 2000, FULL_HD)).toEqual({ x: 690, y: 0, width: 540, height: 1080 })
  })

  it('enlarges a small picture to fit, and shrinks a large one', () => {
    expect(placedRegion('fit', null, 960, 540, FULL_HD)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(placedRegion('fit', null, 3840, 1080, FULL_HD)).toEqual({ x: 0, y: 270, width: 1920, height: 540 })
  })

  it('keeps its own pixels centred, spilling past a smaller screen evenly', () => {
    expect(placedRegion('centre', null, 800, 600, FULL_HD)).toEqual({ x: 560, y: 240, width: 800, height: 600 })
    expect(placedRegion('centre', null, 2000, 1000, FULL_HD)).toEqual({ x: -40, y: 40, width: 2000, height: 1000 })
  })

  it('stretches to the whole screen, and puts a picture at the top left in its own pixels', () => {
    expect(placedRegion('stretch', null, 800, 600, FULL_HD)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(placedRegion('corner', null, 800, 600, FULL_HD)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
  })

  it('reads the same rule on screens of different sizes, one rectangle each', () => {
    const small = placedRegion('fit', null, 1600, 1200, { width: 1280, height: 1024 })
    const wide = placedRegion('fit', null, 1600, 1200, FULL_HD)
    expect(small).toEqual({ x: 0, y: 32, width: 1280, height: 960 })
    expect(wide).toEqual({ x: 240, y: 0, width: 1440, height: 1080 })
  })

  it('keeps a typed rectangle as typed, and falls back to the corner without a screen', () => {
    const rect = { x: 12.5, y: 7, width: 300, height: 200 }
    expect(placedRegion('custom', rect, 800, 600, null)).toEqual(rect)
    expect(placedRegion('fit', null, 800, 600, null)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    expect(placedRegion('fit', null, Number.NaN, 600, FULL_HD)).toBeNull()
  })

  it('reads an unknown rule as the corner', () => {
    expect(fitOf('fit')).toBe('fit')
    expect(fitOf('sideways')).toBe('corner')
  })
})

const typedRow = (over: Partial<ScreenRecord> = {}): ScreenRecord => ({
  recording: SHARED,
  widthPx: Number.NaN,
  heightPx: Number.NaN,
  widthMm: Number.NaN,
  heightMm: Number.NaN,
  distanceMm: Number.NaN,
  coordinates: null,
  ...over,
})

const DISPLAY: SampleDisplay = { corners: [0, 0, 0, 510, 0, 0, 0, 290, 0], widthPx: 1920, heightPx: 1080 }

describe('a recording\'s screen', () => {
  it('takes what the tracker recorded over anything typed, and keeps a stated frame', () => {
    const s = resolveScreen(DISPLAY, 640, 'screen', null, typedRow({ widthPx: 1280, heightPx: 1024, widthMm: 400, heightMm: 300, distanceMm: 700, coordinates: 'share-bottom-left' }))
    expect(s).toMatchObject({ widthPx: 1920, heightPx: 1080, pxFrom: 'tracker', widthMm: 510, heightMm: 290, mmFrom: 'tracker', distanceFrom: 'tracker', coordinates: 'px-top-left' })
  })

  it('applies typed coordinates only where the format does not state them', () => {
    const row = typedRow({ coordinates: 'norm' })
    expect(resolveScreen(null, null, 'unknown', null, row).coordinates).toBe('norm')
    expect(resolveScreen(null, null, 'screen', null, row).coordinates).toBe('px-top-left')
    expect(resolveScreen(null, null, 'unknown', typedRow({ recording: 0 }), row).coordinates).toBe('norm')
  })

  it('fills each unknown from the recording\'s own row first, then the row for every recording', () => {
    const own = typedRow({ recording: 3, widthPx: 1280, heightPx: 1024 })
    const all = typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 })
    const s = resolveScreen(null, null, 'unknown', own, all)
    expect(s).toMatchObject({ widthPx: 1280, heightPx: 1024, pxFrom: 'typed', widthMm: 531, heightMm: 299, mmFrom: 'typed', distanceMm: 650, distanceFrom: 'typed' })
    expect(hasVisualAngle(s)).toBe(true)
  })

  it('needs both sides of a size, and every part for visual angle', () => {
    const half = resolveScreen(null, null, 'unknown', null, typedRow({ widthPx: 1920, widthMm: 531, heightMm: 299, distanceMm: 650 }))
    expect(half.pxFrom).toBeNull()
    expect(hasVisualAngle(half)).toBe(false)
    // A size is one row's pair: an own width never meets another row's height.
    const mixed = resolveScreen(null, null, 'unknown', typedRow({ recording: 0, widthPx: 1280 }), typedRow({ widthPx: 1920, heightPx: 1080 }))
    expect([mixed.widthPx, mixed.heightPx]).toEqual([1920, 1080])
    // Only positive values count.
    expect(resolveScreen(null, null, 'unknown', null, typedRow({ widthPx: 1920, heightPx: 0, distanceMm: -5 }))).toMatchObject({ pxFrom: null, distanceFrom: null })
    expect(hasVisualAngle(resolveScreen(DISPLAY, null, 'unknown', null, null))).toBe(false)
    expect(hasVisualAngle(resolveScreen(DISPLAY, null, 'unknown', null, typedRow({ distanceMm: 600 })))).toBe(true)
  })
})

const screen = (over: Partial<RecordingScreen>): RecordingScreen => ({ ...resolveScreen(null, null, 'unknown', null, typedRow({ widthPx: 1000, heightPx: 500 })), ...over })

describe('gaze coordinates in GazePlotter\'s frame', () => {
  const move = (s: RecordingScreen, x: number, y: number) => {
    const xs = Float32Array.of(x)
    const ys = Float32Array.of(y)
    const ok = toOwnFrame(s, xs, ys, 0, 1)
    return ok ? [xs[0], ys[0]] : null
  }

  it('flips y from the bottom left, and moves the origin from the centre', () => {
    expect(move(screen({ coordinates: 'px-bottom-left' }), 100, 100)).toEqual([100, 400])
    expect(move(screen({ coordinates: 'px-centre-down' }), -100, 50)).toEqual([400, 300])
    expect(move(screen({ coordinates: 'px-centre-up' }), -100, 50)).toEqual([400, 200])
  })

  it('scales shares, norm and height units to the screen\'s pixels', () => {
    expect(move(screen({ coordinates: 'share-top-left' }), 0.25, 0.5)).toEqual([250, 250])
    expect(move(screen({ coordinates: 'share-bottom-left' }), 0.25, 0.2)).toEqual([250, 400])
    // PsychoPy norm: -1 to 1, y up; (0.5, 0.5) is a quarter in from the top right.
    expect(move(screen({ coordinates: 'norm' }), 0.5, 0.5)).toEqual([750, 125])
    // PsychoPy height: screen heights from the centre, y up; 0.5 up is the top edge.
    expect(move(screen({ coordinates: 'height' }), 0.5, 0.5)).toEqual([750, 0])
  })

  it('leaves its own frame untouched, and changes nothing without a size', () => {
    expect(move(screen({}), 3, 4)).toEqual([3, 4])
    expect(move(screen({ coordinates: 'px-bottom-left', widthPx: Number.NaN, heightPx: Number.NaN, pxFrom: null }), 3, 4)).toBeNull()
  })
})

/** A sample record holding only what `geometryOf` reads. */
const record = (display: SampleDisplay | null): Pick<SampleRecord, 'display' | 'eyes' | 'columns'> => ({ display, eyes: 'both', columns: [] })

describe('gaze nobody described', () => {
  const like = (points: [number, number][]) => unitsLike(Float32Array.from(points, p => p[0]), Float32Array.from(points, p => p[1]), [[0, points.length]])
  it('tells shares and units counted from the centre from pixels, per recording', () => {
    expect(like([[0.2, 0.9], [1.05, -0.02]])).toBe('share')
    // Height units on a 16:9 screen reach 0.89 by 0.5, as norm units may: one answer for both, the user tells them apart.
    expect(like([[0.89, 0.5], [-0.89, -0.5]])).toBe('centred')
    expect(like([[1.17, 0.5], [-1.17, -0.5]])).toBe('centred')
    expect(like([[0.5, 0.5], [960, 540]])).toBeNull()
    // One code for missing data among many positions does not make shares pixels.
    expect(like([...Array.from({ length: 99 }, (): [number, number] => [0.4, 0.6]), [-9999, -9999]])).toBe('share')
    // A lost eye written as 0, 0 tells nothing.
    expect(like([[0, 0], [0, 0]])).toBeNull()
    expect(like([[Number.NaN, Number.NaN]])).toBeNull()
  })
})

describe('the geometry of typed screens', () => {
  const typed = resolveScreen(null, null, 'unknown', null, typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 }))

  it('puts the eye straight in front of the screen\'s centre at the typed distance', () => {
    const g = geometryOf(record(null), typed)
    expect(g?.display).toEqual({ corners: [0, 0, 0, 531, 0, 0, 0, 299, 0], widthPx: 1920, heightPx: 1080 })
    expect(g?.eye?.[0]).toBeCloseTo(265.5)
    expect(g?.eye?.[1]).toBeCloseTo(149.5)
    expect(Math.abs(g?.eye?.[2] ?? 0)).toBeCloseTo(650)
  })

  it('makes one degree at the centre span the pixels the Screen page says', () => {
    const g = geometryOf(record(null), typed)
    const eye = g?.eye
    if (!g || !eye) throw new Error('no geometry')
    const perPx = 531 / 1920
    const deg = pxPerDegree(typed) ?? 0
    const at = (px: number) => [px * perPx - eye[0], 149.5 - eye[1], -eye[2]]
    const a = at(960 - deg / 2)
    const b = at(960 + deg / 2)
    const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))
    expect((Math.acos(cos) * 180) / Math.PI).toBeCloseTo(1, 4)
    expect(deg).toBeCloseTo(41.0, 0)
    expect(screenDegrees(typed)).toBeCloseTo(44.4, 1)
  })

  it('has no geometry, and no visual angle, without a distance', () => {
    const none = resolveScreen(null, null, 'unknown', null, typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299 }))
    expect(geometryOf(record(null), none)).toBeNull()
    expect(pxPerDegree(none)).toBeNull()
  })
})

describe('a typed screen with eye positions the tracker recorded', () => {
  it('keeps the recorded eyes, on the typed plane in the tracker\'s display frame', () => {
    const withEyes: Pick<SampleRecord, 'display' | 'eyes' | 'columns'> = { display: null, eyes: 'both', columns: originColumns('both').map(name => ({ name, type: 'f32' as const, unit: 'mm', offset: 0, size: 0 })) }
    const typed = resolveScreen(null, 640, 'screen', null, typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299 }))
    expect(typed).toMatchObject({ distanceFrom: 'tracker', distanceMm: 640 })
    const g = geometryOf(withEyes, typed)
    expect(g).toEqual({ display: { corners: [0, 0, 0, 531, 0, 0, 0, 299, 0], widthPx: 1920, heightPx: 1080 }, eye: null })
    // The eyes' median 640 mm before the screen: 1 degree spans about 40 px at the centre.
    expect(pxPerDegree(typed)).toBeCloseTo(40.4, 1)
  })

  it('takes the viewing distance from the median of the eyes\' positions when packing', async () => {
    const b = new SampleBuffers()
    b.begin(5, 'both', true, false)
    const zs = [600, 640, 700, Number.NaN, 650]
    for (let i = 0; i < 5; i++) {
      b.timeUs[i] = i * 1000
      b.loz[i] = zs[i]
      b.roz[i] = zs[i] + 10
    }
    // Typed later, the screen lies at the tracker frame's z = 0: each sample's eyes averaged (605, 645, 705, 655), a missing one passed over.
    expect((await b.pack(1000, null)).eyeDistanceMm).toBe(650)
    // A display tilted 90 degrees about y: the distance is along its normal, x.
    b.lox.fill(300)
    b.rox.fill(320)
    expect((await b.pack(1000, { corners: [0, 0, 0, 0, 0, 510, 0, 290, 0], widthPx: 1920, heightPx: 1080 })).eyeDistanceMm).toBe(310)
    b.begin(5, 'both', false, false)
    expect((await b.pack(1000, null)).eyeDistanceMm).toBeNaN()
    // Eye columns blank throughout are not kept, so a typed distance counts.
    b.begin(5, 'both', true, false)
    for (const name of originColumns('both')) b.column(name).fill(Number.NaN)
    expect((await b.pack(1000, null)).columns.map(c => c.name)).toEqual(['timeUs', 'lx', 'ly', 'rx', 'ry'])
  })
})

describe('typed screens in the file form', () => {
  const row = typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650, coordinates: 'share-bottom-left' })

  it('reads back what it writes, the row for every recording and a recording\'s own', () => {
    const t = MediaTable.empty().apply({ screens: [{ id: 0, row }, { id: 1, row: typedRow({ recording: 2, widthPx: 1280, heightPx: 1024 }) }] })
    const { form } = writeMedia(t)
    expect(form.screens).toEqual([
      [-1, 1920, 1080, 531, 299, 650, 'share-bottom-left'],
      [2, 1280, 1024, null, null, null, null],
    ])
    const back = readMedia(form, 0, 3)
    expect(back.screenRecord(back.screenAt(SHARED))).toEqual(row)
    expect(back.screenRecord(back.screenAt(2))).toMatchObject({ recording: 2, widthPx: 1280, distanceMm: Number.NaN })
  })

  it('refuses two screens for one recording', () => {
    expect(() => readMedia({ screens: [[1, 1, 1, null, null, null, null], [1, 2, 2, null, null, null, null]] }, 0, 2)).toThrow()
  })

  it('undoes a typed screen to none', () => {
    const t = MediaTable.empty()
    const patch = { screens: [{ id: 0, row }] }
    const typedTable = t.apply(patch)
    const undone = typedTable.apply(inverseMediaPatch(t, patch, () => null))
    expect(undone.screenAt(SHARED)).toBe(t.screenAt(SHARED))
    expect(undone.isEmpty).toBe(true)
  })
})

describe('Pro Lab placements as rules', () => {
  const at = (stretch: TobiiPlacement['stretch'], horizontal: TobiiPlacement['horizontal'], vertical: TobiiPlacement['vertical']): TobiiPlacement => ({ mediaId: 'm', stretch, horizontal, vertical })
  const centred = at('NativeSize', 'Center', 'Center')

  it('reads centred and top left placements as rules, for screens of any size', () => {
    expect(tobiiPlacement(centred, 800, 600, [FULL_HD, { width: 1280, height: 1024 }])).toEqual({ fit: 'centre', rect: null })
    expect(tobiiPlacement(at('FitToScreen', 'Center', 'Center'), 3840, 2160, [FULL_HD])).toEqual({ fit: 'fit', rect: null })
    expect(tobiiPlacement(at('NativeSize', 'Left', 'Top'), 800, 600, [FULL_HD])).toEqual({ fit: 'corner', rect: null })
  })

  it('reads other alignments as a typed rectangle on one screen size, else as unknown', () => {
    expect(tobiiPlacement(at('NativeSize', 'Right', 'Bottom'), 800, 600, [FULL_HD])).toEqual({ fit: 'custom', rect: { x: 1120, y: 480, width: 800, height: 600 } })
    expect(tobiiPlacement(at('NativeSize', 'Right', 'Bottom'), 800, 600, [FULL_HD, { width: 1280, height: 1024 }])).toBeNull()
  })

  it('leaves a small picture fitted to a screen unknown: whether Pro Lab enlarges it was never seen', () => {
    expect(tobiiPlacement(at('FitToScreen', 'Center', 'Center'), 800, 600, [FULL_HD])).toBeNull()
  })
})

describe('the Screen page as one step', () => {
  const values = { widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650, coordinates: null }

  it('types the row for every recording, then changes it in place', () => {
    const first = planScreen(MediaTable.empty(), values, false, 'test')
    expect(first?.screens).toEqual([{ id: 0, row: { recording: SHARED, ...values } }])
    const t = MediaTable.empty().apply({ screens: first?.screens })
    expect(planScreen(t, values, false, 'test')).toBeNull()
    expect(planScreen(t, { ...values, distanceMm: 700 }, false, 'test')?.screens).toEqual([{ id: 0, row: { recording: SHARED, ...values, distanceMm: 700 } }])
  })

  it('takes the row away when nothing is typed in it, and single recordings\' rows on request', () => {
    const own = typedRow({ recording: 4, widthPx: 1280, heightPx: 1024 })
    const t = MediaTable.empty().apply({ screens: [{ id: 0, row: { recording: SHARED, ...values } }, { id: 1, row: own }] })
    const blank = { widthPx: Number.NaN, heightPx: Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: Number.NaN, coordinates: null }
    expect(planScreen(t, blank, false, 'test')?.screens).toEqual([{ id: 0, row: null }])
    expect(planScreen(t, values, true, 'test')?.screens).toEqual([{ id: 1, row: null }])
  })
})

describe('typed values that look wrong', () => {
  const values = { widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 }

  it('says nothing about a usual screen and distance', () => {
    expect(implausible(values)).toEqual({ size: [], distance: [] })
  })

  it('says a distance in the wrong unit, a size of 0, half a size, and a density off any screen', () => {
    expect(implausible({ ...values, distanceMm: 65 }).distance[0]).toContain('outside the usual 300 to 1500 mm')
    expect(implausible({ ...values, distanceMm: 0 }).distance[0]).toContain('above 0')
    expect(implausible({ ...values, heightPx: Number.NaN }).size).toContain('A size needs both its width and its height.')
    expect(implausible({ ...values, widthMm: 53.1, heightMm: 29.9 }).size[0]).toContain('36.2 px per mm')
    expect(implausible({ ...values, heightMm: 400 }).size[0]).toContain('differ by more than 10 %')
  })
})

describe('a placement not set', () => {
  const withPicture = () => {
    const t = MediaTable.empty()
    return t.apply({ media: [{ id: 0, row: { stimulus: 0, recording: SHARED, file: SHARED, width: 800, height: 600, startUs: 0, frameSource: null, frameUs: Number.NaN } }] })
  }

  it('reads as no rule, drawn at the corner, until one is chosen; the corner then is a rule too', () => {
    const t = withPicture()
    const m = t.mediumAt(0, SHARED)
    const unset = t.shown(m, t.mappingAt(0, SHARED), FULL_HD)
    expect(unset?.fit).toBeNull()
    expect(unset?.region).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    const put = planPlacement({ media: t }, [0], { fit: 'corner', rect: null }, 'test')
    expect(put?.mappings).toHaveLength(1)
    if (!put?.mappings) throw new Error('no mapping')
    const chosen = t.apply({ mappings: put.mappings })
    expect(chosen.shown(m, chosen.mappingAt(0, SHARED), FULL_HD)?.fit).toBe('corner')
  })
})
