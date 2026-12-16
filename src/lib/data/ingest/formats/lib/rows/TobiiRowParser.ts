import { RowParser } from './RowParser'
import { TOBII_SYSTEM_EVENTS, type TobiiParsingConfig } from './tobiiParsingConfig'
import { tobiiSampleColumns, type TobiiSampleColumns } from './tobiiSampleColumns'
import { RowPairing } from '$lib/data/events/intervals'
import { EVENT_STRIDE } from '$lib/data/binary/schema'
import type { DatasetExclusionIssue } from '$lib/data/types'
import { SampleBuffers } from '$lib/data/evidence/samples'
import type { SampleDisplay } from '$lib/data/evidence/types'
import type { DatasetSink } from '../../../kernel/sink'
import {
  bytesEqual,
  encodeString,
  endsWithBytes,
  splitByDelimiterBytes,
  startsWithBytes,
  stripBom,
  trimEndSpaces,
} from '$lib/data/ingest/utils/byteUtils'
import { countText, listNames } from '$lib/shared/format'

const EMPTY_KEY = -1
const AOI_HIT_PREFIX = 'AOI hit ['
/** Separator between the media and the AOI name in an AOI hit header. */
const AOI_MEDIA_SEPARATOR = ' - '
const EYE_TRACKER_SENSOR = 'Eye Tracker'
const MIN_SAMPLE_INTERVAL_US = 900
const MAX_SAMPLE_INTERVAL_US = 50000
/** Two rows further apart than this many sample intervals have a gap between them. */
const SAMPLE_INTERVAL_TOLERANCE_FACTOR = 1.5
/** Samples a recording's buffers hold before they first grow. */
const SAMPLE_CAPACITY = 1 << 16
/**
 * How far, px, a valid gaze point's mm may lie from the one mm per px of its
 * recording: Pro Lab exports px as whole pixels (0.5 px of rounding) and mm
 * to 0.1 mm (about 0.2 px), so a farther point says the two columns are not
 * one display.
 */
const SCALE_TOLERANCE_PX = 1
/** A buffered frame unit: start µs, end µs, category, x, y. */
const UNIT_STRIDE = 5
/** `aoiTarget`: the column's unit is not decided yet. */
const TARGET_UNKNOWN = -2
/** `aoiTarget`: the column's hits go to the recording's own unit. */
const TARGET_SCENE = -1

/**
 * Indices of every `<media> - <AOI>` separator in an AOI hit bracket text
 * that leaves both parts non-empty.
 */
function aoiSeparatorCuts(text: string): number[] {
  const cuts: number[] = []
  const sep = AOI_MEDIA_SEPARATOR
  for (let at = text.indexOf(sep, 1); at !== -1; at = text.indexOf(sep, at + 1)) {
    if (at + sep.length < text.length) cuts.push(at)
  }
  return cuts
}

/**
 * The `Mapped ... [name]` columns of one snapshot or page, as packed
 * indices (a column the header lacks reads as an empty cell).
 */
type FrameColumns = {
  name: string
  pCategory: number
  pCategoryIndex: number
  pMappedFixationX: number
  pMappedFixationY: number
  /** Both mapped fixation columns exist for this name: its coordinate frame. */
  hasMappedFixation: boolean
}

/** Every start and end marker of one name in one recording, paired when the recording ends. */
type Markers = { name: string; starts: number[]; ends: number[] }

/** Marker times as an event run (onset, 0 duration per marker, sorted by onset): what `RowPairing` pairs. */
function markerRun(times: number[]): Float64Array {
  times.sort((a, b) => a - b)
  const run = new Float64Array(times.length * EVENT_STRIDE)
  for (let i = 0; i < times.length; i++) run[i * EVENT_STRIDE] = times[i]
  return run
}

/** The unit a run of rows with one eye-movement type and index is building, and the AOI columns it hit. */
class OpenUnit {
  open = false
  startUs = 0
  category = 0
  categoryBytes: Uint8Array | null = null
  indexBytes: Uint8Array | null = null
  context = EMPTY_KEY
  x = Number.NaN
  y = Number.NaN
  readonly hitFlags: Uint8Array
  hitCount = 0

  constructor(aoiColumns: number) {
    this.hitFlags = new Uint8Array(aoiColumns)
  }
}

/**
 * A frame lane: the gaze the export mapped onto one snapshot (its `Mapped
 * fixation X/Y [name]` columns, or the unsuffixed pair), read only while the
 * snapshot's interval is open. Each recording's lane is a recording of its
 * own on the same clock, written when the recording ends, because its markers
 * must pair first: a lane whose markers do not pair is dropped whole.
 */
class FrameLane {
  /** Between a start and an end marker of its name now (the first start opens it). */
  open = false
  /** In the open units' rows, or open: read on every Eye Tracker row. */
  live = false
  /** A marker of its name since the last Eye Tracker row, µs, else NaN: the edge of its units. */
  edgeUs = Number.NaN
  readonly markers: Markers
  readonly unit: OpenUnit
  /** The recording's units, UNIT_STRIDE numbers each, reused for every recording. */
  units = new Float64Array(UNIT_STRIDE * 256)
  count = 0
  /** The AOI columns each unit hit: unit i's are hitColumns[hitEnds[i - 1] .. hitEnds[i]). */
  hitColumns = new Uint32Array(64)
  hitEnds = new Uint32Array(256)
  hitLength = 0
  /** Some unit of the recording has a mapped point. */
  mapped = false
  /** The participants of the recordings where it had markers but no mapped point. */
  readonly unmappedIn: string[] = []

  constructor(
    readonly name: string,
    readonly pCategory: number,
    readonly pCategoryIndex: number,
    readonly pX: number,
    readonly pY: number,
    aoiColumns: number
  ) {
    this.markers = { name, starts: [], ends: [] }
    this.unit = new OpenUnit(aoiColumns)
  }

  push(unit: OpenUnit, endUs: number): void {
    const n = this.count
    if ((n + 1) * UNIT_STRIDE > this.units.length) {
      const units = new Float64Array(this.units.length * 2)
      units.set(this.units)
      this.units = units
      const ends = new Uint32Array(this.hitEnds.length * 2)
      ends.set(this.hitEnds)
      this.hitEnds = ends
    }
    const at = n * UNIT_STRIDE
    this.units[at] = unit.startUs
    this.units[at + 1] = endUs
    this.units[at + 2] = unit.category
    this.units[at + 3] = unit.x
    this.units[at + 4] = unit.y
    if (unit.x === unit.x) this.mapped = true
    if (unit.hitCount > 0) {
      if (this.hitLength + unit.hitCount > this.hitColumns.length) {
        const columns = new Uint32Array(Math.max(this.hitColumns.length * 2, this.hitLength + unit.hitCount))
        columns.set(this.hitColumns)
        this.hitColumns = columns
      }
      const flags = unit.hitFlags
      for (let j = 0; j < flags.length; j++) if (flags[j] === 1) this.hitColumns[this.hitLength++] = j
    }
    this.hitEnds[n] = this.hitLength
    this.count = n + 1
  }

  /** Ready for the next recording; the buffers stay. */
  reset(): void {
    this.open = this.live = this.mapped = false
    this.edgeUs = Number.NaN
    this.markers.starts.length = this.markers.ends.length = 0
    this.unit.open = false
    this.count = this.hitLength = 0
  }
}

/**
 * mm per px along one axis of the display: the least-squares line through
 * the origin over a recording's valid gaze, kept within the scales that put
 * every point within SCALE_TOLERANCE_PX of it (one pass, no per-sample state).
 */
class AxisScale {
  private mmPx = 0
  private pxPx = 0
  /** The scales every point so far allows: low <= s <= high. */
  private low = 0
  private high = Infinity

  reset(): void {
    this.mmPx = this.pxPx = 0
    this.low = 0
    this.high = Infinity
  }

  add(px: number, mm: number): void {
    if (!(Number.isFinite(px) && Number.isFinite(mm))) return
    this.mmPx += mm * px
    this.pxPx += px * px
    // s (px - t) <= mm <= s (px + t), solved for s.
    const above = px + SCALE_TOLERANCE_PX
    const below = px - SCALE_TOLERANCE_PX
    if (above > 0) this.low = Math.max(this.low, mm / above)
    else if (above < 0) this.high = Math.min(this.high, mm / above)
    else if (mm > 0) this.high = -Infinity
    if (below > 0) this.high = Math.min(this.high, mm / below)
    else if (below < 0) this.low = Math.max(this.low, mm / below)
    else if (mm < 0) this.high = -Infinity
  }

  /** The fitted mm per px, or NaN when there is none or no one scale keeps every point within tolerance. */
  value(): number {
    if (!(this.pxPx > 0) || !(this.high >= this.low) || !(this.high > 0)) return Number.NaN
    const scale = Math.min(Math.max(this.mmPx / this.pxPx, this.low), this.high)
    return scale > 0 ? scale : Number.NaN
  }
}

/**
 * Tobii Pro Lab TSV export: one device-clock recording per (Recording name,
 * Participant name) block of rows, on `Recording timestamp`. Its stimuli are
 * sections: runs of the presented media (media mode) or URL visits (web
 * mode). Units are runs of rows with one eye-movement type and index within
 * one stimulus, with edges halfway between samples (at a page marker when one
 * lies between them; half a sample interval out at a gap). The per-eye
 * columns become the recording's gaze samples; the combined `Gaze point X/Y`
 * is the export filter's output (eye selection, gap fill-in) and is never
 * read as samples.
 *
 * Every Event row but the system ones is an event, the interval markers
 * included. Gaze the export mapped onto a snapshot while its interval was
 * open becomes a frame lane: a recording of its own showing that snapshot
 * (`FrameLane`).
 */
export class TobiiRowParser extends RowParser {
  /* ── Column indices ─────────────────────────────────────────────── */
  private readonly cRecordingTimestamp: number
  private readonly cStimulus: number
  private readonly cEvent: number
  private readonly cEventValue: number
  private readonly cSensor: number
  /** The unsuffixed `Mapped fixation X/Y` pair of a legacy single-snapshot
   *  export, wherever it sits; bracketed columns belong to one snapshot each. */
  private readonly hasLegacyMappedFixation: boolean
  // Multiplier that converts the file's `Recording timestamp` into microseconds.
  // Older Tobii Pro Lab versions exported microseconds without a unit suffix;
  // newer versions can label the column `[μs]` or `[ms]`.
  private readonly recordingTimestampScaleToMicros: number

  private readonly pRecordingTimestamp = 0
  private readonly pStimulus = 1
  private readonly pParticipant = 2
  private readonly pRecording = 3
  /** The recording's eye-movement type: `Eye movement type`, else the first mapped one. */
  private readonly pCategory = 4
  private readonly pEvent = 5
  private readonly pEventValue = 6
  private readonly pEyeMovementTypeIndex = 7
  private readonly pSensor = 8
  private readonly pMappedFixationX = 9
  private readonly pMappedFixationY = 10
  private readonly pFixationX = 11
  private readonly pFixationY = 12
  /**
   * `Recording media name` when the file also has `Presented Stimulus name`:
   * the media of a row whose presented cell is empty (a glasses scene video).
   * The rule waits on evidence E1 (a glasses export's first rows of both).
   */
  private readonly pMediaFallback = 13

  /** The `Mapped ... [name]` columns per name, keyed by FNV hash of the name. */
  private readonly frameColumns = new Map<number, FrameColumns>()
  private readonly web: boolean

  /* ── Gaze sample columns ────────────────────────────────────────── */
  private readonly sampleColumns: TobiiSampleColumns
  /** Packed index of each sample column read, by role (-1: not read). */
  private readonly pSample: Record<'lx' | 'ly' | 'rx' | 'ry' | 'lox' | 'loy' | 'loz' | 'rox' | 'roy' | 'roz' | 'lp' | 'rp' | 'lmx' | 'lmy' | 'rmx' | 'rmy' | 'lv' | 'rv' | 'width' | 'height', number>
  private readonly buffers = new SampleBuffers()
  private readonly validBytes: Uint8Array
  private readonly scaleX = new AxisScale()
  private readonly scaleY = new AxisScale()
  private screenWidth = Number.NaN
  private screenHeight = Number.NaN
  private intervalSort = new Float64Array(0)

  /* ── AOI hit columns ────────────────────────────────────────────────
   * Header form `AOI hit [<media> - <AOI>]`, where either name may itself
   * contain " - ". Each column is split ONCE, by the first evidence available:
   * the media shown at the row of its first hit (the presented media or an
   * open frame), else the media names the rows showed so far and the media
   * parts the other AOI headers can have. A split still ambiguous keeps the
   * whole bracket text as the AOI name and is reported once. Indexed by
   * column within the AOI block; a non-AOI column inside the block has empty
   * text and is never a hit. */
  private readonly aoiHeaderTexts: string[] = []
  /** Resolved AOI name per column (decoded): what a unit's hits carry. */
  private readonly aoiLabels: string[] = []
  /** Resolved media part per column; null when unknown (kept whole or no separator). */
  private readonly aoiMedia: Array<string | null> = []
  /** 1 once the column's split is decided. */
  private aoiResolved: Uint8Array = new Uint8Array(0)
  /** The lane whose units a column's hits go to, TARGET_SCENE, or TARGET_UNKNOWN. */
  private aoiTarget: Int32Array = new Int32Array(0)
  /** How many AOI columns could have each media part, for header-only evidence. */
  private readonly aoiCandidateMedia = new Map<string, number>()
  /** Distinct presented-media names seen at unit starts. */
  private readonly seenMedia = new Set<string>()
  private lastMediaBytes: Uint8Array | null = null
  /** Bracket texts kept whole because the split was ambiguous. */
  private readonly ambiguousAoiHeaders: string[] = []
  private readonly hasSensorColumn: boolean
  /** A unit's hit AOI names as it is written, reused for every unit (the sink reads it at once). */
  private readonly unitHits: string[] = []

  /* ── The recording being read ───────────────────────────────────── */
  private recording = -1
  private recordingBytes: Uint8Array | null = null
  private participantBytes: Uint8Array | null = null
  private recordingName = ''
  private participantName = ''
  private originUs = 0
  /** Last Eye Tracker row of the recording, µs; NaN before its first. */
  private lastTs = Number.NaN
  /** The recording's sample interval, µs: the first plausible step between Eye Tracker rows; 0 until known. */
  private intervalUs = 0
  /** Web mode: a page marker since the last Eye Tracker row, µs, else NaN: the edge between the two rows' pages. */
  private markerUs = Number.NaN
  private samples = 0
  /** Some recording of the file had gaze samples. */
  private samplesRead = false
  /** The stimulus of the last Eye Tracker row (media mode: its media; web mode: the innermost open page then). */
  private rowContext = EMPTY_KEY
  /** Web mode: the innermost open page now, and its mapped columns. */
  private activeKey = EMPTY_KEY
  private pageColumns: FrameColumns | null = null
  /** Media mode: the open section's media and start. */
  private sectionBytes: Uint8Array | null = null
  private sectionStartUs = 0
  /** Web mode: the open pages, innermost last, and every page marker of the recording. */
  private readonly openNames: Map<number, Uint8Array> = new Map()
  private readonly pageMarkers = new Map<number, Markers>()
  private readonly pairing = new RowPairing()

  /** The recording's unit. */
  private readonly unit: OpenUnit

  /* ── Frame lanes ────────────────────────────────────────────────── */
  /** The marker suffixes the format declares, encoded; null when the file can have no lane. */
  private readonly startMarkerBytes: Uint8Array | null
  private readonly endMarkerBytes: Uint8Array | null
  private readonly lanes: FrameLane[] = []
  /** The lane of a marked name's key, -1 for a name with no mapped gaze. */
  private readonly laneOfKey = new Map<number, number>()
  private readonly laneOfName = new Map<string, number>()
  /** The lanes read on every Eye Tracker row: open, or with a unit still open. */
  private readonly liveLanes: FrameLane[] = []
  /** The recording's events, for the lanes' sections: every lane holds those inside its sections. */
  private readonly eventChannels: string[] = []
  private readonly eventTimes: number[] = []
  private framesMade = 0

  /* ── Event extraction (Event column → event channels) ───────────── */
  private readonly eventTextDecoder: TextDecoder
  private readonly eventDenylistBytes: Uint8Array[] = []
  private readonly stimulusUpdater: () => void

  private readonly eyeTrackerSensorBytes: Uint8Array
  private readonly urlStartBytes: Uint8Array
  private readonly urlEndBytes: Uint8Array
  private readonly aoiHitPrefixBytes: Uint8Array
  private readonly aoiHitSuffixBytes: Uint8Array

  static readonly TYPE = 'tobii'

  constructor(
    header: string[],
    private readonly config: TobiiParsingConfig,
    private readonly sink: DatasetSink,
    columnDelimiter: string,
    encoding: 'utf-8' | 'utf-16le' | 'utf-16be' = 'utf-8',
    headerBytes?: Uint8Array
  ) {
    super(columnDelimiter, encoding)
    this.internCategory = sink.internCategory
    this.web = config.web === true
    this.eyeTrackerSensorBytes = encodeString(EYE_TRACKER_SENSOR, this.encoding)
    this.urlStartBytes = encodeString('URLStart', this.encoding)
    this.urlEndBytes = encodeString('URLEnd', this.encoding)
    this.aoiHitPrefixBytes = encodeString(AOI_HIT_PREFIX, this.encoding)
    this.aoiHitSuffixBytes = encodeString(']', this.encoding)
    this.validBytes = encodeString('Valid', this.encoding)
    this.cRecordingTimestamp = this.findColumnByNameOrUnit(header, 'Recording timestamp')
    this.recordingTimestampScaleToMicros = this.detectMicrosecondScale(
      this.cRecordingTimestamp !== -1 ? header[this.cRecordingTimestamp] : ''
    )
    const presented = header.indexOf('Presented Stimulus name')
    const recordingMedia = header.indexOf('Recording media name')
    this.cStimulus = presented === -1 ? recordingMedia : presented
    const categoryUnmapped = header.indexOf('Eye movement type')
    const indexUnmapped = header.indexOf('Eye movement type index')
    this.cEvent = header.indexOf('Event')
    this.cEventValue = header.indexOf('Event value')
    this.cSensor = header.indexOf('Sensor')
    this.hasSensorColumn = this.cSensor !== -1

    const legacyX = header.indexOf('Mapped fixation X')
    const legacyY = header.indexOf('Mapped fixation Y')
    this.hasLegacyMappedFixation = legacyX !== -1 && legacyY !== -1

    const baseColumns: number[] = [
      this.cRecordingTimestamp,
      this.cStimulus,
      header.indexOf('Participant name'),
      header.indexOf('Recording name'),
      categoryUnmapped !== -1 ? categoryUnmapped : (this.findColumnByPrefix(header, 'Mapped eye movement type') ?? -1),
      this.cEvent,
      this.cEventValue,
      indexUnmapped !== -1 ? indexUnmapped : (this.findColumnByPrefix(header, 'Mapped eye movement type index') ?? -1),
      this.cSensor,
      this.hasLegacyMappedFixation ? legacyX : -1,
      this.hasLegacyMappedFixation ? legacyY : -1,
      this.findColumnByNameOrUnit(header, 'Fixation point X'),
      this.findColumnByNameOrUnit(header, 'Fixation point Y'),
      presented !== -1 ? recordingMedia : -1,
    ]

    const mappedCategoryByName = this.collectColumnsByBracketedSuffix(header, 'Mapped eye movement type [')
    const mappedCategoryIndexByName = this.collectColumnsByBracketedSuffix(header, 'Mapped eye movement type index [')
    const mappedFixXByName = this.collectColumnsByBracketedSuffix(header, 'Mapped fixation X [')
    const mappedFixYByName = this.collectColumnsByBracketedSuffix(header, 'Mapped fixation Y [')
    const names = new Set<string>([
      ...mappedCategoryByName.keys(),
      ...mappedCategoryIndexByName.keys(),
      ...mappedFixXByName.keys(),
      ...mappedFixYByName.keys(),
    ])
    for (const name of names) {
      const cols: FrameColumns = {
        name,
        pCategory: baseColumns.length,
        pCategoryIndex: baseColumns.length + 1,
        pMappedFixationX: baseColumns.length + 2,
        pMappedFixationY: baseColumns.length + 3,
        hasMappedFixation: mappedFixXByName.has(name) && mappedFixYByName.has(name),
      }
      baseColumns.push(
        mappedCategoryByName.get(name) ?? -1,
        mappedCategoryIndexByName.get(name) ?? -1,
        mappedFixXByName.get(name) ?? -1,
        mappedFixYByName.get(name) ?? -1
      )
      this.frameColumns.set(this.makeKey(encodeString(name, this.encoding)), cols)
    }

    // Gaze sample columns after the rest: a packed index per role.
    this.sampleColumns = tobiiSampleColumns(header)
    const c = this.sampleColumns.columns
    const roles = ['lx', 'ly', 'rx', 'ry', 'lox', 'loy', 'loz', 'rox', 'roy', 'roz', 'lp', 'rp', 'lmx', 'lmy', 'rmx', 'rmy', 'lv', 'rv', 'width', 'height'] as const
    const pSample = Object.fromEntries(roles.map(role => [role, -1])) as Record<(typeof roles)[number], number>
    for (const role of roles) {
      const column = c[role]
      if (column === -1) continue
      pSample[role] = baseColumns.length
      baseColumns.push(column)
    }
    this.pSample = pSample

    this.setupColumns(baseColumns)
    this.eventTextDecoder = new TextDecoder(encoding)

    const aoiInfo = this.constructAoiInfoFromBytes(headerBytes ?? encodeString(header.join(this.delim), this.encoding))
    if (aoiInfo) {
      const count = aoiInfo.texts.length
      this.aoiResolved = new Uint8Array(count)
      this.aoiTarget = new Int32Array(count).fill(TARGET_UNKNOWN)
      for (let j = 0; j < count; j++) {
        const text = aoiInfo.texts[j]
        this.aoiHeaderTexts.push(text)
        this.aoiLabels.push('')
        this.aoiMedia.push(null)
        if (text === '') this.aoiResolved[j] = 1
        for (const cut of aoiSeparatorCuts(text)) {
          const media = text.slice(0, cut)
          this.aoiCandidateMedia.set(media, (this.aoiCandidateMedia.get(media) ?? 0) + 1)
        }
      }
      this.setupAoiColumns(aoiInfo.start, count)
    }
    this.unit = new OpenUnit(this.aoiHeaderTexts.length)

    // A lane needs the format's markers and some mapped gaze to read.
    const markers = config.markers
    const mapped = this.hasLegacyMappedFixation || [...this.frameColumns.values()].some(cols => cols.hasMappedFixation)
    this.startMarkerBytes = markers && mapped ? encodeString(markers.startSuffix, this.encoding) : null
    this.endMarkerBytes = markers && mapped ? encodeString(markers.endSuffix, this.encoding) : null

    /* System noise is denylisted by exact name; URLStart and URLEnd are
       among it, read only as web pages. */
    for (const name of TOBII_SYSTEM_EVENTS) this.eventDenylistBytes.push(encodeString(name, this.encoding))

    /* Per-row updater: pages, lane markers and events ride one read of the
       Event column, so a row with an empty Event cell costs one length check. */
    this.stimulusUpdater =
      this.cEvent === -1
        ? (): void => {}
        : (): void => {
            const evtBytes = this.getBytes(this.pEvent)
            if (!evtBytes.length) return
            if (this.web) this.followPage(evtBytes)
            if (this.startMarkerBytes) this.followLaneMarker(evtBytes)
            this.handleEventRow(evtBytes)
          }
  }

  /* ── Rows ───────────────────────────────────────────────────────── */
  protected override deserializeFromBytes(): void {
    this.followRecording()
    this.stimulusUpdater()
    if (this.hasSensorColumn && !this.cellEquals(this.pSensor, this.eyeTrackerSensorBytes)) return
    const ts = this.getRecordingTimestampMicros()
    if (!Number.isFinite(ts) || this.recording < 0) return

    const prev = this.lastTs
    if (this.intervalUs === 0 && prev === prev) {
      const step = ts - prev
      if (step >= MIN_SAMPLE_INTERVAL_US && step <= MAX_SAMPLE_INTERVAL_US) this.intervalUs = step
    }
    // Without a Sensor column an event row is told apart by its Event cell: it is no gaze sample.
    if (this.hasSensorColumn || this.cellLength(this.pEvent) === 0) this.readSample(ts)

    // The edge between the last row and this one: the midpoint, or half an
    // interval out from each across a gap; a page marker between them in web mode.
    let closeAt = ts
    let openAt = ts
    if (prev === prev) {
      const step = ts - prev
      if (this.intervalUs > 0 && step <= this.intervalUs * SAMPLE_INTERVAL_TOLERANCE_FACTOR) closeAt = openAt = prev + step / 2
      else {
        closeAt = prev + this.intervalUs / 2
        openAt = ts - this.intervalUs / 2
      }
    }
    let context: number
    if (this.web) {
      context = this.activeKey
      const marker = this.markerUs
      if (prev === prev && context !== this.rowContext && marker >= prev && marker <= ts) closeAt = openAt = marker
      this.markerUs = Number.NaN
    } else {
      context = this.mediaContext()
      if (context !== this.rowContext) {
        this.closeSection(closeAt)
        if (context !== EMPTY_KEY) {
          this.sectionBytes = this.getBytes(this.mediaColumn()).slice()
          this.sectionStartUs = openAt
        }
      }
    }
    this.rowContext = context
    this.lastTs = ts
    this.followRecordingUnit(context, closeAt, openAt)
    if (this.liveLanes.length > 0) this.followLanes(prev, ts, closeAt, openAt)
    if (this.aoiHitLen > 0) this.trackAoiHits()
  }

  override finalize(): void {
    this.endRecording()
    this.declareAois()
    const missing = this.sampleColumns.missingGeometry
    if (this.samplesRead && missing.length > 0) {
      this.sink.addWarning(`The gaze samples were read without ${listNames(missing, missing.length)}, so the file does not give their visual angle: type the screen's size and the viewing distance on the Screen page of Stimuli to classify them.`)
    }
    this.reportLanes()
  }

  /** A row of another (recording, participant) block ends the open recording and begins its own. */
  private followRecording(): void {
    if (this.recording >= 0 && this.cellEquals(this.pRecording, this.recordingBytes) && this.cellEquals(this.pParticipant, this.participantBytes)) return
    const recordingBytes = this.getBytes(this.pRecording)
    const participantBytes = this.getBytes(this.pParticipant)
    // A row naming no recording and no participant belongs to the open one.
    if (this.recording >= 0 && recordingBytes.length === 0 && participantBytes.length === 0) return
    this.endRecording()
    this.recordingBytes = recordingBytes.slice()
    this.participantBytes = participantBytes.slice()
    this.recordingName = this.eventTextDecoder.decode(recordingBytes)
    this.participantName = participantBytes.length ? this.eventTextDecoder.decode(participantBytes) : this.recordingName
    const origin = this.getRecordingTimestampMicros()
    this.originUs = Number.isFinite(origin) ? origin : 0
    this.recording = this.sink.beginRecording(this.participantName, this.recordingName, this.originUs, 'screen')
  }

  /** Closes what the open recording still holds: its units and section, its pages, its samples, its frame lanes. */
  private endRecording(): void {
    const recording = this.recording
    if (recording < 0) return
    const last = this.lastTs
    if (last === last) {
      const end = last + this.intervalUs / 2
      this.closeUnit(this.unit, null, end)
      this.closeSection(end)
      for (const lane of this.liveLanes) this.closeUnit(lane.unit, lane, end)
    }
    if (this.web) this.addPageSections()
    if (this.samples > 1 && this.sampleColumns.eyes !== null) this.addSamples()
    this.writeLanes()

    this.recording = -1
    this.lastTs = Number.NaN
    this.intervalUs = 0
    this.markerUs = Number.NaN
    this.samples = 0
    this.rowContext = EMPTY_KEY
    this.activeKey = EMPTY_KEY
    this.pageColumns = null
    this.sectionBytes = null
    this.openNames.clear()
    this.pageMarkers.clear()
    this.liveLanes.length = 0
    this.eventChannels.length = this.eventTimes.length = 0
    this.scaleX.reset()
    this.scaleY.reset()
    this.screenWidth = this.screenHeight = Number.NaN
  }

  /* ── Sections ───────────────────────────────────────────────────── */
  /** The column naming the row's media: the presented stimulus, else the recording media when the presented cell is empty. */
  private mediaColumn(): number {
    return this.cellLength(this.pStimulus) > 0 ? this.pStimulus : this.pMediaFallback
  }

  /** Media mode: the key of the row's media, EMPTY_KEY for none (compared in place, hashed only on change). */
  private mediaContext(): number {
    if (this.cStimulus === -1) return EMPTY_KEY
    const column = this.mediaColumn()
    if (this.sectionBytes && this.cellEquals(column, this.sectionBytes)) return this.rowContext
    const bytes = this.getBytes(column)
    return bytes.length ? this.makeKey(bytes) : EMPTY_KEY
  }

  /** Media mode: the open section, if any, ends at `endUs`. */
  private closeSection(endUs: number): void {
    if (!this.sectionBytes) return
    this.sink.addSection(this.recording, this.eventTextDecoder.decode(this.sectionBytes), this.sectionStartUs, endUs)
    this.sectionBytes = null
  }

  /**
   * Pairs one name's markers of the recording by strict alternation into
   * `pairing`. A malformed sequence (a second start, an end with none open,
   * a start never closed) leaves the name's extent undefined in this
   * recording: false, and the exclusion is recorded.
   */
  private pairMarkers({ name, starts, ends }: Markers): boolean {
    const pairing = this.pairing
    pairing.pair([markerRun(starts)], [markerRun(ends)])
    if (pairing.skipCount === 0) return true
    const issues: DatasetExclusionIssue[] = []
    for (let i = 0; i < pairing.skipCount; i++) issues.push({ kind: pairing.skipKindOf(i), timeSeconds: pairing.skipTime[i] / 1e6 })
    this.sink.recordExclusion(name, this.participantName, issues)
    return false
  }

  /** Web mode: each page's paired markers are its sections; a page whose markers do not pair has none. */
  private addPageSections(): void {
    for (const markers of this.pageMarkers.values()) {
      if (!this.pairMarkers(markers)) continue
      const pairs = this.pairing.pairs
      for (let i = 0; i < this.pairing.pairCount; i++) this.sink.addSection(this.recording, markers.name, pairs[i * 2], pairs[i * 2 + 1])
    }
  }

  /** Web mode: URLStart and URLEnd open and close the page their Event value names. */
  private followPage(evtBytes: Uint8Array): void {
    if (this.cEventValue === -1) return
    const isStart = bytesEqual(evtBytes, this.urlStartBytes)
    if (!isStart && !bytesEqual(evtBytes, this.urlEndBytes)) return
    const micros = this.getRecordingTimestampMicros()
    if (!Number.isFinite(micros) || this.recording < 0) return
    const urlBytes = this.getBytes(this.pEventValue).slice()
    const key = this.makeKey(urlBytes)
    let markers = this.pageMarkers.get(key)
    if (!markers) {
      markers = { name: this.eventTextDecoder.decode(urlBytes), starts: [], ends: [] }
      this.pageMarkers.set(key, markers)
    }
    ;(isStart ? markers.starts : markers.ends).push(micros)
    this.markerUs = micros
    if (isStart) {
      if (!this.openNames.has(key)) this.openNames.set(key, urlBytes)
    } else this.openNames.delete(key)
    let top = EMPTY_KEY
    for (const open of this.openNames.keys()) top = open
    this.activeKey = top
    this.pageColumns = this.frameColumns.get(top) ?? null
  }

  /* ── Units ──────────────────────────────────────────────────────── */
  /**
   * The recording's own unit: its media's (web mode: its page's) type and
   * index. A page with mapped columns of its own reads them while they are
   * filled.
   */
  private followRecordingUnit(context: number, closeAt: number, openAt: number): void {
    const page = this.pageColumns
    const categoryCol = page && this.cellLength(page.pCategory) ? page.pCategory : this.pCategory
    const indexCol = page && this.cellLength(page.pCategoryIndex) ? page.pCategoryIndex : this.pEyeMovementTypeIndex
    if (this.followUnit(this.unit, null, context, categoryCol, indexCol, closeAt, openAt)) this.noteMedia()
    // One coordinate frame per stimulus: a page's own mapped point, else the
    // unsuffixed mapped pair; the media's `Fixation point X/Y`.
    if (page?.hasMappedFixation) this.updateUnitPoint(this.unit, page.pMappedFixationX, page.pMappedFixationY)
    else if (this.web && this.hasLegacyMappedFixation) this.updateUnitPoint(this.unit, this.pMappedFixationX, this.pMappedFixationY)
    else this.updateUnitPoint(this.unit, this.pFixationX, this.pFixationY)
  }

  /**
   * The open lanes' units: their name's mapped type and index while filled,
   * else the recording's, and their name's mapped point (an empty mapped
   * cell gives none). A lane's units start and end at its markers when one
   * lies between the rows.
   */
  private followLanes(prev: number, ts: number, closeAt: number, openAt: number): void {
    const live = this.liveLanes
    let kept = 0
    for (let i = 0; i < live.length; i++) {
      const lane = live[i]
      const edge = lane.edgeUs
      lane.edgeUs = Number.NaN
      const atEdge = prev === prev && edge >= prev && edge <= ts
      const close = atEdge ? edge : closeAt
      if (!lane.open) this.closeUnit(lane.unit, lane, close)
      else {
        const categoryCol = this.cellLength(lane.pCategory) ? lane.pCategory : this.pCategory
        const indexCol = this.cellLength(lane.pCategoryIndex) ? lane.pCategoryIndex : this.pEyeMovementTypeIndex
        this.followUnit(lane.unit, lane, 0, categoryCol, indexCol, close, atEdge ? edge : openAt)
        this.updateUnitPoint(lane.unit, lane.pX, lane.pY)
      }
      lane.live = lane.open || lane.unit.open
      if (lane.live) live[kept++] = lane
    }
    live.length = kept
  }

  /**
   * The row continues the unit (same type, index and context) or ends it and
   * opens its own; true when it opened one.
   */
  private followUnit(unit: OpenUnit, lane: FrameLane | null, context: number, categoryCol: number, indexCol: number, closeAt: number, openAt: number): boolean {
    if (unit.open && context === unit.context && this.cellEquals(indexCol, unit.indexBytes) && this.cellEquals(categoryCol, unit.categoryBytes)) return false
    this.closeUnit(unit, lane, closeAt)
    if (!this.cellLength(categoryCol)) return false
    const categoryBytes = this.getBytes(categoryCol)
    unit.open = true
    unit.startUs = openAt
    unit.context = context
    unit.categoryBytes = categoryBytes.slice()
    unit.indexBytes = this.getBytes(indexCol).slice()
    // The real eye-movement type (Fixation, Saccade, Unclassified,
    // EyesNotFound, …) is its own category; Fixation is id 0.
    unit.category = this.resolveCategoryId(categoryBytes)
    if (unit.hitCount > 0) unit.hitFlags.fill(0)
    unit.hitCount = 0
    unit.x = unit.y = Number.NaN
    return true
  }

  /** Writes the unit, ending at `endUs`, with the AOIs its rows hit: the recording's at once, a lane's into its buffer. */
  private closeUnit(unit: OpenUnit, lane: FrameLane | null, endUs: number): void {
    if (!unit.open) return
    unit.open = false
    if (lane) {
      lane.push(unit, endUs)
      return
    }
    this.sink.addRecordingSegment(this.recording, unit.startUs, endUs, unit.category, unit.x, unit.y)
    if (unit.hitCount > 0) {
      const hits = this.unitHits
      hits.length = 0
      for (let i = 0; i < unit.hitFlags.length; i++) if (unit.hitFlags[i] === 1) hits.push(this.aoiLabels[i])
      this.sink.addRecordingHits(this.recording, hits)
    }
  }

  /** The unit's point: the first of its rows with both coordinates. */
  private updateUnitPoint(unit: OpenUnit, pX: number, pY: number): void {
    if (!unit.open || unit.x === unit.x) return
    const x = this.getNumber(pX)
    const y = this.getNumber(pY)
    if (Number.isFinite(x) && Number.isFinite(y)) {
      unit.x = x
      unit.y = y
    }
  }

  /* ── Frame lanes ────────────────────────────────────────────────── */
  /** A start or end marker of a name with mapped gaze opens or closes its lane; the row stays an event too. */
  private followLaneMarker(evtBytes: Uint8Array): void {
    const startBytes = this.startMarkerBytes
    const endBytes = this.endMarkerBytes
    if (!startBytes || !endBytes) return
    const isStart = endsWithBytes(evtBytes, startBytes)
    if (!isStart && !endsWithBytes(evtBytes, endBytes)) return
    const micros = this.getRecordingTimestampMicros()
    if (!Number.isFinite(micros) || this.recording < 0) return
    const nameBytes = trimEndSpaces(evtBytes.subarray(0, evtBytes.length - (isStart ? startBytes : endBytes).length), this.encoding)
    if (!nameBytes.length) return
    const lane = this.laneOf(nameBytes)
    if (!lane) return
    ;(isStart ? lane.markers.starts : lane.markers.ends).push(micros)
    lane.edgeUs = micros
    // The first start opens the lane; an end closes it (pairing judges the sequence).
    lane.open = isStart
    if (isStart && !lane.live) {
      lane.live = true
      this.liveLanes.push(lane)
    }
  }

  /**
   * The lane of a marked name, made at its first marker in the file: its own
   * mapped point when the header has one, else the unsuffixed pair; null
   * when it has neither.
   */
  private laneOf(nameBytes: Uint8Array): FrameLane | null {
    const key = this.makeKey(nameBytes)
    const known = this.laneOfKey.get(key)
    if (known !== undefined) return known < 0 ? null : this.lanes[known]
    const cols = this.frameColumns.get(key)
    let pX = -1
    let pY = -1
    if (cols?.hasMappedFixation) {
      pX = cols.pMappedFixationX
      pY = cols.pMappedFixationY
    } else if (this.hasLegacyMappedFixation) {
      pX = this.pMappedFixationX
      pY = this.pMappedFixationY
    }
    if (pX < 0) {
      this.laneOfKey.set(key, -1)
      return null
    }
    const name = this.eventTextDecoder.decode(nameBytes)
    // Without columns of its own a lane reads the recording's type and index.
    const lane = new FrameLane(name, cols?.pCategory ?? this.pCategory, cols?.pCategoryIndex ?? this.pEyeMovementTypeIndex, pX, pY, this.aoiHeaderTexts.length)
    const index = this.lanes.push(lane) - 1
    this.laneOfKey.set(key, index)
    this.laneOfName.set(name, index)
    // Columns already split on this name's media now hit its lane.
    for (let j = 0; j < this.aoiMedia.length; j++) if (this.aoiMedia[j] === name) this.aoiTarget[j] = TARGET_UNKNOWN
    return lane
  }

  /**
   * The recording's lanes: each name's markers paired, the pairs its
   * sections. A lane whose markers do not pair is dropped whole (and
   * recorded); a lane with no mapped point is not made.
   */
  private writeLanes(): void {
    for (const lane of this.lanes) {
      const { starts, ends } = lane.markers
      if (starts.length + ends.length > 0 && this.pairMarkers(lane.markers)) {
        if (!lane.mapped) lane.unmappedIn.push(this.participantName)
        else if (this.pairing.pairCount > 0) this.writeLane(lane)
      }
      lane.reset()
    }
  }

  /** The lane as a recording of the participant on the same clock, showing its name in the paired sections. */
  private writeLane(lane: FrameLane): void {
    const recording = this.sink.beginRecording(this.participantName, `${this.recordingName}, ${lane.name}`, this.originUs, 'picture')
    const units = lane.units
    const hits = this.unitHits
    let from = 0
    for (let i = 0; i < lane.count; i++) {
      const at = i * UNIT_STRIDE
      this.sink.addRecordingSegment(recording, units[at], units[at + 1], units[at + 2], units[at + 3], units[at + 4])
      const to = lane.hitEnds[i]
      if (to > from) {
        hits.length = 0
        for (let k = from; k < to; k++) hits.push(this.aoiLabels[lane.hitColumns[k]])
        this.sink.addRecordingHits(recording, hits)
      }
      from = to
    }
    const pairs = this.pairing.pairs
    const pairCount = this.pairing.pairCount
    for (let i = 0; i < pairCount; i++) this.sink.addSection(recording, lane.name, pairs[i * 2], pairs[i * 2 + 1])
    // The frame's cell holds the events inside its sections, but not the
    // frame's own markers: its start would lie inside and its end on the
    // section's end, outside, so the interval of its name would read as
    // unpaired on the frame. The frame is that interval already.
    const markers = this.config.markers
    const own = (channel: string): boolean => {
      if (!markers || !channel.startsWith(lane.name)) return false
      const suffix = channel.slice(lane.name.length).trim()
      return suffix === markers.startSuffix || suffix === markers.endSuffix
    }
    for (let e = 0; e < this.eventTimes.length; e++) {
      if (own(this.eventChannels[e])) continue
      const t = this.eventTimes[e]
      for (let i = 0; i < pairCount; i++) {
        if (t >= pairs[i * 2] && t < pairs[i * 2 + 1]) {
          this.sink.addRecordingEvent(recording, this.eventChannels[e], t)
          break
        }
      }
    }
    this.framesMade++
  }

  /** The file's lane lines: mapped gaze not read, lanes not made, and where fixation detection runs. */
  private reportLanes(): void {
    const markers = this.config.markers
    if (!markers) return
    for (const cols of this.frameColumns.values()) {
      if (!cols.hasMappedFixation || this.laneOfName.has(cols.name) || this.web) continue
      this.sink.addWarning(`Mapped gaze on ${cols.name} not read: no ${cols.name} ${markers.startSuffix} and ${markers.endSuffix} events say when it was mapped.`)
    }
    for (const lane of this.lanes) {
      if (lane.unmappedIn.length > 0) this.sink.addWarning(`No gaze was mapped onto ${lane.name} for ${listNames(lane.unmappedIn)}: no frame recording made.`)
      lane.unmappedIn.length = 0
    }
    if (this.framesMade > 0) this.sink.addWarning("Frame recordings carry the fixations the export mapped. GazePlotter's own fixation detection runs only on the recordings they come from.")
  }

  /* ── Gaze samples ───────────────────────────────────────────────── */
  /** One Eye Tracker row as a sample: per eye its columns, NaN where the eye is not valid. */
  private readSample(ts: number): void {
    const b = this.buffers
    const n = this.samples
    const { eyes, origins, pupil } = this.sampleColumns
    if (eyes === null) return
    if (n === 0) b.begin(SAMPLE_CAPACITY, eyes, origins, pupil)
    else if (n === b.timeUs.length) b.reserve(n * 2)
    b.timeUs[n] = ts
    const p = this.pSample
    if (eyes !== 'right') this.readEye(n, p.lv, p.lx, p.ly, p.lox, p.loy, p.loz, p.lp, p.lmx, p.lmy, b.lx, b.ly, b.lox, b.loy, b.loz, b.lp)
    if (eyes !== 'left') this.readEye(n, p.rv, p.rx, p.ry, p.rox, p.roy, p.roz, p.rp, p.rmx, p.rmy, b.rx, b.ry, b.rox, b.roy, b.roz, b.rp)
    if (n === 0 && p.width >= 0) {
      this.screenWidth = this.getNumber(p.width)
      this.screenHeight = this.getNumber(p.height)
    }
    this.samples = n + 1
  }

  private readEye(
    n: number,
    pValid: number,
    pX: number,
    pY: number,
    pOx: number,
    pOy: number,
    pOz: number,
    pPupil: number,
    pMmX: number,
    pMmY: number,
    x: Float32Array,
    y: Float32Array,
    ox: Float32Array,
    oy: Float32Array,
    oz: Float32Array,
    pupil: Float32Array
  ): void {
    const valid = pValid < 0 || this.cellEquals(pValid, this.validBytes)
    const gx = valid ? this.getNumber(pX) : Number.NaN
    const gy = valid ? this.getNumber(pY) : Number.NaN
    x[n] = gx
    y[n] = gy
    if (pOx >= 0) {
      ox[n] = valid ? this.getNumber(pOx) : Number.NaN
      oy[n] = valid ? this.getNumber(pOy) : Number.NaN
      oz[n] = valid ? this.getNumber(pOz) : Number.NaN
    }
    if (pPupil >= 0) pupil[n] = valid ? this.getNumber(pPupil) : Number.NaN
    if (valid && pMmX >= 0) {
      this.scaleX.add(gx, this.getNumber(pMmX))
      this.scaleY.add(gy, this.getNumber(pMmY))
    }
  }

  /** The recording's samples, packed, with its nominal rate and display plane. */
  private addSamples(): void {
    const n = this.samples
    const b = this.buffers
    b.rows = n
    if (this.intervalSort.length < n - 1) this.intervalSort = new Float64Array(b.timeUs.length)
    const steps = this.intervalSort.subarray(0, n - 1)
    for (let i = 1; i < n; i++) steps[i - 1] = b.timeUs[i] - b.timeUs[i - 1]
    steps.sort()
    const median = steps[(n - 1) >> 1]
    // The nominal rate: the median step's rate to the whole Hz (300 Hz steps are 3333 µs).
    const nominalHz = median > 0 ? Math.round(1e6 / median) : 0
    if (nominalHz <= 0) return
    this.sink.addSamples(this.recording, b.pack(nominalHz, this.display()))
    this.samplesRead = true
  }

  /**
   * The display plane in DACS, whose origin is the screen's top-left corner
   * with z toward the viewer: corners (0, 0, 0), (W mm, 0, 0) and (0, H mm, 0),
   * the mm per px read off the gaze columns in both units. Null without the
   * eye positions, the gaze in mm or the screen size, or when the mm per px
   * is not one number for the recording.
   */
  private display(): SampleDisplay | null {
    const { origins, mmGaze } = this.sampleColumns
    const width = this.screenWidth
    const height = this.screenHeight
    if (!origins || !mmGaze || !(width > 0) || !(height > 0)) return null
    const sx = this.scaleX.value()
    const sy = this.scaleY.value()
    if (!(sx > 0 && sy > 0)) {
      this.sink.addWarning(`The gaze points in mm and in px of recording ${this.recordingName} are not one scale apart (the screen's resolution may have changed during it), so its screen is not known from the file: type it on the Screen page of Stimuli to classify it; the eye positions the file holds are used with it.`)
      return null
    }
    return { corners: [0, 0, 0, width * sx, 0, 0, 0, height * sy, 0], widthPx: width, heightPx: height }
  }

  /* ── AOI hits ───────────────────────────────────────────────────── */
  /** The row's hits, each to the unit its column belongs to: a lane's when its media is the lane's name, else the recording's. */
  private trackAoiHits(): void {
    const hits = this.aoiHits
    const resolved = this.aoiResolved
    const end = this.aoiHitStart + this.aoiHitLen
    for (let k = this.aoiHitStart; k < end; k++) {
      const j = hits[k]
      // Once per column: its first hit names the media it belongs to.
      if (resolved[j] === 0) this.resolveAoiColumn(j, this.shownMedia())
      if (this.aoiLabels[j] === '') continue
      let target = this.aoiTarget[j]
      if (target === TARGET_UNKNOWN) target = this.aoiTarget[j] = this.laneOfName.get(this.aoiMedia[j] ?? '') ?? TARGET_SCENE
      const unit = target === TARGET_SCENE ? this.unit : this.lanes[target].unit
      if (!unit.open || unit.hitFlags[j] === 1) continue
      unit.hitFlags[j] = 1
      unit.hitCount++
    }
  }

  /** The media shown at the current row: its presented media and the open lanes' names (cold path). */
  private shownMedia(): string[] {
    const shown: string[] = []
    if (this.cStimulus !== -1) {
      const bytes = this.getBytes(this.mediaColumn())
      if (bytes.length) shown.push(this.eventTextDecoder.decode(bytes))
    }
    for (const lane of this.liveLanes) if (lane.open) shown.push(lane.name)
    return shown
  }

  /** Records the presented media at a unit start, as evidence for AOI header splits. */
  private noteMedia(): void {
    if (this.aoiHeaderTexts.length === 0 || this.cStimulus === -1) return
    const column = this.mediaColumn()
    if (this.cellEquals(column, this.lastMediaBytes)) return
    const bytes = this.getBytes(column)
    this.lastMediaBytes = bytes.length ? bytes.slice() : null
    if (bytes.length) this.seenMedia.add(this.eventTextDecoder.decode(bytes))
  }

  /** Decide column j's media and AOI name once (cold path). */
  private resolveAoiColumn(j: number, shown: readonly string[]): void {
    this.aoiResolved[j] = 1
    const text = this.aoiHeaderTexts[j]
    if (text === '') return
    const cut = this.chooseAoiSeparatorCut(text, shown)
    let label = text
    if (cut === null) this.ambiguousAoiHeaders.push(text)
    else if (cut >= 0) {
      this.aoiMedia[j] = text.slice(0, cut)
      label = text.slice(cut + AOI_MEDIA_SEPARATOR.length)
    }
    this.aoiLabels[j] = label
  }

  /**
   * Where `<media> - <AOI>` splits: the separator's index, -1 when the text
   * has no separator (the whole text is the AOI name), or null when several
   * splits stay possible.
   */
  private chooseAoiSeparatorCut(text: string, shown: readonly string[]): number | null {
    const cuts = aoiSeparatorCuts(text)
    if (cuts.length === 0) return -1
    // A hit only happens while its media is shown, so the shown media decide.
    const showing = cuts.filter(cut => shown.includes(text.slice(0, cut)))
    if (showing.length === 1) return showing[0]
    if (cuts.length === 1) return cuts[0]
    const seen = cuts.filter(cut => this.seenMedia.has(text.slice(0, cut)))
    if (seen.length === 1) return seen[0]
    if (seen.length > 1) return null
    // Another AOI header that can have the same media part (two AOIs of one media).
    const shared = cuts.filter(cut => (this.aoiCandidateMedia.get(text.slice(0, cut)) ?? 0) > 1)
    return shared.length === 1 ? shared[0] : null
  }

  /**
   * Every AOI hit column becomes an AOI of its media's stimulus, hit or not,
   * so AOIs nobody looked at count as zero instead of missing. Columns still
   * unresolved (never hit) are split now, with all the media the rows showed.
   */
  private declareAois(): void {
    for (let j = 0; j < this.aoiHeaderTexts.length; j++) {
      if (this.aoiResolved[j] === 0) this.resolveAoiColumn(j, [])
      const media = this.aoiMedia[j]
      if (media !== null && this.aoiLabels[j] !== '') this.sink.declareAoi(media, this.aoiLabels[j])
    }
    const ambiguous = this.ambiguousAoiHeaders
    if (ambiguous.length > 0) {
      this.sink.addWarning(
        `${countText(ambiguous.length, 'AOI hit column')} could not be split into media and AOI name, so the whole header text is the AOI name: ${listNames(ambiguous.map(text => `"${text}"`))}`
      )
    }
  }

  /** The AOI block's columns and the decoded bracket text of each ('' when not an AOI column). */
  private constructAoiInfoFromBytes(headerBytes: Uint8Array): { start: number; end: number; texts: string[] } | null {
    const normalized = stripBom(headerBytes, this.encoding)
    const delimiterBytes = encodeString(this.delim, this.encoding)
    const columns = splitByDelimiterBytes(normalized, delimiterBytes)
    let startIndex = -1
    let endIndex = -1
    const textsByIndex = new Map<number, string>()
    for (let i = 0; i < columns.length; i++) {
      const column = columns[i]
      if (!startsWithBytes(column, this.aoiHitPrefixBytes)) continue
      if (startIndex === -1) startIndex = i
      endIndex = i
      let inner = column.subarray(this.aoiHitPrefixBytes.length)
      if (endsWithBytes(inner, this.aoiHitSuffixBytes)) inner = inner.subarray(0, inner.length - this.aoiHitSuffixBytes.length)
      textsByIndex.set(i, this.eventTextDecoder.decode(inner))
    }
    if (startIndex === -1) return null
    const texts: string[] = []
    for (let i = startIndex; i <= endIndex; i++) texts.push(textsByIndex.get(i) ?? '')
    return { start: startIndex, end: endIndex, texts }
  }

  /* ── Event extraction ───────────────────────────────────────────── */
  /**
   * Event-row handler: receives the (non-empty) Event bytes of a row. System
   * denylist aside, every row is an event of its recording at its time,
   * placed in the stimulus shown then when the import is built (none:
   * dropped and counted).
   */
  private handleEventRow(evtBytes: Uint8Array): void {
    for (const deny of this.eventDenylistBytes) if (bytesEqual(evtBytes, deny)) return
    const ts = this.getRecordingTimestampMicros()
    if (!Number.isFinite(ts) || this.recording < 0) return
    const channel = this.eventTextDecoder.decode(trimEndSpaces(evtBytes, this.encoding))
    if (channel === '') return
    this.sink.addRecordingEvent(this.recording, channel, ts)
    if (this.lanes.length > 0) {
      this.eventChannels.push(channel)
      this.eventTimes.push(ts)
    }
  }

  // FNV-1a like ByteDictionary.hashBytes, PLUS a final length-mix round.
  private makeKey(bytes: Uint8Array): number {
    let hash = 2166136261
    for (let i = 0; i < bytes.length; i++) {
      hash ^= bytes[i]
      hash = Math.imul(hash, 16777619)
    }
    hash ^= bytes.length
    hash = Math.imul(hash, 16777619)
    return hash >>> 0
  }

  private findColumnByPrefix(header: string[], prefix: string): number | null {
    for (let i = 0; i < header.length; i++) if (header[i].startsWith(prefix)) return i
    return null
  }

  /** The row's recording timestamp in microseconds, whatever unit the file labels (`[μs]` or `[ms]`). */
  private getRecordingTimestampMicros(): number {
    return this.getNumber(this.pRecordingTimestamp) * this.recordingTimestampScaleToMicros
  }

  /**
   * The µs scale factor of a `Recording timestamp` header cell: bare and
   * `[μs]` are microseconds (1), `[ms]` milliseconds (1000). Anything else
   * is 1: Pro Lab is not known to export another unit.
   */
  private detectMicrosecondScale(headerCell: string): number {
    const open = headerCell.lastIndexOf('[')
    if (open === -1 || !headerCell.endsWith(']')) return 1
    const unit = headerCell.substring(open + 1, headerCell.length - 1).trim()
    return unit === 'ms' ? 1000 : 1
  }

  /**
   * A header cell by exact name OR by `name [<unit>]` (newer Pro Lab exports
   * add unit suffixes: `Recording timestamp [ms]`, `Fixation point X [DACS px]`).
   * -1 when neither form is found.
   */
  private findColumnByNameOrUnit(header: string[], name: string): number {
    const exact = header.indexOf(name)
    if (exact !== -1) return exact
    const prefix = name + ' ['
    for (let i = 0; i < header.length; i++) {
      const h = header[i]
      if (h.startsWith(prefix) && h.endsWith(']')) return i
    }
    return -1
  }

  /**
   * Header columns of the form `<prefix><name>]` (e.g.
   * `Mapped fixation X [01-walk]`), keyed by the name inside the brackets.
   * The prefix ends with `[`.
   */
  private collectColumnsByBracketedSuffix(header: string[], prefix: string): Map<string, number> {
    const result = new Map<string, number>()
    for (let i = 0; i < header.length; i++) {
      const h = header[i]
      if (!h.startsWith(prefix) || !h.endsWith(']')) continue
      const name = h.substring(prefix.length, h.length - 1)
      if (name.length > 0) result.set(name, i)
    }
    return result
  }
}
