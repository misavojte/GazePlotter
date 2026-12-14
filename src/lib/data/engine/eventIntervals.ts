import type { DataEngine } from './dataEngine.svelte'
import { EVENT_STRIDE } from '../binary/schema'
import { CHANNEL_INTERVAL } from '../libraries'
import { NONE } from '../parts/table'
import { RowPairing, RowSource, draftNameErrors, pairRows, partsNamed, planIntervals, recipeOf, type IntervalChange, type IntervalDraft, type PairingErrorKind } from '../events/intervals'
import { getParticipant, getStimulus } from './selectors/entitySelectors'

/**
 * Interval channels as the event library plans them: Create puts a channel
 * part of kind `CHANNEL_INTERVAL` (and an item of its name) with its recipe,
 * the start and end item names; taking it away removes the part and its
 * recipe. Both are one `library.put` that carries no occurrence: the engine
 * derives them (`$lib/data/events/intervals`). Interval boundaries are event
 * onsets, so any channel can serve as a boundary, including one with
 * durations; an item gathers every part of it on a row. The preview, Check
 * and Create pair with the same {@link RowPairing} as the derivation.
 */

/* ── Channel summary ─────────────────────────────────────────────── */

/** One channel item as the interval step reads it. */
export interface ChannelOccurrences {
  name: string
  /** Stimuli (items) it is on. */
  stimulusCount: number
  occurrenceCount: number
  /** Earliest occurrence start anywhere; Infinity when it has none. */
  firstOnset: number
  /** It holds a part derived by Create intervals. */
  isInterval: boolean
}

/**
 * Every channel item, in the channel library's order, with its occurrences
 * over all stimuli: what the suffix detection and the proposals read.
 */
export const getEventChannelSummary = (engine: DataEngine): ChannelOccurrences[] => {
  const meta = engine.metadata
  if (!meta) return []
  const channels = meta.channels
  const stimuli = meta.stimuli
  const reader = engine.getEventReader()
  const out = new Map<number, ChannelOccurrences & { on: Set<number> }>()
  for (const id of channels.order) {
    const isInterval = channels.partsOf(id).some(p => channels.partKind[p] === CHANNEL_INTERVAL)
    out.set(id, { name: channels.itemName[id], stimulusCount: 0, occurrenceCount: 0, firstOnset: Infinity, isInterval, on: new Set() })
  }
  for (let s = 0; s < reader.stimuliCount; s++) {
    for (let c = 0; c < reader.channelCount(s); c++) {
      const part = reader.channelPart(s, c)
      const entry = channels.isPart(part) ? out.get(channels.partItem[part]) : undefined
      if (!entry) continue
      entry.on.add(s < stimuli.partIds ? stimuli.partItem[s] : s)
      for (let p = 0; p < reader.participantCount; p++) {
        const buf = reader.occurrences(s, c, p)
        if (buf.length === 0) continue
        entry.occurrenceCount += buf.length / EVENT_STRIDE
        for (let i = 0; i < buf.length; i += EVENT_STRIDE) if (buf[i] < entry.firstOnset) entry.firstOnset = buf[i]
      }
    }
  }
  return Array.from(out.values(), ({ on, ...entry }) => ({ ...entry, stimulusCount: on.size }))
}

/* ── Draft preview (validation) ──────────────────────────────────── */

interface IntervalPairError {
  startChannel: string
  endChannel: string
  stimulus: string
  participant: string
  kind: PairingErrorKind
  timeMs: number
}

/** The first skipped occurrences a preview names; the rest are counted. */
const NAMED_ERRORS = 3

/** How one start and end pair, over the whole study: what the preview and Check count. */
export interface DraftPairing {
  /** Intervals that pair, over all stimuli and participants. */
  pairedCount: number
  /** Occurrences the pairing skips (two starts in a row, an end with no start, a start never ended). */
  skippedCount: number
  /** The first few skipped occurrences, where and what. */
  errors: IntervalPairError[]
  /** The channel already made from this start and end, or null. */
  madeAs: string | null
}

export interface IntervalDraftPreview extends DraftPairing {
  draft: IntervalDraft
  /** Set when the draft cannot be built regardless of pairing. */
  nameError?: string
}

/**
 * How each draft's start and end pair: every recording row paired with the
 * derivation's own pairing, and whether the pair is already made. Reads no
 * name of a new channel, so typing one never pairs again ({@link previewIntervalDrafts}).
 */
export const pairDrafts = (engine: DataEngine, drafts: readonly Pick<IntervalDraft, 'startName' | 'endName'>[]): DraftPairing[] => {
  const meta = engine.metadata
  if (!meta) return []
  const channels = meta.channels
  const source = new RowSource(engine.getEventReader())
  const pairing = new RowPairing()
  return drafts.map(draft => {
    let pairedCount = 0
    let skippedCount = 0
    const errors: IntervalPairError[] = []
    pairRows(source, partsNamed(channels, draft.startName), partsNamed(channels, draft.endName), meta.stimuli.partIds, meta.participants.partIds, pairing, (s, p) => {
      pairedCount += pairing.pairCount
      skippedCount += pairing.skipCount
      for (let k = 0; k < pairing.skipCount && errors.length < NAMED_ERRORS; k++) {
        errors.push({
          startChannel: draft.startName,
          endChannel: draft.endName,
          stimulus: getStimulus(engine, s).name,
          participant: getParticipant(engine, p).name,
          kind: pairing.skipKindOf(k),
          timeMs: pairing.skipTime[k],
        })
      }
    })
    const made = recipeOf(meta.intervalRecipes, draft.startName, draft.endName)
    const madeAs = made !== NONE && channels.isPart(made) ? (channels.itemName[channels.partItem[made]] ?? null) : null
    return { pairedCount, skippedCount, errors, madeAs }
  })
}

/**
 * The drafts' pairings with their name checks, as Create plans them. A
 * caller that types names passes `pairings` it keeps apart, so a name
 * change checks names only.
 */
export const previewIntervalDrafts = (
  engine: DataEngine,
  drafts: readonly IntervalDraft[],
  pairings: readonly DraftPairing[] = pairDrafts(engine, drafts)
): IntervalDraftPreview[] => {
  const channels = engine.metadata?.channels
  if (!channels) return []
  const names = draftNameErrors(channels, drafts)
  return pairings.map((pairing, i) => {
    const nameError = names[i]
    return { ...pairing, draft: drafts[i], ...(nameError !== null ? { nameError } : {}) }
  })
}

/* ── Changes: one library.put each ───────────────────────────────── */

/**
 * Create intervals: per draft an interval part with its recipe and an item
 * named by the draft (in the start channel's colour, after the other
 * channels); the engine derives its occurrences on every stimulus row where
 * its start or end channel has any. Lands on the first new channel.
 * Refused when a draft's name is taken or empty, a draft pairs no interval
 * or is already made, or a recipe would be made from itself.
 */
export const planIntervalChannels = (engine: DataEngine, drafts: readonly IntervalDraft[]): IntervalChange => {
  const meta = engine.metadata
  if (!meta) return { ok: false, reason: 'Nothing is loaded.' }
  if (drafts.length === 0) return { ok: false, reason: 'Pick at least one pair.' }
  for (const p of previewIntervalDrafts(engine, drafts)) {
    if (p.nameError !== undefined) return { ok: false, reason: `${p.nameError}.` }
    if (p.madeAs !== null) return { ok: false, reason: `${p.draft.startName} to ${p.draft.endName} is already made as ${p.madeAs}.` }
    if (p.pairedCount === 0) return { ok: false, reason: `${p.draft.name} has no occurrence.` }
  }
  return planIntervals(meta.channels, meta.intervalRecipes, drafts)
}

/**
 * Delete an interval channel: the item and every part of it, with their
 * recipes. Only an item made wholly of interval parts goes; one holding an
 * imported channel is refused, as imported channels are never taken away
 * here.
 */
export const planIntervalRemoval = (engine: DataEngine, item: number): IntervalChange => {
  const meta = engine.metadata
  if (!meta) return { ok: false, reason: 'Nothing is loaded.' }
  const channels = meta.channels
  const parts = channels.isItem(item) ? channels.partsOf(item) : []
  if (parts.length === 0 || parts.some(p => channels.partKind[p] !== CHANNEL_INTERVAL)) return { ok: false, reason: 'Only events made from a start and an end event can be deleted.' }
  return {
    ok: true,
    patch: {
      parts: parts.map(id => ({ id, rec: null })),
      items: [{ id: item, rec: null }],
      order: Uint32Array.from(Array.from(channels.order).filter(id => id !== item)),
    },
    recipes: parts.map(part => ({ part, recipe: null })),
    focus: null,
  }
}
