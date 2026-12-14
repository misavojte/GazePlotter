import { refuse } from '../lib/refuse'
import { guidText } from './guid'
import { at, boolAt, child, children, guidAt, isNil, parseXml, textAt, wholeAt, type XmlElement } from './xml'

/**
 * The experiment design files of a Pro Lab project, each one XML object:
 * `Data/Stimulus/*.exp` (a stimulus), `Data/Timeline/*.exp` (a timeline: its
 * stimuli and presentation contexts), `Data/Participants/*.exp` (a
 * participant) and `Data/Media/*.xml` (a media file stored in `Data/Media`).
 *
 * Not read: instruction text (Markup), participant properties, timeline
 * names, and the original path, name and hash of media files.
 */

export type TobiiStretch = 'FitToScreen' | 'NativeSize'
export type TobiiHorizontalAlignment = 'Left' | 'Center' | 'Right'
export type TobiiVerticalAlignment = 'Top' | 'Center' | 'Bottom'

/** How a visual stimulus places its media on the screen. */
export interface TobiiPlacement {
  /** `Media/*.xml` Key and `Media.MediaKey`. */
  mediaId: string
  /** FitToScreen scales the media to fit the screen; NativeSize shows it at its own pixel size. */
  stretch: TobiiStretch
  horizontal: TobiiHorizontalAlignment
  vertical: TobiiVerticalAlignment
}

export interface TobiiStimulus {
  /** `Key`: what timelines, presentation records and Composite frames name. */
  key: string
  name: string
  /** The .NET type of the stimulus: VisualStimulusTransport, InstructionsStimulusTransport, EyetrackerCalibrationStimulusTransport or another. */
  type: string
  /** `Channel`: CompositeChannel (drawn by the composite renderer, logged frame by frame) or WpfChannel. */
  channel: string
  /** Background colour, ARGB 32 bits unsigned. */
  background: number
  /** Visual stimuli only, else null. */
  placement: TobiiPlacement | null
}

export interface TobiiTimeline {
  /** `Key`: a recording's TimelineId. */
  key: string
  /** Stimulus keys, as listed. */
  stimulusKeys: string[]
  /** Presentation context ids: the second GUID of presentation records. */
  contextIds: string[]
}

export interface TobiiParticipant {
  key: string
  name: string
}

export interface TobiiMediaFile {
  key: string
  kind: 'image' | 'video'
  /** The file in `Data/Media`. */
  fileName: string
  fileSize: number
  width: number
  height: number
  /** 0 for images. */
  durationUs: number
}

const VISUAL = 'VisualStimulusTransport'
const STRETCH: readonly TobiiStretch[] = ['FitToScreen', 'NativeSize']
const HORIZONTAL: readonly TobiiHorizontalAlignment[] = ['Left', 'Center', 'Right']
const VERTICAL: readonly TobiiVerticalAlignment[] = ['Top', 'Center', 'Bottom']

function root(text: string, name: string, what: string): XmlElement {
  const r = parseXml(text)
  return r.name === name ? r : refuse(`${what} holds <${r.name}>, not <${name}>`)
}

const oneOf = <T extends string>(e: XmlElement, path: string, allowed: readonly T[], what: string): T => {
  const v = textAt(e, path, what)
  return allowed.find(a => a === v) ?? refuse(`${what} <${path}> is ${v}, not one of ${allowed.join(', ')}`)
}

function argb(e: XmlElement, what: string): number {
  const channel = (c: string) => {
    const v = wholeAt(e, c, what)
    return v >= 0 && v <= 255 ? v : refuse(`${what} ${c} is ${v}`)
  }
  return ((channel('A') << 24) | (channel('R') << 16) | (channel('G') << 8) | channel('B')) >>> 0
}

/**
 * Reads a `Data/Stimulus/*.exp` file. A visual stimulus's `StartPosition` is
 * 0 in every stimulus seen and its unit is not established, so any other
 * value is refused.
 */
export function readStimulus(text: string): TobiiStimulus {
  const what = 'a stimulus file'
  const r = root(text, 'StimulusTransportBase', what)
  const value = at(r, 'Value', what)
  const type = value.attributes.get('type')?.replace(/^.*:/, '') ?? refuse(`${what} names no stimulus type`)
  const key = guidAt(r, 'Key', what)
  const name = textAt(value, 'Name', what)
  let placement: TobiiPlacement | null = null
  if (type === VISUAL) {
    const where = `stimulus ${name}`
    const start = wholeAt(value, 'StartPosition', where)
    if (start !== 0) refuse(`${where} starts at position ${start}; only 0 has been seen`)
    placement = {
      mediaId: guidAt(value, 'MediaId', where),
      stretch: oneOf(value, 'Stretch', STRETCH, where),
      horizontal: oneOf(value, 'HorizontalAlignment', HORIZONTAL, where),
      vertical: oneOf(value, 'VerticalAlignment', VERTICAL, where),
    }
  }
  return {
    key,
    name,
    type,
    channel: textAt(value, 'Channel', what),
    background: argb(at(value, 'BackgroundColor', what), `stimulus ${name} background`),
    placement,
  }
}

/** Reads a `Data/Timeline/*.exp` file. */
export function readTimeline(text: string): TobiiTimeline {
  const what = 'a timeline file'
  const r = root(text, 'TimelineTransport', what)
  return {
    key: guidAt(r, 'Key', what),
    stimulusKeys: children(at(r, 'Stimuli', what), 'guid').map(g => guidText(g.text, `${what} stimulus`)),
    contextIds: children(at(r, 'Contexts', what), 'ContextTransport').map(c => guidAt(c, 'Id', `${what} context`)),
  }
}

/** Reads a `Data/Participants/*.exp` file: key and name, never its properties. */
export function readParticipant(text: string): TobiiParticipant {
  const what = 'a participant file'
  const r = root(text, 'ParticipantTransport', what)
  return { key: guidAt(r, 'Key', what), name: textAt(r, 'Name', what) }
}

/** Reads a `Data/Media/*.xml` file. */
export function readMediaFile(text: string): TobiiMediaFile {
  const what = 'a media file description'
  const r = root(text, 'FileDescriptor', what)
  const type = textAt(r, 'Type', what)
  if (type !== 'Image' && type !== 'Video') refuse(`${what} is of type ${type}, not Image or Video`)
  if (!boolAt(r, 'IsReady', what)) refuse(`${what} says its file is not ready`)
  const duration = child(r, 'Duration')
  return {
    key: guidAt(r, 'Key', what),
    kind: type === 'Image' ? 'image' : 'video',
    fileName: textAt(r, 'TargetFileName', what),
    fileSize: wholeAt(r, 'TargetFileSize', what),
    width: wholeAt(r, 'Dimensions/Width', what),
    height: wholeAt(r, 'Dimensions/Height', what),
    durationUs: duration === null || isNil(duration) ? 0 : wholeAt(duration, 'Microseconds', what),
  }
}
