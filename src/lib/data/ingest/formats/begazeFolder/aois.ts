import { refuse } from '../lib/refuse'
import { listItems, NrbfObject, objectOf, readNrbf, type NrbfValue } from './nrbf'

/**
 * A BeGaze AOI list (a Stimulii row of type 4, linked from its stimulus's
 * `Related`): an NRBF `List<BegazeSharedLib.DynamicAOI>`. Shape kinds by
 * `AOIType` value: 1 rectangle (two corner points), 2 polygon. Other values
 * (the ellipse among them, whose number no real file has shown yet) and
 * tracked key frames are refused rather than guessed.
 */

export type BeGazeAoiShape = 'rectangle' | 'polygon'

export interface BeGazeKeyFrame {
  /** On the video, µs. */
  timeUs: number
  visible: boolean
  /** Flat x, y pairs in stimulus pixels. */
  points: number[]
  /** As stored; BeGaze's XML export of the same field is in degrees. */
  angle: number
  manual: boolean
}

export interface BeGazeAoi {
  name: string
  id: number
  /** Reading AOIs' level (Paragraph, Sentence, Word, Character); null or empty for drawn ones. */
  group: string | null
  shape: BeGazeAoiShape
  enabled: boolean
  visible: boolean
  /** The drawn shape: flat x, y pairs in stimulus pixels. */
  points: number[]
  angle: number
  keyFrames: BeGazeKeyFrame[]
  /** The frame rate of the video the keys were set on; 0 for a picture. */
  frameRate: number
  /** BeGaze's `EScope` and `AOIReadingType` values, as stored: their names are not known from the file. */
  scope: number
  readingType: number
}

const LIBRARY = 'BegazeSharedLib, Version=1.0.1.1,'
const LIST_CLASS = `System.Collections.Generic.List\`1[[BegazeSharedLib.DynamicAOI, ${LIBRARY}`
const SHAPES: Record<number, BeGazeAoiShape> = { 1: 'rectangle', 2: 'polygon' }

/** A `PointCollection` as flat x, y pairs. */
function pointsOf(collection: NrbfValue, what: string): number[] {
  const list = objectOf(objectOf(collection, 'BegazeSharedLib.PointCollection', what).get('CollectionBase+list'), 'System.Collections.ArrayList', what)
  return listItems(list).flatMap(item => {
    const point = objectOf(item, 'System.Drawing.Point', `a point of ${what}`)
    return [point.number('x'), point.number('y')]
  })
}

function checkedPoints(shape: BeGazeAoiShape, points: number[], what: string): number[] {
  const count = points.length / 2
  if (shape === 'rectangle' ? count !== 2 : count < 3) refuse(`${what} is a ${shape} of ${count} points`)
  return points
}

function aoiOf(value: NrbfValue, i: number): BeGazeAoi {
  const aoi = objectOf(value, 'BegazeSharedLib.DynamicAOI', `AOI ${i}`)
  if (aoi.library === null || !aoi.library.startsWith(LIBRARY)) refuse(`AOI ${i} comes from ${aoi.library ?? 'no library'}`)
  const name = aoi.string('name')
  const type = aoi.enumValue('type')
  const shape = SHAPES[type] ?? refuse(`AOI ${name} has shape type ${type}, which no real file has shown`)
  const tracked = listItems(aoi.object('trackedKeyFrames')).length
  if (tracked > 0) refuse(`AOI ${name} has ${tracked} tracked key frames, which are not read`)
  const group = aoi.get('group')
  if (group !== null && typeof group !== 'string') refuse(`AOI ${name} has a group that is not text`)
  const keyFrames = listItems(aoi.object('keyFrames')).map((item, k): BeGazeKeyFrame => {
    const key = objectOf(item, 'BegazeSharedLib.KeyFrame', `key ${k} of AOI ${name}`)
    return {
      timeUs: key.integer('timestamp'),
      visible: key.boolean('visible'),
      points: checkedPoints(shape, pointsOf(key.get('points'), `key ${k} of AOI ${name}`), `key ${k} of AOI ${name}`),
      angle: key.number('angle'),
      manual: key.boolean('manuallyCreated'),
    }
  })
  return {
    name,
    id: aoi.number('id'),
    group: typeof group === 'string' ? group : null,
    shape,
    enabled: aoi.boolean('enabled'),
    visible: aoi.boolean('visible'),
    points: checkedPoints(shape, pointsOf(aoi.get('points'), `AOI ${name}`), `AOI ${name}`),
    angle: aoi.number('angle'),
    keyFrames,
    frameRate: aoi.number('<MovieFrameRate>k__BackingField'),
    scope: aoi.enumValue('scope'),
    readingType: aoi.enumValue('m_eReadingType'),
  }
}

/** Every AOI of an AOI list file, enabled or not, in list order. */
export function readAois(bytes: Uint8Array): BeGazeAoi[] {
  const root = readNrbf(bytes).root
  if (!(root instanceof NrbfObject) || !root.className.startsWith(LIST_CLASS)) {
    return refuse(`the file holds ${root instanceof NrbfObject ? root.className : 'no object'}, not a BeGaze ${LIBRARY.slice(0, -1)} AOI list`)
  }
  return listItems(root).map(aoiOf)
}
