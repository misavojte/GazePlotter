import { AoiTable } from '$lib/data/aois/table'
import { NONE, PartTable, nameKey, writtenName, type PartPatch } from '$lib/data/parts/table'
import { emptyEvidence } from '$lib/data/evidence/store'
import { MediaTable } from '$lib/data/media/table'
import type { DataType, DatasetExclusionIssue } from '$lib/data/types'
import { DEFAULT_NO_AOI_TREATMENT } from '$lib/data/types'
import type { SegmentRow } from '../types'
import type { GazeFrame } from '$lib/data/evidence/types'
import type { PackedSamples } from '$lib/data/evidence/samples'
import { EventCellsBuilder, EventStore, coversOf, type EventCells } from '$lib/data/events/store'
import { NO_COLUMNS } from '$lib/data/variables/column'
import { NO_RECIPES, draftNameErrors, planIntervals, proposePairsBySuffix, withRecipes, type IntervalDraft, type SuffixPair } from '$lib/data/events/intervals'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import { CHANNEL_IMPORTED } from '$lib/data/libraries'
import { countText, listNames } from '$lib/shared/format'
import { aoiColourOfName } from '$lib/data/aois/catalog'

/**
 * One event-channel occurrence contributed by a format — the ingest seam
 * for non-gaze instruments (marker streams, triggers, stimulus events).
 * Lands in the channels and occurrences, keyed by stimulus/participant ORIGINAL
 * names; occurrences referencing names that no segment produced are
 * dropped and reported as warnings.
 */
export interface EventContribution {
  stimulus: string
  /** Participant ORIGINAL name, or '*' to apply to every participant. */
  participant: string
  channel: string
  /** Start time in ms (same time base as the segments). */
  start: number
  /** Duration in ms; 0 marks a discrete/instant event. */
  duration: number
  color?: string
}

/** A discrete event of a device recording, placed in its section: rows, and ms from the section's start. */
export interface PlacedEvent {
  stimulus: number
  participant: number
  channel: string
  startMs: number
}

/**
 * Typed contributions out — what formats write into. One method per
 * contribution kind; a future continuous-signal kind would be added here
 * (plus its storage in `DataType`), not as a new ingest path.
 */
export interface DatasetSink {
  /**
   * Hot path: emit one segment as raw bytes. This is a PREBOUND function:
   * grab the reference once before a row loop so the per-row call stays
   * monomorphic.
   */
  readonly addSegmentBytes: (
    start: number,
    end: number,
    categoryId: number,
    stimulus: Uint8Array,
    participant: Uint8Array,
    aoi: Uint8Array[] | null,
    /** The segment's point; NaN (the default) when it has none. */
    x?: number,
    y?: number
  ) => void
  /**
   * Intern an eye-movement-category NAME (decoded string) and return its stable
   * id (Fixation reserved at 0). Parsers resolve each segment's category through
   * this so the dataset's `categories.data` reflects the types actually present,
   * with their real names. Keyed on the string so identity is encoding-stable
   * across multi-file uploads. PREBOUND, like `addSegmentBytes`.
   */
  readonly internCategory: (name: string) => number
  /**
   * Opens a recording on the device clock (sources with one clock for a whole
   * recording) that starts at `originUs` µs, and returns its handle. A
   * participant's second recording is a row named alike, settled by the twin
   * rule. `frame`: where its gaze coordinates live (`GazeFrame`: the
   * screen's pixels, or an export's mapping onto its stimulus's picture).
   * COLD PATH.
   * Sources with no shared clock write cells through `addSegmentBytes`.
   */
  beginRecording(participant: string, name: string, originUs: number, frame: GazeFrame): number
  /** Where a recording shows `stimulus`: [startUs, endUs) on its clock. A stimulus shown again is a row of its own. COLD PATH. */
  addSection(recording: number, stimulus: string, startUs: number, endUs: number): void
  /**
   * Hot path: one unit of a recording from the file, µs on its clock. Units
   * are cut at section edges when the import is built. PREBOUND, like
   * `addSegmentBytes`.
   */
  readonly addRecordingSegment: (recording: number, startUs: number, endUs: number, category: number, x: number, y: number) => void
  /**
   * The AOIs (the file's names) that the unit `addRecordingSegment` wrote
   * last for the recording hit: given spans over its parts in sections,
   * judged on the file's units. Once per unit with hits.
   */
  addRecordingHits(recording: number, aois: readonly string[]): void
  /** An event of a recording at `timeUs` on its clock, placed in the stimulus shown then (none: dropped and counted). COLD PATH. */
  addRecordingEvent(recording: number, channel: string, timeUs: number): void
  /** A recording's gaze samples as they encode (`SampleBuffers.pack`), once. COLD PATH. */
  addSamples(recording: number, samples: Promise<PackedSamples>): void
  /**
   * Resolves once fewer than `SAMPLE_ENCODES_IN_FLIGHT` recordings are
   * encoding: a format awaits it before reading on, so the planes waiting to
   * deflate stay bounded however fast the file reads.
   */
  samplesRoom(): Promise<void>
  /**
   * The classification setting the files ask for (a Pro Lab project's gaze
   * filter): the study gets it as `DataType.classification` and every
   * eye-movement type its method writes; the engine classifies after load.
   * Without one, an import with gaze samples and no fixations gets I-VT
   * with the Fixation preset. COLD PATH, once.
   */
  useClassification(setting: Classifier): void
  /** Slow path: emit one segment as strings (archive formats). */
  addSegment(row: SegmentRow): void
  /** Emit one event-channel occurrence. */
  addEvent(event: EventContribution): void
  /**
   * Where a trial written through `addSegmentBytes` ends as the source
   * recorded it, ms from its time 0 (a trial's length): the recording ends
   * there, or at its last row where that is later. Without it, at its last
   * row. COLD PATH.
   */
  addTrialEnd(stimulus: string, participant: string, endMs: number): void
  /** Report a non-fatal issue (surfaced as a toast after the upload). */
  addWarning(message: string): void
  /**
   * Declare an AOI the file defines on a stimulus (decoded names), so it
   * exists with zero hits when nobody looked at it. COLD PATH (once per
   * declared AOI). A stimulus no segment names gets nothing.
   */
  declareAoi(stimulus: string, aoi: string): void
  /**
   * Record a persisted exclusion notice (decoded names + the pairing issues
   * behind the drop). Surfaced as a post-upload toast and in the metadata view.
   * Independent of dropping — a group with no emitted segments can still warrant
   * a notice.
   */
  recordExclusion(
    stimulus: string,
    participant: string,
    issues: DatasetExclusionIssue[]
  ): void
}

/**
 * Folds event contributions into a dataset being built: resolved by
 * `resolveEvents`, the occurrences become one new entry of the event store,
 * holding only the cells that change what counts. `placed` events (device
 * recordings) name their rows already. Returns the warning for the rows
 * that matched nothing, as `describeUnmatchedEvents` says it.
 */
export function mergeEvents(data: DataType, events: readonly EventContribution[], placed: readonly PlacedEvent[] = []): string[] {
  const { change, unmatched } = resolveEvents(data.stimuli, data.participants, data.channels, events)
  for (const e of placed) change.add(e.stimulus, change.part(e.channel, '#888888'), e.participant, e.startMs, 0)
  const cells = data.events.novel(change.cells())
  if (cells) {
    data.channels = data.channels.apply(change.patch)
    // The import read every recording it holds: a participant without an occurrence has none of these events.
    data.events = data.events.adding(cells, coversOf(data.evidence.recordings.map(r => r.participant)))
  }
  const skipped = describeUnmatchedEvents(unmatched)
  return skipped ? [skipped] : []
}

/**
 * The interval channels the declared marker pairs make: per stem that has
 * both a start and an end channel, an interval channel with its recipe,
 * planned as the event library plans them (`planIntervals`). The marker
 * channels stay. Returns the import record's lines: a pair whose name is
 * taken, a marker without its other half, and how many were made.
 */
export function declaredIntervals(data: DataType, markers: readonly SuffixPair[]): string[] {
  const channels = data.channels
  const names = Array.from(channels.order, item => channels.itemName[item])
  const drafts: IntervalDraft[] = []
  const lines: string[] = []
  for (const { startSuffix, endSuffix } of markers) {
    const { proposals, oneSided } = proposePairsBySuffix(names, startSuffix, endSuffix)
    drafts.push(...proposals)
    for (const name of oneSided) {
      const start = name.endsWith(startSuffix)
      const stem = name.slice(0, name.length - (start ? startSuffix : endSuffix).length)
      lines.push(`${name} has no ${stem}${start ? endSuffix : startSuffix}.`)
    }
  }
  const errors = draftNameErrors(channels, drafts)
  const made = drafts.filter((draft, i) => {
    if (errors[i] === null) return true
    const taken = channels.itemNamed(draft.name) !== NONE
    lines.push(`${draft.startName} and ${draft.endName} were not paired: ${taken ? `an event named ${draft.name} exists` : `another pair is named ${draft.name}`}.`)
    return false
  })
  if (made.length === 0) return lines
  const change = planIntervals(channels, data.intervalRecipes, made)
  if (!change.ok) return [...lines, `No lasting events were made from the start and end markers: ${change.reason}`]
  data.channels = channels.apply(change.patch)
  data.intervalRecipes = withRecipes(data.intervalRecipes, change.recipes)
  return [...lines, `${countText(made.length, 'lasting event')} found. Pick one at Start in a plot's Time range.`]
}

/**
 * The row of a lead-id library a name in the file refers to: the row of
 * that exact written name, else the one row of its name key, else the item
 * of that name (a lead-id item is a row; the data may have been renamed or
 * joined). Twins (rows one name apart only by case or surrounding spaces)
 * are told apart by the exact name; a name that fits several rows and none
 * exactly is no row.
 */
const rowOfName = (table: PartTable): ((name: string) => number | undefined) => {
  const exact = new Map<string, number>()
  const byKey = new Map<string, number>()
  const note = (map: Map<string, number>, name: string, row: number) => map.set(name, map.has(name) ? NONE : row)
  for (let row = 0; row < table.partIds; row++) {
    note(exact, writtenName(table.partName[row]), row)
    note(byKey, nameKey(table.partName[row]), row)
  }
  return name => {
    const row = exact.get(writtenName(name)) ?? byKey.get(nameKey(name)) ?? table.itemNamed(name)
    return row === NONE ? undefined : row
  }
}

/**
 * Imported events added to a dataset's channels, without changing them: each
 * channel name is one imported channel part, study-wide (an existing part of
 * that name is reused); a new part counts for the item of its name, or a new
 * item named like it. The occurrences are cells of one import (`cells`),
 * which becomes an entry of the event store with `patch` (`events.put`).
 */
export class ChannelChange {
  readonly #channels: PartTable
  readonly #participants: number
  readonly #items: { id: number; rec: { name: string; color: string } }[] = []
  readonly #parts: { id: number; rec: { kind: number; name: string; item: number } }[] = []
  readonly #order: number[]
  readonly #newItems = new Map<string, number>()
  readonly #partOf = new Map<string, number>()
  readonly #cells = new EventCellsBuilder()

  constructor(channels: PartTable, participants: number) {
    this.#channels = channels
    this.#participants = participants
    this.#order = Array.from(channels.order)
  }

  /** The imported part named `raw`, made (with its item, in `color`) when there is none. */
  part(raw: string, color: string): number {
    const name = writtenName(raw)
    const known = this.#partOf.get(name)
    if (known !== undefined) return known
    const channels = this.#channels
    let id = channels.partNamed(CHANNEL_IMPORTED, name)
    if (id === NONE) {
      let item = channels.itemNamed(name)
      if (item === NONE) item = this.#newItems.get(nameKey(name)) ?? NONE
      if (item === NONE) {
        item = channels.itemIds + this.#items.length
        this.#newItems.set(nameKey(name), item)
        this.#items.push({ id: item, rec: { name, color } })
        this.#order.push(item)
      }
      id = channels.partIds + this.#parts.length
      this.#parts.push({ id, rec: { kind: CHANNEL_IMPORTED, name, item } })
    }
    this.#partOf.set(name, id)
    return id
  }

  /** One occurrence of `part` for a participant row, or for every participant row (`participant` -1). */
  add(stimulus: number, part: number, participant: number, start: number, duration: number): void {
    if (participant >= 0) this.#cells.add(stimulus, part, participant, start, duration)
    else for (let p = 0; p < this.#participants; p++) this.#cells.add(stimulus, part, p, start, duration)
  }

  get patch(): PartPatch {
    return this.#items.length > 0 || this.#parts.length > 0 ? { items: this.#items, order: Uint32Array.from(this.#order), parts: this.#parts } : {}
  }

  /** The occurrences added, as the cells of one import. */
  cells(): EventCells {
    return this.#cells.build()
  }
}

/** Rows that matched no stimulus or participant: counted and named, so they are reported, never dropped silently. */
export interface UnmatchedEventRows {
  rows: number
  /** Unknown stimulus names, unique, in file order. */
  stimuli: string[]
  /** Unknown participant names, unique, in file order. */
  participants: string[]
}

/** The one report of unmatched rows, null when every row matched: 'Skipped 3 event rows with no loaded stimulus "A" or participant "P9".' */
export function describeUnmatchedEvents({ rows, stimuli, participants }: UnmatchedEventRows): string | null {
  if (rows === 0) return null
  const quoted = (names: string[]) => listNames(names.map(name => `"${name}"`))
  const named = [stimuli.length > 0 && `stimulus ${quoted(stimuli)}`, participants.length > 0 && `participant ${quoted(participants)}`].filter(Boolean)
  return `Skipped ${countText(rows, 'event row')} with no loaded ${named.join(' or ')}.`
}

/**
 * THE event resolution rule, for a dataset being built and a loaded one:
 * stimuli and participants by `rowOfName`, `participant: '*'` for every
 * participant row. Each channel name is one imported channel part (see
 * `ChannelChange.part`), coloured, when new, like the AOI of its name when
 * `aois` are given, else as the event says, else grey. Resolves into
 * `change` and `unmatched` when given (several files, one import).
 */
export function resolveEvents(
  stimuli: PartTable,
  participants: PartTable,
  channels: PartTable,
  events: readonly EventContribution[],
  {
    aois,
    change = new ChannelChange(channels, participants.partIds),
    unmatched = { rows: 0, stimuli: [], participants: [] },
  }: { aois?: AoiTable; change?: ChannelChange; unmatched?: UnmatchedEventRows } = {}
): { change: ChannelChange; unmatched: UnmatchedEventRows } {
  const stimulusRow = rowOfName(stimuli)
  const participantRow = rowOfName(participants)
  const skip = (names: string[], name: string) => {
    unmatched.rows++
    if (!names.includes(name)) names.push(name)
  }
  for (const event of events) {
    const s = stimulusRow(event.stimulus)
    if (s === undefined) {
      skip(unmatched.stimuli, event.stimulus)
      continue
    }
    const p = event.participant === '*' ? -1 : participantRow(event.participant)
    if (p === undefined) {
      skip(unmatched.participants, event.participant)
      continue
    }
    const color = (aois && aoiColourOfName(aois, event.channel)) ?? event.color ?? '#888888'
    change.add(s, change.part(event.channel, color), p, event.start, event.duration)
  }
  return { change, unmatched }
}

/** A dataset with no stimuli, participants or segments; fresh objects per call. */
export function blankDataset(): DataType {
  return {
    isOrdinalOnly: false,
    stimuli: PartTable.empty(),
    participants: PartTable.empty(),
    participantsVariables: NO_COLUMNS,
    participantsSelections: [],
    stimuliSelections: [],
    categoriesSelections: [],
    eventsSelections: [],
    metricInstances: [],
    categories: PartTable.empty(),
    channels: PartTable.empty(),
    intervalRecipes: NO_RECIPES,
    classification: null,
    noAoiTreatment: { ...DEFAULT_NO_AOI_TREATMENT },
    aois: AoiTable.empty(),
    evidence: emptyEvidence(),
    events: EventStore.empty(),
    media: MediaTable.empty(),
  }
}
