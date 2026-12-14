import { type BinaryEventBuffers, EVENT_STRIDE } from './schema'

const EMPTY_OCCURRENCES = new Float32Array(0)

/** No occurrences on no rows. */
const noBuffers = (): BinaryEventBuffers => ({
  occurrenceBuffer: new Float32Array(0),
  channelOffsets: new Uint32Array(1),
  channelPart: new Uint32Array(0),
  indexTable: new Uint32Array(0),
  maxParticipants: 0,
  stimuliCount: 0,
})

/**
 * Zero-allocation reader over what counts of the event occurrences, by
 * row: the binary form the engine resolves from its `EventStore` (newest
 * entry per cell, and the derived cells) and keeps outside runes. Plots read
 * items through the engine's `EventView`, which gathers rows and parts into
 * items; this is what the view and the event library read. Rebuilt
 * wholesale when events change (an import, its undo, an interval derived or
 * taken away), never in a render loop.
 */
export class EventBufferReader {
  #buffers: BinaryEventBuffers = noBuffers()

  constructor(buffers: BinaryEventBuffers | null = null) {
    if (buffers) this.#buffers = buffers
  }

  get buffers(): BinaryEventBuffers {
    return this.#buffers
  }

  adopt(buffers: BinaryEventBuffers): void {
    this.#buffers = buffers
  }

  get stimuliCount(): number {
    return this.#buffers.stimuliCount
  }

  get participantCount(): number {
    return this.#buffers.maxParticipants
  }

  /** Channels stored for a stimulus row. */
  channelCount(stimulus: number): number {
    const b = this.#buffers
    return stimulus < 0 || stimulus >= b.stimuliCount ? 0 : b.channelOffsets[stimulus + 1] - b.channelOffsets[stimulus]
  }

  /** The channel part of a stimulus row's channel `c`. */
  channelPart(stimulus: number, c: number): number {
    return this.#buffers.channelPart[this.#buffers.channelOffsets[stimulus] + c]
  }

  /** The stimulus row's channel holding `part`, or -1. */
  channelOf(stimulus: number, part: number): number {
    const n = this.channelCount(stimulus)
    for (let c = 0; c < n; c++) if (this.channelPart(stimulus, c) === part) return c
    return -1
  }

  /** A view of one cell's stride-2 occurrences; empty out of range. */
  occurrences(stimulus: number, c: number, participant: number): Float32Array {
    const b = this.#buffers
    if (participant < 0 || participant >= b.maxParticipants || c < 0 || c >= this.channelCount(stimulus)) return EMPTY_OCCURRENCES
    const at = ((b.channelOffsets[stimulus] + c) * b.maxParticipants + participant) * 2
    const start = b.indexTable[at]
    const end = b.indexTable[at + 1]
    return end > start ? b.occurrenceBuffer.subarray(start, end) : EMPTY_OCCURRENCES
  }

  /** Occurrences of `part` on every stimulus and participant. */
  partOccurrenceCount(part: number): number {
    const b = this.#buffers
    let total = 0
    for (let g = 0; g < b.channelPart.length; g++) {
      if (b.channelPart[g] !== part) continue
      for (let p = 0; p < b.maxParticipants; p++) {
        const at = (g * b.maxParticipants + p) * 2
        total += (b.indexTable[at + 1] - b.indexTable[at]) / EVENT_STRIDE
      }
    }
    return total
  }

  /** True if any stimulus has any occurrence. */
  hasAnyEvents(): boolean {
    return this.#buffers.occurrenceBuffer.length > 0
  }

  /** One stimulus row, nested: per channel `[part, buffer per participant row]`. */
  stimulusJson(stimulus: number): [number, number[][]][] {
    const out: [number, number[][]][] = []
    for (let c = 0; c < this.channelCount(stimulus); c++) {
      const buffers: number[][] = []
      for (let p = 0; p < this.#buffers.maxParticipants; p++) buffers.push(Array.from(this.occurrences(stimulus, c, p)))
      out.push([this.channelPart(stimulus, c), buffers])
    }
    return out
  }
}
