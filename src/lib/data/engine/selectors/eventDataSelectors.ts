import type { ColouredItemView } from '$lib/data/types'
import type { DataEngine } from '../dataEngine.svelte'
import { countText } from '$lib/shared/format'

/** Whether the stimulus row's item has any event occurrence. */
export const hasEventsForStimulus = (engine: DataEngine, stimulusId: number): boolean => {
  void engine.eventVersion
  return engine.events?.hasEvents(stimulusId) ?? false
}

/**
 * The event channels with occurrences on a stimulus, in the channel
 * library's order: channel items by id, as plots and metrics read them.
 */
export const getEventChannels = (engine: DataEngine, stimulusId: number): ColouredItemView[] => {
  const meta = engine.metadata
  if (!meta) throw new Error('Data engine metadata not available')
  void engine.eventVersion
  const view = engine.events
  if (!view) return []
  const table = meta.channels
  return Array.from(view.channelsOn(stimulusId), id => ({ id, name: table.itemName[id] ?? '', color: table.itemColor[id] ?? '' }))
}

/**
 * Resolves an event SELECTION id to its name set, `null` meaning no
 * narrowing. Matched by channel name, portable across stimuli; a selection
 * holding no names, which the seeded "No events" is, narrows to nothing.
 * Unset / 0 / unknown → `null`.
 */
export const resolveEventSelectionNames = (engine: DataEngine, eventSelectionId: number | undefined = undefined): Set<string> | null => {
  if (eventSelectionId == null || eventSelectionId <= 0) return null
  const selection = (engine.metadata?.eventsSelections ?? []).find(s => s.id === eventSelectionId)
  return selection ? new Set(selection.members) : null
}

/** The event channels a plot shows for a stimulus: a named event selection is the only narrowing. */
export const getSelectedEventChannels = (engine: DataEngine, stimulusId: number, eventSelectionId: number | undefined = undefined): ColouredItemView[] => {
  const all = getEventChannels(engine, stimulusId)
  const names = resolveEventSelectionNames(engine, eventSelectionId)
  return names ? all.filter(ch => names.has(ch.name)) : all
}

/**
 * The stride-2 occurrences [start, duration, ...] of a channel item for a
 * stimulus and participant, in time order, as a view; null when there are
 * none. Hot path: read directly, never inside reactive tracking.
 */
export const getEventBuffer = (engine: DataEngine, stimulusId: number, channelId: number, participantId: number): Float32Array | null => {
  const buffer = engine.events?.occurrences(stimulusId, channelId, participantId)
  return buffer && buffer.length > 0 ? buffer : null
}

/**
 * The event occurrences that start after their recording ended, by the end the
 * source gave ({@link CellView.endTime}). No time range reaches them, so they
 * count nowhere; the import note and `inspect` say how many, and in how many
 * recordings, so a mismatched event file is never silent.
 */
export const eventsPastEnd = (engine: DataEngine): { occurrences: number; recordings: number } => {
  const meta = engine.metadata
  const view = engine.events
  const cells = engine.cells
  if (!meta || !view || !cells) return { occurrences: 0, recordings: 0 }
  let occurrences = 0
  let recordings = 0
  for (const s of meta.stimuli.order) {
    const channels = view.channelsOn(s)
    if (channels.length === 0) continue
    for (const p of meta.participants.order) {
      if (cells.recording(s, p) < 0) continue
      const end = cells.endTime(s, p)
      let past = 0
      for (const c of channels) {
        const buffer = view.occurrences(s, c, p)
        for (let i = 0; i < buffer.length; i += 2) if (buffer[i] >= end) past++
      }
      occurrences += past
      if (past > 0) recordings++
    }
  }
  return { occurrences, recordings }
}

/** {@link eventsPastEnd} in words, or null when there are none. */
export const eventsPastEndText = (engine: DataEngine): string | null => {
  const { occurrences, recordings } = eventsPastEnd(engine)
  return occurrences > 0
    ? `${countText(occurrences, 'event')} in ${countText(recordings, 'recording')} ${occurrences === 1 ? 'starts' : 'start'} after the recording ended; no time range reaches them`
    : null
}
