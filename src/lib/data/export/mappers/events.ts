import { type DataType } from '$lib/data/types'
import { EventBufferReader, EVENT_STRIDE } from '$lib/data/binary'
import { EventView } from '$lib/data/engine/eventView'
import { currentEvents } from '$lib/data/events/intervals'
import { CHANNEL_IMPORTED } from '$lib/data/libraries'
import type { ExportNaming } from '../types'
import { naturalCompare } from '$lib/shared/naturalCompare'
import type { ExportTable, RowSource } from './utils'

// `eventName` (not `event`) is the channel column the CSV event-enrichment
// importer requires, so a unified export re-imports as an event file.
const EVENT_BATCH_HEADER = ['eventName', 'start', 'duration']

type Occurrence = { event: string; start: number; duration: number }

/**
 * One row per event occurrence, ordered stimulus -> participant -> start time
 * (mirroring the segment export's per-participant timeline ordering), written
 * one recording at a time: only that recording's occurrences are held, to sort.
 *
 * - 'displayed' (default): per stimulus and participant item, every channel
 *   item with occurrences there, labelled by the items' names; derived
 *   interval channels are included (they are part of the on-screen result).
 * - 'raw': per imported stimulus and participant row, every imported channel
 *   part, labelled by the names in the file; derived interval channels are
 *   left out (they are not imported data).
 *
 * `stimulusIds` and `participantIds` are item ids (a row is kept when its
 * item is); `channelNames` keeps only channels whose item has one of those
 * names, in both modes.
 */
const eventRows = (
  data: DataType,
  { stimulusIds, participantIds, channelNames, naming }: EventSelection
): RowSource => sink => {
  const { stimuli, participants, channels } = data
  // What counts: per cell the newest import, and the interval channels derived from their recipes.
  const reader = new EventBufferReader(currentEvents(data.events, channels, data.intervalRecipes, stimuli.partIds, participants.partIds))
  const keepStimulus = (row: number) => !stimulusIds || stimulusIds.has(String(stimuli.partItem[row]))
  const keepParticipant = (row: number) => !participantIds || participantIds.has(String(participants.partItem[row]))
  const keepChannel = (item: number) => !channelNames || channelNames.has(channels.itemName[item] ?? '')
  const emit = (stimulus: string, participant: string, occurrences: Occurrence[]) => {
    if (occurrences.length === 0) return
    occurrences.sort((a, b) => a.start - b.start || naturalCompare(a.event, b.event))
    sink.recording(stimulus, participant)
    for (const { event, start, duration } of occurrences)
      sink.row([event, start, duration])
  }

  if (naming === 'raw') {
    for (let s = 0; s < reader.stimuliCount; s++) {
      if (!keepStimulus(s)) continue
      for (let p = 0; p < participants.partIds; p++) {
        if (!keepParticipant(p)) continue
        const occurrences: Occurrence[] = []
        for (let c = 0; c < reader.channelCount(s); c++) {
          const part = reader.channelPart(s, c)
          if (!channels.isPart(part) || channels.partKind[part] !== CHANNEL_IMPORTED || !keepChannel(channels.partItem[part])) continue
          const buffer = reader.occurrences(s, c, p)
          for (let i = 0; i < buffer.length; i += EVENT_STRIDE) occurrences.push({ event: channels.partName[part], start: buffer[i], duration: buffer[i + 1] })
        }
        emit(stimuli.partName[s], participants.partName[p], occurrences)
      }
    }
    return
  }

  const view = new EventView(reader, stimuli, participants, channels)
  for (const s of stimuli.order) {
    if (!keepStimulus(s)) continue
    const on = Array.from(view.channelsOn(s)).filter(keepChannel)
    if (on.length === 0) continue
    for (const p of participants.order) {
      if (!keepParticipant(p)) continue
      const occurrences: Occurrence[] = []
      for (const item of on) {
        const buffer = view.occurrences(s, item, p)
        for (let i = 0; i < buffer.length; i += EVENT_STRIDE) occurrences.push({ event: channels.itemName[item], start: buffer[i], duration: buffer[i + 1] })
      }
      emit(stimuli.itemName[s], participants.itemName[p], occurrences)
    }
  }
}

/** Which occurrences an event table holds (item ids; unset = all), and how it names and writes them. */
export type EventSelection = {
  stimulusIds?: ReadonlySet<string>
  participantIds?: ReadonlySet<string>
  /** Displayed channel names to keep. */
  channelNames?: ReadonlySet<string>
  naming?: ExportNaming
}

/** The exported event occurrences, one recording at a time. */
export function eventTable(data: DataType, selection: EventSelection = {}): ExportTable {
  return { header: EVENT_BATCH_HEADER, rows: eventRows(data, selection) }
}
