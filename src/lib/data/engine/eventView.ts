import { EVENT_STRIDE } from '../binary/schema'
import type { EventBufferReader } from '../binary/reader.event'
import { NONE, type PartTable } from '../parts/table'

const EMPTY = new Float32Array(0)
const EMPTY_U32 = new Uint32Array(0)

/**
 * The event occurrences as plots and metrics read them: per (stimulus item,
 * channel item, participant item), every occurrence of the channel's parts
 * on the items' rows, in time order. The store stays per row and part; a
 * cell with one source run is a view into the store, only a cell gathered
 * from several runs is copied (sorted by start). Derived at load and after
 * every change to the occurrences, the axes or the channels; never saved.
 * Any row addresses its item's cell.
 */
export class EventView {
  readonly stimuliCount: number
  readonly participantCount: number
  private readonly stimulusItem: Uint32Array
  private readonly participantItem: Uint32Array
  private readonly channelCount: number
  /** CSR by stimulus item: the channel items with occurrences on it, in channel order. */
  private readonly channelStart: Uint32Array
  private readonly channelItems: Uint32Array
  /** Per (stimulus item, channel item), its position in `channelItems`, -1 when absent. */
  private readonly channelAt: Int32Array
  /** Per (channel position, participant row) [start, end) into the store, or past its end into `extra`. */
  private readonly ranges: Uint32Array
  private readonly source: Float32Array
  private readonly extra: Float32Array

  constructor(store: EventBufferReader, stimuli: PartTable, participants: PartTable, channels: PartTable) {
    const S = stimuli.partIds
    const P = participants.partIds
    const C = channels.itemIds
    this.stimuliCount = S
    this.participantCount = P
    this.stimulusItem = stimuli.partItem
    this.participantItem = participants.partItem
    this.channelCount = C
    this.source = store.buffers.occurrenceBuffer
    const sourceLength = this.source.length
    const rows = stimuli.members
    const people = participants.members
    const channelStart = new Uint32Array(S + 1)
    const channelItems: number[] = []
    const channelAt = new Int32Array(S * C).fill(-1)
    const live = (part: number): number => {
      const item = channels.isPart(part) ? channels.partItem[part] : NONE
      return item !== NONE && channels.isItem(item) ? item : NONE
    }
    // The channel items on each stimulus item, in channel order.
    const onItem: number[][] = Array.from({ length: S }, () => [])
    for (const si of stimuli.order) {
      const seen = new Set<number>()
      for (let a = rows.start[si]; a < rows.start[si + 1]; a++) {
        const s = rows.parts[a]
        for (let c = 0; c < store.channelCount(s); c++) {
          const item = live(store.channelPart(s, c))
          if (item !== NONE) seen.add(item)
        }
      }
      onItem[si] = [...seen].sort((x, y) => channels.slotOf[x] - channels.slotOf[y])
    }
    for (let s = 0; s < S; s++) {
      channelStart[s] = channelItems.length
      for (const item of onItem[s]) {
        channelAt[s * C + item] = channelItems.length
        channelItems.push(item)
      }
    }
    channelStart[S] = channelItems.length
    const ranges = new Uint32Array(channelItems.length * P * 2)
    const extra: number[] = []
    const runs: [number, number][] = []
    for (const si of stimuli.order) {
      for (let k = channelStart[si]; k < channelStart[si + 1]; k++) {
        const item = channelItems[k]
        for (const pi of participants.order) {
          runs.length = 0
          for (let a = rows.start[si]; a < rows.start[si + 1]; a++) {
            const s = rows.parts[a]
            for (let c = 0; c < store.channelCount(s); c++) {
              if (live(store.channelPart(s, c)) !== item) continue
              for (let b = people.start[pi]; b < people.start[pi + 1]; b++) {
                const run = store.occurrences(s, c, people.parts[b])
                if (run.length > 0) runs.push([(run.byteOffset - this.source.byteOffset) / Float32Array.BYTES_PER_ELEMENT, run.length])
              }
            }
          }
          const at = (k * P + pi) * 2
          if (runs.length === 1) {
            ranges[at] = runs[0][0]
            ranges[at + 1] = runs[0][0] + runs[0][1]
          } else if (runs.length > 1) {
            // Several runs: copied once, in time order.
            const pairs: [number, number][] = []
            for (const [from, n] of runs) for (let i = from; i < from + n; i += EVENT_STRIDE) pairs.push([this.source[i], this.source[i + 1]])
            pairs.sort((x, y) => x[0] - y[0])
            ranges[at] = sourceLength + extra.length
            for (const [start, duration] of pairs) extra.push(start, duration)
            ranges[at + 1] = sourceLength + extra.length
          }
        }
      }
    }
    this.channelStart = channelStart
    this.channelItems = Uint32Array.from(channelItems)
    this.channelAt = channelAt
    this.ranges = ranges
    this.extra = Float32Array.from(extra)
  }

  private stimulus(row: number): number {
    return row >= 0 && row < this.stimuliCount ? this.stimulusItem[row] : NONE
  }

  /** The channel items with occurrences on the stimulus row's item, in channel order. */
  channelsOn(stimulus: number): Uint32Array {
    const s = this.stimulus(stimulus)
    return s === NONE || s >= this.stimuliCount ? EMPTY_U32 : this.channelItems.subarray(this.channelStart[s], this.channelStart[s + 1])
  }

  /** Whether the stimulus row's item has any occurrence. */
  hasEvents(stimulus: number): boolean {
    return this.channelsOn(stimulus).length > 0
  }

  /** The cell's stride-2 occurrences `[start, duration, ...]`, in time order; a view, never a copy. */
  occurrences(stimulus: number, channel: number, participant: number): Float32Array {
    const s = this.stimulus(stimulus)
    if (s === NONE || s >= this.stimuliCount || channel < 0 || channel >= this.channelCount || participant < 0 || participant >= this.participantCount) return EMPTY
    const k = this.channelAt[s * this.channelCount + channel]
    if (k < 0) return EMPTY
    const at = (k * this.participantCount + this.participantItem[participant]) * 2
    const start = this.ranges[at]
    const end = this.ranges[at + 1]
    if (end <= start) return EMPTY
    const n = this.source.length
    return start >= n ? this.extra.subarray(start - n, end - n) : this.source.subarray(start, end)
  }

  /** Occurrences of a channel item on a stimulus item, over every participant. */
  count(stimulus: number, channel: number): number {
    let total = 0
    for (let p = 0; p < this.participantCount; p++) if (this.participantItem[p] === p) total += this.occurrences(stimulus, channel, p).length / EVENT_STRIDE
    return total
  }
}
