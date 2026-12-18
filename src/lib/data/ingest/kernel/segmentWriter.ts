import { FIXATION_SEED_NAME } from '$lib/data/binary'
import { cutAtSections, emptyEvidence, EvidenceBuilder, US_PER_MS } from '$lib/data/evidence/store'
import type { GazeFrame, Section, SampleRecord, UnitSet } from '$lib/data/evidence/types'
import type { FileFrame } from './format'
import type { PackedSamples } from '$lib/data/evidence/samples'
import type { DataType, DatasetExclusionIssue, DatasetExclusionNotice } from '$lib/data/types'
import {
  DEFAULT_NO_AOI_TREATMENT,
  seededCategoriesSelection,
  seededEventsSelection,
} from '$lib/data/types'
import type { ParseSettings, SegmentRow } from '../types'
import { declaredIntervals, mergeEvents, type DatasetSink, type EventContribution, type PlacedEvent } from './sink'
import type { SuffixPair } from '$lib/data/events/intervals'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { IVT_PRESETS } from '$lib/data/eyeMovements/ivt/ivt'
import { CLASSIFIERS, categoryPatch } from '$lib/data/eyeMovements/methods'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import { naturalCompare } from '$lib/shared/naturalCompare'
import { countText } from '$lib/shared/format'
import type { TextEncoding } from '$lib/data/ingest/utils/byteUtils'
import { decodeBytes, encodeString } from '$lib/data/ingest/utils/byteUtils'
import { ByteDictionary } from '$lib/data/ingest/utils/byteDictionary'
import { tableFromLabels } from '$lib/data/aois/catalog'
import { EventStore } from '$lib/data/events/store'
import { NO_RECIPES } from '$lib/data/events/intervals'
import { NO_COLUMNS } from '$lib/data/variables/column'
import { PartTable, writtenName } from '$lib/data/parts/table'
import { MediaTable } from '$lib/data/media/table'
import { PART_ROW, rowLibrary } from '$lib/data/parts/library'
import { rowTwins, settleTwins, type TwinAxis } from '$lib/data/library/twins'
import { getDefaultCategoryColor } from '$lib/data/engine/utils/interpreters'

/**
 * Recordings whose samples may encode at once. Each holds its byte planes
 * (the raw columns, 56 bytes a sample) until deflated, so the reader waits
 * (`samplesRoom`) rather than queue more: two keep the deflate busy while
 * the next recording reads.
 */
export const SAMPLE_ENCODES_IN_FLIGHT = 2

/**
 * OPTIMIZED BUCKET
 * Uses Flat Buffers for EVERYTHING. Zero object allocation per row.
 */
class SegmentBucket {
  // [start, end, category] -> Stride of 3
  data: Float64Array

  // Flattened AOI Data
  // aoiCounts[i] = number of AOIs in row i (Uint32: a row can hit hundreds)
  // aoiBuffer = contiguous list of AOI IDs (Uint32, as the evidence labels:
  // a stimulus may name more than 65 535 AOIs)
  // aoiOffsets[i] = start index in aoiBuffer for row i
  aoiCounts: Uint32Array
  aoiOffsets: Uint32Array
  aoiBuffer: Uint32Array

  // Optional spatial coordinate storage
  // spatialData[i*2] = x, spatialData[i*2+1] = y; NaN for missing coordinates
  spatialData: Float32Array | null = null
  hasSpatialData = false

  count = 0
  aoiTotalCount = 0 // Pointer for aoiBuffer

  // The file of each run of rows, flat [file, first row, ...]: a file's rows of a
  // cell come in one run, as files are read one after another.
  runs: number[] = []
  lastFile = -2

  constructor(initialCapacity = 2000) {
    this.data = new Float64Array(initialCapacity * 3)
    this.aoiCounts = new Uint32Array(initialCapacity)
    this.aoiOffsets = new Uint32Array(initialCapacity)
    // Assume average of 1 AOI per row for initial sizing
    this.aoiBuffer = new Uint32Array(initialCapacity)
  }

  /** `aoiLen` ids are read from the front of `aois` (a reused scratch buffer). */
  add(
    start: number,
    end: number,
    cat: number,
    aois: Uint32Array,
    aoiLen: number,
    x: number,
    y: number
  ) {
    // 1. Resize Row Buffers if full
    if (this.count >= this.data.length / 3) {
      const oldLen = this.data.length
      const newLen = oldLen * 2

      const newData = new Float64Array(newLen)
      newData.set(this.data)
      this.data = newData

      // Resize counts/offsets (length matches row count)
      const newCounts = new Uint32Array(newLen / 3)
      newCounts.set(this.aoiCounts)
      this.aoiCounts = newCounts

      const newOffsets = new Uint32Array(newLen / 3)
      newOffsets.set(this.aoiOffsets)
      this.aoiOffsets = newOffsets

      // Resize spatial buffer if allocated
      if (this.spatialData) {
        const newSpatial = new Float32Array(newLen * 2)
        newSpatial.set(this.spatialData)
        // Fill expanded space with NaN
        for (let i = this.spatialData.length; i < newLen * 2; i++) {
          newSpatial[i] = Number.NaN
        }
        this.spatialData = newSpatial
      }
    }

    // 2. Resize AOI Content Buffer if needed
    if (this.aoiTotalCount + aoiLen >= this.aoiBuffer.length) {
      const newAoiBuf = new Uint32Array(this.aoiBuffer.length * 2 + aoiLen)
      newAoiBuf.set(this.aoiBuffer)
      this.aoiBuffer = newAoiBuf
    }

    // 3. Write Data
    const ptr = this.count * 3
    this.data[ptr + 0] = start
    this.data[ptr + 1] = end
    this.data[ptr + 2] = cat

    // 4. Write AOIs
    this.aoiCounts[this.count] = aoiLen
    this.aoiOffsets[this.count] = this.aoiTotalCount

    for (let i = 0; i < aoiLen; i++) {
      this.aoiBuffer[this.aoiTotalCount++] = aois[i]
    }

    // 5. Write Spatial Data: a point only when both coordinates are numbers
    if (Number.isFinite(x) && Number.isFinite(y)) {
      // Lazily allocate spatial buffer on first use
      if (!this.spatialData) {
        this.spatialData = new Float32Array(this.data.length)
        // Fill with NaN initially
        for (let i = 0; i < this.spatialData.length; i++) {
          this.spatialData[i] = Number.NaN
        }
        this.hasSpatialData = true
      }
      const spatialPtr = this.count * 2
      this.spatialData[spatialPtr] = x
      this.spatialData[spatialPtr + 1] = y
    }

    this.count++
  }

  /**
   * Returns indices sorted by Start Time (O(N log N) but on integers)
   */
  getSortedIndices(): Uint32Array {
    const indices = new Uint32Array(this.count)
    for (let i = 0; i < this.count; i++) indices[i] = i
    const d = this.data
    // Sort based on Start Time (offset 0)
    indices.sort((a, b) => d[a * 3] - d[b * 3])
    return indices
  }
}

/**
 * One recording on a device clock, as a format writes it: its sections by
 * stimulus name and its units, flat with stride 5 (start µs, end µs,
 * category, x, y). Grown by doubling; no object per unit.
 */
class RecordingBucket {
  data = new Float64Array(5 * 1024)
  count = 0
  readonly sections: { stimulus: string; startUs: number; endUs: number }[] = []
  /** The gaze samples once encoded; `packing` from the moment they are added. */
  samples: PackedSamples | null = null
  packing = false
  /** The unit `add` wrote last, -1 when the last one was refused: what `addRecordingHits` names. */
  lastAdded = -1
  /** Units with AOI hits, flat: unit, then the run [hitStart[k], hitStart[k + 1]) of `hitLabels`, ids of the writer's device labels. */
  readonly hitUnits: number[] = []
  readonly hitStart: number[] = [0]
  readonly hitLabels: number[] = []
  /** Events at a time on the recording's clock, placed in a section when the import is built. */
  readonly events: { channel: string; timeUs: number }[] = []

  constructor(
    readonly participant: number,
    readonly name: string,
    readonly originUs: number,
    readonly frame: GazeFrame
  ) {}

  add(startUs: number, endUs: number, category: number, x: number, y: number): void {
    if (this.count * 5 === this.data.length) {
      const data = new Float64Array(this.data.length * 2)
      data.set(this.data)
      this.data = data
    }
    const at = this.count * 5
    this.data[at] = startUs
    this.data[at + 1] = endUs
    this.data[at + 2] = category
    this.data[at + 3] = x
    this.data[at + 4] = y
    this.lastAdded = this.count++
  }

  /** The units, ordered by start. */
  rows(): Uint32Array {
    const rows = Uint32Array.from({ length: this.count }, (_, i) => i)
    const d = this.data
    let sorted = true
    for (let i = 1; i < rows.length && sorted; i++) sorted = d[rows[i - 1] * 5] <= d[rows[i] * 5]
    if (!sorted) rows.sort((a, b) => d[a * 5] - d[b * 5] || a - b)
    return rows
  }
}

/**
 * The kernel's sink: accumulates what formats write (segments, recordings,
 * events, warnings; any number of files) into the final binary `DataType`.
 * The job owns the instance; formats only ever see the `DatasetSink` view.
 */
export class SegmentWriter implements DatasetSink {
  // Metadata. Names are decoded ONCE at intern time with the decoder of the
  // file that introduced them — `this.decoder` is mutable per file, so
  // deferring decode to buildFinalData would read every earlier file's bytes
  // with the LAST file's encoding (mojibake on mixed-encoding uploads).
  private stimuli = new ByteDictionary()
  private participants = new ByteDictionary()
  private stimuliNames: string[] = []
  private participantNames: string[] = []

  // Eye-movement categories, interned by DECODED NAME so `categories.data`
  // reflects the types actually present (no phantom "Saccade" for fixation-only
  // data) and preserves distinct source types (Tobii Unclassified/EyesNotFound,
  // GazePoint Blink, …) instead of collapsing them. Fixation is reserved at id 0
  // (FIXATION_CATEGORY_ID), matching the binary/scarf convention. Keying on the
  // string (not raw bytes) keeps identity encoding-independent, so the same type
  // name from files of different encodings in one upload coalesces to one id.
  private categoryIds = new Map<string, number>()
  private categoryNames: string[] = []
  private categorySeeded = false

  // AOI Mapping
  private aoiMaps: ByteDictionary[] = []
  private aoiNamesPerStimulus: string[][] = []
  // One row's AOI ids, reused for every row (grown when a row hits more).
  private aoiScratch = new Uint32Array(16)
  // AOIs a file declares per stimulus NAME (decoded), kept even with no hits.
  // Resolved against the stimuli in buildFinalData, so a declaration made
  // before (or without) its stimulus's first segment still lands.
  private declaredAois = new Map<string, Set<string>>()

  // Data Storage
  private buckets: SegmentBucket[][] = []
  private totalSegments = 0
  private totalAoiHits = 0

  // The file being read (its index in fileNames); -1 when none was begun (archives read as one).
  private fileIndex = -1
  /** Per file (an archive read before any file: -1), where its format says its gaze coordinates live. */
  private readonly frames = new Map<number, FileFrame>()
  private fileNames: string[] = []
  // The format of the first file read and the software that wrote it: the import record names them.
  private formatId = ''
  private software = ''
  /** Lines for the import report only, never a toast: each join and rename of the twin rule (`library/twins.ts`), the AOIs and the intervals made. */
  readonly report: string[] = []
  /** Non-fatal issues, said after the upload: each pushed where it arises. */
  readonly warnings: string[] = []
  private readonly events: EventContribution[] = []
  /** Each trial's end as its source recorded it, µs, by stimulus and participant name. */
  private readonly trialEnds = new Map<string, number>()
  private readonly exclusions: DatasetExclusionNotice[] = []
  // The interval marker pairs the files' formats declare, each once.
  private readonly markers: SuffixPair[] = []
  private classification: Classifier | null = null
  // Cells several files hold, as built: what joinedCellWarnings says.
  private joined: { s: number; p: number; files: number[]; identical: number; overlapping: number }[] = []

  // Segments addSegmentBytes rejected, by reason.
  private skippedNotFinite = 0
  private skippedReversed = 0

  // Recordings on a device clock, by the handle `beginRecording` gave.
  private recordings: RecordingBucket[] = []
  private packing: Promise<void>[] = []
  // Recordings whose samples are encoding now, and the readers waiting for one to finish.
  private encodes = 0
  private waiting: (() => void)[] = []
  // Per participant name, how many recordings it has begun: a second recording is a row of its own.
  private recordingsOf = new Map<string, number>()
  // The AOI names device recordings' units hit, each once (`addRecordingHits`).
  private deviceLabels: string[] = []
  private deviceLabelOf = new Map<string, number>()

  private encoding: TextEncoding = 'utf-8'
  private decoder: TextDecoder = new TextDecoder('utf-8')

  setEncoding(encoding: TextEncoding): void {
    this.encoding = encoding
    this.decoder = new TextDecoder(encoding)
  }

  /** Reserve Fixation at id 0 before any other category is interned. */
  private ensureCategorySeed(): void {
    if (this.categorySeeded) return
    this.categoryIds.set(FIXATION_SEED_NAME, 0)
    this.categoryNames.push(FIXATION_SEED_NAME)
    this.categorySeeded = true
  }

  /**
   * Intern an eye-movement-category NAME to a stable id (Fixation reserved at
   * 0). Parsers call this (via `RowParser.resolveCategoryId`, which decodes the
   * source bytes) for every segment's category so `buildFinalData` emits only
   * the categories actually seen, with their real names.
   */
  readonly internCategory = (name: string): number => {
    this.ensureCategorySeed()
    // A vendor cell that trims to the reserved name is the fixation type
    // ('Fixation ' with stray whitespace): it folds to part 0, which counts
    // for Fixation alone, rather than a second part joined to it by name.
    if (name.trim() === FIXATION_SEED_NAME) return 0
    const existing = this.categoryIds.get(name)
    if (existing !== undefined) return existing
    const id = this.categoryNames.length
    this.categoryIds.set(name, id)
    this.categoryNames.push(name)
    return id
  }

  readonly addSegmentBytes = (
    start: number,
    end: number,
    categoryId: number,
    stimulus: Uint8Array,
    participant: Uint8Array,
    aoi: Uint8Array[] | null,
    x = Number.NaN,
    y = Number.NaN
  ): void => {
    // Every format writes through here, so impossible times (unparsable, or
    // ending before they start) are caught once. Checked before interning so a
    // group made only of rejected segments never registers its names.
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      this.skippedNotFinite++
      return
    }
    if (end < start) {
      this.skippedReversed++
      return
    }

    const sIdx = this.internName(this.stimuli, stimulus, this.stimuliNames, true)
    const pIdx = this.internName(
      this.participants,
      participant,
      this.participantNames
    )

    const aoiLen = aoi ? aoi.length : 0
    if (aoi && aoiLen > 0) {
      if (aoiLen > this.aoiScratch.length) {
        this.aoiScratch = new Uint32Array(Math.max(aoiLen, this.aoiScratch.length * 2))
      }
      const scratch = this.aoiScratch
      const map = this.aoiMaps[sIdx]
      const names = this.aoiNamesPerStimulus[sIdx]
      for (let i = 0; i < aoiLen; i++) {
        scratch[i] = this.internName(map, aoi[i], names)
      }
      this.totalAoiHits += aoiLen
    }

    if (!this.buckets[sIdx]) this.buckets[sIdx] = []
    if (!this.buckets[sIdx][pIdx]) {
      this.buckets[sIdx][pIdx] = new SegmentBucket()
    }

    const bucket = this.buckets[sIdx][pIdx]
    // Which file each run of a cell's rows came from: one integer check a row.
    if (bucket.lastFile !== this.fileIndex) {
      bucket.runs.push(this.fileIndex, bucket.count)
      bucket.lastFile = this.fileIndex
    }
    bucket.add(start, end, categoryId, this.aoiScratch, aoiLen, x, y)
    this.totalSegments++
  }

  /**
   * Opens a recording on a device clock that starts at `originUs` and returns
   * its handle. A participant's second recording is a row of its own named
   * like the first: the twin rule joins the two, or keeps them apart when
   * they show one stimulus. COLD PATH.
   */
  beginRecording(participant: string, name: string, originUs: number, frame: GazeFrame): number {
    const occurrence = this.recordingsOf.get(participant) ?? 0
    this.recordingsOf.set(participant, occurrence + 1)
    const row = this.internOccurrence(this.participants, this.participantNames, participant, occurrence, false)
    return this.recordings.push(new RecordingBucket(row, name, originUs, frame)) - 1
  }

  /** Where the recording shows `stimulus`: [startUs, endUs) on its clock. COLD PATH. */
  addSection(recording: number, stimulus: string, startUs: number, endUs: number): void {
    const bucket = this.recordings[recording]
    if (!bucket) throw new Error(`No recording ${recording} was begun`)
    if (!(Number.isFinite(startUs) && Number.isFinite(endUs) && endUs > startUs)) {
      this.warnings.push(`${stimulus} has a section that ends before it starts, left out`)
      return
    }
    bucket.sections.push({ stimulus, startUs, endUs })
  }

  /**
   * One unit of a recording from the file. Times are µs on the recording's
   * clock; units need not come in order. HOT PATH: an arrow, so formats may hold it unbound.
   */
  readonly addRecordingSegment = (recording: number, startUs: number, endUs: number, category: number, x: number, y: number): void => {
    if (!Number.isFinite(startUs) || !Number.isFinite(endUs)) {
      this.skippedNotFinite++
      this.recordings[recording].lastAdded = -1
      return
    }
    if (endUs < startUs) {
      this.skippedReversed++
      this.recordings[recording].lastAdded = -1
      return
    }
    this.recordings[recording].add(startUs, endUs, category, x, y)
    this.totalSegments++
  }

  /**
   * The AOIs (the file's names) the unit `addRecordingSegment` wrote last for
   * the recording hit: given spans over its parts in sections. Nothing when
   * that unit was refused. Once per unit with hits.
   */
  addRecordingHits(recording: number, aois: readonly string[]): void {
    const bucket = this.recordings[recording]
    if (bucket.lastAdded < 0 || aois.length === 0) return
    bucket.hitUnits.push(bucket.lastAdded)
    for (const name of aois) {
      let id = this.deviceLabelOf.get(name)
      if (id === undefined) {
        id = this.deviceLabels.push(name) - 1
        this.deviceLabelOf.set(name, id)
      }
      bucket.hitLabels.push(id)
    }
    bucket.hitStart.push(bucket.hitLabels.length)
    this.totalAoiHits += aois.length
  }

  /** An event of a recording at `timeUs` on its clock; placed in the section showing then. COLD PATH. */
  addRecordingEvent(recording: number, channel: string, timeUs: number): void {
    this.recordings[recording].events.push({ channel, timeUs })
  }

  /** The recording's gaze samples, once, as they encode: the read goes on meanwhile. COLD PATH. */
  addSamples(recording: number, samples: Promise<PackedSamples>): void {
    const bucket = this.recordings[recording]
    if (!bucket) throw new Error(`No recording ${recording} was begun`)
    if (bucket.packing) throw new Error('A recording has its gaze samples already')
    bucket.packing = true
    this.encodes++
    const packed = samples
      .then(done => {
        bucket.samples = done
      })
      .finally(() => {
        this.encodes--
        while (this.encodes < SAMPLE_ENCODES_IN_FLIGHT && this.waiting.length > 0) this.waiting.shift()?.()
      })
    // A failure is reported where `samplesPacked` is awaited.
    packed.catch(() => {})
    this.packing.push(packed)
  }

  /** Resolves once fewer than `SAMPLE_ENCODES_IN_FLIGHT` recordings are encoding: the reader waits here before reading on. */
  samplesRoom(): Promise<void> {
    if (this.encodes < SAMPLE_ENCODES_IN_FLIGHT) return Promise.resolve()
    return new Promise(resolve => this.waiting.push(resolve))
  }

  /** Waits for every recording's gaze samples to finish encoding: the build needs them. */
  async samplesPacked(): Promise<void> {
    await Promise.all(this.packing)
  }

  /**
   * Declare an AOI on a stimulus (decoded names): it is kept with zero hits
   * when no segment references it, so AOIs nobody looked at still count.
   * Ignored when no segment ever names the stimulus. COLD PATH: once per
   * declared AOI, never per row.
   */
  declareAoi(stimulus: string, aoi: string): void {
    if (aoi === '') return
    const names = this.declaredAois.get(stimulus)
    if (names) names.add(aoi)
    else this.declaredAois.set(stimulus, new Set([aoi]))
  }

  /** Called by the job before an archive's read (never by formats): the program that wrote it, when no file named one before, and where its gaze coordinates live. */
  madeBy(software: string, frame: FileFrame): void {
    if (this.fileNames.length === 0 && this.software === '') this.software = software
    this.frames.set(this.fileIndex, frame)
  }

  /** Called by the job before each file's rows (never by formats): files are told apart in a cell that several hold. */
  beginFile(
    settings: ParseSettings,
    /** The file's name, said when a cell several files hold is joined. */
    name = '',
    /** The program that wrote the file, as its format names it; '' when unknown. */
    software = '',
    /** Where the file's gaze coordinates live, as its format declares. */
    frame: FileFrame = 'unknown',
    /** The event names that open and close an interval, as the format declares them. */
    markers: SuffixPair | undefined = undefined
  ): void {
    if (markers && !this.markers.some(m => m.startSuffix === markers.startSuffix && m.endSuffix === markers.endSuffix)) this.markers.push(markers)
    this.setEncoding(settings.encoding)
    if (this.fileNames.length === 0) {
      this.formatId = settings.type
      this.software = software
    }
    this.fileIndex = this.fileNames.length
    this.fileNames.push(name)
    this.frames.set(this.fileIndex, frame)
  }

  useClassification(setting: Classifier): void {
    this.classification = setting
  }

  addEvent(event: EventContribution): void {
    this.events.push(event)
  }

  addTrialEnd(stimulus: string, participant: string, endMs: number): void {
    if (!(endMs > 0)) return
    const key = `${stimulus}\u0000${participant}`
    this.trialEnds.set(key, Math.max(this.trialEnds.get(key) ?? 0, endMs * US_PER_MS))
  }

  addWarning(message: string): void {
    this.warnings.push(message)
  }

  recordExclusion(stimulus: string, participant: string, issues: DatasetExclusionIssue[]): void {
    this.exclusions.push({ stimulus, participant, issues })
  }

  /**
   * Cells several files hold are joined (one export split across files, or
   * per-AOI rows): identical rows are kept once. Said, a warning per group of
   * files, with the rows that overlap in time without being identical, which
   * a split never has and two sessions of one participant do.
   */
  private joinedCellWarnings(): string[] {
    const groups = new Map<string, typeof this.joined>()
    for (const cell of this.joined) {
      const key = cell.files.join('\u0000')
      groups.set(key, [...(groups.get(key) ?? []), cell])
    }
    return [...groups.values()].map(cells => {
      const files = cells[0].files.map(f => this.fileNames[f] || 'a file').join(' and ')
      const name = (c: (typeof cells)[number]) => `${this.participantNames[c.p]} on ${this.stimuliNames[c.s]}`
      const identical = cells.reduce((n, c) => n + c.identical, 0)
      const overlapping = cells.filter(c => c.overlapping > 0)
      const some = (list: typeof cells, most: number) => list.slice(0, most).map(name).join(', ') + (list.length > most ? `, … ${list.length}` : '')
      return (
        `${countText(cells.length, 'participant–stimulus cell')} held by ${files} joined (${some(cells, 3)}): ` +
        `${countText(identical, 'identical row')} kept once` +
        (overlapping.length > 0
          ? `; rows that overlap in time but differ in ${some(overlapping, 10)}: two sessions of one participant? Check them`
          : '')
      )
    })
  }

  addSegment(row: SegmentRow): void {
    const stimBytes = encodeString(row.stimulus, this.encoding)
    const participantBytes = encodeString(row.participant, this.encoding)
    const aoiBytes = row.aoi
      ? row.aoi.map(a => encodeString(a, this.encoding))
      : null
    const cat = this.internCategory(row.category)
    const start = Number(row.start)
    const end = Number(row.end)
    this.addSegmentBytes(start, end, cat, stimBytes, participantBytes, aoiBytes)
  }

  /** One import warning per reason a segment was rejected; empty when none. */
  private skippedSegmentWarnings(): string[] {
    const skipped = (count: number, why: string) =>
      count > 0 ? [`${countText(count, 'segment')} skipped: ${why}`] : []
    return [
      ...skipped(this.skippedNotFinite, 'start or end time is not a number'),
      ...skipped(this.skippedReversed, 'end time before start time'),
    ]
  }

  buildFinalData(): DataType {
    if (this.recordings.some(bucket => bucket.packing && !bucket.samples)) throw new Error('Gaze samples are still encoding: await samplesPacked() first')
    // Device sections name stimuli: their rows exist before the axes are counted.
    const sections = this.recordings.map(bucket => this.resolveSections(bucket))
    const maxParticipants = this.participantNames.length
    const stimuliNames = this.stimuliNames
    const maxStimuli = stimuliNames.length

    // Data integrity check: ensure we have at least one stimulus and one participant
    if (maxStimuli === 0 || maxParticipants === 0) {
      throw new Error(
        `Parsing unsuccessful: ${
          maxStimuli === 0 ? 'No stimuli found' : 'No participants found'
        }. Please check your data file.`
      )
    }

    /* Spatial columns only when some bucket has a point */
    let hasSpatialData = this.recordings.some(bucket => {
      for (let i = 0; i < bucket.count; i++) if (Number.isFinite(bucket.data[i * 5 + 3]) && Number.isFinite(bucket.data[i * 5 + 4])) return true
      return false
    })
    for (let s = 0; s < maxStimuli && !hasSpatialData; s++) {
      const pBuckets = this.buckets[s]
      if (!pBuckets) continue
      for (let p = 0; p < maxParticipants; p++) {
        if (pBuckets[p]?.hasSpatialData) {
          hasSpatialData = true
          break
        }
      }
    }

    // Evidence columns, sized once to the upper bounds (dedup only shrinks).
    // Times go to Float64 µs; AOI labels become given spans over their unit.
    // A unit cut at a section edge is two rows: two edges a section, per unit set.
    const format = 'import'
    const cuts = sections.reduce((n, list) => n + list.length * 4, 0)
    const out = new EvidenceBuilder(this.totalSegments + cuts, this.totalAoiHits, hasSpatialData, 0, format, 0)
    const { startUs: oStart, endUs: oEnd, category: oCat, x: oX, y: oY } = out
    const gStart = out.givenStartUs
    const gEnd = out.givenEndUs
    const gLabel = out.givenLabel

    // Half-open [start, end) range of given rows written for each stimulus, so
    // the unreferenced-AOI prune below can scan exactly that stimulus's hits.
    const aoiRangeStart = new Uint32Array(maxStimuli)
    const aoiRangeEnd = new Uint32Array(maxStimuli)

    // Iterate Stimuli -> Participants
    for (let s = 0; s < maxStimuli; s++) {
      aoiRangeStart[s] = out.givenRows
      const pBuckets = this.buckets[s]
      if (!pBuckets) {
        aoiRangeEnd[s] = out.givenRows
        continue
      }

      for (let p = 0; p < maxParticipants; p++) {
        const bucket = pBuckets[p]
        if (!bucket || bucket.count === 0) continue

        // A. Sort Indices locally
        const indices = bucket.getSortedIndices()

        // B. Flatten & Deduplicate
        let lastStart = -1,
          lastEnd = -1,
          lastCat = -1
        let isFirst = true

        const bData = bucket.data
        const bAoiCounts = bucket.aoiCounts
        const bAoiOffsets = bucket.aoiOffsets
        const bAoiBuf = bucket.aoiBuffer
        const bSpatial = bucket.spatialData

        // A cell several files hold: count what joining them did (only then: no cost otherwise).
        const runs = bucket.runs
        const joined = runs.length > 2
        const fileOf = (row: number) => {
          let f = runs[0]
          for (let r = 2; r < runs.length && runs[r + 1] <= row; r += 2) f = runs[r]
          return f
        }
        let keptFile = -3
        let identical = 0
        let overlapping = 0

        for (let i = 0; i < indices.length; i++) {
          const idx = indices[i]
          const ptr = idx * 3

          const start = bData[ptr]
          const end = bData[ptr + 1]
          const cat = bData[ptr + 2]
          const aoiCount = bAoiCounts[idx]
          const duplicate = !isFirst && start === lastStart && end === lastEnd && cat === lastCat

          if (duplicate) {
            // MERGE: the duplicate's AOIs become more given spans of the kept unit.
            if (joined && fileOf(idx) !== keptFile) identical++
          } else {
            if (joined) {
              // Overlapping the last kept row of another file without being it: a second session, not a split.
              const file = fileOf(idx)
              if (!isFirst && file !== keptFile && start < lastEnd) overlapping++
              keptFile = file
            }
            // NEW UNIT
            const at = out.rows++
            oStart[at] = start * US_PER_MS
            oEnd[at] = end * US_PER_MS
            oCat[at] = cat
            if (oX && oY && bSpatial) {
              oX[at] = bSpatial[idx * 2]
              oY[at] = bSpatial[idx * 2 + 1]
            }
            lastStart = start
            lastEnd = end
            lastCat = cat
            isFirst = false
          }

          // The row's AOI labels: given spans over the unit's interval.
          if (aoiCount > 0) {
            const offset = bAoiOffsets[idx]
            const su = start * US_PER_MS
            const eu = end * US_PER_MS
            for (let k = 0; k < aoiCount; k++) {
              const g = out.givenRows++
              gStart[g] = su
              gEnd[g] = eu
              gLabel[g] = bAoiBuf[offset + k]
            }
          }
        }

        // A cell's gaze is in the screen's pixels only when every file that holds it says so.
        const frame = runs.every((f, at) => at % 2 === 1 || this.frames.get(f) === 'screen') ? 'screen' : 'unknown'
        out.endRecording(s, p, this.participantNames[p] ?? '', frame, this.trialEnds.get(`${stimuliNames[s]}\u0000${this.participantNames[p]}`) ?? 0)
        if (joined) this.joined.push({ s, p, files: [...new Set(runs.filter((_, at) => at % 2 === 0))], identical, overlapping })
      }

      aoiRangeEnd[s] = out.givenRows
    }

    // Each stimulus's AOIs: the names its units hit, then those the file
    // declared for it without a hit (zero hits is a result, not a missing AOI).
    const prunedAoiNamesPerStimulus: string[][] = []
    for (let s = 0; s < maxStimuli; s++) {
      const names = [...(this.aoiNamesPerStimulus[s] ?? [])]
      const known = new Set(names)
      for (const name of this.declaredAois.get(stimuliNames[s]) ?? []) if (!known.has(name)) names.push(name)
      prunedAoiNamesPerStimulus.push(names)
    }
    // The import's vendor strings, each once: per-stimulus labels become
    // indices into them, and every (label, stimulus) a stimulus lists is declared.
    const labels: string[] = []
    const labelOf = new Map<string, number>()
    const declared: number[] = []
    for (let s = 0; s < maxStimuli; s++) {
      const names = prunedAoiNamesPerStimulus[s]
      const local = new Uint32Array(names.length)
      names.forEach((name, i) => {
        let label = labelOf.get(name)
        if (label === undefined) {
          label = labels.push(name) - 1
          labelOf.set(name, label)
        }
        local[i] = label
        declared.push(label, s)
      })
      for (let i = aoiRangeStart[s]; i < aoiRangeEnd[s]; i++) gLabel[i] = local[gLabel[i]]
    }
    // The file's units are set 0 when there are any.
    const unitSets: UnitSet[] = []
    if (out.rows > 0 || this.recordings.some(bucket => bucket.count > 0)) unitSets.push({ id: 0, name: format, kind: 'fixation', importRecord: 0 })
    const samples: SampleRecord[] = []
    // A (label, stimulus) pair once: the cell path's pairs, then those of device hits.
    const pairs = new Set<number>()
    for (let i = 0; i + 1 < declared.length; i += 2) pairs.add(declared[i] * (maxStimuli + 1) + declared[i + 1])
    const deviceLabel = this.deviceLabels.map(name => {
      let label = labelOf.get(name)
      if (label === undefined) {
        label = labels.push(name) - 1
        labelOf.set(name, label)
      }
      return label
    })
    let outsideEvents = 0
    // The recordings' events placed in their sections: rows, and ms from the section's start.
    const placedEvents: PlacedEvent[] = []
    this.recordings.forEach((bucket, i) => {
      const id = out.recordings.length
      writeCut(out, bucket, bucket.rows(), sections[i])
      out.endRun(0)
      writeHits(out, bucket, sections[i], deviceLabel, (label, stimulus) => {
        const key = label * (maxStimuli + 1) + stimulus
        if (pairs.has(key)) return
        pairs.add(key)
        declared.push(label, stimulus)
      })
      for (const event of bucket.events) {
        const section = sections[i].find(x => event.timeUs >= x.startUs && event.timeUs < x.endUs)
        if (!section) outsideEvents++
        else placedEvents.push({ stimulus: section.stimulus, participant: bucket.participant, channel: event.channel, startMs: (event.timeUs - section.startUs) / US_PER_MS })
      }
      out.endDeviceRecording(bucket.participant, bucket.name, bucket.originUs, sections[i], bucket.frame)
      if (bucket.samples) samples.push({ recording: id, importRecord: 0, ...bucket.samples })
    })
    if (outsideEvents > 0) this.warnings.push(`${outsideEvents} event(s) occurred outside any stimulus and were dropped`)
    const evidence = {
      ...emptyEvidence(),
      ...out.finish(),
      unitSets,
      samples,
      importRecords: [
        {
          id: 0,
          files: this.fileNames.map(name => ({ name, bytes: 0 })),
          format: this.formatId || format,
          ...(this.software ? { software: this.software } : {}),
          at: new Date().toISOString(),
          ...(labels.length > 0 ? { labels, declared } : {}),
        },
      ],
    }

    // One item per name in natural order (names were decoded at intern
    // time), twins joined or kept apart by the twin rule.
    const stimulusAxis = rowTwins(stimuliNames.map(writtenName))
    const participantAxis = rowTwins(this.participantNames.map(writtenName))
    this.report.push(...settleTwins(evidence, stimulusAxis, participantAxis))
    const naturalLibrary = ({ item, name, rowName }: TwinAxis): PartTable => {
      const order = [...new Set(item)].sort((a, b) => naturalCompare(name[a], name[b]))
      return new PartTable({
        itemName: Array.from(item, (_, row) => (item[row] === row ? name[row] : '')),
        itemColor: Array.from(item, () => ''),
        order: Uint32Array.from(order),
        partKind: new Uint8Array(item.length).fill(PART_ROW),
        partName: [...rowName],
        partItem: item,
        except: new Uint32Array(0),
      })
    }
    const aois = tableFromLabels(labels, declared, row => stimuliNames[row] ?? '')
    this.report.push(...aois.report)

    const categories = this.buildCategories()

    const data: DataType = {
      isOrdinalOnly: false,
      stimuli: naturalLibrary(stimulusAxis),
      participants: naturalLibrary(participantAxis),
      participantsVariables: NO_COLUMNS,
      participantsSelections: [],
      stimuliSelections: [],
      // Seeded here, where Fixation is guaranteed at id 0 (buildCategoriesData);
      // a fresh dataset has no other rows, so id 1 is free on both axes. Skipped
      // on a fixation-only source: with nothing else on the axis the row would
      // resolve to exactly what "All" resolves to.
      categoriesSelections:
        categories.order.length > 1 ? [seededCategoriesSelection(1)] : [],
      eventsSelections: [seededEventsSelection(1)],
      // Deliberately empty: starter seeding happens on the MAIN thread
      // (IngestService.handleDone) so the worker never bundles the metric
      // registry. Fresh datasets are the only thing this writer produces, so
      // the seam is unconditional there.
      metricInstances: [],
      categories,
      // One AOI per name in the study, one colour per name; one file part per vendor string.
      aois: aois.table,
      evidence,
      noAoiTreatment: { ...DEFAULT_NO_AOI_TREATMENT },
      channels: PartTable.empty(),
      intervalRecipes: NO_RECIPES,
      classification: null,
      events: EventStore.empty(),
      media: MediaTable.empty(),
    }
    data.classification = this.classification ?? this.defaultClassification(data)
    const types = data.classification ? categoryPatch(data.categories, data.classification) : null
    if (types) data.categories = data.categories.apply(types)
    this.warnings.push(...this.skippedSegmentWarnings(), ...this.joinedCellWarnings())
    if (this.events.length > 0 || placedEvents.length > 0) this.warnings.push(...mergeEvents(data, this.events, placedEvents))
    if (this.markers.length > 0) this.report.push(...declaredIntervals(data, this.markers))
    if (this.exclusions.length > 0) data.dataExclusions = this.exclusions
    return data
  }

  /**
   * I-VT with the Fixation preset for an import with gaze samples and no
   * fixation rows, so the study never opens without fixations; with a note
   * saying so. Null when the files bring fixations: they are the setting.
   */
  private defaultClassification(data: DataType): Classifier | null {
    if (data.evidence.samples.length === 0 || data.evidence.segments.category.includes(FIXATION_CATEGORY_ID)) return null
    this.warnings.push('The file has gaze samples and no fixations, so GazePlotter classified them with I-VT, Fixation preset. Change this on the Classification page.')
    return { method: 'ivt', params: IVT_PRESETS.fixation, version: CLASSIFIERS.ivt.version }
  }

  /**
   * The eye-movement types from the interned category names: only the types
   * actually emitted, part ids the category ids, Fixation part 0, each in
   * its default colour.
   */
  private buildCategories(): PartTable {
    this.ensureCategorySeed()
    return rowLibrary(this.categoryNames, this.categoryNames.map((_, id) => getDefaultCategoryColor(id)))
  }

  /**
   * The row of a name's `occurrence`-th use in one recording (0 for the
   * first): the first is the name's row, a later one a row of its own named
   * alike, for the twin rule to settle.
   */
  private internOccurrence(map: ByteDictionary, names: string[], name: string, occurrence: number, isStimulus: boolean): number {
    const key = encodeString(occurrence === 0 ? name : `${name}\u0000${occurrence}`, this.encoding)
    const row = this.internName(map, key, names, isStimulus)
    names[row] = name
    return row
  }

  /**
   * A recording's sections in time order, each on its stimulus row: a
   * stimulus shown again in one recording is a row of its own, and a section
   * overlapping the one before is left out with a warning (a row lies in one
   * section).
   */
  private resolveSections(bucket: RecordingBucket): Section[] {
    const list = [...bucket.sections].sort((a, b) => a.startUs - b.startUs)
    const shown = new Map<string, number>()
    const out: Section[] = []
    let endUs = -Infinity
    for (const section of list) {
      if (section.startUs < endUs) {
        this.warnings.push(`${section.stimulus} overlaps the stimulus before it in a recording of ${this.participantNames[bucket.participant]}, left out`)
        continue
      }
      endUs = section.endUs
      const occurrence = shown.get(section.stimulus) ?? 0
      shown.set(section.stimulus, occurrence + 1)
      out.push({ stimulus: this.internOccurrence(this.stimuli, this.stimuliNames, section.stimulus, occurrence, true), startUs: section.startUs, endUs: section.endUs })
    }
    return out
  }

  private internName(
    map: ByteDictionary,
    name: Uint8Array,
    names: string[],
    isStimulus = false
  ): number {
    const idx = map.getId(name)
    if (idx === names.length) {
      // Cold path (once per unique name): decode with the current file's
      // decoder so the string is fixed before a later file swaps encodings.
      names.push(decodeBytes(name, this.decoder))
      if (isStimulus) {
        this.aoiNamesPerStimulus.push([])
        this.aoiMaps.push(new ByteDictionary())
      }
    }
    return idx
  }
}


/**
 * Writes a unit set's rows of a device recording, cut at section edges
 * (`cutAtSections`). Rows and sections are in time order.
 */
function writeCut(out: EvidenceBuilder, bucket: RecordingBucket, rows: Uint32Array, sections: readonly Section[]): void {
  const d = bucket.data
  const put = (startUs: number, endUs: number, at: number) => {
    const row = out.rows++
    out.startUs[row] = startUs
    out.endUs[row] = endUs
    out.category[row] = d[at + 2]
    if (out.x && out.y) {
      out.x[row] = d[at + 3]
      out.y[row] = d[at + 4]
    }
  }
  let first = 0
  for (let i = 0; i < rows.length; i++) {
    const at = rows[i] * 5
    first = cutAtSections(sections, first, d[at], d[at + 1], at, put)
  }
}

/**
 * Writes the AOI hits of a device recording's file units as given spans:
 * one per AOI over each part of the unit inside a section, the part a row
 * `writeCut` wrote. Each (label, section stimulus) pair is `declare`d.
 */
function writeHits(
  out: EvidenceBuilder,
  bucket: RecordingBucket,
  sections: readonly Section[],
  deviceLabel: readonly number[],
  declare: (label: number, stimulus: number) => void
): void {
  const n = bucket.hitUnits.length
  if (n === 0) return
  const d = bucket.data
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => d[bucket.hitUnits[a] * 5] - d[bucket.hitUnits[b] * 5] || a - b)
  let first = 0
  let section = 0
  for (const k of order) {
    const at = bucket.hitUnits[k] * 5
    first = cutAtSections(sections, first, d[at], d[at + 1], k, (startUs, endUs, hit) => {
      while (section < sections.length && sections[section].endUs <= startUs) section++
      const shown = sections[section]
      if (!shown || startUs < shown.startUs) return
      out.reserveGiven(bucket.hitStart[hit + 1] - bucket.hitStart[hit])
      for (let j = bucket.hitStart[hit]; j < bucket.hitStart[hit + 1]; j++) {
        const label = deviceLabel[bucket.hitLabels[j]]
        const g = out.givenRows++
        out.givenStartUs[g] = startUs
        out.givenEndUs[g] = endUs
        out.givenLabel[g] = label
        declare(label, shown.stimulus)
      }
    })
    section = Math.min(section, first)
  }
}
