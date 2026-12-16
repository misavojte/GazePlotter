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
import { COORDINATES, EVERY, geometryOf, hasVisualAngle, pxPerDegree, readingOf, resolvePicture, resolveScreen, surfaceDegrees, toOwnFrame, unitsOf, type Coordinates, type ScreenRecord, type Surface } from '$lib/data/media/screens'
import { MediaTable, SHARED, inverseMediaPatch, readMedia, writeMedia } from '$lib/data/media/table'
import { tobiiPlacement } from '$lib/data/ingest/formats/tobiiProject/format'
import type { SampleDisplay, SampleRecord } from '$lib/data/evidence/types'
import type { TobiiPlacement } from '$lib/data/ingest/formats/tobiiProject/experiment'
import { SampleBuffers, originColumns } from '$lib/data/evidence/samples'
import { implausible } from '$lib/data/library/implausible'
import { planPlacement } from '$lib/data/media/mediaChange'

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

  it('keeps a typed rectangle as typed, and puts a picture nowhere where its rule needs a screen of unknown size', () => {
    const rect = { x: 12.5, y: 7, width: 300, height: 200 }
    expect(placedRegion('custom', rect, 800, 600, null)).toEqual(rect)
    for (const fit of ['fit', 'centre', 'stretch'] as const) expect(placedRegion(fit, null, 800, 600, null)).toBeNull()
    expect(placedRegion('corner', null, 800, 600, null)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    expect(placedRegion('fit', null, Number.NaN, 600, FULL_HD)).toBeNull()
  })

  it('puts a picture whose place is not known nowhere', () => {
    expect(placedRegion('unknown', null, 800, 600, FULL_HD)).toBeNull()
  })

  it('reads an unknown rule as the corner', () => {
    expect(fitOf('fit')).toBe('fit')
    expect(fitOf('sideways')).toBe('corner')
  })
})

const typedRow = (over: Partial<ScreenRecord> = {}): ScreenRecord => ({
  stimulus: EVERY,
  recording: SHARED,
  widthPx: Number.NaN,
  heightPx: Number.NaN,
  widthMm: Number.NaN,
  heightMm: Number.NaN,
  distanceMm: Number.NaN,
  ...over,
})

/** A screen from what the tracker recorded, its stimulus's row and its recording's. */
const resolved = (display: SampleDisplay | null, eyeMm: number | null, stated: ScreenRecord | null, base: ScreenRecord | null): Surface => resolveScreen({ display, eyeMm }, { stated, base })

const DISPLAY: SampleDisplay = { corners: [0, 0, 0, 510, 0, 0, 0, 290, 0], widthPx: 1920, heightPx: 1080 }

describe('the screen of a trial', () => {
  const own = typedRow({ widthPx: 1280, heightPx: 1024, widthMm: 400, heightMm: 300, distanceMm: 700 })

  it('takes what the tracker recorded over a typed row of the recording or the study, value by value', () => {
    expect(resolved(DISPLAY, 640, null, own)).toMatchObject({ widthPx: 1920, pxFrom: 'tracker', widthMm: 510, mmFrom: 'tracker', distanceMm: 640, distanceFrom: 'tracker' })
    expect(resolved(DISPLAY, null, null, own)).toMatchObject({ widthPx: 1920, pxFrom: 'tracker', distanceMm: 700, distanceFrom: 'typed' })
  })

  it('takes a stimulus\'s row whole, in place of what the tracker recorded', () => {
    expect(resolved(DISPLAY, 640, own, null)).toMatchObject({ widthPx: 1280, pxFrom: 'typed', widthMm: 400, mmFrom: 'typed', distanceMm: 700, distanceFrom: 'typed' })
    // One row is one whole screen: what it leaves out is not taken from another.
    const part = typedRow({ widthPx: 1280, heightPx: 1024 })
    expect(resolved(DISPLAY, 640, part, own)).toMatchObject({ widthPx: 1280, mmFrom: null, distanceFrom: null })
  })

  it('needs both sides of a size, only positive values, and every part for visual angle', () => {
    expect(resolved(null, null, null, typedRow({ widthPx: 1920, widthMm: 531, heightMm: 299, distanceMm: 650 }))).toMatchObject({ pxFrom: null, mmFrom: 'typed' })
    expect(resolved(null, null, null, typedRow({ widthPx: 1920, heightPx: 0, distanceMm: -5 }))).toMatchObject({ pxFrom: null, distanceFrom: null })
    expect(hasVisualAngle(resolved(DISPLAY, null, null, null))).toBe(false)
    expect(hasVisualAngle(resolved(DISPLAY, null, null, typedRow({ distanceMm: 600 })))).toBe(true)
  })

  it('gives a mapped picture degrees from its real width and distance, its height from its proportions', () => {
    const picture = resolvePicture({ width: 4000, height: 2000 }, typedRow({ stimulus: 0, widthMm: 8000, distanceMm: 4000 }))
    expect(picture).toMatchObject({ kind: 'picture', pxFrom: 'picture', heightMm: 4000, mmFrom: 'typed' })
    expect(surfaceDegrees(picture)).toBeCloseTo(90, 6)
    expect(pxPerDegree(picture)).toBeCloseTo(34.9, 1)
    expect(pxPerDegree(resolvePicture({ width: 4000, height: 2000 }, null))).toBeNull()
  })
})

describe('how gaze coordinates count', () => {
  const PX = { width: 1000, height: 500 }
  const move = (c: Coordinates, x: number, y: number, px: typeof PX | null = PX) => {
    const xs = Float32Array.of(x)
    const ys = Float32Array.of(y)
    return toOwnFrame(c, px, xs, ys, 0, 1) ? [xs[0], ys[0]] : null
  }

  it('is typed only where the format does not state it, a recording\'s own before everyone\'s', () => {
    const t = MediaTable.empty().apply({ coordinates: [{ id: 0, row: { recording: SHARED, coordinates: 'norm' } }, { id: 1, row: { recording: 2, coordinates: 'height' } }] })
    expect(readingOf('unknown', false, t, 0)).toEqual({ coordinates: 'norm', from: 'typed' })
    expect(readingOf('unknown', false, t, 2)).toEqual({ coordinates: 'height', from: 'typed' })
    expect(readingOf('screen', false, t, 2)).toEqual({ coordinates: 'px-top-left', from: 'file' })
    expect(readingOf('unknown', true, t, 2).from).toBe('file')
    expect(readingOf('unknown', false, MediaTable.empty(), 0)).toEqual({ coordinates: 'px-top-left', from: null })
  })

  it('flips y from the bottom left, and moves the origin from the centre', () => {
    expect(move('px-bottom-left', 100, 100)).toEqual([100, 400])
    expect(move('px-centre-down', -100, 50)).toEqual([400, 300])
    expect(move('px-centre-up', -100, 50)).toEqual([400, 200])
  })

  it('scales shares, norm and height units to the screen\'s pixels', () => {
    expect(move('share-top-left', 0.25, 0.5)).toEqual([250, 250])
    expect(move('share-bottom-left', 0.25, 0.2)).toEqual([250, 400])
    // PsychoPy norm: -1 to 1, y up; (0.5, 0.5) is a quarter in from the top right.
    expect(move('norm', 0.5, 0.5)).toEqual([750, 125])
    // PsychoPy height: screen heights from the centre, y up; 0.5 up is the top edge.
    expect(move('height', 0.5, 0.5)).toEqual([750, 0])
  })

  it('leaves its own frame untouched, and without a size only turns y the right way up', () => {
    expect(move('px-top-left', 3, 4, null)).toEqual([3, 4])
    expect(move('px-bottom-left', 3, 4, null)).toBeNull()
    const turned = (c: Coordinates) => {
      const y = Float32Array.of(0.25)
      toOwnFrame(c, null, Float32Array.of(0.5), y, 0, 1)
      return y[0]
    }
    expect(COORDINATES.filter(c => turned(c) < 0)).toEqual(['px-bottom-left', 'px-centre-up', 'share-bottom-left', 'norm', 'height'])
  })
})

/** A sample record holding only what `geometryOf` reads. */
const record = (display: SampleDisplay | null): Pick<SampleRecord, 'display' | 'eyes' | 'columns'> => ({ display, eyes: 'both', columns: [] })

describe('gaze nobody described', () => {
  const like = (points: [number, number][]) => unitsOf(Float32Array.from(points, p => p[0]), Float32Array.from(points, p => p[1]), [[0, points.length]])
  it('tells shares and units counted from the centre from pixels, per recording', () => {
    expect(like([[0.2, 0.9], [1.05, -0.02]])).toBe('share')
    // Height units on a 16:9 screen reach 0.89 by 0.5, as norm units may: one answer for both, the user tells them apart.
    expect(like([[0.89, 0.5], [-0.89, -0.5]])).toBe('centred')
    expect(like([[1.17, 0.5], [-1.17, -0.5]])).toBe('centred')
    expect(like([[0.5, 0.5], [960, 540]])).toBe('px')
    // From the centre about half of the gaze is below zero on both axes; a few glances off the screen are not.
    expect(like([[-400, 200], [300, -100], [-20, -30], [500, 250]])).toBe('centred-px')
    expect(like([...Array.from({ length: 9 }, (): [number, number] => [960, 540]), [-30, -20]])).toBe('px')
    // One code for missing data among many positions does not make shares pixels.
    expect(like([...Array.from({ length: 99 }, (): [number, number] => [0.4, 0.6]), [-9999, -9999]])).toBe('share')
    // A lost eye written as 0, 0 tells nothing.
    expect(like([[0, 0], [0, 0]])).toBeNull()
    expect(like([[Number.NaN, Number.NaN]])).toBeNull()
  })
})

describe('the geometry of typed screens', () => {
  const typed = resolved(null, null, null, typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 }))

  it('puts the eye straight in front of the screen\'s centre at the typed distance', () => {
    const g = geometryOf(record(null), typed)
    expect(g?.display).toEqual({ corners: [0, 0, 0, 531, 0, 0, 0, 299, 0], widthPx: 1920, heightPx: 1080 })
    expect(g?.eye?.[0]).toBeCloseTo(265.5)
    expect(g?.eye?.[1]).toBeCloseTo(149.5)
    expect(Math.abs(g?.eye?.[2] ?? 0)).toBeCloseTo(650)
  })

  it('makes one degree at the centre span the pixels the page of the screen says', () => {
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
    expect(surfaceDegrees(typed)).toBeCloseTo(44.4, 1)
  })

  it('has no geometry, and no visual angle, without a distance', () => {
    const none = resolved(null, null, null, typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299 }))
    expect(geometryOf(record(null), none)).toBeNull()
    expect(pxPerDegree(none)).toBeNull()
  })
})

describe('a typed screen with eye positions the tracker recorded', () => {
  it('keeps the recorded eyes, on the typed plane in the tracker\'s display frame', () => {
    const withEyes: Pick<SampleRecord, 'display' | 'eyes' | 'columns'> = { display: null, eyes: 'both', columns: originColumns('both').map(name => ({ name, type: 'f32' as const, unit: 'mm', offset: 0, size: 0 })) }
    const typed = resolved(null, 640, null, typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299 }))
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
  const row = typedRow({ widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 })

  it('reads back what it writes: the study\'s row, a recording\'s, a stimulus\'s, and coordinates', () => {
    const t = MediaTable.empty().apply({
      screens: [{ id: 0, row }, { id: 1, row: typedRow({ recording: 2, widthPx: 1280, heightPx: 1024 }) }, { id: 2, row: typedRow({ stimulus: 1, widthMm: 600 }) }],
      coordinates: [{ id: 0, row: { recording: SHARED, coordinates: 'share-bottom-left' } }],
    })
    const { form } = writeMedia(t)
    expect(form.screens).toEqual([
      [-1, -1, 1920, 1080, 531, 299, 650],
      [-1, 2, 1280, 1024, null, null, null],
      [1, -1, null, null, 600, null, null],
    ])
    expect(form.coordinates).toEqual([[-1, 'share-bottom-left']])
    const back = readMedia(form, 2, 3)
    expect(back.coordinatesOf(1)).toBe('share-bottom-left')
    expect(back.screenRecord(back.screenAt(1, SHARED))).toMatchObject({ stimulus: 1, widthMm: 600 })
    expect(back.screenRecord(back.screenAt(EVERY, SHARED))).toEqual(row)
    expect(back.screenRecord(back.screenAt(EVERY, 2))).toMatchObject({ recording: 2, widthPx: 1280, distanceMm: Number.NaN })
  })

  it('refuses two rows of one key', () => {
    expect(() => readMedia({ screens: [[-1, 1, 1, 1, null, null, null], [-1, 1, 2, 2, null, null, null]] }, 0, 2)).toThrow()
    expect(() => readMedia({ screens: [[-1, 1, 1, 1, null, null, null], [0, 1, 2, 2, null, null, null]] }, 1, 2)).not.toThrow()
    expect(() => readMedia({ coordinates: [[-1, 'norm'], [-1, 'height']] }, 0, 2)).toThrow()
  })

  it('undoes a typed screen to none', () => {
    const t = MediaTable.empty()
    const patch = { screens: [{ id: 0, row }] }
    const typedTable = t.apply(patch)
    const undone = typedTable.apply(inverseMediaPatch(t, patch, () => null))
    expect(undone.screenAt(EVERY, SHARED)).toBe(t.screenAt(EVERY, SHARED))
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

describe('typed values that look wrong', () => {
  const values = { widthPx: 1920, heightPx: 1080, widthMm: 531, heightMm: 299, distanceMm: 650 }

  it('says nothing about a usual screen and distance', () => {
    expect(implausible(values)).toEqual({ size: [], distance: [] })
  })

  it('says a distance or a size in the wrong unit, and proportions that differ', () => {
    expect(implausible({ ...values, distanceMm: 65 }).distance[0]).toContain('6.5 cm')
    expect(implausible({ ...values, widthMm: 53.1, heightMm: 29.9 }).size[0]).toContain('362 px per cm')
    expect(implausible({ ...values, heightMm: 400 }).size[0]).toContain('other proportions')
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
    // A typed position is a rule of its own, also where it starts at the corner.
    const typedAt = planPlacement({ media: chosen }, [0], { fit: 'custom', rect: { x: 0, y: 0, width: 800, height: 600 } }, 'test')
    expect(typedAt?.mappings?.[0].row?.fit).toBe('custom')
  })
})
