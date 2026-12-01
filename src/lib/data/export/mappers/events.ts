import { type DataType } from '$lib/data/types'
import { EventBufferReader, EVENT_STRIDE } from '$lib/data/binary'
import { groupByDisplayedName } from '$lib/data/engine/utils/grouping'
import {
  getDefaultEventChannelColor,
  interpretOrdered,
} from '$lib/data/engine/utils/interpreters'
import { INTERVAL_CHANNEL_MARKER } from '$lib/data/engine/eventIntervals'
import type { ExportNaming } from '../types'
import {
  type CsvFormatOptions,
  type DecimalSeparator,
  resolveCsvFormatOptions,
  formatNumberForCsv,
} from '../encoders/csv'
import { naturalCompare } from '$lib/shared/naturalCompare'
import { batchCsvs, unifiedCsv } from './utils'

// `eventName` (not `event`) is the channel column the CSV event-enrichment
// importer requires, so a unified export re-imports as an event file.
const EVENT_BATCH_HEADER = ['eventName', 'start', 'duration']

type EventCsvRow = {
  stimulus: string
  participant: string
  event: string
  start: number
  duration: number
}

/**
 * One exported event channel: a display label and the underlying channel ids
 * whose occurrences feed it. In displayed mode several imported channels can
 * merge into one (same displayed name), so `memberIds` may hold more than one.
 */
type ResolvedEventChannel = { name: string; memberIds: number[] }

/**
 * Resolves the event channels to export for one stimulus.
 *
 * - 'displayed' (default): visible channels (hidden excluded) in display order,
 *   grouped + merged by displayed name, labelled by displayed name. Derived
 *   interval channels are included (they are part of the on-screen result).
 * - 'raw': every imported channel in storage order, including hidden ones,
 *   labelled by original name, never grouped. Derived interval channels are
 *   excluded (they are a display-time derivation, not imported data).
 *
 * `channelNames` keeps only channels with those DISPLAYED names, in both
 * modes: the same displayed name is the same channel everywhere.
 */
function resolveEventChannels(
  data: DataType,
  stimulusIndex: number,
  displayed: boolean,
  channelNames?: ReadonlySet<string>
): ResolvedEventChannel[] {
  const defs = data.eventData.data[stimulusIndex]
  if (!defs || defs.length === 0) return []

  const interpreted = interpretOrdered(
    defs,
    data.eventData.orderVector?.[stimulusIndex] ?? [],
    getDefaultEventChannelColor
  )
  const channels = channelNames
    ? interpreted.filter(ch => channelNames.has(ch.displayedName))
    : interpreted

  if (!displayed) {
    const kept = new Set(channels.map(ch => ch.id))
    const raw: ResolvedEventChannel[] = []
    for (let id = 0; id < defs.length; id++) {
      const def = defs[id]
      if (!def) continue
      if (def[3] === INTERVAL_CHANNEL_MARKER) continue
      if (channelNames && !kept.has(id)) continue
      raw.push({ name: def[0] ?? '', memberIds: [id] })
    }
    return raw
  }

  // Label by the resolved displayed name exactly as the scarf legend and the
  // AOI/category exporters do (interpretRow's shared rule): an explicitly
  // cleared displayed name stays empty rather than falling back to the original.
  return groupByDisplayedName(channels).map(group => ({
    name: group.displayedName,
    memberIds: group.memberIds,
  }))
}

/**
 * Flattens the binary event occurrence store into one row per occurrence,
 * ordered stimulus -> participant -> start time (mirroring the segment export's
 * per-participant timeline ordering).
 */
function convertEventData(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  channelNames?: ReadonlySet<string>,
  naming: ExportNaming = 'displayed'
): EventCsvRow[] {
  const result: EventCsvRow[] = []
  const displayed = naming !== 'raw'

  const reader = new EventBufferReader()
  reader.load(data.eventData.events)

  const participantCount = data.participants.data.length

  for (
    let stimulusIndex = 0;
    stimulusIndex < data.stimuli.data.length;
    stimulusIndex++
  ) {
    const stimulusId = stimulusIndex.toString() // id is index
    if (stimulusIds && !stimulusIds.has(stimulusId)) continue

    const channels = resolveEventChannels(data, stimulusIndex, displayed, channelNames)
    if (channels.length === 0) continue

    const stimulusName = displayed
      ? (data.stimuli.data[stimulusIndex][1] ?? data.stimuli.data[stimulusIndex][0])
      : data.stimuli.data[stimulusIndex][0]

    for (
      let participantIndex = 0;
      participantIndex < participantCount;
      participantIndex++
    ) {
      // id is index, mirroring the stimulus filter above
      if (participantIds && !participantIds.has(participantIndex.toString()))
        continue
      const occurrences: { event: string; start: number; duration: number }[] =
        []

      for (const channel of channels) {
        for (const memberId of channel.memberIds) {
          const buffer = reader.getOccurrences(
            stimulusIndex,
            memberId,
            participantIndex
          )
          for (let i = 0; i < buffer.length; i += EVENT_STRIDE) {
            occurrences.push({
              event: channel.name,
              start: buffer[i],
              duration: buffer[i + 1],
            })
          }
        }
      }

      if (occurrences.length === 0) continue

      occurrences.sort(
        (a, b) => a.start - b.start || naturalCompare(a.event, b.event)
      )

      const participantName = displayed
        ? (data.participants.data[participantIndex][1] ?? data.participants.data[participantIndex][0])
        : data.participants.data[participantIndex][0]
      for (const occurrence of occurrences) {
        result.push({
          stimulus: stimulusName,
          participant: participantName,
          event: occurrence.event,
          start: occurrence.start,
          duration: occurrence.duration,
        })
      }
    }
  }

  return result
}

/** The EVENT_BATCH_HEADER-aligned cells of one occurrence row; the unified
 *  export prepends [stimulus, participant]. */
function eventCells(
  item: EventCsvRow,
  decimalSeparator: DecimalSeparator
): string[] {
  return [
    item.event,
    formatNumberForCsv(item.start, decimalSeparator),
    formatNumberForCsv(item.duration, decimalSeparator),
  ]
}

/**
 * Generates a single unified CSV string for all event occurrences in the dataset.
 */
export function generateEventUnifiedCsv(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  channelNames?: ReadonlySet<string>,
  options?: CsvFormatOptions,
  naming: ExportNaming = 'displayed'
): string {
  const { decimalSeparator } = resolveCsvFormatOptions(options)
  const csvPreData = convertEventData(data, stimulusIds, participantIds, channelNames, naming)
  const cells = (item: EventCsvRow) => eventCells(item, decimalSeparator)
  return unifiedCsv(csvPreData, EVENT_BATCH_HEADER, cells, options)
}

/**
 * Generates individual CSV strings for each participant/stimulus combination,
 * for batch (ZIP) export.
 */
export function generateEventBatchCsv(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  channelNames?: ReadonlySet<string>,
  options?: CsvFormatOptions,
  naming: ExportNaming = 'displayed'
): Array<{ fileName: string; content: string }> {
  const { decimalSeparator } = resolveCsvFormatOptions(options)
  const csvPreData = convertEventData(data, stimulusIds, participantIds, channelNames, naming)
  const cells = (item: EventCsvRow) => eventCells(item, decimalSeparator)
  return batchCsvs(csvPreData, EVENT_BATCH_HEADER, cells, options)
}
