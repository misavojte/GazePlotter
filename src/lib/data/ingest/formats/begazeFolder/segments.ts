import { refuse } from '../lib/refuse'

/**
 * A custom trial's segmentation: the `CSegmentationInfo` XML in its run's
 * `RunsExtra` row of type 300. Each segment maps an interval of the custom
 * trial (`scene`, from 0) onto an interval of the source run (`source`, on
 * its trials laid end to end from trial `sourceTrialIndex`: see `cutsOf` in
 * study.ts); all in µs. A row that names no source reads as
 * null; one whose segment list is empty (a custom trial BeGaze kept without
 * data) reads with no segments.
 */

export interface BeGazeSegment {
  sourceStartUs: number
  sourceEndUs: number
  sceneStartUs: number
  sceneEndUs: number
}

export interface BeGazeSegmentation {
  /** The name given to the custom trial in BeGaze. */
  name: string
  sourceRunId: number
  /** The trial, by place in its run in start order from 0, that the source timeline starts with. */
  sourceTrialIndex: number
  segments: BeGazeSegment[]
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** The text of the first `<tag>` in `xml`, entities decoded and trimmed; null without one. */
function field(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)
  if (!m) return null
  return m[1]
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code: string) =>
      code[0] === '#' ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)) : (ENTITIES[code] ?? whole)
    )
    .trim()
}

/** A whole number field, refused when missing or not a whole number. */
function whole(xml: string, tag: string, what: string): number {
  const text = field(xml, tag)
  if (text === null || !/^-?\d+$/.test(text)) return refuse(`${what} has ${text === null ? 'no' : `a non-integer`} <${tag}>`)
  const n = Number(text)
  if (!Number.isSafeInteger(n)) refuse(`${what} <${tag}> ${text} is beyond the range read exactly`)
  return n
}

/** The body of the first `<tag>...</tag>`; null without one. */
const block = (xml: string, tag: string): string | null => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1] ?? null

function interval(segment: string, tag: string, what: string): [number, number] {
  const body = block(segment, tag) ?? refuse(`${what} has no <${tag}>`)
  const start = whole(body, 'Start', `${what} ${tag}`)
  const end = whole(body, 'End', `${what} ${tag}`)
  if (end < start) refuse(`${what} ${tag} ends before it starts`)
  return [start, end]
}

/** The segmentation of a custom trial's run, or null for a row that names no source. */
export function readSegmentation(xml: string): BeGazeSegmentation | null {
  if (!/<CSegmentationInfo[\s>]/.test(xml)) return refuse('the text is not a CSegmentationInfo')
  if (field(xml, 'DataSourceRunID') === null) return null
  const list = block(xml, 'Segments') ?? (/<Segments\s*\/>/.test(xml) ? '' : refuse('the segmentation has no <Segments>'))
  const segments = [...list.matchAll(/<CSegment>([\s\S]*?)<\/CSegment>/g)].map((m, i): BeGazeSegment => {
    const [sourceStartUs, sourceEndUs] = interval(m[1], 'DataSourceInterval', `segment ${i}`)
    const [sceneStartUs, sceneEndUs] = interval(m[1], 'SceneInterval', `segment ${i}`)
    return { sourceStartUs, sourceEndUs, sceneStartUs, sceneEndUs }
  })
  // Read outside the segment list, so no field of a segment is taken for the trial's own.
  const rest = xml.replace(/<Segments>[\s\S]*?<\/Segments>|<Segments\s*\/>/, '')
  return {
    name: field(rest, 'Name') ?? '',
    sourceRunId: whole(rest, 'DataSourceRunID', 'the segmentation'),
    sourceTrialIndex: whole(rest, 'DataSourceTrialIndex', 'the segmentation'),
    segments,
  }
}
