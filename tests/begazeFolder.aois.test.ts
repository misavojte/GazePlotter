/**
 * BeGaze AOI lists, frame tables and custom-trial segmentations on synthetic
 * files: shapes and keys, frame times, segments, and their refusals.
 */
import { describe, expect, it } from 'vitest'
import { readAois } from '$lib/data/ingest/formats/begazeFolder/aois'
import { readFrameTable } from '$lib/data/ingest/formats/begazeFolder/frames'
import { readSegmentation } from '$lib/data/ingest/formats/begazeFolder/segments'
import { aoiListFile, frameTableFile } from './begazeFolder.fixtures'

describe('readAois', () => {
  it('reads AOIs with their keys, in list order, enabled or not', () => {
    const bytes = aoiListFile([
      {
        name: 'Button',
        id: 3,
        points: [10, 20, 110, 70],
        keys: [
          { t: 41_965, visible: true, points: [10, 20, 110, 70] },
          { t: 2_000_000, visible: false, points: [15, 25, 115, 75], angle: 0, manual: false },
        ],
      },
      { name: 'Menu', id: 4, type: 2, enabled: false, group: null, points: [0, 0, 50, 0, 25, 40] },
    ])
    expect(readAois(bytes)).toEqual([
      {
        name: 'Button',
        id: 3,
        group: '',
        shape: 'rectangle',
        enabled: true,
        visible: true,
        points: [10, 20, 110, 70],
        angle: 0,
        keyFrames: [
          { timeUs: 41_965, visible: true, points: [10, 20, 110, 70], angle: 0, manual: true },
          { timeUs: 2_000_000, visible: false, points: [15, 25, 115, 75], angle: 0, manual: false },
        ],
        frameRate: 24,
        scope: 0,
        readingType: 0,
      },
      {
        name: 'Menu',
        id: 4,
        group: null,
        shape: 'polygon',
        enabled: false,
        visible: true,
        points: [0, 0, 50, 0, 25, 40],
        angle: 0,
        keyFrames: [],
        frameRate: 24,
        scope: 0,
        readingType: 0,
      },
    ])
  })

  it('reads an empty list', () => {
    expect(readAois(aoiListFile([]))).toEqual([])
  })

  it('refuses unknown shapes, tracked keys, wrong point counts and other lists', () => {
    expect(() => readAois(aoiListFile([{ name: 'E', type: 3, points: [0, 0, 1, 1] }]))).toThrow(/AOI E has shape type 3/)
    expect(() => readAois(aoiListFile([{ name: 'T', points: [0, 0, 1, 1], tracked: 1 }]))).toThrow(/AOI T has 1 tracked key frames/)
    expect(() => readAois(aoiListFile([{ name: 'R', points: [0, 0, 1, 1, 2, 2] }]))).toThrow(/AOI R is a rectangle of 3 points/)
    expect(() => readAois(aoiListFile([{ name: 'P', type: 2, points: [0, 0, 1, 1] }]))).toThrow(/AOI P is a polygon of 2 points/)
    expect(() => readAois(aoiListFile([{ name: 'K', points: [0, 0, 1, 1], keys: [{ t: 0, visible: true, points: [1, 1] }] }]))).toThrow(/key 0 of AOI K is a rectangle of 1 points/)
    const other = 'System.Collections.Generic.List`1[[BegazeSharedLib.DynamicAOI, BegazeSharedLib, Version=2.0.0.0, Culture=neutral, PublicKeyToken=null]]'
    expect(() => readAois(aoiListFile([], other))).toThrow(/Version=2\.0\.0\.0.*not a BeGaze BegazeSharedLib, Version=1\.0\.1\.1 AOI list/)
  })
})

describe('readFrameTable', () => {
  it('reads frame numbers and times into typed arrays', () => {
    const table = readFrameTable(frameTableFile(3, 24))
    expect([...table.frameNo]).toEqual([0, 1, 2])
    expect([...table.movieTimeS]).toEqual([1 / 24, 2 / 24, 3 / 24])
    expect([...table.pts]).toEqual([42, 83, 125])
    expect([...table.dts]).toEqual([42, 83, 125])
  })

  it('refuses another list', () => {
    expect(() => readFrameTable(frameTableFile(1, 24, 'System.Collections.Generic.List`1[[Other.TimeLookupInfo, Other]]'))).toThrow(/Other\.TimeLookupInfo.*not a BeGaze 1\.0\.1\.1 frame table/)
  })
})

const segmentation = (segments: string, rest = '<DataSourceRunID>4</DataSourceRunID><DataSourceTrialIndex>2</DataSourceTrialIndex>') =>
  `<?xml version="1.0" encoding="utf-16"?>
<CSegmentationInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <SegmentationSource>Manual</SegmentationSource>
  ${segments}
  ${rest}
  <Name>Task &amp; app</Name>
  <ID>3</ID>
</CSegmentationInfo>`
const segment = (s0: number, s1: number, c0: number, c1: number) =>
  `<CSegment><DataSourceInterval><Start>${s0}</Start><End>${s1}</End></DataSourceInterval><SceneInterval><Start>${c0}</Start><End>${c1}</End></SceneInterval></CSegment>`

describe('readSegmentation', () => {
  it('reads the source and every segment', () => {
    expect(readSegmentation(segmentation(`<Segments>${segment(159_600_000, 186_437_000, 0, 26_837_000)}${segment(200_000_000, 201_000_000, 26_837_000, 27_837_000)}</Segments>`))).toEqual({
      name: 'Task & app',
      sourceRunId: 4,
      sourceTrialIndex: 2,
      segments: [
        { sourceStartUs: 159_600_000, sourceEndUs: 186_437_000, sceneStartUs: 0, sceneEndUs: 26_837_000 },
        { sourceStartUs: 200_000_000, sourceEndUs: 201_000_000, sceneStartUs: 26_837_000, sceneEndUs: 27_837_000 },
      ],
    })
  })

  it('reads an empty segment list, and a row without a source as null', () => {
    expect(readSegmentation(segmentation('<Segments />'))?.segments).toEqual([])
    expect(readSegmentation(segmentation('<Segments />', ''))).toBeNull()
  })

  it('refuses other text and broken segments', () => {
    expect(() => readSegmentation('<Other />')).toThrow(/not a CSegmentationInfo/)
    expect(() => readSegmentation(segmentation(`<Segments>${segment(10, 5, 0, 5)}</Segments>`))).toThrow(/segment 0 DataSourceInterval ends before it starts/)
    expect(() => readSegmentation(segmentation(`<Segments>${segment(0, 5, 0, 5).replace('<Start>0</Start>', '<Start>x</Start>')}</Segments>`))).toThrow(/non-integer <Start>/)
    expect(() => readSegmentation(segmentation('', '<DataSourceRunID>4</DataSourceRunID>'))).toThrow(/no <Segments>/)
  })
})
