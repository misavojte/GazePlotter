import type { Evidence, GazeFrame, GivenSource, GivenTable, Recording, Section, SegmentTable, UnitSet } from './types'
import { firstAbove } from '../sorted'

/** Microseconds per millisecond: evidence is µs, the cell view and plots are ms. */
export const US_PER_MS = 1000

export function emptySegmentTable(recordings = 0): SegmentTable {
  return {
    rowStart: new Uint32Array(recordings + 1),
    startUs: new Float64Array(0),
    endUs: new Float64Array(0),
    category: new Uint32Array(0),
    unitSetRuns: new Uint32Array(0),
    x: null,
    y: null,
  }
}

export function emptyGivenTable(sources = 0): GivenTable {
  return {
    rowStart: new Uint32Array(sources + 1),
    startUs: new Float64Array(0),
    endUs: new Float64Array(0),
    label: new Uint32Array(0),
  }
}

export function emptyEvidence(): Evidence {
  return {
    recordings: [],
    unitSets: [],
    importRecords: [],
    givenSources: [],
    segments: emptySegmentTable(),
    given: emptyGivenTable(),
    samples: [],
    passthrough: [],
    passthroughColumns: [],
  }
}

/** Rows of one recording: [r0, r1) of the segment table. */
export function recordingRows(evidence: Evidence, recording: number): [number, number] {
  const { rowStart } = evidence.segments
  return [rowStart[recording], rowStart[recording + 1]]
}

/**
 * Fills a fresh evidence store: `cell` recordings, one per (stimulus,
 * participant) that has rows, each with one given source judged on the
 * import's unit set; and `device` recordings, whose rows come in one
 * time-ordered run per unit set. The caller sizes the columns once (an
 * upper bound) and writes rows in place; `finish` trims them. Nothing is
 * allocated per row.
 */
export class EvidenceBuilder {
  readonly recordings: Recording[] = []
  readonly sources: GivenSource[] = []
  private segRowStart: number[] = [0]
  private givenRowStart: number[] = [0]
  /** Triplets (row0, row1, unit set), as `SegmentTable.unitSetRuns`. */
  private runs: number[] = []
  private runStart = 0
  startUs: Float64Array
  endUs: Float64Array
  category: Uint32Array
  x: Float32Array | null
  y: Float32Array | null
  givenStartUs: Float64Array
  givenEndUs: Float64Array
  givenLabel: Uint32Array
  rows = 0
  givenRows = 0

  constructor(
    rowCapacity: number,
    givenCapacity: number,
    spatial: boolean,
    private readonly unitSet: number,
    private readonly format: string,
    private readonly importRecord: number | null
  ) {
    this.startUs = new Float64Array(rowCapacity)
    this.endUs = new Float64Array(rowCapacity)
    this.category = new Uint32Array(rowCapacity)
    this.x = spatial ? new Float32Array(rowCapacity).fill(Number.NaN) : null
    this.y = spatial ? new Float32Array(rowCapacity).fill(Number.NaN) : null
    this.givenStartUs = new Float64Array(givenCapacity)
    this.givenEndUs = new Float64Array(givenCapacity)
    this.givenLabel = new Uint32Array(givenCapacity)
  }

  /** Grows the given-span columns to hold `extra` more rows. */
  reserveGiven(extra: number): void {
    const need = this.givenRows + extra
    if (need <= this.givenLabel.length) return
    const size = Math.max(need, this.givenLabel.length * 2, 16)
    const grow = <T extends Float64Array | Uint32Array>(old: T, make: (n: number) => T): T => {
      const next = make(size)
      next.set(old)
      return next
    }
    this.givenStartUs = grow(this.givenStartUs, n => new Float64Array(n))
    this.givenEndUs = grow(this.givenEndUs, n => new Float64Array(n))
    this.givenLabel = grow(this.givenLabel, n => new Uint32Array(n))
  }

  /** Closes the rows written since the last run as one run of `unitSet`: a set's rows of a recording, in time order. */
  endRun(unitSet: number): void {
    if (this.rows > this.runStart) this.runs.push(this.runStart, this.rows, unitSet)
    this.runStart = this.rows
  }

  /**
   * Closes the rows written since the last call as one `cell` recording of
   * `participant` on `stimulus`, of the import's unit set, its gaze in
   * `frame`. It ends at `endUs`, the trial's end as the source recorded it,
   * or at its last row where that is later.
   */
  endRecording(stimulus: number, participant: number, name: string, frame: GazeFrame, endUs = 0): void {
    const r0 = this.segRowStart[this.segRowStart.length - 1]
    this.endRun(this.unitSet)
    let durationUs = endUs
    for (let i = r0; i < this.rows; i++) if (this.endUs[i] > durationUs) durationUs = this.endUs[i]
    const id = this.recordings.length
    this.recordings.push({
      id,
      participant,
      name,
      clock: 'cell',
      originUs: 0,
      durationUs,
      sections: [{ stimulus, startUs: 0, endUs: durationUs }],
      frame,
    })
    this.segRowStart.push(this.rows)
    this.sources.push({
      id: this.sources.length,
      recording: id,
      format: this.format,
      importRecord: this.importRecord,
      judgedOn: { unitSet: this.unitSet },
      states: ['hit'],
      cardinality: 'multi',
    })
    this.givenRowStart.push(this.givenRows)
  }

  /**
   * Closes the rows written since the last recording, in the runs `endRun`
   * closed, as one `device` recording: times on its clock, starting at
   * `originUs`, showing `sections`. The given spans written since the last
   * source, if any, are its one given source, judged on the import's unit set.
   * `frame`: see `GazeFrame`.
   */
  endDeviceRecording(participant: number, name: string, originUs: number, sections: Section[], frame: GazeFrame): void {
    const r0 = this.segRowStart[this.segRowStart.length - 1]
    if (this.runStart !== this.rows) throw new Error('A device recording has rows outside a unit set run')
    let endUs = originUs
    for (const section of sections) if (section.endUs > endUs) endUs = section.endUs
    for (let i = r0; i < this.rows; i++) if (this.endUs[i] > endUs) endUs = this.endUs[i]
    const id = this.recordings.length
    this.recordings.push({ id, participant, name, clock: 'device', originUs, durationUs: endUs - originUs, sections, frame })
    this.segRowStart.push(this.rows)
    if (this.givenRows === this.givenRowStart[this.givenRowStart.length - 1]) return
    this.sources.push({
      id: this.sources.length,
      recording: id,
      format: this.format,
      importRecord: this.importRecord,
      judgedOn: { unitSet: this.unitSet },
      states: ['hit'],
      cardinality: 'multi',
    })
    this.givenRowStart.push(this.givenRows)
  }

  finish(): Pick<Evidence, 'recordings' | 'givenSources' | 'segments' | 'given'> {
    const rows = this.rows
    const g = this.givenRows
    return {
      recordings: this.recordings,
      givenSources: this.sources,
      segments: {
        rowStart: Uint32Array.from(this.segRowStart),
        startUs: this.startUs.subarray(0, rows),
        endUs: this.endUs.subarray(0, rows),
        category: this.category.subarray(0, rows),
        unitSetRuns: Uint32Array.from(this.runs),
        x: this.x ? this.x.subarray(0, rows) : null,
        y: this.y ? this.y.subarray(0, rows) : null,
      },
      given: {
        rowStart: Uint32Array.from(this.givenRowStart),
        startUs: this.givenStartUs.subarray(0, g),
        endUs: this.givenEndUs.subarray(0, g),
        label: this.givenLabel.subarray(0, g),
      },
    }
  }
}

/**
 * Evidence from the nested segment lists older files and test fixtures hold:
 * `[stimulus][participant][i] = [startMs, endMs, category, ...labels]`, a
 * label being a row of the stimulus's name map (`tableFromRows` moves them
 * to an import record), and optional points
 * `[stimulus][participant][i] = [x, y] | null`. Each cell becomes a `cell`
 * recording; the labels become given spans over their unit. The gaze point
 * columns exist when points are given at all, even with none valid.
 */
export function evidenceFromNested(
  nested: readonly (readonly (readonly (readonly number[])[] | undefined)[] | undefined)[],
  spatial?: readonly (readonly (readonly (readonly number[] | null)[] | undefined)[] | undefined)[] | null,
  format = 'workspace'
): Evidence {
  let rows = 0
  let labels = 0
  for (let s = 0; s < nested.length; s++) {
    const byParticipant = nested[s] ?? []
    for (let p = 0; p < byParticipant.length; p++) {
      for (const segment of byParticipant[p] ?? []) {
        rows++
        labels += Math.max(0, segment.length - 3)
      }
    }
  }
  const builder = new EvidenceBuilder(rows, labels, spatial != null, 0, format, null)
  for (let s = 0; s < nested.length; s++) {
    const byParticipant = nested[s] ?? []
    for (let p = 0; p < byParticipant.length; p++) {
      const list = byParticipant[p] ?? []
      if (list.length === 0) continue
      const points = spatial?.[s]?.[p]
      const order = list.map((_, i) => i).sort((a, b) => list[a][0] - list[b][0] || a - b)
      for (const i of order) {
        const segment = list[i]
        const at = builder.rows++
        const startUs = segment[0] * US_PER_MS
        const endUs = segment[1] * US_PER_MS
        builder.startUs[at] = startUs
        builder.endUs[at] = endUs
        builder.category[at] = segment[2] ?? 0
        const point = points?.[i]
        if (builder.x && builder.y && point && point.length >= 2) {
          builder.x[at] = point[0]
          builder.y[at] = point[1]
        }
        for (let k = 3; k < segment.length; k++) {
          const g = builder.givenRows++
          builder.givenStartUs[g] = startUs
          builder.givenEndUs[g] = endUs
          builder.givenLabel[g] = segment[k]
        }
      }
      builder.endRecording(s, p, '', 'unknown')
    }
  }
  return { ...emptyEvidence(), ...builder.finish(), unitSets: defaultUnitSets(format), importRecords: [] }
}

/** The one unit set an import makes today. */
export const defaultUnitSets = (name: string) => [{ id: 0, name, kind: 'fixation' as const, importRecord: 0 }]

/**
 * Per (stimulus, participant), the recording on it, or -1: the cell index
 * the derived views read. A cell held by two recordings is
 * an error (a merge must be disjoint; ingest joins a cell into one).
 */
export function cellRecordingTable(evidence: Evidence, stimuli: number, participants: number): Int32Array {
  const table = new Int32Array(stimuli * participants).fill(-1)
  for (const recording of evidence.recordings) {
    for (const section of recording.sections) {
      const { stimulus } = section
      const p = recording.participant
      if (stimulus < 0 || stimulus >= stimuli || p < 0 || p >= participants) continue
      const at = stimulus * participants + p
      if (table[at] !== -1 && table[at] !== recording.id) {
        throw new Error(`Two recordings hold participant ${p} on stimulus ${stimulus}`)
      }
      table[at] = recording.id
    }
  }
  return table
}

/**
 * Per recording, its rows of each kind of unit set, flat [first, end)
 * pairs with first > end for none: `imported`, the first run of an
 * import's set (the file's rows), whose set is `importedSet` (-1 for
 * none); `derived`, its run of the set made in the app (GazePlotter's
 * classification: `importRecord` null). Each recording holds one
 * time-ordered run per set.
 */
export interface RowRanges {
  imported: Uint32Array
  importedSet: Int32Array
  derived: Uint32Array
}

/**
 * Whether a unit set was made in the app: the rows of the study's
 * classification setting (GazePlotter I-VT or I2MC), the one such set.
 */
export const isDerivedSet = (set: UnitSet | undefined): boolean => set?.importRecord === null

export function rowRanges(evidence: Evidence): RowRanges {
  const { rowStart, unitSetRuns: runs } = evidence.segments
  const R = evidence.recordings.length
  const imported = new Uint32Array(R * 2)
  const derived = new Uint32Array(R * 2)
  const importedSet = new Int32Array(R).fill(-1)
  for (let r = 0; r < R; r++) imported[r * 2] = derived[r * 2] = 1
  for (let i = 0; i + 2 < runs.length; i += 3) {
    const r0 = runs[i]
    // The recording holding the run: the last whose rows start at or before it (a run is never empty).
    const lo = Math.max(0, firstAbove(rowStart, r0, 0, R) - 1)
    const app = isDerivedSet(evidence.unitSets[runs[i + 2]])
    const into = app ? derived : imported
    if (into[lo * 2] > into[lo * 2 + 1]) {
      into[lo * 2] = r0
      into[lo * 2 + 1] = runs[i + 1]
      if (!app) importedSet[lo] = runs[i + 2]
    }
  }
  return { imported, importedSet, derived }
}

/**
 * Per recording, [first, end) of the rows readers read, flat. A recording
 * reads its rows of the set made in the app when it has them, else its
 * import's (`rowRanges`). Such rows exist only while the study's setting
 * names a method, so this one rule is the whole setting: a method
 * classifies every recording it can, the rest keep their files'.
 */
export function readRows(evidence: Evidence): Uint32Array {
  const { rowStart } = evidence.segments
  const R = evidence.recordings.length
  const { imported, derived } = rowRanges(evidence)
  const out = new Uint32Array(R * 2)
  for (let r = 0; r < R; r++) {
    const pick = derived[r * 2] <= derived[r * 2 + 1] ? derived : imported[r * 2] <= imported[r * 2 + 1] ? imported : null
    out[r * 2] = pick ? pick[r * 2] : rowStart[r]
    out[r * 2 + 1] = pick ? pick[r * 2 + 1] : rowStart[r + 1]
  }
  return out
}

/**
 * One unit of a device recording cut at its sections' edges: `put` gets
 * each part, which keeps the unit's category and point, so a row lies in one
 * section, or between sections and in no cell. A unit touching no section
 * is one part. `first` is the first section that may hold the unit: units of
 * one set come in time order, so the cursor returned serves the next.
 */
export function cutAtSections(
  sections: readonly Section[],
  first: number,
  startUs: number,
  endUs: number,
  unit: number,
  put: (startUs: number, endUs: number, unit: number) => void
): number {
  while (first < sections.length && sections[first].endUs <= startUs) first++
  let from = startUs
  let wrote = false
  for (let k = first; k < sections.length && sections[k].startUs < endUs; k++) {
    const section = sections[k]
    if (section.startUs > from) {
      put(from, section.startUs, unit)
      from = section.startUs
    }
    const to = Math.min(endUs, section.endUs)
    put(from, to, unit)
    wrote = true
    from = to
  }
  if (from < endUs || !wrote) put(from, endUs, unit)
  return first
}

/** The given sources of each recording, by recording id. */
export function sourcesByRecording(evidence: Evidence): number[][] {
  const out: number[][] = evidence.recordings.map(() => [])
  evidence.givenSources.forEach((source, index) => out[source.recording]?.push(index))
  return out
}

/**
 * Evidence of several datasets as one: recordings, unit sets, import records
 * and sources renumbered after those before them; the columns concatenated.
 * `participantOf`, `stimulusOf` and `categoryOf` give each part's ids in
 * the joined dataset. Given spans keep their labels: each points into its
 * own import record's strings, which are carried verbatim. Records and passthrough entries follow their recording or source,
 * those of a recording left out go too; one owned by a media file follows it
 * through `fileOf`. Returns each part's recording ids in the joined
 * evidence, for what is keyed by recording beside it (own media).
 */
export function joinEvidence(
  parts: readonly {
    evidence: Evidence
    participantOf: (p: number) => number
    stimulusOf: (s: number) => number
    categoryOf: (category: number) => number
    fileOf: (file: number) => number
    keep: (s: number, p: number) => boolean
  }[]
): { evidence: Evidence; recordingTo: ReadonlyMap<number, number>[] } {
  const out = emptyEvidence()
  const recordings: ReadonlyMap<number, number>[] = []
  let rows = 0
  let given = 0
  let anyXY = false
  for (const { evidence } of parts) {
    rows += evidence.segments.startUs.length
    given += evidence.given.label.length
    if (evidence.segments.x) anyXY = true
  }
  const seg = {
    startUs: new Float64Array(rows),
    endUs: new Float64Array(rows),
    category: new Uint32Array(rows),
    x: anyXY ? new Float32Array(rows).fill(Number.NaN) : null,
    y: anyXY ? new Float32Array(rows).fill(Number.NaN) : null,
  }
  const g = { startUs: new Float64Array(given), endUs: new Float64Array(given), label: new Uint32Array(given) }
  const rowStart: number[] = [0]
  const gStart: number[] = [0]
  const runs: number[] = []
  let at = 0
  let gAt = 0
  for (const part of parts) {
    const { evidence } = part
    const unitBase = out.unitSets.length
    const importBase = out.importRecords.length
    for (const set of evidence.unitSets)
      out.unitSets.push({ ...set, id: set.id + unitBase, importRecord: set.importRecord === null ? null : set.importRecord + importBase })
    for (const record of evidence.importRecords) {
      // Declared pairs name a stimulus: it follows the join; a label stays an index into the record's own strings.
      const declared = record.declared?.map((v, i) => (i % 2 === 1 ? part.stimulusOf(v) : v))
      out.importRecords.push({ ...record, id: record.id + importBase, ...(declared ? { declared } : {}) })
    }
    const bySource = sourcesByRecording(evidence)
    const recordingTo = new Map<number, number>()
    const sourceTo = new Map<number, number>()
    for (const recording of evidence.recordings) {
      const sections = recording.sections
        .filter(section => part.keep(section.stimulus, recording.participant))
        .map(section => ({ ...section, stimulus: part.stimulusOf(section.stimulus) }))
      if (sections.length === 0) continue
      const [r0, r1] = recordingRows(evidence, recording.id)
      const id = out.recordings.length
      recordingTo.set(recording.id, id)
      out.recordings.push({ ...recording, id, participant: part.participantOf(recording.participant), sections })
      const from = evidence.segments
      seg.startUs.set(from.startUs.subarray(r0, r1), at)
      seg.endUs.set(from.endUs.subarray(r0, r1), at)
      for (let i = r0; i < r1; i++) seg.category[at + i - r0] = part.categoryOf(from.category[i])
      if (seg.x && seg.y && from.x && from.y) {
        seg.x.set(from.x.subarray(r0, r1), at)
        seg.y.set(from.y.subarray(r0, r1), at)
      }
      for (let i = 0; i + 2 < from.unitSetRuns.length; i += 3) {
        const a = Math.max(from.unitSetRuns[i], r0)
        const b = Math.min(from.unitSetRuns[i + 1], r1)
        if (b > a) runs.push(a - r0 + at, b - r0 + at, from.unitSetRuns[i + 2] + unitBase)
      }
      at += r1 - r0
      rowStart.push(at)
      for (const index of bySource[recording.id] ?? []) {
        const source = evidence.givenSources[index]
        const g0 = evidence.given.rowStart[index]
        const g1 = evidence.given.rowStart[index + 1]
        g.startUs.set(evidence.given.startUs.subarray(g0, g1), gAt)
        g.endUs.set(evidence.given.endUs.subarray(g0, g1), gAt)
        g.label.set(evidence.given.label.subarray(g0, g1), gAt)
        gAt += g1 - g0
        gStart.push(gAt)
        sourceTo.set(source.id, out.givenSources.length)
        out.givenSources.push({
          ...source,
          id: out.givenSources.length,
          recording: id,
          importRecord: source.importRecord === null ? null : source.importRecord + importBase,
          judgedOn: source.judgedOn === 'rows' ? 'rows' : { unitSet: source.judgedOn.unitSet + unitBase },
        })
      }
    }
    carryRecords(out, evidence, part.fileOf, recordingTo, sourceTo, importBase)
    recordings.push(recordingTo)
  }
  out.segments = {
    rowStart: Uint32Array.from(rowStart),
    startUs: seg.startUs.slice(0, at),
    endUs: seg.endUs.slice(0, at),
    category: seg.category.slice(0, at),
    unitSetRuns: Uint32Array.from(runs),
    x: seg.x ? seg.x.slice(0, at) : null,
    y: seg.y ? seg.y.slice(0, at) : null,
  }
  out.given = {
    rowStart: Uint32Array.from(gStart),
    startUs: g.startUs.slice(0, gAt),
    endUs: g.endUs.slice(0, gAt),
    label: g.label.slice(0, gAt),
  }
  return { evidence: out, recordingTo: recordings }
}

/** An owner with its ids renumbered for a join; null when what it names was left out. */
function joinedOwner(
  owner: Readonly<Record<string, number>>,
  fileOf: (f: number) => number,
  recordingTo: ReadonlyMap<number, number>,
  sourceTo: ReadonlyMap<number, number>
): Record<string, number> | null {
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(owner)) {
    const to = key === 'recording' ? recordingTo.get(value) : key === 'source' ? sourceTo.get(value) : key === 'file' ? fileOf(value) : value
    if (to === undefined || to < 0) return null
    out[key] = to
  }
  return out
}

/** The owner key a passthrough column carries, parsed. */
function parseOwnerKey(key: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const pair of key.split(',')) {
    const [name, value] = pair.split('=')
    if (name && value !== undefined) out[name] = Number(value)
  }
  return out
}

/** An entry owner as one key, keys sorted: how a passthrough column names the entry it belongs to. */
export const ownerKey = (owner: Readonly<Record<string, number>>): string =>
  Object.keys(owner)
    .sort()
    .map(k => `${k}=${owner[k]}`)
    .join(',')

/** Moves one part's records and passthrough into the joined evidence, renumbered. */
function carryRecords(
  out: Evidence,
  evidence: Evidence,
  fileOf: (f: number) => number,
  recordingTo: ReadonlyMap<number, number>,
  sourceTo: ReadonlyMap<number, number>,
  importBase: number
): void {
  const importOf = (id: number | null) => (id === null ? null : id + importBase)
  for (const r of evidence.samples) {
    const recording = recordingTo.get(r.recording)
    if (recording !== undefined) out.samples.push({ ...r, recording, importRecord: importOf(r.importRecord) })
  }
  for (const entry of evidence.passthrough) {
    const owner = joinedOwner(entry.descriptor.owner, fileOf, recordingTo, sourceTo)
    if (owner) out.passthrough.push({ ...entry, descriptor: { ...entry.descriptor, owner } })
  }
  for (const column of evidence.passthroughColumns) {
    const owner = joinedOwner(parseOwnerKey(column.owner), fileOf, recordingTo, sourceTo)
    if (owner) out.passthroughColumns.push({ ...column, owner: ownerKey(owner) })
  }
}
