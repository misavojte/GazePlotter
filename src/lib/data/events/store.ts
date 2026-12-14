import { EVENT_STRIDE, type BinaryEventBuffers } from '../binary/schema'

/**
 * Occurrences as typed columns, one row per cell: a (stimulus row, channel
 * part, participant row) the cells speak for. An import's cells each hold
 * at least one occurrence (an absent cell says nothing); only a deletion
 * holds cells with none, which say "empty now" ({@link EventStore.deletion}). Cells are
 * sorted by stimulus, then part, then participant; cell `c` holds
 * `occurrences[start[c] .. start[c + 1]]`, stride 2 `[start ms, duration ms]`,
 * sorted by start (then duration).
 */
export interface EventCells {
  readonly stimulus: Uint32Array
  readonly part: Uint32Array
  readonly participant: Uint32Array
  /** Element offsets into `occurrences`, one per cell and one past the last. */
  readonly start: Uint32Array
  readonly occurrences: Float32Array
}

/**
 * One event import or deletion, never changed: the occurrences one adding
 * of event files brought, as they were, or the cells a Delete emptied (each
 * holding no occurrence). Newer entries have larger ids. For a cell
 * (recording row and channel part) the newest entry that holds it is what
 * counts; older ones stay stored but unread.
 */
export interface EventEntry extends EventCells {
  readonly id: number
  /**
   * The participant rows whose recordings the import read, sorted: a row
   * covered without an occurrence has none of these channels (count 0), not
   * an unknown. A deletion covers nothing.
   */
  readonly covers: Uint32Array
}

/**
 * The event store as a file or the ingest worker carries it: the entries
 * oldest first, columns as typed or plain arrays, parts as positions in the
 * channel library's file form.
 */
export interface EventsForm {
  entries: (EventColumns & { id: number; covers: ArrayLike<number> })[]
}
type EventColumns = { [K in keyof EventCells]: ArrayLike<number> }

/** No cells, fresh arrays each time (a worker transfers the buffers it posts). */
const noCells = (): EventCells => ({
  stimulus: new Uint32Array(0),
  part: new Uint32Array(0),
  participant: new Uint32Array(0),
  start: new Uint32Array(1),
  occurrences: new Float32Array(0),
})

/** Parts per stimulus in a lane key: a key is `stimulus * PART_SPAN + part`. */
const PART_SPAN = 2 ** 24

/** Cells in a lane, by participant row: what a builder and the resolution index by. */
type Lanes = Map<number, number[]>

const laneOf = (lanes: Lanes, stimulus: number, part: number): number[] => {
  const key = stimulus * PART_SPAN + part
  let lane = lanes.get(key)
  if (!lane) lanes.set(key, (lane = []))
  return lane
}

/**
 * Collects occurrences in any order and builds sorted {@link EventCells}.
 * Rows go into growing typed buffers (no object per occurrence); only cells
 * are tracked one by one.
 */
export class EventCellsBuilder {
  readonly #lanes: Lanes = new Map()
  readonly #cellStimulus: number[] = []
  readonly #cellPart: number[] = []
  readonly #cellParticipant: number[] = []
  readonly #cellCount: number[] = []
  #rowCell = new Uint32Array(64)
  #rowValue = new Float32Array(128)
  #rows = 0

  #cell(stimulus: number, part: number, participant: number): number {
    const lane = laneOf(this.#lanes, stimulus, part)
    let cell = lane[participant]
    if (cell === undefined) {
      cell = this.#cellCount.length
      lane[participant] = cell
      this.#cellStimulus.push(stimulus)
      this.#cellPart.push(part)
      this.#cellParticipant.push(participant)
      this.#cellCount.push(0)
    }
    return cell
  }

  /** One occurrence of `part` on (stimulus, participant) rows. */
  add(stimulus: number, part: number, participant: number, start: number, duration: number): void {
    const cell = this.#cell(stimulus, part, participant)
    if (this.#rows === this.#rowCell.length) {
      const cells = new Uint32Array(this.#rows * 2)
      cells.set(this.#rowCell)
      this.#rowCell = cells
      const values = new Float32Array(this.#rows * 4)
      values.set(this.#rowValue)
      this.#rowValue = values
    }
    this.#rowCell[this.#rows] = cell
    this.#rowValue[this.#rows * 2] = start
    this.#rowValue[this.#rows * 2 + 1] = duration
    this.#rows++
    this.#cellCount[cell]++
  }

  /** A stride-2 run of occurrences of one cell; an empty run adds nothing (no cell). */
  addRun(stimulus: number, part: number, participant: number, run: ArrayLike<number>): void {
    for (let i = 0; i + 1 < run.length; i += EVENT_STRIDE) this.add(stimulus, part, participant, run[i], run[i + 1])
  }

  /** The cell with no occurrence: emptied (a deletion's cell). Only a deletion calls it, so an import never erases. */
  clear(stimulus: number, part: number, participant: number): void {
    this.#cell(stimulus, part, participant)
  }

  /** Whether no cell was added or cleared. */
  get empty(): boolean {
    return this.#cellCount.length === 0
  }

  build(): EventCells {
    const n = this.#cellCount.length
    if (n === 0) return noCells()
    const S = this.#cellStimulus
    const P = this.#cellPart
    const Q = this.#cellParticipant
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => S[a] - S[b] || P[a] - P[b] || Q[a] - Q[b])
    const rank = new Uint32Array(n)
    const stimulus = new Uint32Array(n)
    const part = new Uint32Array(n)
    const participant = new Uint32Array(n)
    const start = new Uint32Array(n + 1)
    for (let r = 0; r < n; r++) {
      const c = order[r]
      rank[c] = r
      stimulus[r] = S[c]
      part[r] = P[c]
      participant[r] = Q[c]
      start[r + 1] = start[r] + this.#cellCount[c] * EVENT_STRIDE
    }
    const occurrences = new Float32Array(start[n])
    const cursor = start.slice(0, n)
    for (let i = 0; i < this.#rows; i++) {
      const at = cursor[rank[this.#rowCell[i]]]
      occurrences[at] = this.#rowValue[i * 2]
      occurrences[at + 1] = this.#rowValue[i * 2 + 1]
      cursor[rank[this.#rowCell[i]]] = at + EVENT_STRIDE
    }
    for (let r = 0; r < n; r++) sortRun(occurrences, start[r], start[r + 1])
    return { stimulus, part, participant, start, occurrences }
  }
}

/** Sorts one stride-2 run in place by start, then duration; a sorted run is left alone. */
function sortRun(values: Float32Array, from: number, to: number): void {
  let sorted = true
  for (let i = from + EVENT_STRIDE; i < to && sorted; i += EVENT_STRIDE)
    sorted = values[i - EVENT_STRIDE] < values[i] || (values[i - EVENT_STRIDE] === values[i] && values[i - EVENT_STRIDE + 1] <= values[i + 1])
  if (sorted) return
  const count = (to - from) / EVENT_STRIDE
  const pairs = Array.from({ length: count }, (_, k) => k)
  pairs.sort((a, b) => values[from + a * 2] - values[from + b * 2] || values[from + a * 2 + 1] - values[from + b * 2 + 1] || a - b)
  const copy = values.slice(from, to)
  pairs.forEach((k, i) => {
    values[from + i * 2] = copy[k * 2]
    values[from + i * 2 + 1] = copy[k * 2 + 1]
  })
}

/** The cells with rows and parts mapped, re-sorted, an emptied cell kept empty; a cell whose part maps below 0 is left out. */
function mapCells(
  cells: EventCells,
  map: { stimulus: (s: number) => number; part: (p: number) => number; participant: (p: number) => number }
): EventCells {
  const builder = new EventCellsBuilder()
  for (let c = 0; c < cells.part.length; c++) {
    const part = map.part(cells.part[c])
    if (part < 0) continue
    if (cells.start[c + 1] === cells.start[c]) builder.clear(map.stimulus(cells.stimulus[c]), part, map.participant(cells.participant[c]))
    else builder.addRun(map.stimulus(cells.stimulus[c]), part, map.participant(cells.participant[c]), cells.occurrences.subarray(cells.start[c], cells.start[c + 1]))
  }
  return builder.build()
}

/** The cell of (stimulus, part, participant) in sorted cells, or -1. */
export function cellAt(cells: EventCells, stimulus: number, part: number, participant: number): number {
  let lo = 0
  let hi = cells.part.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const d = cells.stimulus[mid] - stimulus || cells.part[mid] - part || cells.participant[mid] - participant
    if (d === 0) return mid
    if (d < 0) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

const sameRun = (a: EventCells, ca: number, b: EventCells, cb: number): boolean => {
  const n = a.start[ca + 1] - a.start[ca]
  if (b.start[cb + 1] - b.start[cb] !== n) return false
  for (let i = 0; i < n; i++) if (a.occurrences[a.start[ca] + i] !== b.occurrences[b.start[cb] + i]) return false
  return true
}

const columnsOf = (cells: EventCells, plain: boolean): EventColumns =>
  plain
    ? { stimulus: Array.from(cells.stimulus), part: Array.from(cells.part), participant: Array.from(cells.participant), start: Array.from(cells.start), occurrences: Array.from(cells.occurrences) }
    : cells

/**
 * Every imported event occurrence of a study, as immutable entries.
 * Immutable: every change returns a new store. What plots, metrics and the
 * libraries read is {@link EventStore.current}: per cell the newest entry
 * holding it, beside the interval channels derived from them
 * (`./intervals`), which are never stored.
 */
export class EventStore {
  readonly entries: readonly EventEntry[]

  constructor(entries: readonly EventEntry[] = []) {
    this.entries = entries
  }

  static empty(): EventStore {
    return new EventStore()
  }

  /** Whether any occurrence counts. */
  get any(): boolean {
    let any = false
    this.#counting(null, () => (any = true))
    return any
  }

  /** The id the next entry takes. */
  get nextId(): number {
    return this.entries.length === 0 ? 0 : this.entries[this.entries.length - 1].id + 1
  }

  entry(id: number): EventEntry | null {
    return this.entries.find(e => e.id === id) ?? null
  }

  /** The store with the entries `drop` names taken out and `add` put in, in id order. */
  with(add: readonly EventEntry[], drop: readonly number[]): EventStore {
    const gone = new Set(drop)
    const entries = [...this.entries.filter(e => !gone.has(e.id)), ...add].sort((a, b) => a.id - b.id)
    return new EventStore(entries)
  }

  /** The store with `cells`, covering the participant rows `covers`, as a new, newest entry. */
  adding(cells: EventCells, covers: Uint32Array): EventStore {
    return this.with([{ ...cells, id: this.nextId, covers }], [])
  }

  /** Per participant row (at least `participants`), 1 where some entry covers it. */
  covered(participants: number): Uint8Array {
    let n = participants
    for (const e of this.entries) for (const p of e.covers) if (p >= n) n = p + 1
    const out = new Uint8Array(n)
    for (const e of this.entries) for (const p of e.covers) out[p] = 1
    return out
  }

  /**
   * The cells of `cells` that would change what counts: those whose
   * occurrences differ from the newest entry's for that cell (or that no
   * entry holds, or a deletion emptied). Null when nothing is new.
   */
  novel(cells: EventCells): EventCells | null {
    const keep: number[] = []
    for (let c = 0; c < cells.part.length; c++) {
      let same = false
      for (let e = this.entries.length - 1; e >= 0; e--) {
        const at = cellAt(this.entries[e], cells.stimulus[c], cells.part[c], cells.participant[c])
        if (at < 0) continue
        same = sameRun(cells, c, this.entries[e], at)
        break
      }
      if (!same) keep.push(c)
    }
    if (keep.length === 0) return null
    if (keep.length === cells.part.length) return cells
    const builder = new EventCellsBuilder()
    for (const c of keep) builder.addRun(cells.stimulus[c], cells.part[c], cells.participant[c], cells.occurrences.subarray(cells.start[c], cells.start[c + 1]))
    return builder.build()
  }

  /**
   * Visits each cell that counts (the newest entry holding it) and holds an
   * occurrence, newest entry first; `parts` narrows to those channel parts
   * (null: every part).
   */
  #counting(parts: ReadonlySet<number> | null, visit: (cells: EventCells, c: number) => void): void {
    const lanes: Lanes = new Map()
    for (let e = this.entries.length - 1; e >= 0; e--) {
      const cells = this.entries[e]
      for (let c = 0; c < cells.part.length; c++) {
        if (parts !== null && !parts.has(cells.part[c])) continue
        const lane = laneOf(lanes, cells.stimulus[c], cells.part[c])
        if (lane[cells.participant[c]] !== undefined) continue
        lane[cells.participant[c]] = e
        if (cells.start[c + 1] > cells.start[c]) visit(cells, c)
      }
    }
  }

  /**
   * A deletion: every cell of the channel `parts` on the (stimulus row,
   * participant row) pairs `where` accepts that counts with occurrences
   * now, emptied. Put in as the newest entry, the newest-wins rule reads
   * them as gone; dropped again (Undo), what was there counts again. A
   * later import of those cells is newer still and counts. Null when no
   * such cell holds an occurrence.
   */
  deletion(parts: ReadonlySet<number>, where: (stimulus: number, participant: number) => boolean): EventCells | null {
    if (parts.size === 0) return null
    const builder = new EventCellsBuilder()
    this.#counting(parts, (cells, c) => {
      if (where(cells.stimulus[c], cells.participant[c])) builder.clear(cells.stimulus[c], cells.part[c], cells.participant[c])
    })
    return builder.empty ? null : builder.build()
  }

  /**
   * What counts now, binary per (stimulus row, channel part, participant
   * row): for each cell the newest entry holding it, and the `derived`
   * cells (interval channels, whose parts no entry holds). Channels on a
   * stimulus are in part order; a channel whose every counting cell a
   * deletion emptied is not on it. At least `stimuli` and `participants` rows.
   */
  current(stimuli: number, participants: number, derived: readonly EventCells[] = []): BinaryEventBuffers {
    const layers: EventCells[] = [...derived, ...[...this.entries].reverse()]
    const lanes: Lanes = new Map()
    const winLayer: number[] = []
    const winCell: number[] = []
    let stimuliCount = stimuli
    let maxParticipants = participants
    let elements = 0
    layers.forEach((cells, l) => {
      for (let c = 0; c < cells.part.length; c++) {
        const lane = laneOf(lanes, cells.stimulus[c], cells.part[c])
        if (lane[cells.participant[c]] !== undefined) continue
        lane[cells.participant[c]] = winLayer.length
        winLayer.push(l)
        winCell.push(c)
        if (cells.start[c + 1] === cells.start[c]) continue
        elements += cells.start[c + 1] - cells.start[c]
        if (cells.stimulus[c] >= stimuliCount) stimuliCount = cells.stimulus[c] + 1
        if (cells.participant[c] >= maxParticipants) maxParticipants = cells.participant[c] + 1
      }
    })
    // Channels: the lanes holding an occurrence, in (stimulus, part) order.
    const holds = (lane: number[]) => lane.some(w => w !== undefined && layers[winLayer[w]].start[winCell[w] + 1] > layers[winLayer[w]].start[winCell[w]])
    const keys = [...lanes.keys()].filter(key => holds(lanes.get(key) ?? [])).sort((a, b) => a - b)
    const channelOffsets = new Uint32Array(stimuliCount + 1)
    const channelPart = new Uint32Array(keys.length)
    const indexTable = new Uint32Array(keys.length * maxParticipants * 2)
    const occurrenceBuffer = new Float32Array(elements)
    let cursor = 0
    keys.forEach((key, g) => {
      const stimulus = Math.floor(key / PART_SPAN)
      channelOffsets[stimulus + 1]++
      channelPart[g] = key - stimulus * PART_SPAN
      const lane = lanes.get(key) ?? []
      for (let p = 0; p < maxParticipants; p++) {
        const at = (g * maxParticipants + p) * 2
        indexTable[at] = cursor
        const w = lane[p]
        if (w !== undefined) {
          const cells = layers[winLayer[w]]
          const c = winCell[w]
          occurrenceBuffer.set(cells.occurrences.subarray(cells.start[c], cells.start[c + 1]), cursor)
          cursor += cells.start[c + 1] - cells.start[c]
        }
        indexTable[at + 1] = cursor
      }
    })
    for (let s = 0; s < stimuliCount; s++) channelOffsets[s + 1] += channelOffsets[s]
    return { occurrenceBuffer, channelOffsets, channelPart, indexTable, maxParticipants, stimuliCount }
  }

  /** The store with rows and parts mapped (a part mapped below 0 is left out); entries keep their order and get ids from `firstId`. */
  mapped(map: { stimulus: (s: number) => number; part: (p: number) => number; participant: (p: number) => number }, firstId = 0): EventStore {
    return new EventStore(this.entries.map((e, i) => ({ ...mapCells(e, map), id: firstId + i, covers: coversOf(Array.from(e.covers, map.participant)) })))
  }

  /** The store's entries after `base`'s. */
  after(base: EventStore): EventStore {
    const first = base.nextId
    return new EventStore([...base.entries, ...this.entries.map((e, i) => ({ ...e, id: first + i }))])
  }

  /** The file or wire form, parts written by `partAt` (a part at -1 is left out); `plain` gives JSON arrays. */
  form(partAt: (part: number) => number, plain: boolean): EventsForm {
    const same = (n: number) => n
    const map = { stimulus: same, part: partAt, participant: same }
    return { entries: this.entries.map(e => ({ id: e.id, covers: plain ? Array.from(e.covers) : e.covers, ...columnsOf(mapCells(e, map), plain) })) }
  }
}

/** Participant rows as `covers`: sorted, each once, none below 0. */
export function coversOf(rows: Iterable<number>): Uint32Array {
  return Uint32Array.from(new Set([...rows].filter(p => p >= 0))).sort()
}

/** The participant rows of the cells: what an entry from a form that names no `covers` covers (the form holds no better evidence). */
export const cellParticipants = (cells: EventCells): Uint32Array => coversOf(cells.participant)

/**
 * The `covers` of an entry's form, checked by `valid`; the participants of
 * its cells when the form names none. Null when they are not participant rows.
 */
export function readCovers(value: object, cells: EventCells, valid: (participant: number) => boolean): Uint32Array | null {
  const raw: unknown = Reflect.get(value, 'covers')
  if (raw === undefined) return cellParticipants(cells)
  if (!isColumn(raw)) return null
  const covers = coversOf(Array.from(raw))
  return covers.length === raw.length && covers.every(valid) ? covers : null
}

const isColumn = (value: unknown): value is ArrayLike<number> =>
  value instanceof Uint32Array || value instanceof Float32Array || (Array.isArray(value) && value.every(n => typeof n === 'number' && Number.isFinite(n)))

const columnOf = (fields: object, key: keyof EventCells): ArrayLike<number> | null => {
  const value: unknown = Reflect.get(fields, key)
  return isColumn(value) ? value : null
}

/**
 * Cells read from columns, checked: same lengths, offsets in range and
 * rising, rows and parts that `valid` accepts. A cell with no occurrence is
 * a deletion's and stays, emptied. Null when they are not.
 */
export function readCells(value: unknown, valid: (stimulus: number, part: number, participant: number) => boolean): EventCells | null {
  if (typeof value !== 'object' || value === null) return null
  const stimulus = columnOf(value, 'stimulus')
  const part = columnOf(value, 'part')
  const participant = columnOf(value, 'participant')
  const start = columnOf(value, 'start')
  const occurrences = columnOf(value, 'occurrences')
  if (!stimulus || !part || !participant || !start || !occurrences) return null
  const n = part.length
  if (stimulus.length !== n || participant.length !== n || start.length !== n + 1 || start[0] !== 0 || start[n] !== occurrences.length) return null
  const builder = new EventCellsBuilder()
  for (let c = 0; c < n; c++) {
    const from = start[c]
    const to = start[c + 1]
    if (!Number.isInteger(from) || to < from || (to - from) % EVENT_STRIDE !== 0) return null
    if (!valid(stimulus[c], part[c], participant[c])) return null
    if (from === to) builder.clear(stimulus[c], part[c], participant[c])
    for (let i = from; i < to; i += EVENT_STRIDE) builder.add(stimulus[c], part[c], participant[c], occurrences[i], occurrences[i + 1])
  }
  return builder.build()
}
