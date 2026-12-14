import type { OutlineKey, OutlineShape } from '../types'
import type { Track } from '../hits/types'
import { isRecord } from '../fields'
import { KEY_TOLERANCE_US, SOURCE_FILE, UNTIL_END_US, stillTrack, trackOf, trackProblem } from './outlines'

/**
 * Vendor AOI files read as outlines: the AOIs a study's software drew on a
 * screen, with their keys and when each was shown. Engine-free and DOM-free,
 * so the app, the CLI and tests read them alike.
 *
 * - SMI BeGaze AOI Editor XML (`<ArrayOfDynamicAOI>`): one file per screen
 *   recording, keys in µs on the recording (checked against BeGaze's own
 *   Visible Time on a real export).
 * - Tobii Pro Lab AOI JSON (`.aois`, or `.json` with `Aois` and key frames):
 *   keys in seconds, read as recording time. Not checked against a Pro Lab
 *   export yet.
 *
 * Every key is linear to the next, as both programs draw them, and has
 * origin File import.
 */

/** One AOI of a file: its name and its outline, keys in µs on the recording. */
export interface FileOutline {
  name: string
  track: Track
}

export interface AoiFileRead {
  format: 'begaze' | 'tobii'
  outlines: FileOutline[]
  /** One frame's time in µs from the file's movie frame rate; NaN where it gives none. */
  frameUs: number
  /** Where the file's video begins on the recording, µs; NaN where it does not say. */
  startUs: number
  /** The screen's size in pixels where the file states it; NaN otherwise. */
  width: number
  height: number
  /** Whether the file says its AOIs are one recording's own (BeGaze scope Local); null where it does not say. */
  own: boolean | null
  /** AOIs left out, with why: switched off in the file, or a shape that cannot be read. */
  left: { name: string; why: string }[]
}

/** Whether `text` is a BeGaze AOI file. */
export const isBeGazeAoiFile = (text: string): boolean => /<DynamicAOI[\s>]/.test(text.slice(0, 4096))

/** Whether `json` is a Tobii AOI file: AOIs whose first key frame has IsActive and Seconds. */
export function isTobiiAoiFile(json: unknown): boolean {
  if (!isRecord(json) || !isRecord(json.Aois)) return false
  const first = Object.values(json.Aois)[0]
  if (!isRecord(first) || !isRecord(first.KeyFrames)) return false
  const key = Object.values(first.KeyFrames)[0]
  return isRecord(key) && 'IsActive' in key && 'Seconds' in key
}

/** The AOI file in `text`, or null when it is neither kind. Throws on a file of a kind that is damaged. */
export function readAoiFile(text: string): AoiFileRead | null {
  if (isBeGazeAoiFile(text)) return readBeGaze(text)
  const trimmed = text.trimStart()
  if (!trimmed.startsWith('{')) return null
  let json: unknown
  try {
    json = JSON.parse(trimmed)
  } catch {
    return null
  }
  return isTobiiAoiFile(json) ? readTobii(json) : null
}

// ── Shapes and visibility, shared ──

interface RawKey {
  timeUs: number
  shape: OutlineShape
  shown: boolean
}

/** The box or ellipse of two corners, turned by `angle` (radians) about its centre. */
function framed(kind: 'box' | 'ellipse', x0: number, y0: number, x1: number, y1: number, angle: number): OutlineShape | null {
  const w = Math.abs(x1 - x0)
  const h = Math.abs(y1 - y0)
  if (!(w > 0 && h > 0)) return null
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const u = cx * cos + cy * sin
  const v = cy * cos - cx * sin
  return { kind, angle, u0: u - w / 2, v0: v - h / 2, u1: u + w / 2, v1: v + h / 2 }
}

/** The polygon through these screen points, its numbers read along the axes `angle` turns. */
function polygon(points: readonly number[], angle: number): OutlineShape | null {
  if (points.length < 6) return null
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const out: number[] = []
  for (let i = 0; i < points.length; i += 2) out.push(points[i] * cos + points[i + 1] * sin, points[i + 1] * cos - points[i] * sin)
  return { kind: 'polygon', angle, points: out }
}

/** Four corners of an upright rectangle, in any order: its box. */
function uprightBox(points: readonly number[]): OutlineShape | null {
  if (points.length !== 8) return null
  const xs = [points[0], points[2], points[4], points[6]]
  const ys = [points[1], points[3], points[5], points[7]]
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  for (let i = 0; i < 4; i++) if ((xs[i] !== x0 && xs[i] !== x1) || (ys[i] !== y0 && ys[i] !== y1)) return null
  return framed('box', x0, y0, x1, y1, 0)
}

/**
 * The outline of keys in time order, or why it cannot be one. Keys within
 * the key tolerance are one key (the later wins). Before the first key the
 * AOI is hidden unless `holdsBack` (its first key is where the recording's
 * keys begin, so its state holds from the start); after the last key the
 * last key's state holds.
 */
function outlineOf(raw: RawKey[], holdsBack: boolean): Track | string {
  const sorted = [...raw].sort((a, b) => a.timeUs - b.timeUs)
  const keys: RawKey[] = []
  for (const key of sorted) {
    if (keys.length > 0 && key.timeUs - keys[keys.length - 1].timeUs <= KEY_TOLERANCE_US) keys[keys.length - 1] = key
    else keys.push(key)
  }
  if (keys.length === 0) return 'it has no key frame'
  const kind = keys[0].shape.kind
  if (keys.some(k => k.shape.kind !== kind)) return 'its key frames change shape kind'
  const hidden: number[] = []
  const hide = (from: number, to: number) => {
    if (!(to > from)) return
    if (hidden.length > 0 && hidden[hidden.length - 1] >= from) hidden[hidden.length - 1] = Math.max(hidden[hidden.length - 1], to)
    else hidden.push(from, to)
  }
  if (!(holdsBack && keys[0].shown)) hide(0, keys[0].timeUs)
  keys.forEach((key, k) => {
    if (!key.shown) hide(key.timeUs, k + 1 < keys.length ? keys[k + 1].timeUs : UNTIL_END_US)
  })
  const outline: OutlineKey[] = keys.map(key => ({ timeUs: key.timeUs, shape: key.shape, interpolation: 'linear', source: SOURCE_FILE }))
  const track = trackOf(outline, hidden.length > 0 && hidden[0] < 0 ? [] : hidden)
  return trackProblem(track) ?? track
}

// ── BeGaze ──

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decoded = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code: string) =>
    code[0] === '#' ? String.fromCodePoint(code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)) : (ENTITIES[code] ?? whole)
  )

/** The text of the first `<tag>` in `xml`, decoded and trimmed; null without one. */
const field = (xml: string, tag: string): string | null => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)
  return m ? decoded(m[1]).trim() : null
}

/** The bodies of every `<tag>...</tag>` in `xml`. */
const blocks = (xml: string, tag: string): string[] => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1])

/** The points of a `<Points>` list, as flat x, y numbers. */
const pointsOf = (xml: string): number[] => blocks(field(xml, 'Points') === null ? '' : (/<Points>([\s\S]*?)<\/Points>/.exec(xml)?.[1] ?? ''), 'Point').flatMap(p => [Number(field(p, 'X')), Number(field(p, 'Y'))])

function beGazeShape(type: string, points: number[], angle: number): OutlineShape | null {
  if (points.some(n => !Number.isFinite(n))) return null
  if (type === 'Rectangle' || type === 'Ellipse') {
    if (points.length !== 4) return null
    return framed(type === 'Rectangle' ? 'box' : 'ellipse', points[0], points[1], points[2], points[3], angle)
  }
  if (type === 'Polygon') return polygon(points, angle)
  return null
}

/**
 * One BeGaze AOI as BeGaze stores it, from its AOI Editor XML or from an
 * experiment folder's AOI list: its shape kind (`Rectangle` as two
 * corners, `Ellipse` as two corners, `Polygon`), the shape it was drawn as
 * and its key frames, angles in degrees.
 */
export interface BeGazeAoiKeys {
  name: string
  type: string
  drawn: { points: number[]; angleDeg: number }
  keys: { timeUs: number; points: number[]; angleDeg: number; shown: boolean }[]
}

/**
 * BeGaze AOIs as outlines, one rule for its XML and its experiment folder.
 * On a picture (`still`) an AOI holds its drawn shape throughout. On a
 * video an AOI never keyed was drawn and never shown; keys at the
 * recording's first keyed time hold their state back to its start, and
 * before an AOI's first key it is hidden (`outlineOf`).
 */
export function beGazeOutlines(aois: readonly BeGazeAoiKeys[], still: boolean): { outlines: FileOutline[]; left: AoiFileRead['left']; firstKeyUs: number } {
  const left: AoiFileRead['left'] = []
  const outlines: FileOutline[] = []
  const read: { name: string; raw: RawKey[]; keyed: boolean }[] = []
  for (const aoi of aois) {
    const { name, type } = aoi
    const raw: RawKey[] = []
    let broken = false
    for (const key of still ? [] : aoi.keys) {
      const shape = beGazeShape(type, key.points, (key.angleDeg * Math.PI) / 180)
      if (!Number.isFinite(key.timeUs) || !shape) {
        broken = true
        break
      }
      raw.push({ timeUs: key.timeUs, shape, shown: key.shown })
    }
    if (broken) {
      left.push({ name, why: `a ${type || 'shape'} key frame that cannot be read` })
      continue
    }
    if (raw.length === 0) {
      const shape = beGazeShape(type, aoi.drawn.points, (aoi.drawn.angleDeg * Math.PI) / 180)
      if (!shape) left.push({ name, why: `a ${type || 'shape'} that cannot be read` })
      else if (still) outlines.push({ name, track: stillTrack(shape, SOURCE_FILE) })
      // Never keyed: drawn in the editor and never shown on this recording.
      else read.push({ name, raw: [{ timeUs: 0, shape, shown: false }], keyed: false })
      continue
    }
    read.push({ name, raw, keyed: true })
  }
  // Keys at the recording's first keyed time hold their state back to its start.
  let first = Infinity
  for (const { raw, keyed } of read) if (keyed) for (const key of raw) first = Math.min(first, key.timeUs)
  for (const { name, raw } of read) {
    const start = Math.min(...raw.map(k => k.timeUs))
    const track = outlineOf(raw, start - first <= KEY_TOLERANCE_US)
    if (typeof track === 'string') left.push({ name, why: track })
    else outlines.push({ name, track })
  }
  return { outlines, left, firstKeyUs: first }
}

/** A BeGaze AOI Editor XML. `Angle` is read in degrees, turning a rectangle or ellipse about its centre. */
export function readBeGaze(text: string): AoiFileRead {
  const left: AoiFileRead['left'] = []
  let rate = Number.NaN
  let own: boolean | null = null
  const aois: BeGazeAoiKeys[] = []
  for (const aoi of blocks(text, 'DynamicAOI')) {
    // The AOI's own fields, outside its key frames.
    const head = aoi.replace(/<KeyFrames>[\s\S]*?<\/KeyFrames>/, '').replace(/<TrackedKeyFrames>[\s\S]*?<\/TrackedKeyFrames>/, '').replace(/<TrackedKeyFrames\s*\/>/, '')
    const name = field(head, 'Name') ?? ''
    if (name === '') continue
    if (field(head, 'Enabled') === 'false') {
      left.push({ name, why: 'switched off in the file' })
      continue
    }
    const scope = field(head, 'Scope')
    if (scope === 'Local') own = true
    else if (scope === 'Global' && own === null) own = false
    const fps = Number(field(head, 'MovieFrameRate'))
    if (Number.isFinite(fps) && fps > 0 && !Number.isFinite(rate)) rate = fps
    const frames = [...blocks(aoi.match(/<KeyFrames>([\s\S]*?)<\/KeyFrames>/)?.[1] ?? '', 'KeyFrame'), ...blocks(aoi.match(/<TrackedKeyFrames>([\s\S]*?)<\/TrackedKeyFrames>/)?.[1] ?? '', 'KeyFrame')]
    aois.push({
      name,
      type: field(head, 'Type') ?? '',
      drawn: { points: pointsOf(head), angleDeg: 0 },
      keys: frames.map(frame => ({ timeUs: Number(field(frame, 'Timestamp')), points: pointsOf(frame), angleDeg: Number(field(frame, 'Angle')) || 0, shown: field(frame, 'Visible') !== 'false' })),
    })
  }
  const { outlines, left: unread, firstKeyUs } = beGazeOutlines(aois, false)
  left.push(...unread)
  // The editor saves its position in the movie; on the BeGaze dynamic sample it is each recording's first frame:
  // from it, shown time equals BeGaze's own Visible Time to 0.15 ms for all 120 AOIs and participants. A position
  // after the first key was saved mid-movie and says nothing of the start.
  const saved = field(text, 'CurrentTimestamp')
  const at = saved === null || saved === '' ? Number.NaN : Number(saved)
  const startUs = Number.isFinite(at) && at >= 0 && at <= firstKeyUs + KEY_TOLERANCE_US ? at : Number.NaN
  return { format: 'begaze', outlines, frameUs: Number.isFinite(rate) ? 1e6 / rate : Number.NaN, startUs, width: Number.NaN, height: Number.NaN, own, left }
}

// ── Tobii ──

const valuesOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : isRecord(v) ? Object.values(v) : [])

/**
 * One Tobii Pro Lab AOI as Pro Lab stores it, in its AOI export or in a
 * project: key frames in µs on the media, each active or not from there
 * on, vertices in media pixels as flat x, y numbers.
 */
export interface TobiiAoiKeys {
  name: string
  keys: { timeUs: number; points: ArrayLike<number>; active: boolean }[]
}

/**
 * Tobii AOIs as outlines, one rule for the AOI export and the project:
 * vertices to a polygon (four upright corners to a box), each key linear to
 * the next, hidden where a key is inactive until the next key. On a picture
 * (`still`) an AOI of one active key holds it throughout.
 */
export function tobiiOutlines(aois: readonly TobiiAoiKeys[], still: boolean): { outlines: FileOutline[]; left: AoiFileRead['left'] } {
  const left: AoiFileRead['left'] = []
  const outlines: FileOutline[] = []
  for (const { name, keys } of aois) {
    const raw: RawKey[] = []
    for (const key of keys) {
      const points = Array.from(key.points)
      const shape = points.some(n => !Number.isFinite(n)) ? null : (uprightBox(points) ?? polygon(points, 0))
      if (!shape || !Number.isFinite(key.timeUs)) break
      raw.push({ timeUs: key.timeUs, shape, shown: key.active })
    }
    if (raw.length < keys.length) {
      left.push({ name, why: 'a key frame that cannot be read' })
      continue
    }
    if (still && raw.length === 1 && raw[0].shown) {
      outlines.push({ name, track: stillTrack(raw[0].shape, SOURCE_FILE) })
      continue
    }
    const track = outlineOf(raw, false)
    if (typeof track === 'string') left.push({ name, why: track })
    else outlines.push({ name, track })
  }
  return { outlines, left }
}

/** A Tobii Pro Lab AOI JSON: its AOIs by `tobiiOutlines`, Seconds as recording time. */
export function readTobii(json: unknown): AoiFileRead {
  const root = isRecord(json) ? json : {}
  const media = isRecord(root.Media) ? root.Media : {}
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN)
  const aois: TobiiAoiKeys[] = []
  for (const aoi of valuesOf(root.Aois)) {
    if (!isRecord(aoi)) continue
    const name = typeof aoi.Name === 'string' ? aoi.Name.trim() : ''
    if (name === '') continue
    const keys = valuesOf(aoi.KeyFrames)
      .filter(isRecord)
      .map(key => ({
        timeUs: num(key.Seconds) * 1e6,
        points: valuesOf(key.Vertices).flatMap(p => (isRecord(p) ? [num(p.X), num(p.Y)] : [Number.NaN, Number.NaN])),
        active: key.IsActive === true,
      }))
    aois.push({ name, keys })
  }
  const { outlines, left } = tobiiOutlines(aois, false)
  return { format: 'tobii', outlines, frameUs: Number.NaN, startUs: Number.NaN, width: num(media.Width), height: num(media.Height), own: null, left }
}
