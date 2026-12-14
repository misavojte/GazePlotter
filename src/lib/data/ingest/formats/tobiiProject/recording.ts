import { refuse } from '../lib/refuse'
import { guidText } from './guid'
import { at, children, numberAt, numberText, parseXml, textAt, wholeAt, wholeText, type XmlElement } from './xml'

/**
 * A recording's `Data/Recordings/<name>.rec` (`RecordingBrief`): its keys,
 * the properties an import needs, the screen geometry and its sensors with
 * their stream files. Info, RecordingName, start date and the timeline name
 * are never read.
 *
 * Every stream time is µs on the recording's clock ("High resolution system
 * clock"); a sensor this reader decodes must run on that clock.
 */

/** A point of the display area in the eye tracker's user coordinate system, mm. */
export interface TobiiPointMm {
  x: number
  y: number
  z: number
}

export interface TobiiSensor {
  /** `LogicalName`: Eyetracker, ElementPresentation, Recorder, Composite and others. */
  logicalName: string
  /** `DataType`, the .NET type of its records. */
  dataType: string
  /** The `.data` and `.index` paths, relative to `Data/Recordings`, with `/` separators. */
  dataPath: string
  indexPath: string
  /** The clock its times are on. */
  clockId: string
}

export interface TobiiRecordingBrief {
  /** `Key`: `RecordingMetadata.RecordingBriefKey`. */
  key: string
  participantId: string
  externalRecordingId: string
  /** The timeline it was recorded with (`Timeline/*.exp` Key). */
  timelineId: string
  /** `RecordingSoftwareVersion`. */
  softwareVersion: string
  gazeSamples: number
  validGazeSamples: number
  durationUs: number
  /** `PresentationLatency`, µs: added to a frame's presentation time to give when it shows. */
  presentationLatencyUs: number
  displayFrequencyHz: number
  faulted: boolean
  /** `RecordingDimensions`, pixels. */
  widthPx: number
  heightPx: number
  /** `ScreenSize`, mm. */
  screenWidthMm: number
  screenHeightMm: number
  /** `CalibrationPlane`: the display area's corners in the tracker's coordinates, mm. */
  displayArea: { lowerLeft: TobiiPointMm; upperLeft: TobiiPointMm; upperRight: TobiiPointMm }
  /** The eye tracker: `Model`, `GazeSamplingFrequency` (Hz), `SamplingInterval` (µs). */
  tracker: { model: string; frequencyHz: number; samplingIntervalUs: number }
  clockId: string
  sensors: TobiiSensor[]
}

/** Sensors this reader decodes: their clock must be the recording's. */
const DECODED = ['Eyetracker', 'ElementPresentation', 'Recorder', 'Composite']

/** Reads a `.rec` file. */
export function readRecordingBrief(text: string): TobiiRecordingBrief {
  const root = parseXml(text)
  if (root.name !== 'RecordingBrief') refuse(`the .rec file holds <${root.name}>, not <RecordingBrief>`)
  const what = 'the .rec file'
  const guid = (e: XmlElement, path: string) => guidText(textAt(e, path, what), `${what} <${path}>`)
  const properties = propertyMap(at(root, 'Properties/PropertyList', what))
  const property = (name: string, type: string): XmlElement => {
    const p = properties.get(name) ?? refuse(`${what} has no ${name} property`)
    if (p.type !== type) refuse(`${what} property ${name} is a ${p.type}, not a ${type}`)
    return p.value
  }
  const value = (name: string, type: string) => property(name, type).text.trim()
  const whole = (name: string, type: string) => wholeText(value(name, type), `${what} ${name}`)
  const point = (e: XmlElement, corner: string): TobiiPointMm => ({
    x: numberAt(e, `${corner}/X`, what),
    y: numberAt(e, `${corner}/Y`, what),
    z: numberAt(e, `${corner}/Z`, what),
  })
  const plane = property('CalibrationPlane', 'CalibrationPlaneTransport')
  const screen = property('ScreenSize', 'Size')
  const faulted = value('RecordingFaulted', 'Boolean')
  if (faulted !== 'true' && faulted !== 'false') refuse(`${what} RecordingFaulted is ${faulted}`)
  const clockId = guid(root, 'TimeSource/Id')

  const sensorElements = children(at(root, 'Sensors', what), 'RecordingSensor')
  const sensors = sensorElements.map(s => {
    const logicalName = textAt(s, 'LogicalName', 'a sensor')
    const sensor: TobiiSensor = {
      logicalName,
      dataType: textAt(s, 'DataType', `sensor ${logicalName}`),
      dataPath: textAt(s, 'FileName', `sensor ${logicalName}`).replace(/\\/g, '/'),
      indexPath: textAt(s, 'IndexFileName', `sensor ${logicalName}`).replace(/\\/g, '/'),
      clockId: guid(s, 'TimeSource/Id'),
    }
    if (DECODED.includes(logicalName) && sensor.clockId !== clockId) refuse(`sensor ${logicalName} runs on another clock than the recording`)
    return sensor
  })
  const eyetracker = sensors.findIndex(s => s.logicalName === 'Eyetracker')
  if (eyetracker < 0) refuse(`${what} has no Eyetracker sensor`)

  return {
    key: guid(root, 'Key'),
    participantId: guid(root, 'ParticipantId'),
    externalRecordingId: guid(root, 'ExternalRecordingId'),
    timelineId: guidText(value('TimelineId', 'Guid'), `${what} TimelineId`),
    softwareVersion: value('RecordingSoftwareVersion', 'String'),
    gazeSamples: whole('GazeSamples', 'Int32'),
    validGazeSamples: whole('ValidGazeSamples', 'Int32'),
    durationUs: wholeAt(property('RecordingDuration', 'Duration'), 'Microseconds', `${what} RecordingDuration`),
    presentationLatencyUs: whole('PresentationLatency', 'Int64'),
    displayFrequencyHz: whole('DisplayFrequency', 'Int32'),
    faulted: faulted === 'true',
    widthPx: wholeAt(root, 'RecordingDimensions/Width', what),
    heightPx: wholeAt(root, 'RecordingDimensions/Height', what),
    screenWidthMm: numberAt(screen, 'Width', `${what} ScreenSize`),
    screenHeightMm: numberAt(screen, 'Height', `${what} ScreenSize`),
    displayArea: { lowerLeft: point(plane, 'LowerLeft'), upperLeft: point(plane, 'UpperLeft'), upperRight: point(plane, 'UpperRight') },
    tracker: trackerOf(propertyMap(at(sensorElements[eyetracker], 'Properties/PropertyList', 'the Eyetracker sensor'))),
    clockId,
    sensors,
  }
}

/** `PropertyData` entries by `Name`: their `TypeName` and `DataValue`. */
function propertyMap(list: XmlElement): Map<string, { type: string; value: XmlElement }> {
  const out = new Map<string, { type: string; value: XmlElement }>()
  for (const p of children(list, 'PropertyData')) {
    const name = textAt(p, 'Name', 'a property')
    out.set(name, { type: textAt(p, 'TypeName', `property ${name}`), value: at(p, 'DataValue', `property ${name}`) })
  }
  return out
}

function trackerOf(properties: Map<string, { type: string; value: XmlElement }>): TobiiRecordingBrief['tracker'] {
  const get = (name: string) => properties.get(name)?.value ?? refuse(`the Eyetracker sensor has no ${name} property`)
  const frequencyHz = numberText(get('GazeSamplingFrequency').text, 'the Eyetracker GazeSamplingFrequency')
  if (frequencyHz <= 0) refuse(`the Eyetracker GazeSamplingFrequency is ${frequencyHz}`)
  return {
    model: get('Model').text.trim(),
    frequencyHz,
    samplingIntervalUs: wholeAt(get('SamplingInterval'), 'Microseconds', 'the Eyetracker SamplingInterval'),
  }
}
