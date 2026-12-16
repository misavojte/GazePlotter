/**
 * Custom CSV event files — the 'contributions' enrichment format.
 *
 * Expected columns: stimulus, participant, eventName, start, duration
 * Delimiter: auto-detected (, vs ;)
 * Participant value "*" applies events to all participants.
 *
 * Parsing produces `EventContribution`s (the shared event currency);
 * resolution against a dataset, fresh or loaded, is the kernel's
 * `resolveEvents`; `buildDataTypeFromCsvEvents` makes the dataset when the
 * upload carries no gaze data at all.
 */

import type { EnrichmentFormatDefinition } from '../kernel/format'
import { blankDataset, mergeEvents, type EventContribution } from '../kernel/sink'
import type { DataType } from '$lib/data/types'
import { AoiTable } from '$lib/data/aois/table'
import { seededEventsSelection } from '$lib/data/types'
import { csvDelimiterOfHeader } from './lib/rows/csvDelimiter'
import { emptySegmentTable, US_PER_MS } from '$lib/data/evidence/store'
import { rowLibrary } from '$lib/data/parts/library'

const REQUIRED_COLUMNS = [
  'stimulus',
  'participant',
  'eventName',
  'start',
  'duration',
] as const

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
  detect: probe => detectCsvEventHeader(probe.headerRow),
  parse: parseCsvEventText,
}

/**
 * The recordings an event file alone stands for: one per stimulus and
 * participant it names together (`*`: every participant), on its own clock,
 * lasting to its last occurrence's end, with no eye movements. The trials
 * then exist, so their events are counted, and a participant shown no
 * occurrence on a stimulus is not recorded there.
 */
function eventRecordings(contributions: readonly EventContribution[], stimuli: readonly string[], participants: readonly string[]): Pick<DataType['evidence'], 'recordings' | 'segments'> {
  const P = participants.length
  const endMs = new Map<number, number>()
  const participantRow = new Map(participants.map((name, p) => [name, p]))
  stimuli.forEach((stimulus, s) => {
    for (const c of contributions) {
      if (c.stimulus !== stimulus) continue
      const rows = c.participant === '*' ? participants.map((_, p) => p) : [participantRow.get(c.participant) ?? -1]
      for (const p of rows) if (p >= 0) endMs.set(s * P + p, Math.max(endMs.get(s * P + p) ?? 0, c.start + c.duration))
    }
  })
  const recordings = [...endMs].sort(([a], [b]) => a - b).map(([cell, end], id) => {
    const stimulus = Math.floor(cell / P)
    const durationUs = end * US_PER_MS
    return { id, participant: cell % P, name: participants[cell % P], clock: 'cell' as const, originUs: 0, durationUs, sections: [{ stimulus, startUs: 0, endUs: durationUs }], frame: 'unknown' as const }
  })
  return { recordings, segments: emptySegmentTable(recordings.length) }
}

/**
 * Build a complete event-only DataType from CSV event contributions alone (no
 * gaze data). Stimuli and participants are extracted from the contributions
 * themselves, one recording per stimulus and participant named together
 * (`eventRecordings`); the occurrences are then folded in by `mergeEvents`
 * (`resolveEvents`). The recordings have no eye movements,
 * so gaze analysis (plots and metrics alike) is not offered.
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
  // No gaze categories on the axis, so no seeded category selection
  // (SegmentWriter skips it for fixation-only sources for the same reason).
  const blank = blankDataset()
  const data: DataType = {
    ...blank,
    // One row per name, each its own item: what SegmentWriter ships for fresh datasets.
    stimuli: rowLibrary(stimulusNames),
    participants: rowLibrary(participantNames),
    eventsSelections: [seededEventsSelection(1)],
    aois: AoiTable.empty(),
    evidence: { ...blank.evidence, ...eventRecordings(contributions, stimulusNames, participantNames) },
  }

  warnings.push(...mergeEvents(data, contributions))
  return { data, warnings }
}
