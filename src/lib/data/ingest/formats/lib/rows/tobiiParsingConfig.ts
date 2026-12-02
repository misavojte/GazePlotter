import type { Answer } from '../../../kernel/question'

/**
 * How the Tobii parser finds stimuli. Keys are opt-in; `{}` is media-column
 * parsing. Suffix keys match Event-row names; the rest names the stimulus.
 * Events need no config: intervals are derived after import
 * (`$lib/data/engine/eventIntervals.ts`).
 */
export interface TobiiParsingConfig {
  /** Suffix of Event rows that OPEN a stimulus interval (name = rest). */
  stimulusStartSuffix?: string
  /** Suffix of Event rows that CLOSE a stimulus interval. */
  stimulusEndSuffix?: string
  /** Present when URLStart/URLEnd web-stimulus events define stimuli. */
  stimulusWeb?: true
}

/** The config an answer names; none (no Event column) is media parsing. */
export function tobiiConfig(answer: Answer | null): TobiiParsingConfig {
  switch (answer?.word) {
    case 'intervals':
      return { stimulusStartSuffix: 'IntervalStart', stimulusEndSuffix: 'IntervalEnd' }
    case 'web':
      return { stimulusWeb: true }
    case 'markers':
      return { stimulusStartSuffix: answer.params[0], stimulusEndSuffix: answer.params[1] }
    default:
      return {}
  }
}

/**
 * Tobii Pro Lab system events that never become event channels — recording
 * lifecycle, sync pulses, and web-navigation markers (the latter drive
 * web-stimulus parsing). Format-owned, not user config. Exact names,
 * compared byte-for-byte against the Event column.
 */
export const TOBII_SYSTEM_EVENTS: readonly string[] = [
  'RecordingStart',
  'RecordingEnd',
  'RecordingPause',
  'RecordingResume',
  'SyncPortInHigh',
  'SyncPortInLow',
  'SyncPortOutHigh',
  'SyncPortOutLow',
  'TTLIn',
  'TTLOut',
  'URLStart',
  'URLEnd',
]
