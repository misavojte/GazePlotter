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
  resolveCsvFormatOptions,
  formatNumberForCsv,
} from '../encoders/csv'
import { naturalCompare } from '$lib/shared/naturalCompare'
import { batchCsvs, unifiedCsv, type RowSource } from './utils'

// `eventName` (not `event`) is the channel column the CSV event-enrichment
// importer requires, so a unified export re-imports as an event file.
const EVENT_BATCH_HEADER = ['eventName', 'start', 'duration']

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
 * One row per event occurrence, ordered stimulus -> participant -> start time
 * (mirroring the segment export's per-participant timeline ordering), written
 * one recording at a time: only that recording's occurrences are held, to sort.
 */
const eventRows = (
  data: DataType,
  stimulusIds: Set<string> | undefined,
  participantIds: Set<string> | undefined,
  channelNames: ReadonlySet<string> | undefined,
  options: CsvFormatOptions | undefined,
  naming: ExportNaming
): RowSource => sink => {
  const displayed = naming !== 'raw'
  const { decimalSeparator } = resolveCsvFormatOptions(options)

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

      sink.recording(
        stimulusName,
        displayed
          ? (data.participants.data[participantIndex][1] ?? data.participants.data[participantIndex][0])
          : data.participants.data[participantIndex][0]
      )
      for (const { event, start, duration } of occurrences)
        sink.row([event, formatNumberForCsv(start, decimalSeparator), formatNumberForCsv(duration, decimalSeparator)])
    }
  }
}

/** One CSV of every exported event occurrence. */
export function generateEventUnifiedCsv(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  channelNames?: ReadonlySet<string>,
  options?: CsvFormatOptions,
  naming: ExportNaming = 'displayed'
): Blob {
  return unifiedCsv(EVENT_BATCH_HEADER, eventRows(data, stimulusIds, participantIds, channelNames, options, naming), options)
}

/** One CSV per participant/stimulus recording, for the ZIP export. */
export function generateEventBatchCsv(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  channelNames?: ReadonlySet<string>,
  options?: CsvFormatOptions,
  naming: ExportNaming = 'displayed'
): { fileName: string; content: Blob }[] {
  return batchCsvs(EVENT_BATCH_HEADER, eventRows(data, stimulusIds, participantIds, channelNames, options, naming), options)
}
