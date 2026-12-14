import { EVENT_STRIDE, type BinaryEventBuffers } from '../binary/schema'
import { EventBufferReader } from '../binary/reader.event'
import { CHANNEL_INTERVAL } from '../libraries'
import { NONE, nameKey, writtenName, type ItemRecord, type PartPatch, type PartRecord, type PartTable } from '../parts/table'
import { EventCellsBuilder, cellAt, type EventCells, type EventStore } from './store'
import { firstAtOrAbove } from '../sorted'

/**
 * Interval channels: a channel part of kind `CHANNEL_INTERVAL` holds no
 * occurrences of its own, only a recipe, the names of its start item and
 * its end item. Its occurrences are derived from theirs, outside the
 * command bus and never saved: whenever the channels or the imports
 * change, Undo and Redo included, every recipe whose sources changed is
 * paired again, in dependency order.
 *
 * Pairing is keep-first per recording row (stimulus row, participant row):
 * a start opens an interval, the next end closes it; a second start while
 * one is open, an end with none open and a start never closed are skipped
 * and counted. At equal times an end closes the open interval before a
 * start opens the next one, and with none open the start comes first.
 * Every reader (the preview, Check, Create, the engine, the event export,
 * opening a version 6 file) pairs with {@link RowPairing}.
 */

/** What an interval channel part is made from: its start and end item names. */
export interface IntervalRecipe {
  readonly start: string
  readonly end: string
}

/** The recipes of the channel library, by interval part. */
export type IntervalRecipes = ReadonlyMap<number, IntervalRecipe>

/** One recipe put (or, with null, taken away) on an interval part. */
export interface RecipeEdit {
  readonly part: number
  readonly recipe: IntervalRecipe | null
}

export const NO_RECIPES: IntervalRecipes = new Map()

/** The recipes with `edits` applied. */
export function withRecipes(recipes: IntervalRecipes, edits: readonly RecipeEdit[]): IntervalRecipes {
  if (edits.length === 0) return recipes
  const next = new Map(recipes)
  for (const { part, recipe } of edits) {
    if (recipe) next.set(part, recipe)
    else next.delete(part)
  }
  return next
}

/** The edits that put back what `edits` replace. */
export const recipesBefore = (recipes: IntervalRecipes, edits: readonly RecipeEdit[]): RecipeEdit[] =>
  edits.map(({ part }) => ({ part, recipe: recipes.get(part) ?? null }))

/**
 * The recipes with every name `renamed` holds (by `nameKey`) changed to its
 * new name; only the recipes that change. A recipe whose source is gone
 * keeps its name: a channel that later takes that name is its source again
 * (names are the identity the user controls).
 */
export function renamedRecipes(recipes: IntervalRecipes, renamed: ReadonlyMap<string, string>): RecipeEdit[] {
  if (renamed.size === 0) return []
  const edits: RecipeEdit[] = []
  for (const [part, recipe] of recipes) {
    const start = renamed.get(nameKey(recipe.start))
    const end = renamed.get(nameKey(recipe.end))
    if (start !== undefined || end !== undefined) edits.push({ part, recipe: { start: start ?? recipe.start, end: end ?? recipe.end } })
  }
  return edits
}

/** The interval part whose recipe pairs `start` with `end` (by `nameKey`), or NONE. */
export function recipeOf(recipes: IntervalRecipes, start: string, end: string): number {
  const s = nameKey(start)
  const e = nameKey(end)
  for (const [part, recipe] of recipes) if (nameKey(recipe.start) === s && nameKey(recipe.end) === e) return part
  return NONE
}

// ── Proposals: start and end by how names end ────────────────────────────────

export interface SuffixPair {
  startSuffix: string
  endSuffix: string
}

/**
 * Guess the start/end naming convention from the channel names (e.g.
 * `task-0`/`task-1` → `-0`/`-1`, `music start`/`music end` →
 * ` start`/` end`). Pairwise longest-common-prefix voting: every ordered
 * name pair with a non-empty shared stem votes for its suffix pair; the
 * winner needs at least two distinct stems (one match is as likely
 * coincidence as convention). Ties go to the longer combined suffix.
 *
 * Count and weight can never separate a direction from its mirror
 * (`-0`/`-1` and `-1`/`-0` collect the same stems), so the DIRECTION is
 * resolved from `firstOnsetByName` when given: per stem, the start
 * marker's first occurrence should precede the end marker's; majority
 * wins. Without onset data the direction falls back to name enumeration
 * order. Only ever used to PREFILL the pattern inputs — a wrong guess
 * costs the user one glance at the proposal preview.
 */
export function detectSuffixPair(
  names: string[],
  firstOnsetByName?: ReadonlyMap<string, number>
): SuffixPair | null {
  const isSeparator = (char: string) => /[\s\-_./]/.test(char)
  const votes = new Map<string, { pair: SuffixPair; stems: Set<string> }>()
  for (const a of names) {
    for (const b of names) {
      if (a === b) continue
      let common = 0
      const max = Math.min(a.length, b.length)
      while (common < max && a[common] === b[common]) common++
      // Pull trailing separators out of the stem into the suffixes, so
      // `task-0`/`task-1` detects as `-0`/`-1` (stem `task`), not `0`/`1`.
      while (common > 0 && isSeparator(a[common - 1])) common--
      const stem = a.slice(0, common)
      const startSuffix = a.slice(common)
      const endSuffix = b.slice(common)
      if (!stem.trim() || !startSuffix || !endSuffix) continue
      const key = `${startSuffix}\u0000${endSuffix}`
      let entry = votes.get(key)
      if (!entry) {
        entry = { pair: { startSuffix, endSuffix }, stems: new Set() }
        votes.set(key, entry)
      }
      entry.stems.add(stem)
    }
  }
  let best: {
    pair: SuffixPair
    stems: Set<string>
    count: number
    weight: number
  } | null = null
  for (const { pair, stems } of votes.values()) {
    const count = stems.size
    if (count < 2) continue
    const weight = pair.startSuffix.length + pair.endSuffix.length
    if (!best || count > best.count || (count === best.count && weight > best.weight)) {
      best = { pair, stems, count, weight }
    }
  }
  if (!best) return null
  if (firstOnsetByName) {
    const { startSuffix, endSuffix } = best.pair
    const mirror = votes.get(`${endSuffix}\u0000${startSuffix}`)
    if (mirror) {
      let forward = 0
      let reversed = 0
      for (const stem of best.stems) {
        const start = firstOnsetByName.get(stem + startSuffix)
        const end = firstOnsetByName.get(stem + endSuffix)
        if (start === undefined || end === undefined) continue
        if (start < end) forward++
        else if (end < start) reversed++
      }
      if (reversed > forward) return mirror.pair
    }
  }
  return best.pair
}

/** A proposed/declared interval channel: `name` from `startName`→`endName`. */
export interface IntervalDraft {
  name: string
  startName: string
  endName: string
}

/**
 * Pair proposals for a suffix convention: one draft per stem where BOTH
 * `stem+startSuffix` and `stem+endSuffix` exist as channels, named by the
 * trimmed stem. Names matching exactly one suffix are reported in
 * `oneSided` so the UI can surface them — never silently dropped.
 */
export function proposePairsBySuffix(
  names: string[],
  startSuffix: string,
  endSuffix: string
): { proposals: IntervalDraft[]; oneSided: string[] } {
  if (!startSuffix || !endSuffix || startSuffix === endSuffix) {
    return { proposals: [], oneSided: [] }
  }
  const nameSet = new Set(names)
  const proposals: IntervalDraft[] = []
  const oneSided: string[] = []
  for (const name of names) {
    if (name.endsWith(startSuffix)) {
      const stem = name.slice(0, name.length - startSuffix.length)
      if (!stem.trim()) continue
      if (nameSet.has(stem + endSuffix)) {
        proposals.push({
          name: stem.trim(),
          startName: name,
          endName: stem + endSuffix,
        })
      } else {
        oneSided.push(name)
      }
    } else if (name.endsWith(endSuffix)) {
      const stem = name.slice(0, name.length - endSuffix.length)
      if (!stem.trim()) continue
      if (!nameSet.has(stem + startSuffix)) oneSided.push(name)
    }
  }
  return { proposals, oneSided }
}

/** A planned interval change: the channels' patch, the recipes it puts or takes away, the item it lands on. */
export type IntervalChange = { ok: true; patch: PartPatch; recipes: RecipeEdit[]; focus: number | null } | { ok: false; reason: string }

/** Per draft, why its name cannot be given (empty, a channel's, another draft's), or null. */
export function draftNameErrors(channels: PartTable, drafts: readonly IntervalDraft[]): (string | null)[] {
  const counts = new Map<string, number>()
  for (const draft of drafts) counts.set(nameKey(draft.name), (counts.get(nameKey(draft.name)) ?? 0) + 1)
  return drafts.map(draft => {
    const key = nameKey(draft.name)
    if (!key) return 'Name the new event'
    if (channels.itemNamed(key) !== NONE) return `An event named '${writtenName(draft.name)}' already exists`
    if ((counts.get(key) ?? 0) > 1) return `'${writtenName(draft.name)}' is used by another pair`
    return null
  })
}

/**
 * The interval channels of `drafts` planned on `channels`: per draft an
 * interval part with its recipe and an item named by the draft (in the start
 * channel's colour, after the other channels). Lands on the first new item.
 * Refused only when a recipe would be made from itself; the caller checks
 * names and pairing. The one planning core of the event library and the
 * import.
 */
export function planIntervals(channels: PartTable, recipes: IntervalRecipes, drafts: readonly IntervalDraft[]): IntervalChange {
  const items: { id: number; rec: ItemRecord }[] = []
  const parts: { id: number; rec: PartRecord }[] = []
  const edits: RecipeEdit[] = []
  const order = Array.from(channels.order)
  let nextItem = channels.itemIds
  let nextPart = channels.partIds
  for (const draft of drafts) {
    const name = writtenName(draft.name)
    const goneItem = channels.goneItemNamed(name)
    const item = goneItem !== NONE ? goneItem : nextItem++
    const gonePart = channels.gonePartNamed(name)
    const part = gonePart !== NONE ? gonePart : nextPart++
    const start = channels.itemNamed(draft.startName)
    const end = channels.itemNamed(draft.endName)
    const color = (start !== NONE ? channels.itemColor[start] : '') || (end !== NONE ? channels.itemColor[end] : '') || '#888888'
    items.push({ id: item, rec: { name, color } })
    parts.push({ id: part, rec: { kind: CHANNEL_INTERVAL, name, item } })
    edits.push({ part, recipe: { start: writtenName(draft.startName), end: writtenName(draft.endName) } })
    order.push(item)
  }
  const patch: PartPatch = { items, order: Uint32Array.from(order), parts }
  const cycle = recipeCycle({ channels, recipes }, { channels: channels.apply(patch), recipes: withRecipes(recipes, edits) })
  if (cycle !== null) return { ok: false, reason: cycle }
  return { ok: true, patch, recipes: edits, focus: items[0]?.id ?? null }
}

// ── Pairing, one recording row ───────────────────────────────────────────────

/** The three ways start and end onsets fail to pair by strict alternation. */
export type PairingErrorKind = 'double-start' | 'orphan-end' | 'unclosed-start'

const SKIP_KINDS: readonly PairingErrorKind[] = ['double-start', 'orphan-end', 'unclosed-start']

/** A skipped occurrence in words, as every reporter says it. */
export const describePairingError = (kind: PairingErrorKind): string => {
  switch (kind) {
    case 'double-start':
      return 'a new start occurred while one was still open'
    case 'orphan-end':
      return 'an end occurred with no open start'
    case 'unclosed-start':
      return 'started but never ended'
  }
}

const grown = (size: number): number => Math.max(16, 2 ** Math.ceil(Math.log2(size)))

/**
 * The one pairing of a recording row, with scratch reused from row to row
 * (no allocation once grown). {@link pair} merges the start item's runs and
 * the end item's runs (stride 2, each sorted by start) into onsets, then
 * pairs them keep-first. After a call: `pairs` holds `pairCount` intervals
 * as `[start, end, ...]`, `skipTime` and `skipKind` the `skipCount` skipped
 * occurrences, `starts` and `ends` the merged onsets.
 */
export class RowPairing {
  starts = new Float64Array(16)
  startCount = 0
  ends = new Float64Array(16)
  endCount = 0
  pairs = new Float64Array(32)
  pairCount = 0
  skipTime = new Float64Array(16)
  skipKind = new Uint8Array(16)
  skipCount = 0
  #cursor = new Uint32Array(8)

  /** The kind of skipped occurrence `i`. */
  skipKindOf(i: number): PairingErrorKind {
    return SKIP_KINDS[this.skipKind[i]]
  }

  pair(startRuns: readonly ArrayLike<number>[], endRuns: readonly ArrayLike<number>[]): void {
    this.startCount = this.#merge(startRuns, true)
    this.endCount = this.#merge(endRuns, false)
    const room = Math.min(this.startCount, this.endCount) * 2
    if (this.pairs.length < room) this.pairs = new Float64Array(grown(room))
    const skips = this.startCount + this.endCount
    if (this.skipTime.length < skips) {
      this.skipTime = new Float64Array(grown(skips))
      this.skipKind = new Uint8Array(this.skipTime.length)
    }
    const starts = this.starts
    const ends = this.ends
    let pairs = 0
    let skipped = 0
    let open = -1
    let si = 0
    let ei = 0
    while (si < this.startCount || ei < this.endCount) {
      const s = si < this.startCount ? starts[si] : Infinity
      const e = ei < this.endCount ? ends[ei] : Infinity
      if (e < s || (e === s && open >= 0)) {
        if (open < 0) {
          this.skipTime[skipped] = e
          this.skipKind[skipped++] = 1
        } else {
          this.pairs[pairs * 2] = starts[open]
          this.pairs[pairs * 2 + 1] = e
          pairs++
          open = -1
        }
        ei++
      } else {
        if (open >= 0) {
          this.skipTime[skipped] = s
          this.skipKind[skipped++] = 0
        } else open = si
        si++
      }
    }
    if (open >= 0) {
      this.skipTime[skipped] = starts[open]
      this.skipKind[skipped++] = 2
    }
    this.pairCount = pairs
    this.skipCount = skipped
  }

  /** K-way merge of the runs' onsets into `starts` or `ends`; returns how many. */
  #merge(runs: readonly ArrayLike<number>[], start: boolean): number {
    let total = 0
    for (const run of runs) total += Math.floor(run.length / EVENT_STRIDE)
    let out = start ? this.starts : this.ends
    if (out.length < total) {
      out = new Float64Array(grown(total))
      if (start) this.starts = out
      else this.ends = out
    }
    if (runs.length === 1) {
      const run = runs[0]
      for (let k = 0; k < total; k++) out[k] = run[k * EVENT_STRIDE]
      return total
    }
    if (this.#cursor.length < runs.length) this.#cursor = new Uint32Array(grown(runs.length))
    const cursor = this.#cursor
    cursor.fill(0, 0, runs.length)
    for (let k = 0; k < total; k++) {
      let best = -1
      let value = Infinity
      for (let r = 0; r < runs.length; r++) {
        const at = cursor[r]
        if (at + 1 < runs[r].length && (best < 0 || runs[r][at] < value)) {
          best = r
          value = runs[r][at]
        }
      }
      out[k] = value
      cursor[best] += EVENT_STRIDE
    }
    return total
  }
}

// ── Sources ──────────────────────────────────────────────────────────────────

const EMPTY = new Float32Array(0)

/**
 * Where pairing reads a channel part's occurrences on a recording row: what
 * counts now (the reader), except the interval parts derived in this pass.
 */
export class RowSource {
  constructor(
    private readonly reader: EventBufferReader,
    private readonly fresh: ReadonlyMap<number, EventCells> = new Map()
  ) {}

  /** Whether the part has any occurrence on the stimulus row. */
  on(stimulus: number, part: number): boolean {
    const cells = this.fresh.get(part)
    if (!cells) return this.reader.channelOf(stimulus, part) >= 0
    const lo = firstAtOrAbove(cells.stimulus, stimulus)
    return lo < cells.stimulus.length && cells.stimulus[lo] === stimulus
  }

  /** The part's stride-2 occurrences on (stimulus, participant) rows, sorted by start. */
  run(stimulus: number, part: number, participant: number): ArrayLike<number> {
    const cells = this.fresh.get(part)
    if (cells) {
      const c = cellAt(cells, stimulus, part, participant)
      return c < 0 ? EMPTY : cells.occurrences.subarray(cells.start[c], cells.start[c + 1])
    }
    const c = this.reader.channelOf(stimulus, part)
    return c < 0 ? EMPTY : this.reader.occurrences(stimulus, c, participant)
  }
}

/** The parts of the item named `name`, or none when no item has the name. */
export function partsNamed(channels: PartTable, name: string): number[] {
  const item = channels.itemNamed(name)
  return item === NONE ? [] : channels.partsOf(item)
}

/**
 * Pairs every recording row (stimulus row below `stimuli`, participant row
 * below `participants`) where a start or an end part occurs. `visit` reads
 * the pairing's result for the row; the run lists are reused.
 */
export function pairRows(
  source: RowSource,
  startParts: readonly number[],
  endParts: readonly number[],
  stimuli: number,
  participants: number,
  pairing: RowPairing,
  visit: (stimulus: number, participant: number) => void
): void {
  if (startParts.length === 0 && endParts.length === 0) return
  const starts: ArrayLike<number>[] = []
  const ends: ArrayLike<number>[] = []
  const gather = (into: ArrayLike<number>[], parts: readonly number[], s: number, p: number) => {
    into.length = 0
    for (const part of parts) {
      const run = source.run(s, part, p)
      if (run.length > 0) into.push(run)
    }
  }
  for (let s = 0; s < stimuli; s++) {
    if (!startParts.some(part => source.on(s, part)) && !endParts.some(part => source.on(s, part))) continue
    for (let p = 0; p < participants; p++) {
      gather(starts, startParts, s, p)
      gather(ends, endParts, s, p)
      if (starts.length === 0 && ends.length === 0) continue
      pairing.pair(starts, ends)
      visit(s, p)
    }
  }
}

// ── Order and cycles ─────────────────────────────────────────────────────────

/**
 * The recipes in dependency order (a recipe after every interval part its
 * start or end item holds), and the parts that wait on themselves.
 */
export function recipeOrder(channels: PartTable, recipes: IntervalRecipes): { order: number[]; cyclic: number[] } {
  const needs = new Map<number, number[]>()
  for (const [part, recipe] of recipes) {
    if (!channels.isPart(part)) continue
    needs.set(part, [...partsNamed(channels, recipe.start), ...partsNamed(channels, recipe.end)].filter(p => recipes.has(p) && channels.isPart(p)))
  }
  const waiting = new Map<number, number>()
  const dependants = new Map<number, number[]>()
  for (const [part, on] of needs) {
    const distinct = [...new Set(on)]
    waiting.set(part, distinct.length)
    for (const p of distinct) dependants.set(p, [...(dependants.get(p) ?? []), part])
  }
  const order: number[] = []
  const ready = [...needs.keys()].filter(p => waiting.get(p) === 0).sort((a, b) => a - b)
  while (ready.length > 0) {
    const part = ready.shift() ?? NONE
    order.push(part)
    for (const d of dependants.get(part) ?? []) {
      const left = (waiting.get(d) ?? 0) - 1
      waiting.set(d, left)
      if (left === 0) ready.push(d)
    }
  }
  const done = new Set(order)
  return { order, cyclic: [...needs.keys()].filter(p => !done.has(p)) }
}

/** The channels and their recipes, as a change finds them or leaves them. */
export interface RecipeState {
  readonly channels: PartTable
  readonly recipes: IntervalRecipes
}

/**
 * Why a change from `now` to `next` cannot apply: an interval channel it
 * would make from itself (directly or through other interval channels), or
 * null. A cycle already there (a file's) does not refuse other changes.
 */
export function recipeCycle(now: RecipeState, next: RecipeState): string | null {
  const before = new Set(recipeOrder(now.channels, now.recipes).cyclic)
  const part = recipeOrder(next.channels, next.recipes).cyclic.find(p => !before.has(p))
  if (part === undefined) return null
  const { channels } = next
  const item = channels.partItem[part]
  const name = channels.isItem(item) ? channels.itemName[item] : channels.partName[part]
  return `${writtenName(name)} would be made from itself.`
}

/** The recipes of an item's interval parts, by part. */
export function recipesOfItem(channels: PartTable, recipes: IntervalRecipes, item: number): { part: number; recipe: IntervalRecipe }[] {
  return channels.partsOf(item).flatMap(part => {
    const recipe = recipes.get(part)
    return recipe ? [{ part, recipe }] : []
  })
}

// ── Derivation ───────────────────────────────────────────────────────────────

/**
 * One interval part as derived: its occurrences, the parts it was paired
 * from, and where pairing skipped a marker: one cell key
 * `stimulus * participants + participant` per skipped occurrence, sorted
 * (usually empty). The keys depend on the axes' sizes, so they are derived
 * with the occurrences and never saved.
 */
export interface DerivedInterval {
  readonly cells: EventCells
  /** The start parts, then `|`, then the end parts: what it was paired from. */
  readonly sources: string
  readonly skippedCells: Uint32Array
}

const NO_KEYS = new Uint32Array(0)

/** The derived interval parts of a study: what the engine holds beside the event store, never saved. */
export class IntervalDerivation {
  static readonly empty = new IntervalDerivation(new Map(), 0, 0)

  constructor(
    readonly byPart: ReadonlyMap<number, DerivedInterval>,
    /** The stimulus and participant row counts the cell keys were made for. */
    readonly stimuli: number,
    readonly participants: number
  ) {}

  /** The cells to put beside the imports in `EventStore.current`. */
  get layers(): EventCells[] {
    return Array.from(this.byPart.values(), d => d.cells)
  }

  /** Occurrences the part's pairing skipped on the stimulus rows given (all rows when null). */
  skipped(part: number, stimuli: readonly number[] | null): number {
    const keys = this.byPart.get(part)?.skippedCells ?? NO_KEYS
    if (stimuli === null) return keys.length
    const wanted = new Set(stimuli)
    let n = 0
    for (const key of keys) if (wanted.has(Math.floor(key / this.participants))) n++
    return n
  }

  /** Whether the part's pairing skipped a marker on the recording row (stimulus row, participant row). */
  unpaired(part: number, stimulus: number, participant: number): boolean {
    const keys = this.byPart.get(part)?.skippedCells
    if (!keys || keys.length === 0) return false
    const key = stimulus * this.participants + participant
    const lo = firstAtOrAbove(keys, key)
    return lo < keys.length && keys[lo] === key
  }
}

const NO_CELLS = new EventCellsBuilder().build()

/**
 * The interval parts derived again where their sources changed: a recipe
 * new since `previous`, one whose names now resolve to other parts, one
 * reading a part in `dirty` (whose occurrences changed; null when all did),
 * or one reading a part derived again in this pass. In dependency order;
 * a recipe made from itself derives nothing. `reader` holds what counts,
 * with `previous`'s cells. Returns `previous` itself when nothing changed.
 */
export function deriveIntervals(
  reader: EventBufferReader,
  channels: PartTable,
  recipes: IntervalRecipes,
  stimuli: number,
  participants: number,
  previous: IntervalDerivation,
  dirty: ReadonlySet<number> | null
): IntervalDerivation {
  const { order, cyclic } = recipeOrder(channels, recipes)
  // Cell keys made for other axes name other cells: nothing of `previous` is kept then.
  const sameAxes = previous.stimuli === stimuli && previous.participants === participants
  const fresh = new Map<number, EventCells>()
  const source = new RowSource(reader, fresh)
  const pairing = new RowPairing()
  const next = new Map<number, DerivedInterval>()
  let changed = (!sameAxes && previous.byPart.size > 0) || [...previous.byPart.keys()].some(part => !recipes.has(part) || !channels.isPart(part))
  for (const part of order) {
    const recipe = recipes.get(part)
    if (!recipe) continue
    const startParts = partsNamed(channels, recipe.start)
    const endParts = partsNamed(channels, recipe.end)
    const sources = `${startParts.join(',')}|${endParts.join(',')}`
    const before = previous.byPart.get(part)
    const reads = (p: number) => dirty === null || dirty.has(p) || fresh.has(p)
    if (sameAxes && before && before.sources === sources && !startParts.some(reads) && !endParts.some(reads)) {
      next.set(part, before)
      continue
    }
    const builder = new EventCellsBuilder()
    const skipped: number[] = []
    // Rows are visited stimulus by stimulus, participant by participant: the keys come out sorted.
    pairRows(source, startParts, endParts, stimuli, participants, pairing, (s, p) => {
      for (let i = 0; i < pairing.pairCount; i++) builder.add(s, part, p, pairing.pairs[i * 2], pairing.pairs[i * 2 + 1] - pairing.pairs[i * 2])
      for (let i = 0; i < pairing.skipCount; i++) skipped.push(s * participants + p)
    })
    const cells = builder.build()
    fresh.set(part, cells)
    next.set(part, { cells, sources, skippedCells: skipped.length > 0 ? Uint32Array.from(skipped) : NO_KEYS })
    changed = true
  }
  for (const part of cyclic) {
    const before = previous.byPart.get(part)
    if (sameAxes && before && before.sources === 'cycle') next.set(part, before)
    else {
      next.set(part, { cells: NO_CELLS, sources: 'cycle', skippedCells: NO_KEYS })
      changed = true
    }
  }
  return changed ? new IntervalDerivation(next, stimuli, participants) : previous
}

/**
 * What counts of a study's events, binary: every import resolved (newest
 * entry per cell) and every interval channel derived from its recipe. What
 * a reader outside the engine (the event export) reads.
 */
export function currentEvents(store: EventStore, channels: PartTable, recipes: IntervalRecipes, stimuli: number, participants: number): BinaryEventBuffers {
  const imported = store.current(stimuli, participants)
  if (recipes.size === 0) return imported
  const derived = deriveIntervals(new EventBufferReader(imported), channels, recipes, stimuli, participants, IntervalDerivation.empty, null)
  return store.current(stimuli, participants, derived.layers)
}

// ── File form: a column of the channels library ──────────────────────────────

/** The recipes as the channels library file holds them: `[part position, start name, end name]`. */
export type RecipesFile = [number, string, string][]

export function writeRecipes(recipes: IntervalRecipes, partAt: Int32Array): RecipesFile {
  const out: RecipesFile = []
  for (const [part, { start, end }] of recipes) {
    const at = partAt[part] ?? -1
    if (at >= 0) out.push([at, start, end])
  }
  return out.sort((a, b) => a[0] - b[0])
}

/** The recipes of a channels library file (absent: none), on the table read from it; throws on a damaged one. */
export function readRecipes(value: unknown, channels: PartTable): IntervalRecipes {
  if (value == null) return NO_RECIPES
  const refuse = (): never => {
    throw new Error('Invalid workspace file: channels has an interval recipe that names no interval channel or no start and end')
  }
  if (!Array.isArray(value)) return refuse()
  const out = new Map<number, IntervalRecipe>()
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 3) return refuse()
    const [part, start, end] = entry
    if (typeof part !== 'number' || !channels.isPart(part) || channels.partKind[part] !== CHANNEL_INTERVAL || out.has(part)) return refuse()
    if (typeof start !== 'string' || typeof end !== 'string' || writtenName(start) === '' || writtenName(end) === '') return refuse()
    out.set(part, { start: writtenName(start), end: writtenName(end) })
  }
  return out
}
