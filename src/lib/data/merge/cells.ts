import { SEGMENT_STRIDE, SegmentField, type BinarySegmentBuffers } from '$lib/data/binary/schema'

/**
 * The binary segment store as a merge works on it: by (stimulus, participant)
 * cell. A cell is a `[start, end)` range of `indexTable` (and of
 * `fixationIndexTable`) into the segment buffer, so a merge moves a recording
 * by moving its range: the segment, spatial and fixation buffers are never
 * copied or written, and the dataset before the merge keeps sharing them.
 * Only the index tables, and the AOI pool when a stimulus merge remaps AOI
 * ids, are this store's own copies.
 *
 * Cells need not lie in order in the buffer once a range has moved: every
 * reader takes a cell by its range, and the stored form is these buffers as
 * they are.
 */
export class CellStore {
  readonly #source: BinarySegmentBuffers
  #stimuli: number
  #participants: number
  #indexTable: Uint32Array
  #fixationIndexTable: Uint32Array | undefined
  #aoiPool: Uint16Array | null = null

  constructor(source: BinarySegmentBuffers) {
    this.#source = source
    this.#stimuli = source.stimuliCount
    this.#participants = source.maxParticipants
    this.#indexTable = source.indexTable.slice()
    this.#fixationIndexTable = source.fixationIndexTable?.slice()
  }

  get stimulusCount(): number {
    return this.#stimuli
  }

  get participantCount(): number {
    return this.#participants
  }

  #at(stimulus: number, participant: number): number {
    return (stimulus * this.#participants + participant) * 2
  }

  /** A cell outside the tables has no recording. */
  isEmpty(stimulus: number, participant: number): boolean {
    if (stimulus >= this.#stimuli || participant >= this.#participants) return true
    const i = this.#at(stimulus, participant)
    return this.#indexTable[i] === this.#indexTable[i + 1]
  }

  /** Widens the tables to hold cell (stimulus, participant): an entity with no recording may have none. */
  #reach(stimulus: number, participant: number): void {
    const stimuli = Math.max(this.#stimuli, stimulus + 1)
    const participants = Math.max(this.#participants, participant + 1)
    if (stimuli === this.#stimuli && participants === this.#participants) return
    const widen = (table: Uint32Array) => {
      const next = new Uint32Array(stimuli * participants * 2)
      for (let s = 0; s < this.#stimuli; s++)
        next.set(table.subarray(s * this.#participants * 2, (s + 1) * this.#participants * 2), s * participants * 2)
      return next
    }
    this.#indexTable = widen(this.#indexTable)
    this.#fixationIndexTable = this.#fixationIndexTable && widen(this.#fixationIndexTable)
    this.#stimuli = stimuli
    this.#participants = participants
  }

  /** Moves the recording of one cell into another, which must be empty; the first is left empty. */
  move(from: [stimulus: number, participant: number], to: [stimulus: number, participant: number]): void {
    this.#reach(...from)
    this.#reach(...to)
    const a = this.#at(...from)
    const b = this.#at(...to)
    for (const table of [this.#indexTable, this.#fixationIndexTable]) {
      if (!table) continue
      table[b] = table[a]
      table[b + 1] = table[a + 1]
      table[a + 1] = table[a]
    }
  }

  /** Rewrites the AOI ids of one cell's segments; an id `lookup` has no answer for stays. */
  remapAois(stimulus: number, participant: number, lookup: (id: number) => number | undefined): void {
    // Each segment owns its run of the pool, so a cell's runs are its alone.
    if (this.isEmpty(stimulus, participant)) return
    const pool = (this.#aoiPool ??= this.#source.aoiPool.slice())
    const segments = this.#source.segmentBuffer
    const i = this.#at(stimulus, participant)
    for (let s = this.#indexTable[i]; s < this.#indexTable[i + 1]; s++) {
      const base = s * SEGMENT_STRIDE
      const pointer = segments[base + SegmentField.AOI_POINTER]
      const end = pointer + segments[base + SegmentField.AOI_COUNT]
      for (let k = pointer; k < end; k++) pool[k] = lookup(pool[k]) ?? pool[k]
    }
  }

  /** The store as a dataset holds it: shared buffers, this store's tables. */
  buffers(): BinarySegmentBuffers {
    return {
      ...this.#source,
      indexTable: this.#indexTable,
      ...(this.#fixationIndexTable ? { fixationIndexTable: this.#fixationIndexTable } : {}),
      aoiPool: this.#aoiPool ?? this.#source.aoiPool,
      stimuliCount: this.#stimuli,
      maxParticipants: this.#participants,
    }
  }
}
