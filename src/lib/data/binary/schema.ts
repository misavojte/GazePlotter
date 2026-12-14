/**
 * Binary stores kept outside runes: the event occurrence buffers, and the
 * fixation category reservation the segments and categories share.
 */

export const FIXATION_CATEGORY_ID = 0

/**
 * The name of the fixation type (part 0 of the eye-movement types): the
 * ingest interner's seed and the row parsers' local seed maps.
 */
export const FIXATION_SEED_NAME = 'Fixation' as const // Category ID reserved for fixations

/**
 * Stride of the flat event occurrence buffer: [start, duration, ...].
 */
export const EVENT_STRIDE = 2 as const

/**
 * The event occurrences, binary: the event analogue of segment evidence,
 * per (stimulus row, channel part, participant row). The hot scarf overlay
 * loop reads these directly instead of paying a Svelte `$state` proxy `get`
 * per element. Which item a channel part counts for lives in the channel
 * library (`DataType.channels`); only the occurrence numbers live here.
 */
export interface BinaryEventBuffers {
  /**
   * Flat occurrence storage: Float32Array, EVENT_STRIDE fields per
   * occurrence, all (stimulus, channel, participant) buffers concatenated.
   * Layout per occurrence: [startMs, durationMs]; duration 0 = instant.
   */
  occurrenceBuffer: Float32Array

  /**
   * CSR by stimulus row, length `stimuliCount + 1`: the stimulus's channels
   * are the global channels `channelOffsets[s] .. channelOffsets[s + 1]`.
   */
  channelOffsets: Uint32Array

  /** Per global channel, the channel part it holds the occurrences of. */
  channelPart: Uint32Array

  /**
   * [start, end) element ranges into `occurrenceBuffer`, per
   * (globalChannel, participant). Entry index =
   * `(globalChannel * maxParticipants + participantId) * 2`.
   * Occurrence count for a cell is `(end - start) / EVENT_STRIDE`.
   */
  indexTable: Uint32Array

  /** Participant rows (index-table stride). */
  maxParticipants: number

  /** Stimulus rows. */
  stimuliCount: number
}
