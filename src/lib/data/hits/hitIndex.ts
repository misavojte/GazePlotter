import { buildCellBlock, buildCellBlockInline, outlineHitInput, type CellBlock, type CellBlockInput, type GivenSpans, type OutlineInput } from './cellBlock'
import { inlineHits, type HitRunner } from './runner'
import { itemSlotsOf, type ItemSlots } from './rowHits'
import { frameGrid, videoWindowUs } from './outlineTracks'
import type { HitBlock, HitInput, Track } from './types'
import type { CellView } from '../engine/cellView'
import type { Evidence } from '../evidence/types'
import { sourcesByRecording, US_PER_MS } from '../evidence/store'
import { GONE, NONE } from '../parts/table'
import { PART_FILE, counts, type AoiTable } from '../aois/table'
import { kernelTracks, mediumRange, sameMedium } from '../aois/tracks'
import { extentOf, hasExtent, transformOf, type MediaTable, type ShownMedium } from '../media/table'
import { gazeToMediumX, gazeToMediumY } from '../media/stimulusMedia'

/**
 * What changed in the derived core, carried by the data epoch:
 * - `appearance`: names, colours or order only; no number changes.
 * - `remap`: which parts count in which AOI (a counting switch, a move, a
 *   join); blocks stay, remaps are rebuilt.
 * - `hits`: blocks of `stimuli` were rebuilt (an outline edit, a change of
 *   the media its cells read).
 */
export type EpochKind = 'appearance' | 'remap' | 'hits'

export interface HitEpoch {
  version: number
  kind: EpochKind
  /** The stimuli whose blocks or remaps changed; empty for `appearance`. */
  stimuli: readonly number[]
}

/** A medium's outlines as the kernel reads them: views of the track table, built once per medium. */
interface MediumOutlines {
  parts: Track[]
  items: Uint32Array
}

/** What one cell's block is built on: its medium's outlines and the medium as plain values. */
interface CellState {
  outlines: MediumOutlines
  shown: ShownMedium | null
}

/**
 * A stimulus with cells being recounted by the runner: until their blocks
 * land, each of `was` reads wholly as it was (its kept block, or a new read
 * built on the state it had), so no number mixes two states. The other
 * cells of the stimulus did not change. `ticket` names the request; a reply
 * under another ticket is stale and dropped.
 */
interface Recount {
  ticket: number
  /** By participant item, the state its cell had before the change. */
  was: Map<number, CellState>
}

const EMPTY_REMAP: ItemSlots = { start: Uint32Array.of(0), slots: new Int32Array(0), judgesPoints: false }
const NO_PARTS = new Uint32Array(0)
const NO_OUTLINES: MediumOutlines = { parts: [], items: new Uint32Array(0) }

/**
 * The hit index: one block per cell, built on first read, and one remap
 * from parts to AOI slots per stimulus item, shared by every stimulus
 * without exceptions. A block's items are part ids (given spans through
 * their import's label-to-part table, outlines through their track's part),
 * so a block rebuilds only when evidence, the outlines on its cell's medium
 * or that medium itself change. Built from the evidence, the AOI table and
 * the media; never saved.
 *
 * Counting is per medium: each cell reads its own medium (`CellView.medium`)
 * and is counted against the outlines drawn on it, on its own clock (the
 * clock rule, `frameGrid`). A change recounts only the cells whose medium
 * or outlines moved. Remaps, their versions and the parts a file declared
 * stay per stimulus item; an item's outlines are the union over the media
 * its cells read.
 *
 * A first read builds its block on the calling thread. A change recounts the
 * blocks already read through the runner (a worker in the app): the
 * stimulus keeps reading as it was until they land, then its `versionOf`
 * moves and `recounted` hears the epoch. With the inline runner they land
 * inside `update`, whose epoch then names them.
 */
export class HitIndex {
  private blocks = new Map<number, CellBlock | null>()
  private remaps: ItemSlots[] = []
  /** Per medium, the kernel views of its outlines, built once until they or its timing change. */
  private outlines = new Map<number, MediumOutlines>()
  private slotsOnCache: (Int32Array | null)[] = []
  private readonly sourcesOf: number[][]
  /** Per import record id, its label-to-part table. */
  private labelParts: Uint32Array[] = []
  /** Per stimulus, the file parts its imports declared there. */
  private declared: Uint32Array[] = []
  private table: AoiTable
  /** Per item cell (stimulus x participants + participant), the medium it reads as plain values: what its block was built on. */
  private shown: (ShownMedium | null)[] = []
  /** Per item cell, the numbers its block depends on beyond the outlines (`keyOf`); cells reading one medium share one array. */
  private keys: (Float64Array | null)[] = []
  /** Per stimulus item, the media its cells read, ascending. */
  private mediaOfItem: Uint32Array[] = []
  /** Per item cell, 1 where Outside the stimulus can occur on the medium its block answers for ({@link tellsOutside}). */
  private outsideCell: Uint8Array
  /** Per stimulus item, 1 where it can occur on some cell. */
  private outsideStimulus: Uint8Array
  /** Per stimulus item: bumps when blocks of its cells are rebuilt or its remap changes. */
  private readonly version: Uint32Array
  private _epoch: HitEpoch = { version: 0, kind: 'hits', stimuli: [] }
  /** Per stimulus item, its recount in flight. */
  private recounts: (Recount | null)[] = []
  private tickets = 0
  /** While `update` runs: the stimuli whose new blocks landed in it. */
  private landed: number[] | null = null

  constructor(
    readonly cells: CellView,
    private readonly evidence: Evidence,
    aois: AoiTable,
    private media: MediaTable,
    private readonly runner: HitRunner = inlineHits,
    private readonly recounted: (epoch: HitEpoch) => void = () => {}
  ) {
    this.sourcesOf = sourcesByRecording(evidence)
    this.version = new Uint32Array(cells.stimuliCount)
    this.outsideCell = new Uint8Array(cells.stimuliCount * cells.participantCount)
    this.outsideStimulus = new Uint8Array(cells.stimuliCount)
    this.table = aois
    this.readMedia(new Map())
    this.readLabels(aois)
    this.rebuildRemaps()
  }

  get epoch(): HitEpoch {
    return this._epoch
  }

  /** The AOI table the index counts by. */
  get aois(): AoiTable {
    return this.table
  }

  /** Label-to-part tables and the parts each stimulus declares; false when they stay as they were. */
  private readLabels(table: AoiTable): boolean {
    const { parts } = table
    let changed = false
    const labelParts = this.evidence.importRecords.map((record, r) => {
      const labels = record.labels ?? []
      const next = Uint32Array.from(labels, label => parts.partNamed(PART_FILE, label))
      const prev = this.labelParts[r]
      if (!prev || prev.length !== next.length || next.some((v, i) => v !== prev[i])) changed = true
      return next
    })
    if (!changed && this.labelParts.length === labelParts.length) return false
    this.labelParts = labelParts
    const declared: Set<number>[] = Array.from({ length: this.cells.stimuliCount }, () => new Set())
    this.evidence.importRecords.forEach((record, r) => {
      const pairs = record.declared ?? []
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const part = labelParts[r][pairs[i]]
        if (part === undefined || part === NONE) continue
        // A stimulus row's declared AOIs are its item's.
        declared[this.cells.stimulusOf(pairs[i + 1])]?.add(part)
      }
    })
    this.declared = declared.map(set => Uint32Array.from(set).sort())
    return true
  }

  /**
   * Reads what each item cell's medium is now (the cells read their media
   * anew before this, `CellView.fillMedia`), and the media each item reads.
   * `keyed` shares one key between the cells of one (medium, mapping, screen size).
   */
  private readMedia(keyed: Map<string, { shown: ShownMedium | null; key: Float64Array | null }>): void {
    const { cells } = this
    const P = cells.participantCount
    for (let s = 0; s < cells.stimuliCount; s++) {
      if (cells.stimulusOf(s) !== s) {
        this.mediaOfItem[s] = NO_PARTS
        continue
      }
      const media = new Set<number>()
      for (const p of cells.participantItems) {
        const m = cells.medium[s * P + p]
        const g = cells.mapping[s * P + p]
        const screen = cells.screenOf(s, p)
        const unknown = cells.surface(s, p)?.unknown ?? false
        const pair = `${m} ${g} ${screen ? `${screen.width}x${screen.height}` : unknown ? '?' : ''}`
        let read = keyed.get(pair)
        if (!read) {
          const shown = this.media.shown(m, g, screen, unknown)
          read = { shown, key: this.keyOf(shown) }
          keyed.set(pair, read)
        }
        this.shown[s * P + p] = read.shown
        this.keys[s * P + p] = read.key
        if (read.shown) media.add(m)
      }
      this.mediaOfItem[s] = Uint32Array.from(media).sort()
      this.readOutside(s)
    }
  }

  /**
   * Whether Outside the stimulus can occur ({@link tellsOutside}) on a
   * recording of a stimulus, or on some recording of it when `participant`
   * is left out.
   */
  outsideKnown(stimulus: number, participant?: number): boolean {
    const s = this.cells.stimulusOf(stimulus)
    if (s < 0 || s >= this.cells.stimuliCount) return false
    if (participant === undefined) return this.outsideStimulus[s] === 1
    const p = this.cells.participantOf(participant)
    const P = this.cells.participantCount
    return p >= 0 && p < P && this.outsideCell[s * P + p] === 1
  }

  /**
   * Whether nobody knows where the picture or video lay for a cell
   * (`ShownMedium.unplaced`): no outline on it can be
   * judged there, so what counts outlines has no value, never 0.
   */
  placeUnknown(row: number, participantRow: number): boolean {
    const s = this.cells.stimulusOf(row)
    const p = this.cells.participantOf(participantRow)
    const was = this.recounts[s]?.was.get(p)
    return (was ? was.shown : this.shown[s * this.cells.participantCount + p])?.unplaced ?? false
  }

  /**
   * Writes the Outside gate of a stimulus item's cells from the medium each
   * block answers for (a pending recount's, else the current one). Called
   * wherever that medium changes.
   */
  private readOutside(stimulus: number): void {
    const { cells } = this
    const P = cells.participantCount
    const recount = this.recounts[stimulus]
    let any = 0
    for (const p of cells.participantItems) {
      const was = recount?.was.get(p)
      const known = this.tellsOn(stimulus, p, was ? was.shown : (this.shown[stimulus * P + p] ?? null)) ? 1 : 0
      this.outsideCell[stimulus * P + p] = known
      any |= known
    }
    this.outsideStimulus[stimulus] = any
  }

  /**
   * {@link outsideKnown} of a stimulus by the media its recordings read now,
   * as it will answer once a pending recount lands: for words said when a
   * change of media is made.
   */
  outsideKnownOnMedia(stimulus: number): boolean {
    const s = this.cells.stimulusOf(stimulus)
    if (s < 0 || s >= this.cells.stimuliCount) return false
    const P = this.cells.participantCount
    for (const p of this.cells.participantItems) if (this.tellsOn(s, p, this.shown[s * P + p] ?? null)) return true
    return false
  }

  /** {@link tellsOutside} on a cell reading `shown`; its gaze positions are looked for only on a medium of known size. */
  private tellsOn(stimulus: number, participant: number, shown: ShownMedium | null): boolean {
    return tellsOutside(shown, hasExtent(shown) && !shown.unplaced && this.hasPoints(stimulus, participant))
  }

  /** Whether some fixation of the cell carries a gaze position (x and y). */
  private hasPoints(stimulus: number, participant: number): boolean {
    const { x, y, fixationIndex } = this.cells
    if (!x || !y) return false
    const { startIndex, endIndex } = this.cells.fixationRange(stimulus, participant)
    for (let k = startIndex; k < endIndex; k++) {
      const row = fixationIndex[k]
      if (!Number.isNaN(x[row]) && !Number.isNaN(y[row])) return true
    }
    return false
  }

  /** The numbers a cell's block depends on beyond its medium's outlines and its file's frame runs: which medium, its timing (the video's window included) and its space. A file's bytes never enter. */
  private keyOf(shown: ShownMedium | null): Float64Array | null {
    if (!shown) return null
    const r = shown.region
    return Float64Array.of(
      shown.medium,
      shown.timed ? 1 : 0,
      shown.width,
      shown.height,
      r ? r.x : Number.NaN,
      r ? r.y : Number.NaN,
      r ? r.width : Number.NaN,
      r ? r.height : Number.NaN,
      shown.unplaced ? 1 : 0,
      shown.startUs,
      shown.lengthUs,
      shown.frameUs
    )
  }

  /**
   * Takes new decisions in: recounts the cells whose medium, or the
   * outlines on it, changed and rebuilds the remaps that changed. The cells
   * read their media anew before this (`CellView.fillMedia`); what a cell
   * read before is kept until its recount lands. Returns the epoch; a
   * recount still in the runner lands later.
   */
  update(aois: AoiTable, media: MediaTable): HitEpoch {
    const before = this.table
    const mediaBefore = this.media
    const shownBefore = this.shown.slice()
    const keysBefore = this.keys.slice()
    this.table = aois
    this.media = media
    const relabelled = this.readLabels(aois)
    this.readMedia(new Map())
    // A medium whose outlines or timing changed: its cells recount.
    const movedMedia = new Map<number, boolean>()
    const moved = (m: number): boolean => {
      let out = movedMedia.get(m)
      if (out === undefined) {
        out = !sameMedium(before.tracks, aois.tracks, m) || timedOf(mediaBefore, m) !== timedOf(media, m)
        movedMedia.set(m, out)
      }
      return out
    }
    const P = this.cells.participantCount
    const rebuilt: number[] = []
    this.landed = rebuilt
    const recounting: [number, Map<number, CellState>][] = []
    for (let s = 0; s < this.cells.stimuliCount; s++) {
      if (this.cells.stimulusOf(s) !== s) continue
      const was = new Map(this.recounts[s]?.was ?? [])
      let changed = false
      for (const p of this.cells.participantItems) {
        const cell = s * P + p
        const old = shownBefore[cell] ?? null
        const now = this.shown[cell] ?? null
        // A file's frame runs are compared as the object the table holds: a new read is a new object.
        if (!relabelled && sameKey(keysBefore[cell] ?? null, this.keys[cell] ?? null) && (old?.frames ?? null) === (now?.frames ?? null) && !(now && moved(now.medium))) continue
        changed = true
        // The state it had: kept from a recount still in flight, else the one now replaced.
        if (!was.has(p)) was.set(p, { outlines: old ? (this.outlines.get(old.medium) ?? outlinesOf(before.tracks, old.medium, old.timed)) : NO_OUTLINES, shown: old })
      }
      if (!changed) continue
      // Its parts present (declared, or drawn on the media it reads) may have moved with the remap unchanged.
      this.slotsOnCache[s] = null
      recounting.push([s, was])
    }
    for (const [m, isMoved] of movedMedia) if (isMoved) this.outlines.delete(m)
    for (const [s, was] of recounting) {
      // New labels change what every given span counts for: the old state cannot be read on.
      if (relabelled) this.settle(s, [...was.keys()], null)
      else this.recount(s, was)
    }
    this.landed = null
    const remapped = this.rebuildRemaps()
    const version = this._epoch.version + 1
    if (rebuilt.length > 0) this._epoch = { version, kind: 'hits', stimuli: [...new Set([...rebuilt, ...remapped])].sort((a, b) => a - b) }
    else if (remapped.length > 0) this._epoch = { version, kind: 'remap', stimuli: remapped }
    else this._epoch = { version, kind: 'appearance', stimuli: [] }
    return this._epoch
  }

  /**
   * Recounts the blocks already read of a stimulus's changed cells (the
   * participants of `was`), through the runner; each reads as `was` holds
   * until they land. With none read, the next reads build anew and it is
   * done at once.
   */
  private recount(stimulus: number, was: Map<number, CellState>): void {
    const P = this.cells.participantCount
    const read: number[] = []
    const inputs: HitInput[] = []
    for (const p of was.keys()) {
      if (!this.blocks.get(stimulus * P + p)) continue
      const cell = this.input(stimulus, p, this.stateOf(stimulus, p), true)
      const kernel = cell && outlineHitInput(cell)
      if (!kernel) continue
      read.push(p)
      inputs.push(kernel)
    }
    const changed = [...was.keys()]
    if (inputs.length === 0) {
      this.settle(stimulus, changed, null)
      return
    }
    const ticket = ++this.tickets
    this.recounts[stimulus] = { ticket, was }
    this.readOutside(stimulus)
    this.runner.run(
      inputs,
      blocks => {
        if (this.recounts[stimulus]?.ticket === ticket) this.settle(stimulus, changed, { participants: read, blocks })
      },
      () => {
        // The next read builds on this thread, and reports what broke there.
        if (this.recounts[stimulus]?.ticket === ticket) this.settle(stimulus, changed, null)
      }
    )
  }

  /**
   * A stimulus's changed cells have their new blocks: the kernel's for the
   * cells that were read (built on the state now current, which their ticket
   * vouches for), none for the rest, which build on their next read.
   */
  private settle(stimulus: number, changed: readonly number[], landed: { participants: number[]; blocks: HitBlock[] } | null): void {
    this.recounts[stimulus] = null
    const P = this.cells.participantCount
    for (const p of changed) this.blocks.delete(stimulus * P + p)
    if (landed) {
      landed.participants.forEach((p, i) => {
        const cell = this.input(stimulus, p, this.stateOf(stimulus, p), true)
        if (cell) this.blocks.set(stimulus * P + p, buildCellBlock(cell, landed.blocks[i]))
      })
    }
    this.readOutside(stimulus)
    this.version[stimulus]++
    if (this.landed) {
      this.landed.push(stimulus)
      return
    }
    this._epoch = { version: this._epoch.version + 1, kind: 'hits', stimuli: [stimulus] }
    this.recounted(this._epoch)
  }

  /** Rebuilds every remap, bumping the version of those that changed; returns their stimuli. */
  private rebuildRemaps(): number[] {
    const { parts, tracks } = this.table
    const { slotOf } = parts
    const partCount = parts.partIds
    // The study remap: each part's own AOI slot when it counts there.
    const primaryOf = (part: number, aoi: number): number => {
      if (aoi === NONE || parts.partKind[part] === GONE) return -1
      const slot = slotOf[aoi] ?? -1
      return slot >= 0 && counts(this.table.countBy[aoi], parts.partKind[part]) ? slot : -1
    }
    const study = new Int32Array(partCount)
    for (let p = 0; p < partCount; p++) study[p] = primaryOf(p, parts.partItem[p])
    // Per slot, the slots of the categories that keep it, in study order.
    let keptIn: number[][] | null = null
    for (const c of this.table.parts.order) {
      for (const k of this.table.keepsOf(c)) {
        const slot = slotOf[k] ?? -1
        if (slot < 0) continue
        keptIn ??= Array.from(this.table.parts.order, () => [])
        keptIn[slot].push(slotOf[c])
      }
    }
    const shared = itemSlotsOf(study, keptIn)
    const changed: number[] = []
    for (let s = 0; s < this.cells.stimuliCount; s++) {
      const [e0, e1] = parts.exceptionsOn(s)
      let primary = study
      if (e1 > e0) {
        primary = study.slice()
        const t = parts.except
        for (let i = e0; i < e1; i++) primary[t[i * 3 + 1]] = primaryOf(t[i * 3 + 1], t[i * 3 + 2])
      }
      // Points are judged where an outline that counts is on a medium the item's cells read.
      let judges = false
      for (const m of this.mediaOfItem[s] ?? NO_PARTS) {
        const [t0, t1] = mediumRange(tracks, m)
        for (let i = t0; i < t1 && !judges; i++) judges = (primary[tracks[i].part] ?? -1) >= 0
      }
      const remap = primary === study ? { start: shared.start, slots: shared.slots, judgesPoints: judges } : itemSlotsOf(primary, keptIn, judges)
      const prev = this.remaps[s] ?? EMPTY_REMAP
      this.remaps[s] = remap
      if (!sameItemSlots(prev, remap)) {
        this.version[s]++
        this.slotsOnCache[s] = null
        changed.push(s)
      }
    }
    return changed
  }

  /** How often the stimulus row's item read differently: its blocks rebuilt or its remap changed. */
  versionOf(row: number): number {
    return this.version[this.cells.stimulusOf(row)] ?? 0
  }

  /** Part to AOI slots on the stimulus row's item: its own AOI, then the AOIs that keep it. */
  remap(row: number): ItemSlots {
    return this.remaps[this.cells.stimulusOf(row)] ?? EMPTY_REMAP
  }

  /** The media the cells of the stimulus row's item read, ascending. */
  mediaOn(row: number): Uint32Array {
    return this.mediaOfItem[this.cells.stimulusOf(row)] ?? NO_PARTS
  }

  /** The parts present on the stimulus row's item, ascending: the file parts its imports declared there and the parts of the outlines on the media its cells read. */
  partsOn(row: number): Uint32Array {
    const stimulus = this.cells.stimulusOf(row)
    return this.partsWith(stimulus, this.mediaOfItem[stimulus] ?? NO_PARTS)
  }

  /** The parts present on one cell, ascending: the file parts declared on its stimulus and the parts of the outlines on the medium it reads. */
  cellPartsOn(row: number, participantRow: number): Uint32Array {
    return this.partsOnMedium(row, this.cells.mediumOf(row, participantRow))
  }

  /** The parts present for a cell of the stimulus row's item that reads `medium` (NONE: none), ascending. */
  partsOnMedium(row: number, medium: number): Uint32Array {
    return this.partsWith(this.cells.stimulusOf(row), medium === NONE ? NO_PARTS : Uint32Array.of(medium))
  }

  private partsWith(stimulus: number, media: Uint32Array): Uint32Array {
    const { tracks } = this.table
    const declared = this.declared[stimulus] ?? NO_PARTS
    const drawn: number[] = []
    for (const m of media) {
      const [t0, t1] = mediumRange(tracks, m)
      for (let i = t0; i < t1; i++) drawn.push(tracks[i].part)
    }
    if (drawn.length === 0) return declared
    return Uint32Array.from(new Set([...declared, ...drawn])).sort()
  }

  /**
   * The AOI slots on a stimulus, ascending: those a counted part is present
   * for on some cell (a file part its import declared, an outline on a
   * medium its cells read), and the categories that keep one of them. An AOI
   * elsewhere has no value, not 0. Any row addresses its item's.
   */
  slotsOn(row: number): Int32Array {
    const stimulus = this.cells.stimulusOf(row)
    const cached = this.slotsOnCache[stimulus]
    if (cached) return cached
    const { start, slots } = this.remap(stimulus)
    const on = new Set<number>()
    for (const part of this.partsOn(stimulus)) for (let j = start[part] ?? 0; j < (start[part + 1] ?? 0); j++) on.add(slots[j])
    const out = Int32Array.from(on).sort()
    this.slotsOnCache[stimulus] = out
    return out
  }

  /** Whether `other` counts a stimulus from the same blocks as this index (same outlines on the same media, neither recounting it). */
  sameBlocks(other: HitIndex, row: number): boolean {
    const stimulus = this.cells.stimulusOf(row)
    if (this.recounts[stimulus] || other.recounts[stimulus] || this.evidence !== other.evidence || this.cells !== other.cells) return false
    const P = this.cells.participantCount
    for (let p = 0; p < P; p++) {
      const cell = stimulus * P + p
      if (!sameKey(this.keys[cell] ?? null, other.keys[cell] ?? null) || (this.shown[cell]?.frames ?? null) !== (other.shown[cell]?.frames ?? null)) return false
    }
    const media = this.mediaOn(stimulus)
    return media.every(m => sameMedium(this.table.tracks, other.table.tracks, m) && timedOf(this.media, m) === timedOf(other.media, m))
  }

  /**
   * The cell's block, built on first read; null when the cell has no rows. Any row addresses its item's cell.
   * `keep` false builds it without keeping it (a single pass over every cell, such as an export, holds one at a time).
   */
  block(row: number, participantRow: number, keep = true): CellBlock | null {
    const stimulus = this.cells.stimulusOf(row)
    const participant = this.cells.participantOf(participantRow)
    const P = this.cells.participantCount
    const cell = stimulus * P + participant
    if (stimulus < 0 || stimulus >= this.cells.stimuliCount || participant < 0 || participant >= P) return null
    const cached = this.blocks.get(cell)
    if (cached !== undefined) return cached
    const input = this.input(stimulus, participant, this.recounts[stimulus]?.was.get(participant) ?? this.stateOf(stimulus, participant), true)
    const built = input && buildCellBlockInline(input)
    if (keep) this.blocks.set(cell, built)
    return built
  }

  /**
   * A block of the cell with only `outlines` as items 0 .. n - 1 (their own
   * shapes, whatever their AOI counts), on the cell's own medium: the same
   * path as the counted blocks, so a preview never disagrees with the result.
   */
  blockOfOutlines(stimulus: number, participant: number, outlines: readonly Track[]): CellBlock | null {
    const s = this.cells.stimulusOf(stimulus)
    const p = this.cells.participantOf(participant)
    const shown = this.shown[s * this.cells.participantCount + p] ?? null
    const rows = outlines.map((outline, part) => ({ medium: 0, part, outline }))
    const state = { outlines: { parts: kernelTracks(rows, 0, rows.length, !shown?.timed), items: Uint32Array.from(rows, r => r.part) }, shown }
    const input = this.input(s, p, state, false)
    return input && buildCellBlockInline(input)
  }

  /** The current state of an item cell: its medium's outlines (built once until they or its timing change) and the medium. */
  private stateOf(stimulus: number, participant: number): CellState {
    const shown = this.shown[stimulus * this.cells.participantCount + participant] ?? null
    if (!shown) return { outlines: NO_OUTLINES, shown }
    let outlines = this.outlines.get(shown.medium)
    if (!outlines) {
      outlines = outlinesOf(this.table.tracks, shown.medium, shown.timed)
      this.outlines.set(shown.medium, outlines)
    }
    return { outlines, shown }
  }

  /** What a cell's block is built from; null when the cell has no rows. */
  private input(stimulus: number, participant: number, state: CellState, withGiven: boolean): CellBlockInput | null {
    const cells = this.cells
    const r0 = cells.rowStart(stimulus, participant)
    const r1 = cells.rowEnd(stimulus, participant)
    if (r1 <= r0) return null
    const recording = cells.recording(stimulus, participant)
    const given: GivenSpans[] = []
    const rec = this.evidence.recordings[recording]
    const originUs = rec && rec.clock === 'device' ? cells.originUs(stimulus, participant) : 0
    const g = this.evidence.given
    for (const index of withGiven ? (this.sourcesOf[recording] ?? []) : []) {
      const a = g.rowStart[index]
      const b = g.rowStart[index + 1]
      const record = this.evidence.givenSources[index]?.importRecord
      const labelPart = record === null || record === undefined ? undefined : this.labelParts[record]
      if (b <= a || !labelPart) continue
      const startMs = new Float64Array(b - a)
      const endMs = new Float64Array(b - a)
      for (let k = a; k < b; k++) {
        startMs[k - a] = (g.startUs[k] - originUs) / US_PER_MS
        endMs[k - a] = (g.endUs[k] - originUs) / US_PER_MS
      }
      given.push({ startMs, endMs, label: g.label.subarray(a, b), labelPart })
    }
    // The medium's own fields; a video's frames on this cell's clock (the clock rule).
    const { outlines, shown } = state
    const transform = transformOf(shown)
    const extent = extentOf(shown)
    // A picture whose place is not known has no gaze point on it: hits of its outlines are missing.
    const placed = !shown?.unplaced
    const shownUs = shown?.timed ? videoWindowUs(shown) : null
    const outline: OutlineInput | null =
      outlines.parts.length > 0
        ? {
            parts: outlines.parts,
            items: outlines.items,
            extent,
            frames: shown && shownUs ? frameGrid(shown.frames, shown.frameUs, shown.startUs, Math.min(shownUs[1], cells.sectionEndUs(stimulus, participant))) : null,
          }
        : null
    return {
      startMs: cells.startMs.subarray(r0, r1),
      endMs: cells.endMs.subarray(r0, r1),
      x: cells.x && placed ? cells.x.subarray(r0, r1) : null,
      y: cells.y && placed ? cells.y.subarray(r0, r1) : null,
      given,
      outline,
      extent: hasExtent(shown) ? extent : null,
      shownMs: hasExtent(shown) && shownUs ? [shownUs[0] / US_PER_MS, shownUs[1] / US_PER_MS] : null,
      toMediumX: x => gazeToMediumX(transform, x),
      toMediumY: y => gazeToMediumY(transform, y),
    }
  }
}

/**
 * Whether `input()` can mark a unit Outside on a cell reading `shown`: the
 * medium has a known size, and it is timed (a unit wholly before or after the
 * video) or the cell has gaze positions (a point off the extent).
 */
function tellsOutside(shown: ShownMedium | null, hasPoints: boolean): boolean {
  return hasExtent(shown) && (shown.timed || hasPoints)
}

/** Whether a medium is timed (a video's): its outlines' keys count by time. */
function timedOf(media: MediaTable, medium: number): boolean {
  return media.isMedium(medium) && media.frameSource[medium] !== 0
}

/** The kernel views of a medium's outlines in `tracks`; untimed outlines are still. */
function outlinesOf(tracks: AoiTable['tracks'], medium: number, timed: boolean): MediumOutlines {
  const [t0, t1] = mediumRange(tracks, medium)
  const items = new Uint32Array(t1 - t0)
  for (let i = t0; i < t1; i++) items[i - t0] = tracks[i].part
  return { parts: kernelTracks(tracks, t0, t1, !timed), items }
}

function sameKey(a: Float64Array | null, b: Float64Array | null): boolean {
  if (!a || !b || a.length !== b.length) return a === b
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false
  return true
}

function sameItemSlots(a: ItemSlots, b: ItemSlots): boolean {
  if (a.judgesPoints !== b.judgesPoints || a.start.length !== b.start.length || a.slots.length !== b.slots.length) return false
  if (a.start === b.start && a.slots === b.slots) return true
  for (let i = 0; i < a.start.length; i++) if (a.start[i] !== b.start[i]) return false
  for (let j = 0; j < a.slots.length; j++) if (a.slots[j] !== b.slots[j]) return false
  return true
}
