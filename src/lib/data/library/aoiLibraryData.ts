import type { KitSelection, ListLibraryData } from '$lib/prepare/kit/libraryData'
import { FixationTable } from '$lib/data/library/fixationTable'
import type {
  AoiNumbers,
  AoiRowNumbers,
  Effect,
  Focus,
  LibraryPart,
  LibraryAoi,
  LibraryCommand,
  LibraryStimulus,
  NumbersScope,
  OutlineEdit,
  Outcome,
  PlanCommand,
  ScreenParticipant,
  StimulusHits,
  StimulusId,
} from '$lib/prepare/aoi-library/libraryData'
import { AOI_WORDS, aoiJoinNote, AoiRows, EffectBuilder, planCommand, type Plan } from '$lib/data/library/commands'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { Track } from '$lib/data/hits/types'
import { DEFAULT_NO_AOI_TREATMENT, type StoredSelection } from '$lib/data/types'
import type { AoiCommand, WorkspaceCommand } from '$lib/workspace/commands/types'
import { defaultColor } from '$lib/data/library/format'
import { renameByPattern } from '$lib/data/library/namedItems'
import { REFUSE } from '$lib/data/library/words'
import { NONE, nameKey, writtenName } from '$lib/data/parts/table'
import { SOURCE_ACCEPTED_UNSEEN, SOURCE_ACCEPTED_VIEWED, changeOf, retimed, sameTrack, shownSpans } from '$lib/data/aois/outlines'
import { screenLanes, type ScreenLane } from '$lib/data/library/ownScreens'
import { AOIS_READ_ONLY, joinIntents, planAoi, type AoiPlan, type AoiPutEntry, type PartRef, type TrackPut } from '$lib/data/aois/plan'
import { PART_DRAWN, PART_FILE } from '$lib/data/aois/table'
import { mediumRange, pairOutlines } from '$lib/data/aois/tracks'
import { eachFixation, hitOf, indexAfter } from '$lib/data/aois/reach'
import type { CellBlock } from '$lib/data/hits/cellBlock'
import { countsIn, MISSING, OUTSIDE, RowHits, type ItemSlots } from '$lib/data/hits/rowHits'
import { US_PER_MS } from '$lib/data/evidence/store'
import { LoggedLibraryData, type LibraryBus, type StepFocus, type StepLibrary } from '$lib/data/library/stepLog'
import { gazeToMediumX, gazeToMediumY, type MediumTransform } from '$lib/data/media/stimulusMedia'
import { SHARED, hasExtent, transformOf, type ShownMedium } from '$lib/data/media/table'
import { ownMedium } from '$lib/data/media/mediaChange'
import { stimulusMedium } from '$lib/data/engine/selectors/entitySelectors'
import { getEventChannels } from '$lib/data/engine/selectors/eventDataSelectors'
import { ASSUMED_FRAME_DURATION_US } from '$lib/data/hits/outlineTracks'

/** A Prepare source: the bus raises no toast of its own for it, the library decides (words.ts NOTICE). */
const SOURCE = 'prepare.aoiLibrary'
const NOT_APPLIED = REFUSE.notApplied

/** A change the library refuses while making its steps, in words said as they are. */
class Refusal extends Error {}

/** The rows of one numbers table being summed. */
interface Tally {
  fixations: number
  participants: Set<number>
  stimuli: Set<number>
}

const tally = (): Tally => ({ fixations: 0, participants: new Set(), stimuli: new Set() })

/** What a stimulus without fixations to draw shows. */
const NO_FIXATIONS = new FixationTable()

/**
 * One stimulus's fixations as the dots read them, for one version: per cell
 * with fixations (participant order), its range into `fixationIndex`, its
 * first row, and its longest fixation, the farthest before a window a
 * fixation the window shows can start.
 */
interface DotCells {
  version: number
  stimulus: StimulusId
  video: boolean
  transform: MediumTransform
  remap: ItemSlots
  /** Per AOI in catalog order, 1 when it keeps others. */
  isCategory: Uint8Array
  /** Cells with fixations: the first `count` entries of the arrays below. */
  count: number
  participant: Uint32Array
  first: Uint32Array
  end: Uint32Array
  rowStart: Uint32Array
  longestUs: Float64Array
  /** Every dot and the AOI in front it was filled for, on an unwindowed read. */
  all: { table: FixationTable; front: number } | null
}

/** Whether a block row hits an item `wanted` says yes to. */
function rowHas(block: CellBlock, row: number, wanted: (item: number) => boolean): boolean {
  for (let e = block.rowOffsets[row]; e < block.rowOffsets[row + 1]; e++) if (wanted(block.entryItem[e])) return true
  return false
}

/**
 * The AOI library's data contract on the new core: it reads the catalog,
 * the name maps, the outlines and the hit index of the engine, and changes
 * them only through workspace commands, one undo step per call.
 *
 * Numbers are over fixations. A fixation's time in an AOI is its hit
 * interval there; the rest of it is No AOI, unless the whole fixation is
 * off the medium (Outside) or cannot be judged by an outline (Not mapped).
 * Shares are over observed time: AOI rows (when they do not overlap), No
 * AOI and Outside sum to 1; Not mapped stays out of the base.
 */
export class AoiLibraryData extends LoggedLibraryData<Focus> implements ListLibraryData<LibraryAoi, LibraryCommand, Outcome, Focus> {
  private readonly rows = new AoiRows()
  /** The AOI list as built for one version: every read of a change shares it. */
  #items: { version: number; items: readonly LibraryAoi[] } | null = null
  /** Each AOI's hits per stimulus, as built for one version. */
  #hits: { version: number; byAoi: Map<string, ReadonlyMap<StimulusId, StimulusHits>> } | null = null

  constructor(
    private readonly engine: DataEngine,
    bus: LibraryBus
  ) {
    super(bus)
  }

  readonly library: StepLibrary = 'aois'

  /** A step lands on a screen of this library (a row id is another library's). */
  focusOf(focus: StepFocus): Focus | null {
    return typeof focus === 'number' ? null : focus
  }

  /** The history, the derived hits, the media, the dataset and the screen in view. */
  protected versionKey(key: unknown[]): void {
    key.push(this.bus.history.head, this.engine.hitEpoch.version, this.engine.cells, this.engine.files.version, this.engine.mediaVersion, this.engine.metadata, this.viewing())
  }

  // ── The screen in view ───────────────────────────────────────────────────

  /**
   * Whose own screen is in view on a stimulus that shows each participant's
   * own video: the library's choice (its UI sets this). Null, or a
   * participant without a screen there: the first participant who has one.
   */
  viewing: () => number | null = () => null

  /** The participants with a screen of their own on a stimulus, in study order; empty where it shows one screen for everyone. */
  screens(stimulus: StimulusId): ScreenParticipant[] {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    if (!meta || !cells) return []
    const out: ScreenParticipant[] = []
    for (const p of meta.participants.order) {
      const m = ownMedium(meta.media, cells, stimulus, p)
      if (m === NONE) continue
      const file = meta.media.fileOf(m)
      out.push({ participant: p, name: meta.participants.itemName[p] ?? '', video: file !== NONE && this.engine.files.getBlob(file) !== null })
    }
    return out
  }

  /** The participant whose own screen is in view on a stimulus; null where it shows one screen for everyone. */
  viewedOn(stimulus: StimulusId): number | null {
    const screens = this.screens(stimulus)
    if (screens.length === 0) return null
    const want = this.viewing()
    if (want !== null && screens.some(s => s.participant === want)) return want
    // Else the first one with a video to see.
    return (screens.find(s => s.video) ?? screens[0]).participant
  }

  /** The medium a stimulus's stage shows and its outlines are drawn on: the screen in view. NONE without one. */
  private screenMedium(stimulus: StimulusId): number {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    if (!meta) return NONE
    const p = this.viewedOn(stimulus)
    return p !== null && cells ? ownMedium(meta.media, cells, stimulus, p) : meta.media.mediumAt(stimulus, SHARED)
  }

  /** The screen in view as it shows: its file, size, placement and start. */
  private screen(stimulus: StimulusId): ShownMedium | null {
    const meta = this.engine.metadata
    if (!meta) return null
    const p = this.viewedOn(stimulus)
    if (p === null) return stimulusMedium(this.engine, stimulus)
    const cells = this.engine.cells
    return cells ? cells.shown(meta.media, stimulus, p) : null
  }

  private get meta() {
    const meta = this.engine.metadata
    if (!meta) throw new Error('No data loaded')
    return meta
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  stimuli(): readonly LibraryStimulus[] {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    if (!meta) return []
    return Array.from(meta.stimuli.order, id => {
      // The screen in view: its file fills the outline space; a video plays from its start.
      const m = this.screen(id)
      return {
        id,
        name: meta.stimuli.itemName[id] ?? '',
        media:
          m?.kind && hasExtent(m)
            ? {
                kind: m.kind,
                width: m.width,
                height: m.height,
                ...(m.lengthUs > 0 ? { durationUs: m.lengthUs } : {}),
                ...(m.timed ? { startUs: m.startUs, frameDurationUs: m.frameUs > 0 ? m.frameUs : ASSUMED_FRAME_DURATION_US } : {}),
              }
            : null,
        hasGazePositions: cells !== null && this.hasPoints(id),
      }
    })
  }

  /** Whether any fixation on the stimulus carries a gaze point. */
  private hasPoints(stimulus: number): boolean {
    const cells = this.engine.cells
    if (!cells?.x || !cells.y) return false
    const x = cells.x
    for (const p of cells.participantItems) {
      const { startIndex, endIndex } = cells.fixationRange(stimulus, p)
      for (let k = startIndex; k < endIndex; k++) if (!Number.isNaN(x[cells.fixationIndex[k]])) return true
    }
    return false
  }

  readonly words = AOI_WORDS
  /** An AOI can count other AOIs (Join, Keep them as AOIs too). */
  override readonly keepsParts = true

  /** No AOI is locked: every one can be renamed and joined. */
  lockedReason(): string | null {
    return null
  }

  joinNote(ids: readonly number[], into: number): string | null {
    return aoiJoinNote(this.items(), ids, into)
  }

  items(): readonly LibraryAoi[] {
    const version = this.version
    if (this.#items?.version === version) return this.#items.items
    const items = this.buildItems()
    this.#items = { version, items }
    return items
  }

  private buildItems(): readonly LibraryAoi[] {
    const meta = this.engine.metadata
    if (!meta) return []
    const index = this.index()
    const table = meta.aois
    return this.rows.items(table.list.map(entry => {
      const on = (id: number) => index.on.get(id) ?? new Set<number>()
      const keeps = Array.from(table.keepsOf(entry.id))
      // An AOI that counts others is also on their stimuli.
      const stimuli = new Set([entry.id, ...keeps].flatMap(id => [...on(id)]))
      return {
        name: entry.name,
        color: entry.color,
        countBy: entry.countBy,
        stimuli: [...stimuli].sort((a, b) => a - b),
        outlined: [...(index.outlined.get(entry.id) ?? [])].sort((a, b) => a - b),
        hasFileHits: (index.fileHits.get(entry.id)?.size ?? 0) > 0,
        keeps: entry.keeps,
      }
    }))
  }

  /** What every read of one version shares: per AOI, the stimuli it is on, has outlines on and has file hits on. */
  #index: { version: number; on: Map<number, Set<number>>; outlined: Map<number, Set<number>>; fileHits: Map<number, Set<number>> } | null = null

  private index() {
    const version = this.version
    if (this.#index?.version === version) return this.#index
    const on = new Map<number, Set<number>>()
    const outlined = new Map<number, Set<number>>()
    const fileHits = new Map<number, Set<number>>()
    const add = (map: Map<number, Set<number>>, aoi: number, s: number) => {
      if (aoi === NONE) return
      const set = map.get(aoi) ?? new Set<number>()
      set.add(s)
      map.set(aoi, set)
    }
    const meta = this.engine.metadata
    const evidence = this.engine.evidence
    if (meta) {
      const { parts, tracks } = meta.aois
      for (const [s, list] of this.declared()) for (const p of list) add(on, parts.itemOf(s, p), s)
      for (const { medium, part } of tracks) {
        const s = this.stimulusOfMedium(medium)
        if (s === NONE) continue
        const aoi = parts.itemOf(s, part)
        add(on, aoi, s)
        add(outlined, aoi, s)
      }
      if (evidence) {
        const labelParts = evidence.importRecords.map(r => (r.labels ?? []).map(l => parts.partNamed(PART_FILE, l)))
        const { given } = evidence
        evidence.givenSources.forEach((source, k) => {
          const recording = evidence.recordings[source.recording]
          const map = source.importRecord === null ? undefined : labelParts[source.importRecord]
          if (!recording || !map) return
          for (let j = given.rowStart[k]; j < given.rowStart[k + 1]; j++) {
            const t = given.startUs[j]
            const section = recording.sections.length === 1 ? recording.sections[0] : recording.sections.find(x => t >= x.startUs && t < x.endUs)
            const part = map[given.label[j]]
            const item = section ? meta.stimuli.partItem[section.stimulus] : undefined
            if (item !== undefined && part !== undefined && part !== NONE) add(fileHits, parts.itemOf(item, part), item)
          }
        })
      }
    }
    this.#index = { version, on, outlined, fileHits }
    return this.#index
  }

  /** Per stimulus (its item: joined rows are one), the file parts its imports declared there, each once. */
  private declared(): Map<number, number[]> {
    const out = new Map<number, number[]>()
    const meta = this.engine.metadata
    const evidence = this.engine.evidence
    if (!meta || !evidence) return out
    for (const record of evidence.importRecords) {
      const labels = record.labels ?? []
      const pairs = record.declared ?? []
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const part = meta.aois.parts.partNamed(PART_FILE, labels[pairs[i]] ?? '')
        const item = meta.stimuli.partItem[pairs[i + 1]]
        if (item === undefined) continue
        const list = out.get(item) ?? []
        if (part !== NONE && !list.includes(part)) list.push(part)
        out.set(item, list)
      }
    }
    return out
  }

  private id(aoi: string): number {
    return this.engine.metadata?.aois.parts.itemNamed(aoi) ?? NONE
  }

  /** The AOI's hits per stimulus, by the file's marks and by its outlines. Stimuli with neither are absent. */
  hitsOn(aoi: string): ReadonlyMap<StimulusId, StimulusHits> {
    const version = this.version
    if (this.#hits?.version !== version) this.#hits = { version, byAoi: new Map() }
    const cached = this.#hits.byAoi.get(aoi)
    if (cached) return cached
    const id = this.id(aoi)
    const index = this.index()
    const file = index.fileHits.get(id) ?? new Set<number>()
    const outline = new Set([...(index.outlined.get(id) ?? [])].filter(s => this.insideCounts(s, aoi).some(n => n > 0)))
    const hits = new Map<StimulusId, StimulusHits>()
    for (const s of [...new Set([...file, ...outline])].sort((a, b) => a - b)) hits.set(s, { file: file.has(s), outline: outline.has(s) })
    this.#hits.byAoi.set(aoi, hits)
    return hits
  }

  numbers(scope: NumbersScope): {
    aois: ReadonlyMap<string, AoiRowNumbers>
    noAoi: AoiNumbers
    outside: AoiNumbers | null
    /** Fixations without a gaze position on a stimulus with a picture: null when there are none. */
    noGaze: AoiNumbers | null
    /** Every fixation of the scope, each once (the list's total row). */
    total: number
    /** Every participant in the dataset: the base of the list's "14 of 15 people". */
    roster: number
  } {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    const hits = this.engine.hits
    const list = meta?.aois.list ?? []
    const perAoi = list.map(tally)
    const noAoi = tally()
    const outside = tally()
    const notMapped = tally()
    // Fixations two AOIs share (RowHits.pairs), by lower slot × AOI count + higher slot.
    const shared = new Map<number, number>()
    let outsideKnown = false
    let total = 0
    if (meta && cells && hits) {
      const order = Array.from(meta.stimuli.order)
      const stimuli = scope === null ? order : typeof scope === 'number' ? [scope] : order.filter(s => s !== scope.except)
      const rowHits = new RowHits()
      for (const s of stimuli) {
        if (hits.outsideKnown(s)) outsideKnown = true
        const remap = hits.remap(s)
        for (const p of cells.participantItems) {
          const { startIndex, endIndex } = cells.fixationRange(s, p)
          if (endIndex <= startIndex) continue
          const block = hits.block(s, p)
          const r0 = cells.rowStart(s, p)
          for (let k = startIndex; k < endIndex; k++) {
            const row = cells.fixationIndex[k]
            total++
            const t0 = cells.startMs[row]
            const t1 = cells.endMs[row]
            rowHits.resolve(block, row - r0, remap, t0, t1, t0, t1)
            // A fixation counts in each AOI it is in; one in none counts by its label.
            if (rowHits.count === 0) {
              add(rowHits.label === MISSING ? notMapped : rowHits.label === OUTSIDE ? outside : noAoi, p, s)
              continue
            }
            for (let j = 0; j < rowHits.count; j++) add(perAoi[rowHits.slots[j]], p, s)
            const pairs = rowHits.pairs
            for (let j = 0; j < pairs.length; j += 2) {
              const key = pairs[j] * list.length + pairs[j + 1]
              shared.set(key, (shared.get(key) ?? 0) + 1)
            }
          }
        }
      }
    }
    const row = (t: Tally): AoiNumbers => ({ fixations: t.fixations, participants: t.participants.size, stimuli: t.stimuli.size })
    const shares = list.map((): { name: string; fixations: number }[] => [])
    for (const [key, fixations] of shared) {
      const a = Math.floor(key / list.length)
      const b = key % list.length
      shares[a].push({ name: list[b].name, fixations })
      shares[b].push({ name: list[a].name, fixations })
    }
    const top = (s: { name: string; fixations: number }[]) => s.sort((x, y) => y.fixations - x.fixations || x.name.localeCompare(y.name)).slice(0, 3)
    return {
      aois: new Map(list.map((entry, i) => [entry.name, { ...row(perAoi[i]), shares: top(shares[i]) }])),
      noAoi: row(noAoi),
      outside: outsideKnown ? row(outside) : null,
      noGaze: notMapped.fixations > 0 ? row(notMapped) : null,
      total,
      roster: meta?.participants.order.length ?? 0,
    }
  }

  /** Names in the file that count for this AOI, per stimulus. */
  fileNames(aoi: string): ReadonlyMap<StimulusId, readonly string[]> {
    const meta = this.engine.metadata
    const id = this.id(aoi)
    const out = new Map<StimulusId, string[]>()
    if (!meta || id === NONE) return out
    const { parts } = meta.aois
    for (const [s, list] of this.declared()) {
      const names = list.flatMap(p => (parts.itemOf(s, p) === id ? [parts.partName[p]] : []))
      if (names.length > 0) out.set(s, names)
    }
    return out
  }

  /** The live parts that count for `aoi` study-wide (null: file parts that count for none), named `name` when given. */
  private partsIn(aoi: string | null, name: string | null = null): number[] {
    const meta = this.engine.metadata
    if (!meta) return []
    const { parts } = meta.aois
    const id = aoi === null ? NONE : this.id(aoi)
    if (aoi !== null && id === NONE) return []
    return parts.partsOf(id).filter(p => (aoi !== null || parts.partKind[p] === PART_FILE) && (name === null || parts.partName[p] === name))
  }

  /** The names of the AOI's parts, each once. */
  partNames(aoi: string): readonly string[] {
    return [...new Set(this.partsIn(aoi).map(p => this.meta.aois.parts.partName[p]))]
  }

  /** Every name the AOI is made from (null: the names in the file that count for no AOI), with what each brings. */
  parts(aoi: string | null): readonly LibraryPart[] {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    const hits = this.engine.hits
    if (!meta) return []
    const { parts, tracks } = meta.aois
    const declared = this.declared()
    const slot = aoi === null ? -1 : (meta.aois.parts.slotOf[this.id(aoi)] ?? -1)
    const byName = new Map<string, LibraryPart & { ids: Set<number>; on: Set<number> }>()
    for (const p of this.partsIn(aoi)) {
      const name = parts.partName[p]
      const row = byName.get(name) ?? { name, file: false, drawn: false, stimuli: 0, fixations: 0, outlines: 0, ids: new Set<number>(), on: new Set<number>() }
      row.ids.add(p)
      if (parts.partKind[p] === PART_FILE) {
        row.file = true
        for (const [s, list] of declared) if (list.includes(p)) row.on.add(s)
      } else {
        row.drawn = true
        for (const { medium, part } of tracks) {
          const s = part === p ? this.stimulusOfMedium(medium) : NONE
          if (s === NONE) continue
          row.outlines++
          row.on.add(s)
        }
      }
      byName.set(name, row)
    }
    // The AOI's fixations each name brings: a row that hits one of its parts, counted in the AOI.
    if (cells && hits) {
      for (const row of byName.values()) {
        for (const s of row.on) {
          const remap = hits.remap(s)
          for (const p of cells.participantItems) {
            const block = hits.block(s, p)
            if (!block) continue
            const { startIndex, endIndex } = cells.fixationRange(s, p)
            const r0 = cells.rowStart(s, p)
            for (let k = startIndex; k < endIndex; k++) {
              const r = cells.fixationIndex[k] - r0
              if (rowHas(block, r, item => row.ids.has(item) && (slot < 0 || countsIn(remap, item, slot)))) row.fixations++
            }
          }
        }
      }
    }
    return [...byName.values()].map(({ ids: _ids, on, ...row }) => ({ ...row, stimuli: on.size }))
  }

  /** The eye-tracking software that made the imported file ("Tobii"), or null when unknown. */
  importedFrom(): string | null {
    const records = this.engine.evidence?.importRecords ?? []
    for (let i = records.length - 1; i >= 0; i--) {
      const software = records[i].software
      if (software) return software
    }
    return null
  }

  /**
   * The outlines of `aoi` on a stimulus, by part id, each part's in its
   * order: the drawn part each belongs to and its position among that
   * part's outlines there. The stored outlines themselves, never copied.
   */
  private owned(stimulus: StimulusId, aoi: string): { part: number; index: number; outline: Track }[] {
    return this.ownedOn(this.screenMedium(stimulus), stimulus, aoi)
  }

  /** {@link owned} on one medium of the stimulus (a participant's own screen). */
  private ownedOn(medium: number, stimulus: StimulusId, aoi: string): { part: number; index: number; outline: Track }[] {
    const meta = this.engine.metadata
    const id = this.id(aoi)
    if (!meta || id === NONE || medium === NONE) return []
    const { parts, tracks } = meta.aois
    const [t0, t1] = mediumRange(tracks, medium)
    const out: { part: number; index: number; outline: Track }[] = []
    let index = 0
    for (let i = t0; i < t1; i++) {
      const { part, outline } = tracks[i]
      index = i > t0 && tracks[i - 1].part === part ? index + 1 : 0
      if (parts.itemOf(stimulus, part) === id) out.push({ part, index, outline })
    }
    return out
  }

  /** The AOI's outlines on a stimulus, as stored (read them through `aois/outlines`; never copied). */
  outlines(stimulus: StimulusId, aoi: string): readonly Track[] {
    return this.owned(stimulus, aoi).map(o => o.outline)
  }

  /** A participant's own medium on a stimulus, or NONE. */
  private ownOf(stimulus: StimulusId, participant: number): number {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    return meta && cells ? ownMedium(meta.media, cells, stimulus, participant) : NONE
  }

  /** The AOI's outlines on a participant's own video of the stimulus. */
  screenOutlines(stimulus: StimulusId, participant: number, aoi: string): readonly Track[] {
    return this.ownedOn(this.ownOf(stimulus, participant), stimulus, aoi).map(o => o.outline)
  }

  /** Every participant's own video of the stimulus, one lane each, problems first; with `aoi`, when it is shown on each and whether its copies wait for a look. */
  lanes(stimulus: StimulusId, aoi: string | null): readonly ScreenLane[] {
    const meta = this.engine.metadata
    const lanes = screenLanes(this.engine, stimulus)
    if (!meta || aoi === null) return lanes
    return lanes.map(lane => {
      const outlines = this.screenOutlines(stimulus, lane.participant, aoi)
      const from = (lane.video?.start ?? lane.start) * US_PER_MS
      const to = (lane.video?.end ?? lane.end) * US_PER_MS
      const spans: number[] = []
      for (const t of outlines) {
        const shown = shownSpans(t.hidden)
        for (let i = 0; i < shown.length; i += 2) {
          const a = Math.max(from, shown[i])
          const b = Math.min(to, shown[i + 1])
          if (b > a) spans.push(a / US_PER_MS, b / US_PER_MS)
        }
      }
      const unchecked = outlines.some(t => t.source.includes(SOURCE_ACCEPTED_UNSEEN))
      return { ...lane, shown: mergedSpans(spans), outlines: outlines.length, unchecked }
    })
  }

  /**
   * Outline `part` of the AOI on participant `from`'s video as it lands on
   * participant `to`'s: its times through each video's start (a time on
   * the source video is the same frame at the target video's start plus its
   * time since the source's), every key copied and not checked.
   */
  private copyOnto(stimulus: StimulusId, aoi: string, from: number, part: number, to: number): Track | null {
    const source = this.screenOutlines(stimulus, from, aoi)[part]
    if (!source) return null
    const start = (p: number) => this.engine.metadata?.media.mediumRecord(this.ownOf(stimulus, p))?.startUs ?? 0
    return retimed(source, start(to) - start(from), SOURCE_ACCEPTED_UNSEEN)
  }

  /** Of `to`, the participants a copy of outline `part` of the AOI on `from`'s video would change: those that have the same outline already do not gain it. */
  peopleGains(stimulus: StimulusId, aoi: string, from: number, part: number, to: readonly number[]): number[] {
    return to.filter(p => {
      const copy = this.copyOnto(stimulus, aoi, from, part, p)
      return copy !== null && !this.screenOutlines(stimulus, p, aoi).some(o => sameTrack(o, copy))
    })
  }

  /** A participant's clicks on the stimulus (the point events of channels named for clicks), µs on the cell clock, in time order: moments where a screen may change. */
  clicks(stimulus: StimulusId, participant: number): number[] {
    if (!this.engine.events || !this.engine.metadata) return []
    const out: number[] = []
    for (const channel of getEventChannels(this.engine, stimulus)) {
      if (!/click/iu.test(channel.name)) continue
      const occurrences = this.engine.events.occurrences(stimulus, channel.id, participant)
      for (let i = 0; i < occurrences.length; i += 2) out.push(occurrences[i] * US_PER_MS)
    }
    return out.sort((a, b) => a - b)
  }

  /** The AOIs with keys copied and not checked on a participant's own video of the stimulus, in study order. */
  unchecked(stimulus: StimulusId, participant: number): readonly string[] {
    const meta = this.engine.metadata
    const m = this.ownOf(stimulus, participant)
    if (!meta || m === NONE) return []
    const { parts, tracks } = meta.aois
    const [t0, t1] = mediumRange(tracks, m)
    const ids = new Set<number>()
    for (let i = t0; i < t1; i++) if (tracks[i].outline.source.includes(SOURCE_ACCEPTED_UNSEEN)) ids.add(parts.itemOf(stimulus, tracks[i].part))
    return meta.aois.list.filter(entry => ids.has(meta.aois.parts.itemNamed(entry.name))).map(entry => entry.name)
  }

  /**
   * Fixations with a gaze point, in medium pixels. A window is on the cell
   * clock, as outline keys are.
   *
   * Unwindowed, the table is filled once per version and stimulus. Windowed
   * on a video (each played frame), only the fixations near the window are
   * read. A fixation several AOIs count is that of the first of them in the
   * catalog, or of `front` (its index there) where that is one of them. Each kind has two tables that take turns, so every fill hands its
   * reader a new table while the columns are reused: a table holds until
   * the second fill of its kind after it.
   */
  fixations(stimulus: StimulusId, fromUs?: number, toUs?: number, front = -1): FixationTable {
    const on = this.dotCells(stimulus)
    if (!on) return NO_FIXATIONS
    if (!on.video || fromUs === undefined || toUs === undefined) {
      if (on.all?.front !== front) on.all = { table: this.allDots(on, front, this.#alls[(this.#all ^= 1)]), front }
      return on.all.table
    }
    return this.windowDots(on, fromUs, toUs, front, this.#frames[(this.#frame ^= 1)])
  }

  /** What dots read on one stimulus, built once per version and stimulus. */
  #dotCells: DotCells | null = null
  /** The tables of every dot and of windowed dots, two of each taking turns. */
  readonly #alls = [new FixationTable(), new FixationTable()]
  #all = 0
  readonly #frames = [new FixationTable(), new FixationTable()]
  #frame = 0
  readonly #rowHits = new RowHits()

  private dotCells(stimulus: StimulusId): DotCells | null {
    const version = this.version
    const cached = this.#dotCells
    if (cached?.version === version && cached.stimulus === stimulus) return cached
    const meta = this.engine.metadata
    const cells = this.engine.cells
    const hits = this.engine.hits
    if (!meta || !cells?.x || !cells.y || !hits) return null
    const medium = this.screen(stimulus)
    // On a participant's own video, only their fixations.
    const viewed = this.viewedOn(stimulus)
    const P = cells.participantCount
    const participant = new Uint32Array(P)
    const first = new Uint32Array(P)
    const end = new Uint32Array(P)
    const rowStart = new Uint32Array(P)
    const longestUs = new Float64Array(P)
    let n = 0
    for (const p of cells.participantItems) {
      if (viewed !== null && p !== viewed) continue
      const { startIndex, endIndex } = cells.fixationRange(stimulus, p)
      if (endIndex <= startIndex) continue
      let longest = 0
      for (let k = startIndex; k < endIndex; k++) {
        const row = cells.fixationIndex[k]
        longest = Math.max(longest, (cells.endMs[row] - cells.startMs[row]) * US_PER_MS)
      }
      participant[n] = p
      first[n] = startIndex
      end[n] = endIndex
      rowStart[n] = cells.rowStart(stimulus, p)
      longestUs[n++] = longest
    }
    const built: DotCells = {
      version,
      stimulus,
      video: medium?.kind === 'video',
      transform: transformOf(medium),
      remap: hits.remap(stimulus),
      // A dot takes its own AOI's colour, not that of an AOI that keeps it.
      isCategory: Uint8Array.from(meta.aois.list, entry => (entry.keeps.length > 0 ? 1 : 0)),
      count: n,
      participant,
      first,
      end,
      rowStart,
      longestUs,
      all: null,
    }
    this.#dotCells = built
    return built
  }

  /** Every fixation with a gaze point, its AOI at its midpoint. */
  private allDots(on: DotCells, front: number, out: FixationTable): FixationTable {
    out.count = 0
    const cells = this.engine.cells
    if (!cells?.x || !cells.y) return out
    const { fixationIndex, x, y } = cells
    for (let i = 0; i < on.count; i++) {
      for (let k = on.first[i]; k < on.end[i]; k++) {
        const row = fixationIndex[k]
        if (Number.isNaN(x[row]) || Number.isNaN(y[row])) continue
        this.addDot(out, on, i, row, -Infinity, Infinity, front)
      }
    }
    return out
  }

  /**
   * The fixations overlapping [fromUs, toUs), their AOI at the midpoint of
   * what is shown. Per participant, the first fixation that can reach the
   * window is found by its start (rows are in start order; none lasts longer
   * than the participant's longest), and the read stops at the window's end.
   */
  private windowDots(on: DotCells, fromUs: number, toUs: number, front: number, out: FixationTable): FixationTable {
    out.count = 0
    const cells = this.engine.cells
    if (!cells?.x || !cells.y) return out
    const { fixationIndex, startMs, endMs, x, y } = cells
    for (let i = 0; i < on.count; i++) {
      // One microsecond of slack keeps the bound safe from rounding.
      const earliestUs = fromUs - on.longestUs[i] - 1
      let lo = on.first[i]
      let hi = on.end[i]
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (startMs[fixationIndex[mid]] * US_PER_MS < earliestUs) lo = mid + 1
        else hi = mid
      }
      for (let k = lo; k < on.end[i]; k++) {
        const row = fixationIndex[k]
        if (startMs[row] * US_PER_MS >= toUs) break
        if (Number.isNaN(x[row]) || Number.isNaN(y[row])) continue
        if (endMs[row] * US_PER_MS <= fromUs) continue
        this.addDot(out, on, i, row, fromUs, toUs, front)
      }
    }
    return out
  }

  /**
   * Adds fixation `row` of the stimulus's `i`th cell to `out`: its place and
   * the AOI it counts in at the midpoint of what [fromUs, toUs) shows of it
   * (-1 No AOI, -2 Outside).
   */
  private addDot(out: FixationTable, on: DotCells, i: number, row: number, fromUs: number, toUs: number, front: number): void {
    const cells = this.engine.cells
    const hits = this.engine.hits
    if (!cells?.x || !cells.y || !hits) return
    const t0Us = cells.startMs[row] * US_PER_MS
    const t1Us = cells.endMs[row] * US_PER_MS
    const midMs = (Math.max(t0Us, fromUs) + Math.min(t1Us, toUs)) / 2 / US_PER_MS
    const rowHits = this.#rowHits
    const p = on.participant[i]
    rowHits.resolve(hits.block(on.stimulus, p), row - on.rowStart[i], on.remap, midMs - 1e-6, midMs + 1e-6, cells.startMs[row], cells.endMs[row])
    let countsIn = -1
    let category = -1
    if (rowHits.count === 0 && rowHits.label === OUTSIDE) countsIn = OUTSIDE
    for (let j = 0; j < rowHits.count; j++) {
      const slot = rowHits.slots[j]
      if (slot === front) {
        countsIn = slot
        break
      }
      if (on.isCategory[slot] === 1) {
        if (category < 0 || slot < category) category = slot
      } else if (countsIn < 0 || slot < countsIn) countsIn = slot
    }
    if (countsIn === -1) countsIn = category
    out.push(row, gazeToMediumX(on.transform, cells.x[row]), gazeToMediumY(on.transform, cells.y[row]), countsIn)
  }

  /** The saved selections by member name. */
  private namedSelections(): StoredSelection<string>[] {
    return this.engine.metadata?.aois.selections ?? []
  }

  selections(): readonly KitSelection[] {
    return this.rows.selections(this.namedSelections(), this.items())
  }

  /** The command with its rows named, as the planner and the words read it. */
  named(command: LibraryCommand): PlanCommand {
    return this.rows.named(command, () => this.items(), this.namedSelections())
  }

  /** Fixations inside each outline of `aoi` on `stimulus` by geometry, whatever the AOI counts. */
  insideCounts(stimulus: StimulusId, aoi: string): readonly number[] {
    const outlines = this.outlines(stimulus, aoi)
    const cells = this.engine.cells
    const hits = this.engine.hits
    const counts = outlines.map(() => 0)
    if (outlines.length === 0 || !cells || !hits) return counts
    // On a participant's own video, only their fixations, as the dots show.
    const viewed = this.viewedOn(stimulus)
    // Each outline's own geometry under the interval rule, whatever the AOI counts: a block of these outlines only.
    for (const p of cells.participantItems) {
      if (viewed !== null && p !== viewed) continue
      const { startIndex, endIndex } = cells.fixationRange(stimulus, p)
      if (endIndex <= startIndex) continue
      const block = hits.blockOfOutlines(stimulus, p, outlines)
      if (!block) continue
      const r0 = cells.rowStart(stimulus, p)
      for (let k = startIndex; k < endIndex; k++) {
        const row = cells.fixationIndex[k] - r0
        for (let e = block.rowOffsets[row]; e < block.rowOffsets[row + 1]; e++) counts[block.entryItem[e]]++
      }
    }
    return counts
  }

  /** The colour a new AOI takes: the first palette colour unused in the study, else the least used. */
  newColor(): string {
    return defaultColor((this.engine.metadata?.aois.list ?? []).map(e => e.color))
  }

  noAoi(): { name: string; color: string } {
    const t = this.engine.metadata?.noAoiTreatment ?? DEFAULT_NO_AOI_TREATMENT
    return { name: t.displayedName, color: t.color }
  }

  /** The picture's or video's bytes, to show under the outlines; null when none are stored. The same Blob comes back until the media changes. */
  media(stimulus: StimulusId): Blob | null {
    const medium = this.screen(stimulus)
    return medium && medium.kind ? this.engine.files.getBlob(medium.file) : null
  }

  // ── Changing ─────────────────────────────────────────────────────────────

  /** The AOI named `aoi`, as an aoi.put entry that keeps it as it is. */
  private entry(aoi: string): AoiPutEntry {
    const table = this.meta.aois
    const id = table.parts.itemNamed(aoi)
    const columns = table.columns(id)
    if (!columns) throw new Error(`No AOI named ${aoi}`)
    return { name: table.parts.itemName[id], color: table.parts.itemColor[id], countBy: columns.countBy, planned: columns.planned, keeps: columns.keeps.map(k => table.parts.itemName[k]) }
  }

  /** Steps that add a new AOI, in the default colour, right after or before `beside` in the study order (at the end when `beside` is null). */
  private newAoiSteps(entry: Omit<AoiPutEntry, 'color'>, beside: string | null, side: 'after' | 'before'): AoiCommand[] {
    const steps: AoiCommand[] = [{ type: 'aoi.put', put: [{ ...entry, color: this.newColor() }], remove: [], source: SOURCE }]
    if (beside === null) return steps
    const names = this.meta.aois.list.map(e => e.name)
    const at = names.findIndex(n => nameKey(n) === nameKey(beside))
    if (at < 0 || (side === 'after' && at === names.length - 1)) return steps
    names.splice(side === 'after' ? at + 1 : at, 0, entry.name)
    steps.push({ type: 'aoi.order', names, source: SOURCE })
    return steps
  }

  private trackPut(tracks: TrackPut[]): AoiCommand {
    return { type: 'track.put', tracks, source: SOURCE }
  }

  /**
   * The medium a stimulus's outlines are drawn on: the screen in view, the
   * one its lead row shares (a joined stimulus shows its lead row's) or the
   * participant's own. Throws when it has none: outlines are drawn on a
   * picture or video.
   */
  private stage(stimulus: StimulusId): number {
    const m = this.screenMedium(stimulus)
    if (m === NONE) throw new Error(`${this.meta.stimuli.itemName[stimulus] ?? 'The stimulus'} has no picture or video`)
    return m
  }

  /**
   * The stimulus (its item) a medium's outlines are on: a participant's own
   * screen is on the stimulus its row counts for; a shared one only while it
   * is its lead row's. NONE for a medium no stimulus draws on (a row's kept
   * medium).
   */
  private stimulusOfMedium(medium: number): number {
    const media = this.meta.media
    if (!media.isMedium(medium)) return NONE
    const item = this.meta.stimuli.partItem[media.stimulus[medium]] ?? NONE
    if (item === NONE || media.recording[medium] !== SHARED) return item
    return media.mediumAt(item, SHARED) === medium ? item : NONE
  }

  /** The drawn part a new outline of `aoi` goes to: the one named like it, made when it has none. */
  private ownDrawn(aoi: string): PartRef {
    const name = this.entry(aoi).name
    const { parts } = this.meta.aois
    return this.partsIn(name).find(p => parts.partKind[p] === PART_DRAWN && parts.partName[p] === name) ?? { drawn: name, aoi: name }
  }

  /**
   * The workspace command one outline edit makes: a key-level change of the
   * stored outline (its inverse holds only what it touched), or, to remove
   * or redraw it, its part's outlines there put again (shared, not copied).
   */
  private outlineStep(aoi: string, stimulus: StimulusId, position: number, edit: OutlineEdit): AoiCommand {
    const target = this.owned(stimulus, aoi)[position]
    if (!target) throw new Error(`No outline ${position}`)
    const { part, index, outline } = target
    if (edit.kind === 'remove' || edit.kind === 'redraw') {
      const medium = this.stage(stimulus)
      const kept = pairOutlines(this.meta.aois.tracks, medium, part)
      const outlines = edit.kind === 'remove' ? kept.filter((_, i) => i !== index) : kept.map((o, i) => (i === index ? edit.outline : o))
      return this.trackPut([{ medium, part, outlines }])
    }
    const change = changeOf(outline, edit)
    if (!change) throw new Error('The edit changes nothing')
    return { type: 'track.edit', edits: [{ medium: this.stage(stimulus), part, index, change }], source: SOURCE }
  }

  /** A Join of `sources` into `into`: their parts move, `into` keeps what they kept, they go. */
  private joinSteps(sources: readonly string[], into: string): AoiCommand[] {
    const table = this.meta.aois
    const ids = sources.map(name => table.parts.itemNamed(name)).filter(id => id !== NONE)
    return joinIntents(table, ids, into).map(intent => ({ ...intent, source: SOURCE }))
  }

  /** The workspace commands that make a planned change. */
  private stepsOf(command: PlanCommand): AoiCommand[] {
    switch (command.kind) {
      case 'create': {
        const name = writtenName(command.name)
        return [
          ...this.newAoiSteps({ name, countBy: 'outline' }, null, 'after'),
          this.trackPut([{ medium: this.stage(command.stimulus), part: { drawn: name, aoi: name }, outlines: [command.part] }]),
        ]
      }
      case 'addOutline': {
        // A new outline goes to the drawn part named like the AOI, after the ones it has there.
        const own = this.ownDrawn(command.aoi)
        const medium = this.stage(command.stimulus)
        const current = typeof own === 'number' ? pairOutlines(this.meta.aois.tracks, medium, own) : []
        return [this.trackPut([{ medium, part: own, outlines: [...current, command.part] }])]
      }
      case 'editOutline':
        return [this.outlineStep(command.aoi, command.stimulus, command.part, command.edit)]
      case 'copyOutline': {
        const source = this.owned(command.from, command.aoi)[command.part]
        if (!source) throw new Error(`No outline ${command.part}`)
        // The copy goes after the outlines its part has there (the plan refuses a stimulus that has it already).
        const { tracks } = this.meta.aois
        // Each target's stage medium takes it.
        return [
          this.trackPut(
            command.to.map(stimulus => {
              const medium = this.stage(stimulus)
              return { medium, part: source.part, outlines: [...pairOutlines(tracks, medium, source.part), source.outline] }
            })
          ),
        ]
      }
      case 'copyToPeople': {
        const { tracks } = this.meta.aois
        const own = this.ownDrawn(command.aoi)
        return [
          this.trackPut(
            command.to.map(p => {
              const medium = this.ownOf(command.stimulus, p)
              const copy = this.copyOnto(command.stimulus, command.aoi, command.from, command.part, p)
              if (!copy) throw new Error(`No outline ${command.part}`)
              const current = typeof own === 'number' ? pairOutlines(tracks, medium, own) : []
              return { medium, part: own, outlines: [...current, copy] }
            })
          ),
        ]
      }
      case 'looksRight': {
        const medium = this.ownOf(command.stimulus, command.participant)
        const { tracks } = this.meta.aois
        const [t0, t1] = mediumRange(tracks, medium)
        const parts = new Set<number>()
        for (let i = t0; i < t1; i++) if (tracks[i].outline.source.includes(SOURCE_ACCEPTED_UNSEEN)) parts.add(tracks[i].part)
        const viewed = (t: Track): Track => ({ ...t, source: t.source.map(code => (code === SOURCE_ACCEPTED_UNSEEN ? SOURCE_ACCEPTED_VIEWED : code)) })
        return [this.trackPut([...parts].map(part => ({ medium, part, outlines: pairOutlines(tracks, medium, part).map(viewed) })))]
      }
      case 'moveOutline': {
        const s = command.stimulus
        const source = this.owned(s, command.aoi)[command.part]
        if (!source) throw new Error(`No outline ${command.part}`)
        // The outline itself (shared, not copied) leaves its part and goes after the drawn outlines of the AOI it joins, made when there is none.
        const { tracks } = this.meta.aois
        const target = this.id(command.to) === NONE ? null : this.entry(command.to)
        const name = target?.name ?? writtenName(command.to)
        const into: PartRef = target ? this.ownDrawn(name) : { drawn: name, aoi: name }
        const medium = this.stage(s)
        const current = typeof into === 'number' ? pairOutlines(tracks, medium, into) : []
        const steps: AoiCommand[] = target ? [] : this.newAoiSteps({ name, countBy: 'outline' }, command.aoi, 'after')
        steps.push(
          this.trackPut([
            { medium, part: source.part, outlines: pairOutlines(tracks, medium, source.part).filter((_, i) => i !== source.index) },
            { medium, part: into, outlines: [...current, source.outline] },
          ])
        )
        return steps
      }
      case 'rename':
        return [{ type: 'aoi.put', put: [{ ...this.entry(command.aoi), name: writtenName(command.to), was: this.entry(command.aoi).name }], remove: [], source: SOURCE }]
      case 'join': {
        if (command.keep) {
          // The parts in study order; the AOI that counts them sits just above the first.
          const joining = new Set(command.aois.map(nameKey))
          const target = this.id(command.into) === NONE ? null : this.entry(command.into)
          const name = target?.name ?? writtenName(command.into)
          const kept = this.meta.aois.list.flatMap(e => (joining.has(nameKey(e.name)) && nameKey(e.name) !== nameKey(name) ? [e.name] : []))
          if (target) return [{ type: 'aoi.put', put: [{ ...target, keeps: [...(target.keeps ?? []), ...kept] }], remove: [], source: SOURCE }]
          return this.newAoiSteps({ name, countBy: 'given', keeps: kept }, kept[0] ?? null, 'before')
        }
        const into = this.entry(command.into).name
        return this.joinSteps(command.aois.filter(a => nameKey(a) !== nameKey(into)), into)
      }
      case 'unkeep': {
        const entry = this.entry(command.aoi)
        const part = nameKey(command.part)
        return [{ type: 'aoi.put', put: [{ ...entry, keeps: (entry.keeps ?? []).filter(n => nameKey(n) !== part) }], remove: [], source: SOURCE }]
      }
      case 'recolor':
        return [{ type: 'aoi.put', put: [{ ...this.entry(command.aoi), color: command.color }], remove: [], source: SOURCE }]
      case 'reorder':
        return [{ type: 'aoi.order', names: command.names.map(n => this.entry(n).name), source: SOURCE }]
      case 'setCountBy':
        return [{ type: 'aoi.put', put: [{ ...this.entry(command.aoi), countBy: command.countBy }], remove: [], source: SOURCE }]
      case 'separate': {
        // Each part of the AOI on the stimulus counts for the new AOI there: an exception.
        const entry = this.entry(command.aoi)
        const s = command.stimulus
        const name = writtenName(command.name)
        const id = this.id(entry.name)
        const { parts } = this.meta.aois
        const here = new Set([...(this.declared().get(s) ?? []), ...this.owned(s, entry.name).map(o => o.part)])
        const moves = [...here].filter(p => parts.itemOf(s, p) === id).map(part => ({ part, stimulus: s, aoi: name }))
        const steps = this.newAoiSteps({ name, countBy: entry.countBy }, entry.name, 'after')
        if (moves.length > 0) steps.push({ type: 'part.put', moves, source: SOURCE })
        return steps
      }
      case 'movePart': {
        const source = command.from === null ? null : this.entry(command.from)
        const moving = this.partsIn(source?.name ?? null, command.part)
        const target = this.id(command.to) === NONE ? null : this.entry(command.to)
        const name = target?.name ?? writtenName(command.to)
        const { parts } = this.meta.aois
        // Its own AOI counts by what it is made of: outlines when only drawn, else as the AOI it leaves (the file's marks from No AOI).
        const drawnOnly = moving.length > 0 && moving.every(p => parts.partKind[p] === PART_DRAWN)
        const countBy = drawnOnly ? 'outline' : (source?.countBy ?? 'given')
        const steps: AoiCommand[] = target ? [] : this.newAoiSteps({ name, countBy }, source?.name ?? null, 'after')
        if (moving.length > 0) steps.push({ type: 'part.put', moves: moving.map(part => ({ part, stimulus: null, aoi: name })), source: SOURCE })
        return steps
      }
      case 'deleteAoi':
        return [{ type: 'aoi.put', put: [], remove: [this.entry(command.aoi).name], source: SOURCE }]
      case 'rename-names': {
        // A name taken by an AOI that stays joins it; else the first renamed to it keeps it and the rest join.
        const { moves } = renameByPattern(this.meta.aois.list, command.find, command.to)
        const moved = new Set(moves.map(m => nameKey(m.row.name)))
        const byTarget = new Map<string, { to: string; sources: string[] }>()
        for (const { row, to } of moves) {
          const target = byTarget.get(nameKey(to)) ?? { to, sources: [] }
          target.sources.push(row.name)
          byTarget.set(nameKey(to), target)
        }
        const put: AoiPutEntry[] = []
        const joins: { sources: string[]; into: string }[] = []
        for (const { to, sources } of byTarget.values()) {
          const holder = this.id(to)
          if (holder !== NONE && !moved.has(nameKey(to))) joins.push({ sources, into: to })
          else {
            put.push({ ...this.entry(sources[0]), name: to, was: sources[0] })
            if (sources.length > 1) joins.push({ sources: sources.slice(1), into: to })
          }
        }
        return [
          ...(put.length > 0 ? [{ type: 'aoi.put' as const, put, remove: [], source: SOURCE }] : []),
          ...joins.flatMap(j => this.joinSteps(j.sources, j.into)),
        ]
      }
      case 'selection': {
        if (!command.after.ok) return []
        // Only the selection edited is put: the others keep what they store.
        const stored = new Map(this.namedSelections().map(g => [g.id, g] as const))
        const list = command.after.list
        const kept = new Set(list.map(g => g.id))
        const changed = list.filter(g => {
          const was = stored.get(g.id)
          return !was || was.name !== g.name || was.members.join('\x1f') !== g.members.join('\x1f')
        })
        return [
          {
            type: 'group.put',
            put: changed,
            remove: this.meta.aois.groups.flatMap(g => (kept.has(g.id) ? [] : [g.id])),
            source: SOURCE,
          },
        ]
      }
      case 'renameNoAoi':
        return [{ type: 'noAoi.put', name: command.name, color: command.color, source: SOURCE }]
    }
  }

  /** Where each fixation counts, before and after, on the stimuli the change reaches. */
  private measure(plan: Plan, next: AoiPlan): Effect {
    const meta = this.meta
    const builder = new EffectBuilder(plan, this.namedSelections(), next.after.aois.selections, this.noAoi().name)
    const { cells, hits, evidence } = this.engine
    if (!cells || !hits || !evidence || plan.reach.length === 0) return builder.finish()
    const state = { cells, hits, evidence, media: meta.media }
    const namesBefore = meta.aois.list.map(e => e.name)
    const namesAfter = next.after.aois.list.map(e => e.name)
    eachFixation(state, indexAfter(state, next), plan.reach, (s, row, before, after) =>
      builder.add(s, row, hitOf(before, namesBefore), hitOf(after, namesAfter))
    )
    return builder.finish()
  }

  /** Plans, makes on a copy and measures a command; the workspace commands it takes, when it can run. */
  private outcomeOf(command: PlanCommand): { outcome: Outcome; steps: AoiCommand[]; plan: Plan | null } {
    const planned = planCommand(command, this)
    if (!planned.ok) return { outcome: planned, steps: [], plan: null }
    // A change on a participant's own screen lands back on that screen.
    const onScreen = (f: Focus): Focus => (f.participant === null && f.stimulus !== null ? { ...f, participant: this.viewedOn(f.stimulus) } : f)
    const plan = { ...planned.plan, before: onScreen(planned.plan.before), after: onScreen(planned.plan.after) }
    let steps: AoiCommand[]
    let effect: Effect
    try {
      steps = this.stepsOf(command)
      effect = this.measure(plan, planAoi(this.meta, steps))
    } catch (error) {
      // The planner's refusal of read-only AOIs is said as it is; anything else is a change that did not apply.
      const reason = error instanceof Error && error.message === AOIS_READ_ONLY ? AOIS_READ_ONLY : NOT_APPLIED
      return { outcome: { ok: false, reason }, steps: [], plan: null }
    }
    return { outcome: { ok: true, undoLabel: plan.undoLabel, effect, focus: plan.after }, steps, plan }
  }

  preview(command: LibraryCommand): Outcome {
    return this.outcomeOf(this.named(command)).outcome
  }

  apply(command: LibraryCommand): Outcome {
    const named = this.named(command)
    const { outcome, steps, plan } = this.outcomeOf(named)
    if (!outcome.ok || !plan) return outcome
    const before = this.meta.aois.list
    const one: WorkspaceCommand | null =
      steps.length === 0 ? null : steps.length === 1 ? steps[0] : { type: 'applyAxisEdits', axis: 'aoi', steps, source: SOURCE }
    if (one === null || !this.applyStep(one, { label: outcome.undoLabel, before: plan.before, after: plan.after })) return { ok: false, reason: NOT_APPLIED }
    this.rows.carry(named, before)
    return outcome
  }
}

/** Spans as [start, end) pairs, sorted and joined where they overlap or touch. */
function mergedSpans(pairs: number[]): number[] {
  const order = Array.from({ length: pairs.length / 2 }, (_, i) => i).sort((a, b) => pairs[a * 2] - pairs[b * 2])
  const out: number[] = []
  for (const i of order) {
    const a = pairs[i * 2]
    const b = pairs[i * 2 + 1]
    if (out.length > 0 && a <= out[out.length - 1]) out[out.length - 1] = Math.max(out[out.length - 1], b)
    else out.push(a, b)
  }
  return out
}

function add(t: Tally, participant: number, stimulus: number): void {
  t.fixations++
  t.participants.add(participant)
  t.stimuli.add(stimulus)
}
