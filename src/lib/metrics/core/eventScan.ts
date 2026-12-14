import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EVENT_STRIDE } from '$lib/data/binary'
import { getEventChannels } from '$lib/data/engine'
import type { ColouredItemView } from '$lib/data/types'
import type { ScanSource } from './dsl'
import type { PartTable } from '$lib/data/parts/table'

/**
 * THE canonical event axis of one stimulus: its channel items with
 * occurrences, in the channel library's order. The ORDER CONTRACT between
 * event-vector recipes, whose finalize vector is indexed by it, the
 * `pick-event` projection, which resolves names against it, and every
 * consumer labeling per-channel values. Per stimulus, unlike categoryGroups.
 */
export function eventGroups(engine: DataEngine, stimulusId: number): ColouredItemView[] {
  return getEventChannels(engine, stimulusId)
}

/** The axis's names, in `eventGroups` order. */
export function eventGroupNames(engine: DataEngine, stimulusId: number): string[] {
  return eventGroups(engine, stimulusId).map(g => g.name)
}

/**
 * Every channel item's name, in the channel library's order. Instances are
 * workspace-global while a stimulus shows only its channels, so the
 * pick-event picker offers this.
 */
export function eventGroupNamesUnion(engine: DataEngine): string[] {
  const channels = engine.metadata?.channels
  return channels ? Array.from(channels.order, id => channels.itemName[id]) : []
}

/**
 * Merged occurrence stream of one (stimulus, participant), sorted by start.
 * Always typed arrays, so the scan loop stays monomorphic.
 */
export interface EventScanStream {
  starts: Float64Array
  durations: Float64Array
  /** Per-occurrence slot on the `eventGroups` axis. */
  slots: Int16Array
  count: number
  /** `eventGroups(engine, stimulusId).length`. */
  slotCount: number
}

/**
 * Rebuilt per scan, like the category walk in `resolveScanIndex`: runs on
 * result-cache misses only, so no scan-index cache is warranted.
 */
export function resolveEventScan(
  engine: DataEngine,
  stimulusId: number,
  participantId: number
): EventScanStream {
  const groups = eventGroups(engine, stimulusId)
  const view = engine.events
  const buffers = groups.map(g => (view ? view.occurrences(stimulusId, g.id, participantId) : new Float32Array(0)))

  let total = 0
  for (const buf of buffers) total += buf.length
  const count = total / EVENT_STRIDE

  const starts = new Float64Array(count)
  const durations = new Float64Array(count)
  const slots = new Int16Array(count)
  let k = 0
  for (let s = 0; s < buffers.length; s++) {
    const buf = buffers[s]
    for (let i = 0; i < buf.length; i += EVENT_STRIDE) {
      starts[k] = buf[i]
      durations[k] = buf[i + 1]
      slots[k] = s
      k++
    }
  }

  // Indirect stable sort by start (ties keep axis order), permuted into fresh
  // arrays — file buffers carry no cross-channel order guarantee.
  const order = Array.from({ length: count }, (_, i) => i)
  order.sort((a, b) => starts[a] - starts[b])
  const outStarts = new Float64Array(count)
  const outDurations = new Float64Array(count)
  const outSlots = new Int16Array(count)
  for (let i = 0; i < count; i++) {
    const j = order[i]
    outStarts[i] = starts[j]
    outDurations[i] = durations[j]
    outSlots[i] = slots[j]
  }

  return {
    starts: outStarts,
    durations: outDurations,
    slots: outSlots,
    count,
    slotCount: groups.length,
  }
}

/**
 * Event results depend on state the reader-keyed bucket cannot see: the
 * event view (`eventVersion` bumps on load and on every change to the
 * occurrences, the axes or the channels' parts) and the channel items' names
 * and order (a rename or reorder bumps nothing). Both ride the key. Empty for every other recipe, so
 * event edits never evict fixation-metric entries. Reading `eventVersion`
 * ($state) here also hands reactive consumers their dependency. Built once
 * per (channel table, event view, version, stimulus): the table is immutable,
 * so the same inputs give the one string the cache interns.
 */
export function eventCacheToken(
  engine: DataEngine,
  scanSource: ScanSource | undefined,
  stimulusId: number
): string {
  if (scanSource !== 'events') return ''
  const version = engine.eventVersion
  const channels = engine.metadata?.channels
  if (!channels) return eventToken(engine, version, stimulusId)
  let byStimulus = _eventTokens.get(channels)
  if (!byStimulus) _eventTokens.set(channels, (byStimulus = new Map()))
  const memo = byStimulus.get(stimulusId)
  if (memo && memo.version === version && memo.view === engine.events) return memo.token
  const token = eventToken(engine, version, stimulusId)
  byStimulus.set(stimulusId, { version, view: engine.events, token })
  return token
}
const _eventTokens = new WeakMap<PartTable, Map<number, { version: number; view: DataEngine['events']; token: string }>>()

function eventToken(engine: DataEngine, version: number, stimulusId: number): string {
  // '\x1f' separators (the slotSignatures convention): names are
  // free text, so a typable delimiter could make two tables collide.
  return `e${version}|${getEventChannels(engine, stimulusId)
    .map(c => `${c.id}\x1f${c.name}`)
    .join('\x1f')}|`
}
