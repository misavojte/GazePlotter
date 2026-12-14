/**
 * Vendor AOI files read as outlines: shapes, key times on the recording,
 * hidden spans from the files' visibility, and what is left out.
 */
import { describe, expect, it } from 'vitest'
import { readAoiFile, type AoiFileRead } from '$lib/data/aois/aoiFiles'
import { shownSpans, UNTIL_END_US, keyOf, SOURCE_FILE } from '$lib/data/aois/outlines'

const rect = (x0: number, y0: number, x1: number, y1: number) =>
  `<Points><Point><X>${x0}</X><Y>${y0}</Y></Point><Point><X>${x1}</X><Y>${y1}</Y></Point></Points>`
const key = (t: number, visible: boolean, r: string, angle = 0) =>
  `<KeyFrame>${r}<PinPoints /><Visible>${visible}</Visible><Timestamp>${t}</Timestamp><Angle>${angle}</Angle></KeyFrame>`
const aoi = (name: string, keys: string[], extra = '') =>
  `<DynamicAOI><ID>1</ID><Enabled>true</Enabled><Scope>Local</Scope>${rect(0, 0, 10, 10)}<Type>Rectangle</Type><Name>${name}</Name><MovieFrameRate>24</MovieFrameRate>${extra}<KeyFrames>${keys.join('')}</KeyFrames><TrackedKeyFrames /></DynamicAOI>`
const begaze = (...aois: string[]) => `<?xml version="1.0"?>\n<ArrayOfDynamicAOI>${aois.join('')}</ArrayOfDynamicAOI>`

const read = (text: string): AoiFileRead => {
  const out = readAoiFile(text)
  if (!out) throw new Error('not read')
  return out
}
const named = (file: AoiFileRead, name: string) => {
  const outline = file.outlines.find(o => o.name === name)
  if (!outline) throw new Error(`no ${name}`)
  return outline.track
}

describe('BeGaze AOI XML', () => {
  // The map shrinks when its legend opens at 5 s (a hold key 80 ms before); the legend shows from 5 s to 9 s.
  const file = read(
    begaze(
      aoi('Map', [key(83_000, false, rect(0, 40, 640, 420)), key(1_000_000, true, rect(0, 40, 640, 420)), key(4_920_000, true, rect(0, 40, 640, 420)), key(5_000_000, true, rect(0, 40, 460, 420))]),
      aoi('Legend', [key(83_000, false, rect(460, 40, 640, 420)), key(5_000_000, true, rect(460, 40, 640, 420)), key(9_000_000, false, rect(460, 40, 640, 420))]),
      aoi('Old', [key(83_000, true, rect(0, 0, 5, 5))], '').replace('<Enabled>true</Enabled><Scope>Local</Scope>' + rect(0, 0, 10, 10) + '<Type>Rectangle</Type><Name>Old', '<Enabled>false</Enabled><Scope>Local</Scope>' + rect(0, 0, 10, 10) + '<Type>Rectangle</Type><Name>Old')
    )
  )

  it('reads each AOI as boxes keyed in µs on the recording, linear, from the file', () => {
    const map = named(file, 'Map')
    expect(Array.from(map.keyTimeUs)).toEqual([83_000, 1_000_000, 4_920_000, 5_000_000])
    expect(keyOf(map, 3)).toEqual({ timeUs: 5_000_000, shape: { kind: 'box', angle: 0, u0: 0, v0: 40, u1: 460, v1: 420 }, interpolation: 'linear', source: SOURCE_FILE })
  })

  it('turns Visible into shown spans: hidden until shown, and after a false key', () => {
    expect(shownSpans(named(file, 'Map').hidden)).toEqual([1_000_000, UNTIL_END_US])
    expect(shownSpans(named(file, 'Legend').hidden)).toEqual([5_000_000, 9_000_000])
  })

  it('says its frame time, that its AOIs are each recording own, and what it left out', () => {
    expect(file.frameUs).toBeCloseTo(1e6 / 24)
    expect(file.own).toBe(true)
    expect(file.left).toEqual([{ name: 'Old', why: 'switched off in the file' }])
  })

  it("reads where the movie begins from the editor's saved position, never one after the first key", () => {
    const at = (us: number) => `<CurrentTimestamp>${us}</CurrentTimestamp>`
    const map = (t: number, saved: string) => aoi('Map', [key(t, true, rect(0, 0, 10, 10)), key(8_000_000, false, rect(0, 0, 10, 10))], saved)
    // As on the BeGaze dynamic sample: the map first keyed at 2.2 s, the movie from 82.961 ms.
    expect(read(begaze(map(2_248_951, at(82_961)))).startUs).toBe(82_961)
    expect(read(begaze(map(82_882, at(82_882)))).startUs).toBe(82_882)
    // Saved mid-movie, or not saved: no start.
    expect(read(begaze(map(2_000_000, at(30_000_000)))).startUs).toBeNaN()
    expect(read(begaze(map(2_000_000, ''))).startUs).toBeNaN()
  })

  it('holds a first key back to the start only where the recording keys begin', () => {
    // BeGaze counts a map first keyed shown at the recording's first key as shown from the start, a legend first keyed later only from its key.
    const f = read(begaze(aoi('Map', [key(2_000_000, true, rect(0, 0, 10, 10)), key(8_000_000, false, rect(0, 0, 10, 10))]), aoi('Legend', [key(4_000_000, true, rect(0, 0, 10, 10)), key(8_000_000, false, rect(0, 0, 10, 10))])))
    expect(shownSpans(named(f, 'Map').hidden)).toEqual([0, 8_000_000])
    expect(shownSpans(named(f, 'Legend').hidden)).toEqual([4_000_000, 8_000_000])
  })

  it('reads an AOI never keyed as its outline, never shown', () => {
    const f = read(begaze(aoi('Map', [key(0, true, rect(0, 0, 10, 10))]), aoi('Legend', [])))
    expect(shownSpans(named(f, 'Legend').hidden)).toEqual([])
    expect(keyOf(named(f, 'Legend'), 0).shape).toEqual({ kind: 'box', angle: 0, u0: 0, v0: 0, u1: 10, v1: 10 })
  })

  it('turns a rectangle by its angle in degrees about its centre', () => {
    const f = read(begaze(aoi('Turned', [key(0, true, rect(0, 0, 20, 10), 90)])))
    const shape = keyOf(named(f, 'Turned'), 0).shape
    expect(shape.kind).toBe('box')
    if (shape.kind !== 'box') return
    expect(shape.angle).toBeCloseTo(Math.PI / 2)
    // Centre (10, 5) in the turned axes is u = 5, v = -10; the size stays 20 by 10.
    expect([shape.u0, shape.v0, shape.u1, shape.v1].map(n => Math.round(n * 1e6) / 1e6)).toEqual([-5, -15, 15, -5])
  })

  it('decodes names', () => {
    const f = read(begaze(aoi('Map &amp; key', [key(0, true, rect(0, 0, 10, 10))])))
    expect(f.outlines[0].name).toBe('Map & key')
  })
})

describe('Tobii AOI JSON', () => {
  const tobii = (keys: { IsActive: boolean; Seconds: number; Vertices: { X: number; Y: number }[] }[]) =>
    JSON.stringify({ Version: 2, Media: { MediaType: 1, Width: 1920, Height: 1080, MediaCount: 1, DurationMicroseconds: 10e6 }, Tags: [], Aois: [{ Name: 'Logo', Red: 1, Green: 2, Blue: 3, Tags: [], KeyFrames: keys }] })
  const box = [
    { X: 10, Y: 20 },
    { X: 110, Y: 20 },
    { X: 110, Y: 70 },
    { X: 10, Y: 70 },
  ]

  it('reads upright four corners as a box and the screen size', () => {
    const f = read(tobii([{ IsActive: true, Seconds: 0, Vertices: box }]))
    expect(keyOf(named(f, 'Logo'), 0).shape).toEqual({ kind: 'box', angle: 0, u0: 10, v0: 20, u1: 110, v1: 70 })
    expect([f.width, f.height, f.own]).toEqual([1920, 1080, null])
  })

  it('reads other corners as a polygon', () => {
    const f = read(tobii([{ IsActive: true, Seconds: 0, Vertices: [{ X: 0, Y: 0 }, { X: 10, Y: 0 }, { X: 5, Y: 9 }] }]))
    expect(keyOf(named(f, 'Logo'), 0).shape).toEqual({ kind: 'polygon', angle: 0, points: [0, 0, 10, 0, 5, 9] })
  })

  // The spans the event-channel reader gave before (active from a key to the next inactive one; still active at the last key: to the end).
  for (const [first, spans] of [[true, [0, 1_000_000, 5_000_000, UNTIL_END_US]], [false, [1_000_000, 5_000_000]]] as const) {
    it(`shows from active keys to inactive ones (first key ${first ? 'active' : 'inactive'})`, () => {
      const keys = [
        { IsActive: first, Seconds: 0, Vertices: box },
        { IsActive: !first, Seconds: 1, Vertices: box },
        { IsActive: first, Seconds: 5, Vertices: box },
      ]
      expect(shownSpans(named(read(tobii(keys)), 'Logo').hidden)).toEqual(spans)
    })
  }
})

describe('Not an AOI file', () => {
  it('returns null for other text', () => {
    expect(readAoiFile('Stimulus\tParticipant\n')).toBeNull()
    expect(readAoiFile('{"a": 1}')).toBeNull()
  })
})
