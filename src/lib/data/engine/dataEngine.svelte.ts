import { EventBufferReader } from '../binary'
import { EventStore, type EventEntry } from '../events/store'
import { IntervalDerivation, deriveIntervals, withRecipes, type RecipeEdit } from '../events/intervals'
import { CellView } from './cellView'
import { EventView } from './eventView'
import { HitIndex, type HitEpoch } from '../hits/hitIndex'
import { inlineHits, type HitRunner } from '../hits/runner'
import type { Evidence } from '../evidence/types'
import { MediaFileStore } from '../media/mediaStore.svelte'
import type { MediaFileRecord, MediaPatch, MediumRecord } from '../media/table'
import { writeAoiEdit, type AoiEdit } from '../aois/plan'
import type { PartPatch } from '../parts/table'
import { NO_COLUMNS, type Columns } from '../variables/column'
import type { LibraryKey } from '../libraries'
import type { DataType, EngineMetadata, MetricInstance, Palette, StoredSelection } from '../types'
import type { VideoTiming } from '../media/stimulusMedia'
import { inlineClassify, type ClassifyRunner } from '../eyeMovements/runner'
import type { MovementResult } from '../eyeMovements/gaze'
import { CLASSIFIERS, classifiable, derivedSetName, movementCategories, sameRows } from '../eyeMovements/methods'
import type { Classifier } from '../eyeMovements/setting'
import type { RecordingComparison } from '../eyeMovements/compare'
import { compareTrials, withoutStaleRows } from '../eyeMovements/provenance'
import { derivedRecordings, derivedRows, movementRows, replaceDerivedRows, withoutDerivedRows, type MovementRows } from '../evidence/derivedRows'
import { readRows } from '../evidence/store'
import { gazeSources, type GazeSource } from '../media/screens'
import { CAPABILITIES, bitOf, meets, type CapabilitiesDocument, type CapabilityCount } from '../capabilities'
import { remedyOf } from '../ingest/formats/registry'

const EYE_MOVEMENTS = bitOf('eyeMovements')
const GAZE_POSITIONS = bitOf('gazePositions')
const EVENTS = bitOf('events')
const GAZE_SAMPLES = bitOf('gazeSamples')
const STIMULUS_SIZE = bitOf('stimulusSize')
const VISUAL_ANGLE = bitOf('visualAngle')

/** Where the engine counts hits, and who hears of a recount that lands after its command. */
export interface EngineHits {
  /** The kernel's runner: a worker in the app, inline where none can exist. */
  runner: HitRunner
  /** A recount landed later than its command (the worker's): what reads hits must read again. */
  recounted: () => void
}

const INLINE: EngineHits = { runner: inlineHits, recounted: () => {} }

/** Where the engine classifies eye movements, and who hears of rows that land after their command. */
export interface EngineClassify {
  /** A worker in the app, inline where none can exist. */
  runner: ClassifyRunner
  /** Classified rows landed: what reads the cells must read again. */
  landed: () => void
}

const INLINE_CLASSIFY: EngineClassify = { runner: inlineClassify, landed: () => {} }

/** A classification going: recordings classified and to classify. */
export interface ClassifyProgress {
  done: number
  total: number
}

export class DataEngine {
  // --- Private Memory (Non-Reactive) ---
  // Binary data lives outside runes to avoid proxy overhead on large
  // buffers: the evidence, what is derived from it, and the event
  // occurrences. Only their light metadata rides in `metadata` below.
  /** What the imports wrote; saved and merged from. */
  private _evidence: Evidence | null = null
  /** The evidence per (stimulus, participant) cell, times in ms. Derived. */
  private _cells: CellView | null = null
  /** Each sample record with the geometry its angles use, from the cells' screens. Derived with them. */
  private _sources: GazeSource[] = []
  /** Hit index blocks per cell and remaps per stimulus. Derived. */
  private _hits: HitIndex | null = null
  private readonly hitCompute: EngineHits

  /** The event imports as entries: saved. */
  private _eventStore = EventStore.empty()
  /** The interval channels' occurrences, from their recipes. Derived, outside the command bus. */
  private _intervals = IntervalDerivation.empty
  /** What counts per row and part (newest entry per cell, and the intervals). Derived. */
  private _eventReader = new EventBufferReader()
  /** The occurrences per item. Derived. */
  private _events: EventView | null = null

  /**
   * What the derived core last changed: a kind (`appearance`, `remap`,
   * `hits`) and the stimuli whose blocks or remaps moved. Caches key on the
   * per-stimulus versions of the hit index; this is for consumers that want
   * to know what moved.
   */
  hitEpoch = $state.raw<HitEpoch>({ version: 0, kind: 'hits', stimuli: [] })

  // --- Public Reactive State ---
  metadata = $state<EngineMetadata | null>(null)

  /** What is known about the participants. Replaced whole, never changed in place, so no proxy stands around each value. */
  participantsVariables = $state.raw<Columns>(NO_COLUMNS)

  /** The classification of the setting going, or null. */
  classifyProgress = $state.raw<ClassifyProgress | null>(null)
  /** Why the last classification stopped, or null: its recordings keep no rows of the setting until Run again. */
  classifyFailure = $state.raw<string | null>(null)
  /** Raised by every change that makes a running classification stale: its results land nowhere. */
  private classifyGeneration = 0
  private classifyRun: Promise<void> = Promise.resolve()
  private readonly classifyCompute: EngineClassify
  /**
   * Per interval kind, the type part GazePlotter's rows in the evidence were
   * written with: the switch away reads them back by it, after an undo may
   * have removed a type their method writes. Null without a method.
   */
  private derivedKinds: Uint32Array | null = null
  /**
   * The rows of one setting other than the study's, held in memory and
   * never saved: those a switch removed (so its undo installs them at once)
   * or those classified to compare (`compareClassification`), so picking that
   * setting installs them at once. One set at a time, about 25 bytes a row.
   */
  private held: { setting: Classifier; rows: Map<number, MovementRows> } | null = null
  /** Raised by every dataset load: a comparison begun on another study lands nowhere. */
  private loads = 0

  constructor(hits: EngineHits = INLINE, classify: EngineClassify = INLINE_CLASSIFY) {
    this.hitCompute = hits
    this.classifyCompute = classify
  }

  /** The media files' bytes by file id, per session: two instances on a page
      never share blobs, and unmounting releases them. */
  readonly files = new MediaFileStore()

  /**
   * Bumps whenever what a cell's medium is changed: the media tables, or a
   * join or own that gathered the cells anew. The cell view's `medium` and
   * `mapping` columns are refilled in place, and typed arrays are not
   * reactive: a reader of a cell's medium depends on this.
   */
  mediaVersion = $state(0)

  /**
   * Bumps on every change to what the event view reads: the occurrences,
   * the channel parts' items, the axes. Reactive consumers that read
   * occurrences through the non-reactive view depend on this.
   */
  eventVersion = $state(0)

  hasValidData = $derived(
    !!this.metadata && this.metadata.stimuli.order.length > 0
  )

  /**
   * Per recording, its recording-scope capability bits (`$lib/data/capabilities`).
   * Non-reactive, like the cell view: rebuilt in place by `installEvidence`
   * (eye movements, gaze positions, samples, visual angle) and
   * `installEvents` (events), which then bump {@link capabilityVersion}.
   * `stimulusSize` is a trial's, read from the hit index (its one writer).
   */
  private recordingBits = new Uint8Array(0)

  /** Bumps when a recording's bits change. `stimulusSize` changes ride on the hit index's epoch. */
  capabilityVersion = $state(0)

  /** What the study's data can feed: totals, and per capability who has it, who lacks it and how to get it. */
  capabilities = $derived.by((): CapabilitiesDocument => {
    void this.capabilityVersion
    void this.hitEpoch
    void this.mediaVersion
    return this.capabilitiesDocument()
  })

  // ==========================================
  // Core Engine Logic
  // ==========================================

  loadDataset(fullData: DataType) {
    const { evidence, events, participantsVariables, ...rest } = fullData
    this._evidence = evidence
    // The heavy buffers stay binary and outside runes; only the libraries' tables ride in metadata.
    this._eventStore = events
    this._intervals = IntervalDerivation.empty
    this.metadata = rest
    this.participantsVariables = participantsVariables
    this.classifyGeneration++
    this.loads++
    this.held = null
    // The validator adds every type the setting's method writes.
    this.derivedKinds = rest.classification ? movementCategories(rest.categories, rest.classification) : null
    this.installEvidence()
    this.installEvents(null)
    this.classifyMissing()
  }

  /**
   * Derives the cell view and a fresh hit index from the evidence and the
   * axes. A new pair every time: caches key on the cell view's identity, so
   * a reload or a join never meets an old bucket.
   */
  private installEvidence() {
    const meta = this.metadata
    const evidence = this._evidence
    if (!meta || !evidence) return
    this._cells = new CellView(evidence, meta.stimuli, meta.participants, meta.media)
    this._sources = gazeSources(evidence, meta.media)
    this.mediaVersion++
    const hits: HitIndex = new HitIndex(this._cells, evidence, meta.aois, meta.media, this.hitCompute.runner, epoch => {
      // A recount of an index a reload replaced lands nowhere.
      if (this._hits !== hits) return
      this.hitEpoch = { ...epoch, version: this.hitEpoch.version + 1 }
      this.hitCompute.recounted()
    })
    this._hits = hits
    this.hitEpoch = { version: this.hitEpoch.version + 1, kind: 'hits', stimuli: Array.from({ length: meta.stimuli.partIds }, (_, s) => s) }
    this.deriveRecordingBits(evidence)
  }

  /**
   * Rebuilds every recording's bits from the evidence and the event store.
   * `eyeMovements`: the rows the cells read (GazePlotter's classified rows
   * included) are not empty. `gazePositions`: one of those rows has a
   * finite point (a row that lost tracking holds NaN). `gazeSamples`: the
   * recording has a sample record. `visualAngle` is a trial's ({@link bitsOf}).
   * `events`: see {@link deriveEventBits}.
   */
  private deriveRecordingBits(evidence: Evidence) {
    const R = evidence.recordings.length
    const bits = this.recordingBits.length === R ? this.recordingBits : new Uint8Array(R)
    const before = bits.slice()
    const read = readRows(evidence)
    const x = evidence.segments.x
    for (let r = 0; r < R; r++) {
      const r0 = read[r * 2]
      const r1 = read[r * 2 + 1]
      let b = r1 > r0 ? EYE_MOVEMENTS : 0
      if (x) {
        for (let i = r0; i < r1; i++) {
          if (Number.isNaN(x[i])) continue
          b |= GAZE_POSITIONS
          break
        }
      }
      bits[r] = b
    }
    for (const source of this._sources) {
      if (source.record.recording < R) bits[source.record.recording] |= GAZE_SAMPLES
    }
    this.recordingBits = bits
    this.deriveEventBits()
    if (bits.length !== before.length || bits.some((b, r) => b !== before[r])) this.capabilityVersion++
  }

  /**
   * Sets `events` on every recording whose participant row an event import
   * covers (`EventEntry.covers`): a covered recording without an occurrence
   * has none of the channels (count 0), not an unknown. Returns whether a bit changed.
   */
  private deriveEventBits(): boolean {
    const evidence = this._evidence
    if (!evidence) return false
    const covered = this._eventStore.covered(0)
    let changed = false
    for (const recording of evidence.recordings) {
      const r = recording.id
      if (r >= this.recordingBits.length) continue
      const b = covered[recording.participant] === 1 ? this.recordingBits[r] | EVENTS : this.recordingBits[r] & ~EVENTS
      if (b !== this.recordingBits[r]) changed = true
      this.recordingBits[r] = b
    }
    return changed
  }

  /**
   * Derives what counts of the event store, the interval channels from their
   * recipes, and the event view from them, the axes and the channels.
   * `dirty` names the channel parts whose imported occurrences changed (null:
   * all of them); a recipe is paired again only when its sources changed.
   * The view is built again when anything it reads changed, or `moved`
   * (the axes' or the channels' parts or order).
   */
  private installEvents(dirty: ReadonlySet<number> | null, moved = true) {
    const meta = this.metadata
    if (!meta) return
    const S = meta.stimuli.partIds
    const P = meta.participants.partIds
    const imported = dirty === null || dirty.size > 0
    if (imported) this._eventReader.adopt(this._eventStore.current(S, P, this._intervals.layers))
    const intervals = deriveIntervals(this._eventReader, meta.channels, meta.intervalRecipes, S, P, this._intervals, dirty)
    const derived = intervals !== this._intervals
    if (derived) {
      this._intervals = intervals
      this._eventReader.adopt(this._eventStore.current(S, P, intervals.layers))
    }
    if (!imported && !derived && !moved) return
    this._events = new EventView(this._eventReader, meta.stimuli, meta.participants, meta.channels)
    if (imported && this.deriveEventBits()) this.capabilityVersion++
    this.eventVersion++
  }

  /**
   * Applies a library change (`library.put`): the patch to the library's
   * table, for the channels the interval recipes it puts or takes away, and
   * for the participants their variables, whole (the next id never goes
   * down, so an undo gives none out again).
   * A join or own on an axis gathers the cells anew. Any change to the
   * channels re-derives the interval channels whose sources it changed (a
   * name a recipe reads may now name another item); a colour alone
   * changes nothing derived.
   */
  applyLibrary(key: LibraryKey, patch: PartPatch, recipes: readonly RecipeEdit[] = [], columns: Columns | null = null) {
    const meta = this.metadata
    if (!meta) return
    if (Object.keys(patch).length > 0) meta[key] = meta[key].apply(patch)
    if (columns) this.participantsVariables = { next: Math.max(this.participantsVariables.next, columns.next), columns: columns.columns }
    if (recipes.length > 0) meta.intervalRecipes = withRecipes(meta.intervalRecipes, recipes)
    const regather = (key === 'stimuli' || key === 'participants') && patch.parts !== undefined
    if (regather) this.installGeometry()
    // The view lists a stimulus's channels in channel order and gathers by part: a rename or recolour alone leaves it as it is.
    const moved = regather || (key === 'channels' && (patch.parts !== undefined || patch.order !== undefined))
    if (moved || (key === 'channels' && (patch.items !== undefined || recipes.length > 0))) this.installEvents(new Set(), moved)
  }

  /**
   * Applies an event import or its undo (`events.put`): the channels' patch
   * (the parts and items new names bring), then the entries taken out and
   * put in. The entries are the store's own objects, never copies.
   */
  applyEvents(patch: PartPatch, add: readonly EventEntry[], drop: readonly number[]) {
    const meta = this.metadata
    if (!meta) return
    meta.channels = meta.channels.apply(patch)
    const dirty = new Set<number>()
    for (const entry of [...add, ...drop.flatMap(id => this._eventStore.entry(id) ?? [])]) for (const part of entry.part) dirty.add(part)
    this._eventStore = this._eventStore.with(add, drop)
    this.installEvents(dirty)
  }

  /**
   * Applies the study's classification setting (`classification.put`). Rows
   * made by another setting or algorithm version go at once and are held
   * (so undoing the switch installs them again without classifying); rows
   * held for the new setting are installed at once; every other recording
   * the method classifies is classified in the runner, one at a time, and
   * lands later (`classified`). Rows made anew are this build's, so the
   * setting keeps this build's version: an undone "run again" classifies
   * with this build too.
   */
  applyClassification(setting: Classifier | null) {
    const meta = this.metadata
    const evidence = this._evidence
    if (!meta || !evidence) return
    const before = meta.classification
    if (sameRows(before, setting)) {
      meta.classification = setting
      return
    }
    const next: Classifier | null = setting ? { ...setting, version: CLASSIFIERS[setting.method].version } : null
    const install = next && this.held && sameRows(this.held.setting, next) ? this.held.rows : null
    const removed = before && this.derivedKinds ? derivedRows(evidence, this.derivedKinds) : new Map<number, MovementRows>()
    this.held = before && removed.size > 0 ? { setting: $state.snapshot(before), rows: removed } : null
    this.classifyGeneration++
    meta.classification = next
    this.derivedKinds = next ? movementCategories(meta.categories, next) : null
    let changed = withoutDerivedRows(evidence)
    if (next && install) changed = replaceDerivedRows(changed, install, this.derivedKinds ?? new Uint32Array(0), derivedSetName(next))
    this._evidence = changed
    this.installEvidence()
    this.classifyMissing()
  }

  /** The setting whose rows are held, or null. */
  get heldClassification(): Classifier | null {
    return this.held?.setting ?? null
  }

  /**
   * Compares the study's setting with `compared` (null: the files' own),
   * recording by recording, each side over the rows its choice made, in the runner beside any
   * classification of the setting (plots never wait for it). The rows it
   * classifies are held, beside those held for it already, so picking `compared`
   * afterwards installs them without classifying again. Rejects when a newer
   * comparison took its place; resolves with null when the study was
   * replaced meanwhile.
   */
  async compareClassification(compared: Classifier | null, progress: (done: number, total: number) => void = () => {}): Promise<RecordingComparison[] | null> {
    const evidence = this._evidence
    if (!evidence) return null
    const loads = this.loads
    // Plain copies: a worker message cannot clone a reactive proxy.
    const setting = compared ? { ...$state.snapshot(compared), version: CLASSIFIERS[compared.method].version } : null
    const trials = compareTrials(evidence, this._sources, this.metadata?.classification ?? null, setting, this.held)
    const { counts, results } = await this.classifyCompute.runner.compare(trials, setting, done => progress(done, trials.length))
    if (loads !== this.loads) return null
    if (setting && results.some(result => result !== null)) {
      const kept = this.held && sameRows(this.held.setting, setting) ? this.held.rows : new Map<number, MovementRows>()
      this.held = { setting, rows: kept }
      results.forEach((result, r) => {
        if (result) kept.set(r, movementRows(result, evidence.recordings[r].sections))
      })
    }
    return trials.map((trial, r) => ({
      recording: r,
      stimuli: trial.sections.map(section => section.stimulus),
      current: trial.current !== null,
      compared: results[r] !== null || trial.given !== null,
      table: trial.table,
      counts: counts[r],
    }))
  }

  /**
   * Classifies, in the runner, every recording that the setting's method
   * classifies and that has no rows of it: after a new setting, a load whose
   * rows were left out (a combine, a study saved mid-run) or samples added.
   * A recording the method cannot classify keeps its file's rows. Under a
   * setting of another algorithm version nothing is classified: this
   * build's rows would sit beside an older build's under one version, so
   * those recordings wait for Run again (`classificationSources` names them).
   */
  private classifyMissing() {
    const meta = this.metadata
    const evidence = this._evidence
    // A plain copy: the metadata is a reactive proxy, which a worker message cannot clone.
    const setting = meta?.classification ? $state.snapshot(meta.classification) : null
    if (!meta || !evidence || !setting || setting.version !== CLASSIFIERS[setting.method].version) {
      this.classifyProgress = null
      return
    }
    const has = derivedRecordings(evidence)
    const records = classifiable(
      setting,
      this._sources.filter(source => !has[source.record.recording])
    )
    if (records.length === 0) {
      this.classifyProgress = null
      return
    }
    const generation = this.classifyGeneration
    const current = () => generation === this.classifyGeneration
    const total = records.length
    this.classifyProgress = { done: 0, total }
    this.classifyFailure = null
    this.classifyRun = this.classifyCompute.runner
      .run(records, setting, done => {
        if (current()) this.classifyProgress = { done, total }
      })
      .then(results => {
        const evidence = this._evidence
        if (!current() || !evidence || !this.derivedKinds) return
        const rows = new Map(records.map(({ record }, i) => [record.recording, movementRows(results[i], evidence.recordings[record.recording].sections)]))
        this._evidence = replaceDerivedRows(evidence, rows, this.derivedKinds, derivedSetName(setting))
        this.classifyProgress = null
        this.installEvidence()
        this.classifyCompute.landed()
      })
      .catch((error: unknown) => {
        if (!current()) return
        this.classifyProgress = null
        this.classifyFailure = error instanceof Error ? error.message : String(error)
      })
  }

  /** After a run stopped (`classifyFailure`): classifies again the recordings it left without rows, under the same setting. Changes no setting, so no undo step. */
  retryClassify() {
    this.classifyGeneration++
    this.classifyMissing()
  }

  /** Resolves once the classification going (if any) has landed or stopped; `classifyFailure` says why it stopped. */
  async classified(): Promise<void> {
    let run: Promise<void>
    do {
      run = this.classifyRun
      await run
    } while (run !== this.classifyRun)
  }

  /** Takes the AOI decisions and the media in: rebuilds what changed in the hit index. */
  private refreshHits() {
    const meta = this.metadata
    if (!meta || !this._hits) return
    const epoch = this._hits.update(meta.aois, meta.media)
    this.hitEpoch = { ...epoch, version: this.hitEpoch.version + 1 }
  }

  /**
   * Applies an AOI edit (see `AoiEdit`): the AOI table, outlines, groups,
   * metric library and No AOI bucket it carries. The hit index rebuilds only
   * the blocks whose outlines changed and the remaps that moved.
   */
  applyAoiEdit(edit: AoiEdit) {
    const meta = this.metadata
    if (!meta) return
    writeAoiEdit(meta, edit)
    this.refreshHits()
  }

  /**
   * Applies a media change (`media.put`): the rows of the media tables, and
   * the bytes a file row brings (a removed file's go). The cells read their
   * media anew in place, and the hit index recounts what the change moved:
   * outlines sit in a medium's pixels and time, Outside needs its extent.
   * A screen or coordinates row builds the cells, hits and capabilities anew, as a load.
   */
  applyMedia(patch: MediaPatch) {
    const meta = this.metadata
    if (!meta) return
    meta.media = meta.media.apply(patch)
    for (const { id, row, blob } of patch.files ?? []) {
      if (!row) this.files.remove(id)
      else if (blob) this.files.setBlob(id, blob)
    }
    // A screen moves gaze points, places pictures anew and decides visual angle: everything derived is built again.
    if ((patch.screens?.length ?? 0) > 0 || (patch.coordinates?.length ?? 0) > 0) return this.installGeometry()
    this._cells?.fillMedia(meta.media)
    this.mediaVersion++
    this.refreshHits()
  }

  /**
   * After a typed screen changed, or which recordings a stimulus holds (a
   * join brings its screen): everything derived is built again, and
   * the recordings whose angles it changed (a size, a distance) lose the
   * rows GazePlotter classified on the old geometry and are classified
   * again; rows held for another setting go too, as they were made on it.
   */
  private installGeometry() {
    const evidence = this._evidence
    const before = this._sources
    this.installEvidence()
    const kept = evidence && withoutStaleRows(evidence, before, this._sources, this.metadata?.classification ?? null)
    if (!kept) return
    this.held = null
    this.classifyGeneration++
    if (kept !== evidence) {
      this._evidence = kept
      this.installEvidence()
    }
    this.classifyMissing()
  }

  /**
   * Writes a video's timing as read from its file: its frame runs and its
   * length into the file where they were unknown, its frame time into the
   * media showing it whose frame time was only assumed. Never in undo. Returns whether hits were recounted at once; a
   * recount in the worker is announced when it lands.
   */
  setMeasuredTiming(file: number, timing: VideoTiming): boolean {
    const media = this.metadata?.media
    if (!media || !media.isFile(file)) return false
    const patch = { files: [] as { id: number; row: MediaFileRecord }[], media: [] as { id: number; row: MediumRecord }[] }
    const was = media.fileRecord(file)
    if (was) {
      const lengthUs = Number.isNaN(was.lengthUs) && timing.lengthUs !== undefined ? timing.lengthUs : was.lengthUs
      const frames = was.frames ?? timing.frames
      if (lengthUs !== was.lengthUs || frames !== was.frames) patch.files.push({ id: file, row: { ...was, lengthUs, frames } })
    }
    for (let m = 0; m < media.mediumIds; m++) {
      const row = media.mediumRecord(m)
      if (!row || row.file !== file || row.frameSource !== 'assumed') continue
      if (row.frameUs === timing.frameUs && timing.frameSource === 'assumed') continue
      patch.media.push({ id: m, row: { ...row, frameUs: timing.frameUs, frameSource: timing.frameSource } })
    }
    if (patch.files.length === 0 && patch.media.length === 0) return false
    this.applyMedia(patch)
    // A recount that landed inside the update names its stimuli; one in the worker lands later.
    return this.hitEpoch.kind === 'hits' && this.hitEpoch.stimuli.length > 0
  }

  /**
   * Seeds the byte store for a freshly loaded dataset: cleared, then the
   * given blobs by file id. A file row without bytes keeps its row; only
   * its backdrop is missing. Called by the ingest apply, NOT by
   * {@link loadDataset}, which merge and unmerge also run through and which
   * must keep the blobs. Returns the live files without bytes.
   */
  setMediaBlobs(blobs: Record<number, Blob> | undefined): number[] {
    this.files.clear()
    const media = this.metadata?.media
    if (!media) return []
    const missing: number[] = []
    for (let f = 0; f < media.fileIds; f++) {
      if (!media.isFile(f)) continue
      const blob = blobs?.[f]
      if (blob) this.files.setBlob(f, blob)
      else missing.push(f)
    }
    return missing
  }

  setParticipantsSelections(selections: StoredSelection<number>[]) {
    if (this.metadata) this.metadata.participantsSelections = selections
  }

  setStimuliSelections(selections: StoredSelection<number>[]) {
    if (this.metadata) this.metadata.stimuliSelections = selections
  }

  setCategoriesSelections(selections: StoredSelection<number>[]) {
    if (this.metadata) this.metadata.categoriesSelections = selections
  }

  setEventsSelections(selections: StoredSelection<string>[]) {
    if (this.metadata) this.metadata.eventsSelections = selections
  }

  /**
   * Replaces the metric library wholesale. Only the `updateMetricInstances`
   * workspace command handler calls this at runtime — rename/create/delete/
   * reorder are array deltas dispatched through the command bus (undo/redo +
   * redraw epoch bump), never direct engine mutations.
   */
  setMetricInstances(instances: MetricInstance[]) {
    if (this.metadata) this.metadata.metricInstances = instances
  }

  /** Replaces the workspace's own palettes wholesale. Only the `updatePalettes`
   *  command handler calls this (one undo step per library edit). */
  setPalettes(palettes: Palette[]) {
    if (this.metadata) this.metadata.palettes = palettes
  }

  // ==========================================
  // Hot-Path Accessors
  // ==========================================

  /**
   * A trial's capability bits: its recording's, `visualAngle` where its
   * surface's size in px and mm and the viewing distance are known
   * (`media/screens.ts`), and `stimulusSize` where the medium it reads has a
   * known size. 0 when no recording holds it.
   * Non-reactive: hot paths call it per trial.
   */
  bitsOf(stimulus: number, participant: number): number {
    const r = this._cells?.recording(stimulus, participant) ?? -1
    if (r < 0) return 0
    const bits = this.recordingBits[r]
    const angle = (bits & (GAZE_POSITIONS | GAZE_SAMPLES)) !== 0 && this._cells?.hasVisualAngle(stimulus, participant)
    return bits | (angle ? VISUAL_ANGLE : 0) | (this._hits?.outsideKnown(stimulus, participant) ? STIMULUS_SIZE : 0)
  }

  /** The OR of the bits of the trials on `stimuli`, of one participant when given: what a control scoped to them can offer. Reactive. */
  bitsOver(stimuli: Iterable<number>, participant?: number): number {
    void this.capabilityVersion
    void this.hitEpoch
    void this.mediaVersion
    const meta = this.metadata
    if (!meta) return 0
    const participants = participant === undefined ? Array.from(meta.participants.order) : [participant]
    let bits = 0
    for (const s of stimuli) for (const p of participants) bits |= this.bitsOf(s, p)
    return bits
  }

  /** The OR of every trial's bits. Reactive. */
  get studyBits(): number {
    return this.bitsOver(this.metadata?.stimuli.order ?? [])
  }

  /** The trials meeting `mask`, on one stimulus when given, and the recordings holding them. Reactive. */
  count(mask: number, stimulus?: number): { trials: number; recordings: number } {
    void this.capabilityVersion
    void this.hitEpoch
    void this.mediaVersion
    const meta = this.metadata
    const cells = this._cells
    if (!meta || !cells) return { trials: 0, recordings: 0 }
    const stimuli = stimulus === undefined ? meta.stimuli.order : [stimulus]
    const recordings = new Set<number>()
    let trials = 0
    for (const s of stimuli)
      for (const p of meta.participants.order) {
        const r = cells.recording(s, p)
        if (r < 0 || !meets(this.bitsOf(s, p), mask)) continue
        trials++
        recordings.add(r)
      }
    return { trials, recordings: recordings.size }
  }

  /** Whether some trial meets `mask`: menus, sections, option lists. Reactive. */
  capable(mask: number): boolean {
    void this.capabilityVersion
    void this.hitEpoch
    void this.mediaVersion
    const meta = this.metadata
    const cells = this._cells
    if (!meta || !cells) return false
    for (const s of meta.stimuli.order) for (const p of meta.participants.order) if (cells.recording(s, p) >= 0 && meets(this.bitsOf(s, p), mask)) return true
    return false
  }

  /** The capabilities document, derived from the bits now (see {@link capabilities}). */
  private capabilitiesDocument(): CapabilitiesDocument {
    const meta = this.metadata
    const cells = this._cells
    const evidence = this._evidence
    const stimuli = meta ? Array.from(meta.stimuli.order) : []
    const participants = meta ? Array.from(meta.participants.order) : []
    const held: { s: number; p: number; r: number; bits: number }[] = []
    let withoutFixation = 0
    if (cells)
      for (const s of stimuli)
        for (const p of participants) {
          const r = cells.recording(s, p)
          if (r < 0) continue
          held.push({ s, p, r, bits: this.bitsOf(s, p) })
          const f = cells.fixationRange(s, p)
          if (f.endIndex === f.startIndex) withoutFixation++
        }
    const recordings = [...new Set(held.map(t => t.r))].sort((a, b) => a - b)
    const study = held.reduce((bits, t) => bits | t.bits, 0)
    const keys = CAPABILITIES.map((c, i): CapabilityCount => {
      const bit = 1 << i
      const have = held.filter(t => (t.bits & bit) !== 0)
      const haveRecordings = new Set(have.map(t => t.r))
      const named = (r: number) => evidence?.recordings[r]?.name ?? String(r)
      const without = held.filter(t => (t.bits & bit) === 0)
      // A trial key is lost by a whole stimulus, or by some of the recordings on it.
      const lacking =
        c.scope === 'recording'
          ? recordings.filter(r => !haveRecordings.has(r)).map(named)
          : stimuli.flatMap(s => {
              const rows = without.filter(t => t.s === s)
              return rows.length > 0 && rows.length === held.filter(t => t.s === s).length ? [meta?.stimuli.itemName[s] ?? String(s)] : rows.map(t => named(t.r))
            })
      const remedy = remedyOf(c)
      const applicable = lacking.length > 0 && remedy !== null && (remedy.needs === undefined || (study & bitOf(remedy.needs)) !== 0)
      return {
        key: c.key,
        scope: c.scope,
        meaning: c.meaning,
        remedy: applicable ? remedy.text : null,
        trials: have.length,
        recordings: haveRecordings.size,
        ...(lacking.length > 0 ? { lacking } : {}),
      }
    })
    return {
      of: {
        participants: participants.length,
        stimuli: stimuli.length,
        recordings: recordings.length,
        trials: held.length,
        notRecorded: participants.length * stimuli.length - held.length,
        withoutFixation,
      },
      keys,
    }
  }

  /** The evidence per cell (times in ms, fixation index). Null before a dataset is loaded. */
  get cells(): CellView | null {
    return this._cells
  }

  /** Each sample record with the geometry its angles use (`media/screens.ts`), in the evidence's order. */
  get gazeSources(): readonly GazeSource[] {
    return this._sources
  }

  /** The hit index: blocks per cell, remaps per stimulus. Null before a dataset is loaded. */
  get hits(): HitIndex | null {
    return this._hits
  }

  /** What the imports wrote, as loaded. */
  get evidence(): Evidence | null {
    return this._evidence
  }

  /** The event imports, as saved (see {@link EventStore}). */
  get eventStore(): EventStore {
    return this._eventStore
  }

  /** What counts of the event occurrences, by row and part, non-reactive (see {@link EventBufferReader}). */
  getEventReader(): EventBufferReader {
    return this._eventReader
  }

  /** The interval channels as derived from their recipes (occurrences, what pairing skipped). Read `eventVersion` to follow it. */
  get intervals(): IntervalDerivation {
    return this._intervals
  }

  /** The event occurrences by item (see {@link EventView}); null before a dataset is loaded. Read `eventVersion` to follow it. */
  get events(): EventView | null {
    return this._events
  }

  /**
   * The full {@link DataType}: the reactive metadata with the non-reactive
   * binary stores put back, as they are (nothing is converted) — the inverse
   * of the strip in {@link loadDataset}.
   */
  toDataType(): DataType | null {
    const meta = this.metadata
    if (!meta || !this._evidence) return null
    return { ...meta, participantsVariables: this.participantsVariables, evidence: this._evidence, events: this._eventStore }
  }

}
