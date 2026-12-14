import type { RangeSource } from '$lib/media/demux/types'
import { SqliteReader, sqliteInt, sqliteReal, sqliteText, sqliteTextOrNull, type SqliteValue } from '../lib/sqlite/sqlite'
import { refuse } from '../lib/refuse'
import { guidText } from './guid'
import { boolText, children, numberText, parseXml, wholeText } from './xml'

/**
 * `Data/AnalysisData/AnalysisData.db`, Pro Lab's EF Core SQLite database:
 * media with their sizes, recording metadata (numbers and the keys that link
 * it), AOIs with their key frames, and the selected gaze filter. Names,
 * free text and dates of recordings (AnalysisName, OriginalName, Info,
 * StartDateUtc) are never decoded. Pro Lab keeps the database in WAL mode:
 * the caller refuses a project whose `-wal` file holds pages (Pro Lab open,
 * or closed without a checkpoint), since this reader reads the main file only.
 *
 * The schema is gated by its EF Core migrations: one this reader was not
 * checked against is refused naming it.
 */

/** The EF Core migrations of the checked database (Pro Lab 26.18, database version 6). */
export const CHECKED_MIGRATIONS: readonly string[] = [
  '20220310132449_InitialMigration',
  '20220310192932_AddImageMediaToRecordingMetadataReference',
  '20220311105223_ApplyCascadeDeleteForWebReferences',
  '20220524103038_AddTrackMetadata',
]

export interface TobiiMediaRow {
  /** `Media.Id`: what AOIs link to. */
  id: string
  /** `Media.MediaKey`: the media file's key (`Media/*.xml` Key, a stimulus's MediaId, the second GUID of a Composite frame). */
  mediaKey: string
  kind: 'image' | 'video'
  /** Media pixels. */
  width: number
  height: number
  /** Video only. */
  durationUs: number | null
  /** Set when the media belongs to one recording (a screen recording or snapshot), else null. */
  recordingId: string | null
}

export interface TobiiRecordingRow {
  /** `RecordingMetadata.Id`. */
  id: string
  /** The .rec file's Key. */
  briefKey: string
  /** The participant's Key (`Participants/*.exp`). */
  participantKey: string
  /** Recording (screen) pixels. */
  width: number
  height: number
  durationUs: number
  gazeSamples: number
  validGazeSamples: number
  broken: boolean
  presentationLatencyUs: number
}

export interface TobiiAoiKeyFrame {
  /** On the media, µs from its start (0 for an image). */
  timeUs: number
  /** Whether the AOI is active from this key frame on. */
  active: boolean
  /** Vertices in media pixels, x then y. */
  points: Float64Array
}

export interface TobiiAoiRow {
  id: string
  /** `Media.Id` of the media it is drawn on. */
  mediaId: string
  name: string
  /** ARGB, 32 bits unsigned. */
  color: number
  /** In time order. */
  keyFrames: TobiiAoiKeyFrame[]
}

export type TobiiNoiseReduction = 'None' | 'MovingMedian' | 'MovingAverage'

/** The I-VT stage of a gaze filter (Olsen 2012, as Pro Lab names it). */
export interface TobiiIvtSettings {
  /** Velocity calculator window, ms (`WindowLengthInMilliseconds`). */
  velocityWindowMs: number
  /** Velocity threshold, degrees per second (`Threshold`). */
  thresholdDegPerS: number
  mergeAdjacent: { enabled: boolean; maxTimeMs: number; maxAngleDeg: number }
  discardShort: { enabled: boolean; minDurationMs: number }
  /** `IsReclassifyAsSaccadeEnabled`. */
  reclassifyAsSaccade: boolean
  /** `UseSnapshotBasedGazeDirection` (glasses snapshots; false for screen studies). */
  snapshotBasedGazeDirection: boolean
}

/** The gaze filter Pro Lab has selected for the project (`Global.SelectedFilterSetting`). */
export interface TobiiGazeFilter {
  id: string
  type: 'Ivt' | 'Raw'
  /** `SelectedEyeSelection` as stored (`Average`, `Left` and `Right` seen); `filter.ts` decides what it takes. */
  eyeSelection: string
  gapFillIn: { enabled: boolean; maxGapMs: number }
  noiseReduction: { kind: TobiiNoiseReduction; windowSamples: number; allowSmallerWindowNearEndpoints: boolean }
  /** Null for a Raw filter. */
  ivt: TobiiIvtSettings | null
}

export interface TobiiDatabase {
  media: TobiiMediaRow[]
  recordings: TobiiRecordingRow[]
  aois: TobiiAoiRow[]
  filter: TobiiGazeFilter
}

const id = (v: SqliteValue, what: string): string => guidText(sqliteText(v, what), what)
const optionalId = (v: SqliteValue, what: string): string | null => (v === null ? null : id(v, what))

/** Reads the parts of `AnalysisData.db` an import needs. */
export async function readDatabase(source: RangeSource): Promise<TobiiDatabase> {
  const db = await SqliteReader.open(source)
  const migrations: string[] = []
  for await (const row of db.rows('__EFMigrationsHistory', ['MigrationId'])) migrations.push(sqliteText(row.MigrationId, 'a migration id'))
  const unknown = migrations.filter(m => !CHECKED_MIGRATIONS.includes(m))
  if (unknown.length > 0) refuse(`the database has migrations this importer was not checked against: ${unknown.join(', ')}`)
  const missing = CHECKED_MIGRATIONS.filter(m => !migrations.includes(m))
  if (missing.length > 0) refuse(`the database lacks migrations ${missing.join(', ')}`)

  for await (const row of db.rows('TextAoi', ['Id'])) refuse(`the project has text AOIs (${id(row.Id, 'TextAoi.Id')} among them), which this importer does not read`)

  const owner = new Map<string, { kind: 'image' | 'video'; durationUs: number | null; recordingId: string | null }>()
  for await (const row of db.rows('ImageMedia', ['Id', 'RecordingMetadata_Id'])) {
    owner.set(id(row.Id, 'ImageMedia.Id'), { kind: 'image', durationUs: null, recordingId: optionalId(row.RecordingMetadata_Id, 'ImageMedia.RecordingMetadata_Id') })
  }
  for await (const row of db.rows('VideoMedia', ['Id', 'DurationMicroseconds', 'RecordingMetadata_Id'])) {
    const key = id(row.Id, 'VideoMedia.Id')
    if (owner.has(key)) refuse(`media ${key} is both an image and a video`)
    owner.set(key, { kind: 'video', durationUs: sqliteInt(row.DurationMicroseconds, 'VideoMedia.DurationMicroseconds'), recordingId: optionalId(row.RecordingMetadata_Id, 'VideoMedia.RecordingMetadata_Id') })
  }
  const media: TobiiMediaRow[] = []
  for await (const row of db.rows('Media', ['Id', 'MediaKey', 'Width', 'Height'])) {
    const key = id(row.Id, 'Media.Id')
    const kind = owner.get(key) ?? refuse(`media ${key} is neither an image nor a video`)
    media.push({ id: key, mediaKey: id(row.MediaKey, 'Media.MediaKey'), width: sqliteReal(row.Width, 'Media.Width'), height: sqliteReal(row.Height, 'Media.Height'), ...kind })
  }

  const recordings: TobiiRecordingRow[] = []
  const columns = ['Id', 'RecordingBriefKey', 'ParticipantKey', 'Width', 'Height', 'DurationMicroseconds', 'GazeSamples', 'ValidGazeSamples', 'IsBroken', 'PresentationLatencyMicroseconds'] as const
  for await (const row of db.rows('RecordingMetadata', columns)) {
    const broken = sqliteInt(row.IsBroken, 'RecordingMetadata.IsBroken')
    if (broken !== 0 && broken !== 1) refuse(`RecordingMetadata.IsBroken is ${broken}`)
    recordings.push({
      id: id(row.Id, 'RecordingMetadata.Id'),
      briefKey: id(row.RecordingBriefKey, 'RecordingMetadata.RecordingBriefKey'),
      participantKey: id(row.ParticipantKey, 'RecordingMetadata.ParticipantKey'),
      width: sqliteReal(row.Width, 'RecordingMetadata.Width'),
      height: sqliteReal(row.Height, 'RecordingMetadata.Height'),
      durationUs: sqliteInt(row.DurationMicroseconds, 'RecordingMetadata.DurationMicroseconds'),
      gazeSamples: sqliteInt(row.GazeSamples, 'RecordingMetadata.GazeSamples'),
      validGazeSamples: sqliteInt(row.ValidGazeSamples, 'RecordingMetadata.ValidGazeSamples'),
      broken: broken === 1,
      presentationLatencyUs: sqliteInt(row.PresentationLatencyMicroseconds, 'RecordingMetadata.PresentationLatencyMicroseconds'),
    })
  }

  const mediaIds = new Set(media.map(m => m.id))
  const aois: TobiiAoiRow[] = []
  for await (const row of db.rows('Aoi', ['Id', 'Name', 'KeyFrameData', 'Color', 'Media_Id'])) {
    const aoiId = id(row.Id, 'Aoi.Id')
    const mediaId = id(row.Media_Id, `AOI ${aoiId} Media_Id`)
    if (!mediaIds.has(mediaId)) refuse(`AOI ${aoiId} is drawn on media ${mediaId}, which is not there`)
    aois.push({
      id: aoiId,
      mediaId,
      name: sqliteTextOrNull(row.Name, `AOI ${aoiId} name`) ?? '',
      color: sqliteInt(row.Color, `AOI ${aoiId} color`) >>> 0,
      keyFrames: readKeyFrames(sqliteText(row.KeyFrameData, `AOI ${aoiId} KeyFrameData`), `AOI ${aoiId}`),
    })
  }

  return { media, recordings, aois, filter: await readSelectedFilter(db) }
}

/**
 * An AOI's `KeyFrameData`: `<aoi>` holding `<keyframe time isActive
 * canBeDeleted>` elements, each with `<vertex x y id>` points. Times are µs on
 * the media; vertices in media pixels, possibly outside it.
 */
export function readKeyFrames(xml: string, what: string): TobiiAoiKeyFrame[] {
  const root = parseXml(xml)
  if (root.name !== 'aoi') refuse(`${what} key frames are <${root.name}>, not <aoi>`)
  const attribute = (e: { attributes: Map<string, string> }, name: string, where: string): string => e.attributes.get(name) ?? refuse(`${where} has no ${name}`)
  const frames = root.children.map((frame, i) => {
    const where = `${what} key frame ${i}`
    if (frame.name !== 'keyframe') refuse(`${what} holds <${frame.name}>`)
    const vertices = children(frame, 'vertex')
    if (vertices.length !== frame.children.length) refuse(`${where} holds elements other than vertices`)
    if (vertices.length < 3) refuse(`${where} has ${vertices.length} vertices`)
    const points = new Float64Array(vertices.length * 2)
    vertices.forEach((v, k) => {
      points[2 * k] = numberText(attribute(v, 'x', where), `${where} x`)
      points[2 * k + 1] = numberText(attribute(v, 'y', where), `${where} y`)
    })
    return { timeUs: wholeText(attribute(frame, 'time', where), `${where} time`), active: boolText(attribute(frame, 'isActive', where), `${where} isActive`), points }
  })
  if (frames.length === 0) refuse(`${what} has no key frames`)
  for (let i = 1; i < frames.length; i++) if (frames[i].timeUs <= frames[i - 1].timeUs) refuse(`${what} key frames are not in time order`)
  return frames
}

const NOISE: readonly TobiiNoiseReduction[] = ['None', 'MovingMedian', 'MovingAverage']
const FILTER_PREFIX = 'Filter.'
const SELECTED = 'Global.SelectedFilterSetting'

/**
 * The selected gaze filter, from `StoredSetting` rows: `Global.SelectedFilterSetting`
 * names a filter GUID, whose settings are rows `Filter.<guid>.<Setting>`
 * (names compared ignoring case). Only those rows' values are decoded; a
 * filter's `Name` is free text and never read.
 */
async function readSelectedFilter(db: SqliteReader): Promise<TobiiGazeFilter> {
  const wanted: string[] = []
  for await (const { Name: name } of db.rows('StoredSetting', ['Name'])) {
    if (typeof name === 'string' && (name === SELECTED || (name.startsWith(FILTER_PREFIX) && !name.toLowerCase().endsWith('.name')))) wanted.push(name)
  }
  const values = new Map<string, string>()
  for await (const row of db.rows('StoredSetting', ['Name', 'Value'], { column: 'Name', values: wanted })) {
    values.set(sqliteText(row.Name, 'a setting name').toLowerCase(), sqliteTextOrNull(row.Value, `setting ${String(row.Name)}`) ?? '')
  }
  const selected = guidText(values.get(SELECTED.toLowerCase()) ?? refuse(`the project has no ${SELECTED}`), SELECTED)
  const prefix = `${FILTER_PREFIX}${selected}.`
  const setting = (key: string): string => values.get((prefix + key).toLowerCase()) ?? refuse(`the selected gaze filter has no ${key} setting`)
  const what = (key: string) => `gaze filter setting ${key}`
  const num = (key: string) => numberText(setting(key), what(key))
  const flag = (key: string) => boolText(setting(key), what(key))
  const oneOf = <T extends string>(key: string, allowed: readonly T[]): T => {
    const v = setting(key)
    return allowed.find(a => a === v) ?? refuse(`${what(key)} is ${v}, not one of ${allowed.join(', ')}`)
  }
  const type = oneOf('Type', ['Ivt', 'Raw'] as const)
  return {
    id: selected,
    type,
    eyeSelection: setting('SelectedEyeSelection'),
    gapFillIn: { enabled: flag('IsGapFillInEnabled'), maxGapMs: num('GapFillInMilliseconds') },
    noiseReduction: { kind: oneOf('SelectedFilterNoiseReductionType', NOISE), windowSamples: num('WindowSizeInSamples'), allowSmallerWindowNearEndpoints: flag('AllowSmallerWindowNearEndpoints') },
    ivt:
      type === 'Raw'
        ? null
        : {
            velocityWindowMs: num('WindowLengthInMilliseconds'),
            thresholdDegPerS: num('Threshold'),
            mergeAdjacent: { enabled: flag('IsMergeAdjacentFixationsEnabled'), maxTimeMs: num('MaxTimeBetweenFixations'), maxAngleDeg: num('MaxAngleBetweenFixations') },
            discardShort: { enabled: flag('IsDiscardShortFixationsEnabled'), minDurationMs: num('MinimumFixationDuration') },
            reclassifyAsSaccade: flag('IsReclassifyAsSaccadeEnabled'),
            snapshotBasedGazeDirection: flag('UseSnapshotBasedGazeDirection'),
          },
  }
}
