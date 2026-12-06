/**
 * Custom CSV event files — the 'contributions' enrichment format.
 *
 * Expected columns: stimulus, participant, eventName, start, duration
 * Delimiter: auto-detected (, vs ;)
 * Participant value "*" applies events to all participants.
 *
 * Parsing produces `EventContribution`s (the shared event currency);
 * resolution against a dataset happens later — `mergeEvents` for a
 * dataset being built, `resolveContributionsForEngine` for the live
 * engine (which additionally matches displayed names and inherits AOI
 * colors, both meaningless for a fresh dataset), or
 * `buildDataTypeFromCsvEvents` when the upload carries no gaze data at all.
 */

import type { EnrichmentFormatDefinition } from '../kernel/format'
import { blankDataset, mergeEvents, type EventContribution } from '../kernel/sink'
import type { DataType } from '$lib/data/types'
import { seededEventsSelection } from '$lib/data/types'
import { csvDelimiterOfHeader } from './lib/rows/csvDelimiter'
import { countText, listNames } from '$lib/shared/format'
import { emptyEventBuffers } from '$lib/data/binary/reader.event'

const REQUIRED_COLUMNS = [
  'stimulus',
  'participant',
  'eventName',
  'start',
  'duration',
] as const

type StimulusMapEntry = {
  def: string[]
  perParticipant: number[][]
}

export type StimulusMap = Map<number, Map<string, StimulusMapEntry>>

/** Header sniff shared by the format's `detect` and the parser. */
export function detectCsvEventHeader(headerLine: string): boolean {
  if (!headerLine) return false
  const delimiter = csvDelimiterOfHeader(headerLine)
  const columns = headerLine.split(delimiter).map(c => c.trim())
  return REQUIRED_COLUMNS.every(col => columns.includes(col))
}

/**
 * Parse raw CSV event text into event contributions.
 */
export function parseCsvEventText(text: string): {
  contributions: EventContribution[]
  warnings: string[]
} {
  const contributions: EventContribution[] = []
  const warnings: string[] = []

  const lines = text.split(/\r?\n/)
  if (lines.length === 0) {
    warnings.push('Empty file')
    return { contributions, warnings }
  }

  const headerLine = lines[0]
  const delimiter = csvDelimiterOfHeader(headerLine)
  const headers = headerLine.split(delimiter).map(c => c.trim())

  const idx = {
    stimulus: headers.indexOf('stimulus'),
    participant: headers.indexOf('participant'),
    eventName: headers.indexOf('eventName'),
    start: headers.indexOf('start'),
    duration: headers.indexOf('duration'),
  }

  for (const col of REQUIRED_COLUMNS) {
    if (idx[col] === -1) {
      // Names are case-sensitive; what WAS found makes a near-miss obvious.
      const found = headers.slice(0, 8).join(', ') + (headers.length > 8 ? ', ...' : '')
      warnings.push(`Missing required column: ${col} (found: ${found})`)
      return { contributions, warnings }
    }
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (line === '') continue

    const cells = line.split(delimiter)
    const stimulus = cells[idx.stimulus]?.trim() ?? ''
    const participant = cells[idx.participant]?.trim() ?? ''
    const channel = cells[idx.eventName]?.trim() ?? ''
    const start = Number(cells[idx.start]?.trim())
    const duration = Number(cells[idx.duration]?.trim())

    if (stimulus === '' || channel === '') {
      warnings.push(`Row ${i + 1}: empty stimulus or eventName, skipped`)
      continue
    }
    if (!Number.isFinite(start) || !Number.isFinite(duration)) {
      warnings.push(`Row ${i + 1}: invalid start or duration, skipped`)
      continue
    }
    // A negative duration ends the event before it starts, like a reversed segment.
    if (duration < 0) {
      warnings.push(`Row ${i + 1}: negative duration, skipped`)
      continue
    }

    contributions.push({ stimulus, participant, channel, start, duration })
  }

  return { contributions, warnings }
}

export const csvEventFormat: EnrichmentFormatDefinition = {
  kind: 'enrichment',
  id: 'csv-event',
  displayName: 'CSV events',
  consume: 'contributions',
  detect: probe => detectCsvEventHeader(probe.headerRow),
  parse: parseCsvEventText,
}

/**
 * Resolve contributions against LIVE engine metadata, producing the
 * engine's per-stimulus channel layout. Unlike the kernel's `mergeEvents`
 * (fresh datasets), this matches displayed names too (data may have been
 * renamed) and inherits the color of a same-named AOI.
 */
export function resolveContributionsForEngine(
  contributions: EventContribution[],
  stimuliData: string[][],
  participantsData: string[][],
  participantCount: number,
  aoiData?: string[][][]
): { stimulusMap: StimulusMap; unmatched: UnmatchedEventRows } {
  const unmatched: UnmatchedEventRows = { rows: 0, stimuli: [], participants: [] }
  const noteUnmatched = (names: string[], name: string) => {
    unmatched.rows++
    if (!names.includes(name)) names.push(name)
  }

  // Build name→id lookup maps (check both original [0] and displayed [1] names)
  const stimulusLookup = new Map<string, number>()
  for (let i = 0; i < stimuliData.length; i++) {
    stimulusLookup.set(stimuliData[i][0], i)
    if (stimuliData[i][1]) stimulusLookup.set(stimuliData[i][1], i)
  }

  const participantLookup = new Map<string, number>()
  for (let i = 0; i < participantsData.length; i++) {
    participantLookup.set(participantsData[i][0], i)
    if (participantsData[i][1]) participantLookup.set(participantsData[i][1], i)
  }

  const stimulusMap: StimulusMap = new Map()

  for (const contribution of contributions) {
    const stimulusId = stimulusLookup.get(contribution.stimulus)
    if (stimulusId === undefined) {
      noteUnmatched(unmatched.stimuli, contribution.stimulus)
      continue
    }

    // Resolve participant: "*" means all
    let participantId: number | null = null
    if (contribution.participant !== '*') {
      const pid = participantLookup.get(contribution.participant)
      if (pid === undefined) {
        noteUnmatched(unmatched.participants, contribution.participant)
        continue
      }
      participantId = pid
    }

    // Get or create stimulus entry
    if (!stimulusMap.has(stimulusId)) {
      stimulusMap.set(stimulusId, new Map())
    }
    const channelMap = stimulusMap.get(stimulusId)!

    // Get or create channel entry
    if (!channelMap.has(contribution.channel)) {
      let color = contribution.color ?? '#888888'
      const stimAoiData = aoiData?.[stimulusId]
      if (stimAoiData) {
        for (const aoiRow of stimAoiData) {
          if (
            aoiRow[0] === contribution.channel ||
            aoiRow[1] === contribution.channel
          ) {
            color = aoiRow[2] ?? color
            break
          }
        }
      }
      channelMap.set(contribution.channel, {
        def: [contribution.channel, contribution.channel, color],
        perParticipant: Array.from({ length: participantCount }, () => []),
      })
    }

    const entry = channelMap.get(contribution.channel)!

    // Append stride-2 [start, duration] to appropriate participant slots
    if (participantId !== null) {
      entry.perParticipant[participantId].push(
        contribution.start,
        contribution.duration
      )
    } else {
      for (let p = 0; p < participantCount; p++) {
        entry.perParticipant[p].push(contribution.start, contribution.duration)
      }
    }
  }

  return { stimulusMap, unmatched }
}

/** Rows that matched no loaded stimulus or participant: counted and named,
 *  so the caller can report them instead of dropping them silently. */
export type UnmatchedEventRows = {
  rows: number
  /** Unknown stimulus names, unique, in file order. */
  stimuli: string[]
  /** Unknown participant names, unique, in file order. */
  participants: string[]
}

/** The one report of unmatched rows, null when every row matched:
 *  'Skipped 3 event rows with no loaded stimulus "A" or participant "P9".' */
export function describeUnmatchedEvents({ rows, stimuli, participants }: UnmatchedEventRows): string | null {
  if (rows === 0) return null
  const quoted = (names: string[]) => listNames(names.map(name => `"${name}"`))
  const named = [
    stimuli.length > 0 && `stimulus ${quoted(stimuli)}`,
    participants.length > 0 && `participant ${quoted(participants)}`,
  ].filter(Boolean)
  return `Skipped ${countText(rows, 'event row')} with no loaded ${named.join(' or ')}.`
}

/**
 * Merge source stimulus map into target (concatenating per-participant buffers).
 */
export function mergeIntoStimulusMap(
  target: StimulusMap,
  source: StimulusMap
): void {
  for (const [stimulusId, sourceChannelMap] of source) {
    if (!target.has(stimulusId)) {
      target.set(stimulusId, sourceChannelMap)
      continue
    }
    const targetChannelMap = target.get(stimulusId)!
    for (const [channelName, sourceEntry] of sourceChannelMap) {
      const existing = targetChannelMap.get(channelName)
      if (!existing) {
        targetChannelMap.set(channelName, sourceEntry)
      } else {
        for (let p = 0; p < sourceEntry.perParticipant.length; p++) {
          if (sourceEntry.perParticipant[p].length > 0) {
            if (existing.perParticipant[p].length > 0) {
              existing.perParticipant[p] = [
                ...existing.perParticipant[p],
                ...sourceEntry.perParticipant[p],
              ]
            } else {
              existing.perParticipant[p] = sourceEntry.perParticipant[p]
            }
          }
        }
      }
    }
  }
}

/**
 * Build a complete event-only DataType from CSV event contributions alone (no
 * gaze data). Stimuli and participants are extracted from the contributions
 * themselves; the occurrences are then folded in by `mergeEvents`, THE
 * fresh-dataset resolution rule (which also flips `capabilities.event`).
 * Segments stay empty and `capabilities.segmented` stays false, which is the
 * one flag gaze analysis (plots and metrics alike) hides on.
 *
 * Removed in 1.9.0 because back then every plot required `segmented`;
 * restored for the Event Comparison plot, which consumes event data only.
 *
 * `metricInstances` is deliberately left empty: starters are seeded by the
 * caller (IngestService), the same main-thread seam fresh gaze datasets use —
 * this module is bundled into the ingest worker via the format registry and
 * must not pull in the metric registry.
 */
export function buildDataTypeFromCsvEvents(contributions: EventContribution[]): {
  data: DataType
  warnings: string[]
} {
  const warnings: string[] = []

  // Unique ORIGINAL names in file order — the identity rule `mergeEvents`
  // resolves against.
  const stimulusNames = [...new Set(contributions.map(c => c.stimulus))]
  const participantNames = [
    ...new Set(contributions.map(c => c.participant).filter(p => p !== '*')),
  ]
  if (participantNames.length === 0) {
    participantNames.push('Participant')
    warnings.push(
      'All rows use wildcard participant "*". Created a default participant.'
    )
  }
  const stimuliCount = stimulusNames.length
  const participantCount = participantNames.length

  // `capabilities.event` is flipped by mergeEvents below. No gaze categories
  // on the axis, so no seeded category selection (SegmentWriter skips it for
  // fixation-only sources for the same reason).
  const blank = blankDataset()
  const data: DataType = {
    ...blank,
    // Single-element `[name]` rows: the shape SegmentWriter ships for fresh
    // datasets (displayed name falls back to the original).
    stimuli: {
      data: stimulusNames.map(name => [name]),
      orderVector: stimulusNames.map((_, i) => i),
    },
    participants: {
      data: participantNames.map(name => [name]),
      orderVector: participantNames.map((_, i) => i),
    },
    eventsSelections: [seededEventsSelection(1)],
    aois: {
      data: Array.from({ length: stimuliCount }, () => []),
      orderVector: Array.from({ length: stimuliCount }, () => []),
    },
    segments: {
      ...blank.segments,
      indexTable: new Uint32Array(stimuliCount * participantCount * 2),
      maxParticipants: participantCount,
      stimuliCount,
    },
    eventData: {
      data: Array.from({ length: stimuliCount }, () => []),
      orderVector: [],
      events: emptyEventBuffers(stimuliCount),
    },
  }

  warnings.push(...mergeEvents(data, contributions))
  return { data, warnings }
}
