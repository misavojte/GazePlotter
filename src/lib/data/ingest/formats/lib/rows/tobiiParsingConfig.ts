import type { Answer } from '../../../kernel/question'
import type { SuffixPair } from '$lib/data/events/intervals'

/** The event names that open and close an interval in a Tobii Pro Lab export: `Task 3 IntervalStart`. */
export const TOBII_INTERVAL_MARKERS: SuffixPair = { startSuffix: 'IntervalStart', endSuffix: 'IntervalEnd' }

/**
 * How the Tobii parser reads a file: `{}` is media-column parsing without
 * frame lanes. Events need no config: intervals are derived after import
 * (`$lib/data/engine/eventIntervals.ts`).
 */
export interface TobiiParsingConfig {
  /** URLStart/URLEnd web-stimulus events define the stimuli instead of the media column. */
  web?: boolean
  /** The interval markers whose open intervals bound mapped gaze (frame lanes). */
  markers?: SuffixPair
}

/** The config an answer names; none (no Event column) is media parsing. */
export function tobiiConfig(answer: Answer | null): TobiiParsingConfig {
  return { web: answer?.word === 'web', markers: TOBII_INTERVAL_MARKERS }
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
