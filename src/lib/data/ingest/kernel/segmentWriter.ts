import {
  FIXATION_CATEGORY_ID,
  FIXATION_SEED_NAME,
  SEGMENT_STRIDE,
  SegmentField,
} from '$lib/data/binary'
import type { DataType } from '$lib/data/types'
import {
  DEFAULT_NO_AOI_TREATMENT,
  seededCategoriesSelection,
  seededEventsSelection,
} from '$lib/data/types'
import type { SegmentRow } from '../types'
import { naturalCompare } from '$lib/shared/naturalCompare'
import { countText } from '$lib/shared/format'
import type { TextEncoding } from '$lib/data/ingest/utils/byteUtils'
import { decodeBytes, encodeString } from '$lib/data/ingest/utils/byteUtils'
import { ByteDictionary } from '$lib/data/ingest/utils/byteDictionary'
import { getDefaultColor } from '$lib/data/engine/utils/interpreters'
import { emptyEventBuffers } from '$lib/data/binary/reader.event'

/** Bucket lifecycle states. See `SegmentBucket.state`. */
const BUCKET_AUTO = 0
const BUCKET_PROVISIONAL = 1
const BUCKET_COMMITTED = 2

/**
 * OPTIMIZED BUCKET
 * Uses Flat Buffers for EVERYTHING. Zero object allocation per row.
 */
class SegmentBucket {
  // [start, end, category] -> Stride of 3
  data: Float64Array

  // Flattened AOI Data
  // aoiCounts[i] = number of AOIs in row i
  // aoiBuffer = contiguous list of AOI IDs
  // aoiOffsets[i] = start index in aoiBuffer for row i
  aoiCounts: Uint8Array
  aoiOffsets: Uint32Array
  aoiBuffer: Uint16Array

  // Optional spatial coordinate storage
  // spatialData[i*2] = x, spatialData[i*2+1] = y; NaN for missing coordinates
  spatialData: Float32Array | null = null
  hasSpatialData = false

  count = 0
  aoiTotalCount = 0 // Pointer for aoiBuffer

  // Group lifecycle. AUTO (0): materialized if count > 0 — the default, so
  // non-gating formats need no calls. PROVISIONAL (1): a gating format opened
  // this group; skipped by buildFinalData unless committed. COMMITTED (2):
  // confirmed valid, materialized like AUTO. See SegmentWriter.beginProvisionalGroup.
  state: 0 | 1 | 2 = 0
  // Index into SegmentWriter.provisional while PROVISIONAL; -1 otherwise.
  handle = -1

  // The file of each run of rows, flat [file, first row, ...]: a file's rows of a
  // cell come in one run, as files are read one after another.
  runs: number[] = []
  lastFile = -2

  constructor(initialCapacity = 2000) {
    this.data = new Float64Array(initialCapacity * 3)
    this.aoiCounts = new Uint8Array(initialCapacity)
    this.aoiOffsets = new Uint32Array(initialCapacity)
    // Assume average of 1 AOI per row for initial sizing
    this.aoiBuffer = new Uint16Array(initialCapacity)
  }

  add(
    start: number,
    end: number,
    cat: number,
    aois: number[] | null,
    spatial?: { x: number; y: number } | null
  ) {
    // 1. Resize Row Buffers if full
    if (this.count >= this.data.length / 3) {
      const oldLen = this.data.length
      const newLen = oldLen * 2

      const newData = new Float64Array(newLen)
      newData.set(this.data)
      this.data = newData

      // Resize counts/offsets (length matches row count)
      const newCounts = new Uint8Array(newLen / 3)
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
    const aoiLen = aois ? aois.length : 0
    if (this.aoiTotalCount + aoiLen >= this.aoiBuffer.length) {
      const newAoiBuf = new Uint16Array(this.aoiBuffer.length * 2 + aoiLen)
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

    if (aois && aoiLen > 0) {
      for (let i = 0; i < aoiLen; i++) {
        this.aoiBuffer[this.aoiTotalCount++] = aois[i]
      }
    }

    // 5. Write Spatial Data
    if (spatial) {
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
      this.spatialData[spatialPtr] = spatial.x
      this.spatialData[spatialPtr + 1] = spatial.y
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
 * Accumulates parsed segments (from any number of files and formats) into
 * the final binary `DataType`. The segment backend of `DatasetSink`.
 */
export class SegmentWriter {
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

  // Data Storage
  private buckets: SegmentBucket[][] = []
  private totalSegments = 0
  private totalAoiHits = 0

  // The file being read (its index in fileNames); -1 when none was begun (archives read as one).
  private fileIndex = -1
  private fileNames: string[] = []
  // Cells several files hold, as built: what joinedCellWarnings says.
  private joined: { s: number; p: number; files: number[]; identical: number; overlapping: number }[] = []

  // Segments addSegmentBytes rejected, by reason.
  private skippedNotFinite = 0
  private skippedReversed = 0

  // Provisional groups in handle order: provisional[handle] is the bucket a
  // gating format opened and must commit to keep. Only ever appended to and
  // indexed; never per-row.
  private provisional: SegmentBucket[] = []

  private encoding: TextEncoding = 'utf-8'
  private decoder: TextDecoder = new TextDecoder('utf-8')

  /** Format-provided override for the "no stimuli found" failure message. */
  private emptyDatasetError: string | null = null

  setEncoding(encoding: TextEncoding): void {
    this.encoding = encoding
    this.decoder = new TextDecoder(encoding)
  }

  /**
   * Install a format-specific message thrown when parsing finishes with
   * zero stimuli (e.g. Tobii custom media parsing matched no intervals).
   * Pass null to restore the generic message.
   */
  setEmptyDatasetError(message: string | null): void {
    this.emptyDatasetError = message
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
  internCategory(name: string): number {
    this.ensureCategorySeed()
    // A vendor cell that TRIMS to the reserved name IS the fixation category
    // ('Fixation ' with stray whitespace): fold it to id 0 rather than intern
    // a doppelgänger the displayed-name fold would then claim — ingest is the
    // third writer of the category table, and the name reservation must hold
    // here too (the modal lock and updateCategories guard cover the others).
    if (name.trim() === FIXATION_SEED_NAME) return 0
    const existing = this.categoryIds.get(name)
    if (existing !== undefined) return existing
    const id = this.categoryNames.length
    this.categoryIds.set(name, id)
    this.categoryNames.push(name)
    return id
  }

  addSegmentBytes(
    start: number,
    end: number,
    categoryId: number,
    stimulus: Uint8Array,
    participant: Uint8Array,
    aoi: Uint8Array[] | null,
    spatial?: { x: number; y: number } | null
  ): void {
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

    let aoiIds: number[] | null = null
    if (aoi && aoi.length > 0) {
      aoiIds = []
      const map = this.aoiMaps[sIdx]
      const names = this.aoiNamesPerStimulus[sIdx]

      for (let i = 0; i < aoi.length; i++) {
        const id = this.internName(map, aoi[i], names)
        aoiIds.push(id)
      }
      this.totalAoiHits += aoiIds.length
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
    bucket.add(start, end, categoryId, aoiIds, spatial)
    this.totalSegments++
  }

  /** Called before each file's rows: files are told apart in a cell that several hold. */
  beginFile(name: string): void {
    this.fileIndex = this.fileNames.length
    this.fileNames.push(name)
  }

  /**
   * Cells several files hold are joined (one export split across files, or
   * per-AOI rows): identical rows are kept once. Said, a warning per group of
   * files, with the rows that overlap in time without being identical, which
   * a split never has and two sessions of one participant do.
   */
  joinedCellWarnings(): string[] {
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

  /**
   * Mark the (stimulus, participant) group PROVISIONAL and return a stable
   * handle. A gating format calls this for the EXACT byte keys it emits segments
   * under, so the handle addresses the same bucket those segments land in — no
   * re-matching at finalize. Provisional buckets are dropped by `buildFinalData`
   * unless `commitProvisionalGroup` confirms them (safe-by-default: an
   * unconfirmed group never reaches the dataset). Interns the keys via the same
   * path `addSegmentBytes` uses, so it works whether called before or after the
   * group's first segment. Idempotent: re-marking returns the existing handle.
   * COLD PATH — once per gated group, never per row.
   */
  beginProvisionalGroup(stimulus: Uint8Array, participant: Uint8Array): number {
    const sIdx = this.internName(this.stimuli, stimulus, this.stimuliNames, true)
    const pIdx = this.internName(
      this.participants,
      participant,
      this.participantNames
    )
    if (!this.buckets[sIdx]) this.buckets[sIdx] = []
    let bucket = this.buckets[sIdx][pIdx]
    if (!bucket) {
      bucket = new SegmentBucket()
      this.buckets[sIdx][pIdx] = bucket
    }
    if (bucket.state === BUCKET_PROVISIONAL) return bucket.handle
    // Never demote a committed group back to provisional.
    if (bucket.state === BUCKET_AUTO) {
      bucket.state = BUCKET_PROVISIONAL
      bucket.handle = this.provisional.length
      this.provisional.push(bucket)
    }
    return bucket.handle
  }

  /** Confirm a provisional group valid — it will be materialized. O(1). */
  commitProvisionalGroup(handle: number): void {
    const bucket = this.provisional[handle]
    if (bucket && bucket.state === BUCKET_PROVISIONAL) {
      bucket.state = BUCKET_COMMITTED
    }
  }

  /**
   * Reject a provisional group: zero its segments and return it to AUTO so a
   * later file writing the same (stimulus, participant) starts clean.
   * `totalSegments`/`totalAoiHits` are left as upper bounds — final buffers are
   * sized from them and trimmed to the written length, so over-allocation is
   * harmless. Any AOI a dropped segment registered is removed by the orphan-AOI
   * prune in `buildFinalData`.
   */
  dropProvisionalGroup(handle: number): void {
    const bucket = this.provisional[handle]
    if (bucket && bucket.state === BUCKET_PROVISIONAL) {
      bucket.count = 0
      bucket.state = BUCKET_AUTO
      bucket.handle = -1
    }
  }

  add(row: SegmentRow): void {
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
  skippedSegmentWarnings(): string[] {
    const skipped = (count: number, why: string) =>
      count > 0 ? [`${countText(count, 'segment')} skipped: ${why}`] : []
    return [
      ...skipped(this.skippedNotFinite, 'start or end time is not a number'),
      ...skipped(this.skippedReversed, 'end time before start time'),
    ]
  }

  buildFinalData(): DataType {
    const maxParticipants = this.participantNames.length
    const maxStimuli = this.stimuliNames.length

    // Data integrity check: ensure we have at least one stimulus and one participant
    if (maxStimuli === 0 || maxParticipants === 0) {
      if (maxStimuli === 0 && this.emptyDatasetError !== null) {
        throw new Error(this.emptyDatasetError)
      }
      throw new Error(
        `Parsing unsuccessful: ${
          maxStimuli === 0 ? 'No stimuli found' : 'No participants found'
        }. Please check your data file.`
      )
    }

    // Allocate final contiguous buffers
    const finalSegBuffer = new Float32Array(this.totalSegments * SEGMENT_STRIDE)
    const aoiPool = new Uint16Array(this.totalAoiHits)
    const indexTable = new Uint32Array(maxStimuli * maxParticipants * 2)
    // Fixation-only index, emitted inline (totalSegments is an upper bound,
    // trimmed below) — sparing the reader its two-pass back-fill scan.
    const fixationIndex = new Uint32Array(this.totalSegments)
    const fixationIndexTable = new Uint32Array(maxStimuli * maxParticipants * 2)

    /* Spatial buffer allocation: check if any buckets have spatial data */
    let hasSpatialData = false
    for (let s = 0; s < maxStimuli; s++) {
      const pBuckets = this.buckets[s]
      if (!pBuckets) continue
      for (let p = 0; p < maxParticipants; p++) {
        const bucket = pBuckets[p]
        if (bucket && bucket.hasSpatialData) {
          hasSpatialData = true
          break
        }
      }
      if (hasSpatialData) break
    }

    // Allocate spatial buffer if needed (stride 2: x, y per segment)
    const spatialBuffer = hasSpatialData
      ? new Float32Array(this.totalSegments * 2)
      : undefined

    let segPtr = 0
    let poolPtr = 0
    let spatialPtr = 0
    let fixPtr = 0

    // Half-open [start, end) range of `aoiPool` written for each stimulus, so
    // the unreferenced-AOI prune below can scan exactly that stimulus's hits.
    const aoiRangeStart = new Uint32Array(maxStimuli)
    const aoiRangeEnd = new Uint32Array(maxStimuli)

    // Iterate Stimuli -> Participants
    for (let s = 0; s < maxStimuli; s++) {
      aoiRangeStart[s] = poolPtr
      const pBuckets = this.buckets[s]
      if (!pBuckets) {
        aoiRangeEnd[s] = poolPtr
        continue
      }

      for (let p = 0; p < maxParticipants; p++) {
        const bucket = pBuckets[p]
        // Skip empty buckets and PROVISIONAL groups never committed — the
        // safe-by-default drop: an unconfirmed gated group is not materialized.
        if (!bucket || bucket.count === 0 || bucket.state === BUCKET_PROVISIONAL)
          continue

        const tableIdx = (s * maxParticipants + p) * 2
        indexTable[tableIdx] = segPtr
        fixationIndexTable[tableIdx] = fixPtr

        // A. Sort Indices locally
        const indices = bucket.getSortedIndices()

        // B. Flatten & Deduplicate
        // Local variables for fast access in loop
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

          // Deduplication Check
          if (
            !isFirst &&
            start === lastStart &&
            end === lastEnd &&
            cat === lastCat
          ) {
            if (joined && fileOf(idx) !== keptFile) identical++
            // MERGE: Add AOIs to previous segment
            if (aoiCount > 0) {
              const prevSegIndex = (segPtr - 1) * SEGMENT_STRIDE

              // Copy AOIs to pool
              const offset = bAoiOffsets[idx]
              for (let k = 0; k < aoiCount; k++) {
                aoiPool[poolPtr++] = bAoiBuf[offset + k]
              }
              // Increment count in previous segment
              finalSegBuffer[prevSegIndex + SegmentField.AOI_COUNT] += aoiCount
            }
          } else {
            if (joined) {
              // Overlapping the last kept row of another file without being it: a second session, not a split.
              const file = fileOf(idx)
              if (!isFirst && file !== keptFile && start < lastEnd) overlapping++
              keptFile = file
            }
            // NEW SEGMENT
            const outBase = segPtr * SEGMENT_STRIDE
            finalSegBuffer[outBase + SegmentField.START_TIME] = start
            finalSegBuffer[outBase + SegmentField.END_TIME] = end
            finalSegBuffer[outBase + SegmentField.CATEGORY_ID] = cat
            finalSegBuffer[outBase + SegmentField.AOI_POINTER] = poolPtr
            finalSegBuffer[outBase + SegmentField.AOI_COUNT] = aoiCount // Initial count

            if (cat === FIXATION_CATEGORY_ID) fixationIndex[fixPtr++] = segPtr

            // Copy AOIs
            if (aoiCount > 0) {
              const offset = bAoiOffsets[idx]
              for (let k = 0; k < aoiCount; k++) {
                aoiPool[poolPtr++] = bAoiBuf[offset + k]
              }
            }

            // Copy Spatial Data (stride 2)
            if (spatialBuffer && bSpatial) {
              spatialBuffer[spatialPtr * 2] = bSpatial[idx * 2]
              spatialBuffer[spatialPtr * 2 + 1] = bSpatial[idx * 2 + 1]
            } else if (spatialBuffer) {
              // Fill with NaN if spatial buffer allocated but no data for this segment
              spatialBuffer[spatialPtr * 2] = Number.NaN
              spatialBuffer[spatialPtr * 2 + 1] = Number.NaN
            }

            // Update State
            lastStart = start
            lastEnd = end
            lastCat = cat
            isFirst = false
            segPtr++
            spatialPtr++
          }
        }

        indexTable[tableIdx + 1] = segPtr
        fixationIndexTable[tableIdx + 1] = fixPtr
        if (joined) this.joined.push({ s, p, files: [...new Set(runs.filter((_, at) => at % 2 === 0))], identical, overlapping })
      }

      aoiRangeEnd[s] = poolPtr
    }

    // Prune AOIs no surviving segment references. A name registers in a
    // stimulus's AOI list the moment any segment hits it (in addSegmentBytes,
    // before validity is known), but a never-committed provisional group is
    // skipped above, leaving names that no remaining segment points at. Keep
    // only AOIs actually referenced in each stimulus's pool range and remap the
    // pool ids to the compacted (original-order) list.
    const prunedAoiNamesPerStimulus: string[][] = []
    for (let s = 0; s < maxStimuli; s++) {
      const fullNames = this.aoiNamesPerStimulus[s] ?? []
      const used = new Uint8Array(fullNames.length)
      for (let i = aoiRangeStart[s]; i < aoiRangeEnd[s]; i++) used[aoiPool[i]] = 1

      const remap = new Int32Array(fullNames.length)
      const pruned: string[] = []
      for (let id = 0; id < fullNames.length; id++) {
        if (used[id]) {
          remap[id] = pruned.length
          pruned.push(fullNames[id])
        }
      }
      if (pruned.length !== fullNames.length) {
        for (let i = aoiRangeStart[s]; i < aoiRangeEnd[s]; i++) {
          aoiPool[i] = remap[aoiPool[i]]
        }
      }
      prunedAoiNamesPerStimulus.push(pruned)
    }

    // Naturally sorted order vectors (names were decoded at intern time)
    const naturalOrder = (names: string[]): number[] =>
      Array.from({ length: names.length }, (_, i) => i).sort((a, b) =>
        naturalCompare(names[a], names[b])
      )
    const stimuliNames = this.stimuliNames
    const participantNames = this.participantNames
    const stimuliOrderVector = naturalOrder(stimuliNames)
    const participantsOrderVector = naturalOrder(participantNames)
    const aoisOrderVectors = prunedAoiNamesPerStimulus.map(naturalOrder)

    const categoriesData = this.buildCategoriesData()

    return {
      isOrdinalOnly: false,
      capabilities: {
        segmented: segPtr > 0,
        spatial: hasSpatialData,
        event: false,
      },
      stimuli: {
        data: stimuliNames.map(name => [name]),
        orderVector: stimuliOrderVector,
      },
      participants: {
        data: participantNames.map(name => [name]),
        orderVector: participantsOrderVector,
      },
      participantsSelections: [],
      stimuliSelections: [],
      // Seeded here, where Fixation is guaranteed at id 0 (buildCategoriesData);
      // a fresh dataset has no other rows, so id 1 is free on both axes. Skipped
      // on a fixation-only source: with nothing else on the axis the row would
      // resolve to exactly what "All" resolves to.
      categoriesSelections:
        categoriesData.length > 1 ? [seededCategoriesSelection(1)] : [],
      eventsSelections: [seededEventsSelection(1)],
      // Deliberately empty: starter seeding happens on the MAIN thread
      // (IngestService.handleDone) so the worker never bundles the metric
      // registry. Fresh datasets are the only thing this writer produces, so
      // the seam is unconditional there.
      metricInstances: [],
      categories: { data: categoriesData, orderVector: [] },
      aois: {
        // Assign each AOI its default color by its NAME-SORTED rank rather than
        // its encounter-order id, so the color sequence follows the order AOIs
        // are displayed in (orderVector is the same natural-sort): the
        // alphabetically-first AOI gets the first palette color, and so on.
        // Baked here at ingest ("upon upload") so the color stays with the AOI
        // even if the user later reorders the list.
        data: prunedAoiNamesPerStimulus.map((names, sIdx) => {
          const order = aoisOrderVectors[sIdx]
          const colorRankById = new Array<number>(names.length)
          for (let rank = 0; rank < order.length; rank++) {
            colorRankById[order[rank]] = rank
          }
          return names.map((name, id) => [
            name,
            name,
            getDefaultColor(colorRankById[id]),
          ])
        }),
        orderVector: aoisOrderVectors,
      },
      segments: {
        segmentBuffer: finalSegBuffer.subarray(0, segPtr * SEGMENT_STRIDE),
        indexTable,
        fixationIndex: fixationIndex.subarray(0, fixPtr),
        fixationIndexTable,
        aoiPool: aoiPool.subarray(0, poolPtr),
        hasSpatialData,
        spatialBuffer: spatialBuffer
          ? spatialBuffer.subarray(0, spatialPtr * 2)
          : undefined,
        maxParticipants,
        stimuliCount: maxStimuli,
      },
      noAoiTreatment: { ...DEFAULT_NO_AOI_TREATMENT },
      eventData: {
        data: Array.from({ length: maxStimuli }, () => []),
        orderVector: [],
        events: emptyEventBuffers(maxStimuli),
      },
    }
  }

  /**
   * Build `categories.data` from the interned category names — only the types
   * actually emitted, in id order, with Fixation guaranteed at id 0. Replaces
   * the former fixed `[['Fixation'],['Saccade']]` seed.
   */
  private buildCategoriesData(): string[][] {
    this.ensureCategorySeed()
    return this.categoryNames.map(name => [name])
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
