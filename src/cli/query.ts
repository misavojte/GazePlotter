/**
 * What a request ranges over, read from the options: the time range, and on
 * the loaded study the participants, stimuli, AOIs and design. One resolver,
 * so that a table and anything else drawn from the same options (a figure,
 * a summary) cover the same data, and the run record states it once.
 */
import { nearOrAll } from '$lib/data/analysis'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getEventChannels, getStimuli } from '$lib/data/engine/selectors'
import { eventRangeText } from '$lib/data/engine/timeWindow'
import { timeRangeQualifier } from '$lib/plots/shared/labels'
import { factorsFromNames } from './design'
import { aoiNames, entityGroups } from './entities'
import type { Io } from './io'
import { bound, type Values } from './options'

/** `--start` and `--end`, checked by the option rules: ms, or an event with an offset. */
export function timeRange(values: Values, io: Io) {
  const startBound = values.start === undefined ? { ms: 0 } : bound(values.start)!
  const endBound = values.end === undefined ? { ms: 0 } : bound(values.end)!
  const timeStart = startBound.ms
  const timeEnd = endBound.ms
  // Seconds given for milliseconds compute over next to nothing, and the table would not show it.
  if (!endBound.event && timeEnd > 0 && timeEnd < 100)
    io.stderr(`warning: --end ${timeEnd} is ${timeEnd} ms (${timeEnd} s = ${timeEnd * 1000})\n`)
  const events = {
    startEvent: startBound.event,
    endEvent: endBound.event,
    startOccurrence: startBound.occurrence,
    endOccurrence: endBound.occurrence,
    startPoint: startBound.point,
    endPoint: endBound.point,
  }
  const rangeText = eventRangeText({ start: timeStart, end: timeEnd, ...events }) ?? timeRangeQualifier(timeStart, timeEnd)
  return { startBound, endBound, timeStart, timeEnd, events, rangeText }
}

export type TimeRange = ReturnType<typeof timeRange>

/**
 * The participants, stimuli and AOIs asked for, and the design read from the
 * stimuli. A name that matches nothing, and an event bound that no stimulus
 * has, go to `unmatched`.
 */
export function resolveScope(engine: DataEngine, values: Values, range: TimeRange, unmatched: string[]) {
  const participantIds = [...new Set(entityGroups(engine, 'participants', values.participants, unmatched).flatMap(g => g.keys))]
  const stimulusIds = [...new Set(entityGroups(engine, 'stimuli', values.stimuli, unmatched).flatMap(g => g.keys))]
  const aois = aoiNames(engine, values.aois, unmatched)
  const pattern = engine.metadata!.design?.stimulus
  const by = pattern === undefined ? null : factorsFromNames(engine, stimulusIds, pattern, unmatched)
  const channels = [...new Set(getStimuli(engine).flatMap(st => getEventChannels(engine, st.id).map(c => c.displayedName.trim())))]
  for (const [name, b] of [['start', range.startBound], ['end', range.endBound]] as const) {
    if (!b.event || channels.includes(b.event)) continue
    unmatched.push(
      channels.length === 0
        ? `--${name} ${b.event}: these files have no event data; add the event files to the same command (docs/upload-data/events)`
        : `--${name}: no event ${b.event}.${nearOrAll(b.event, channels)}`
    )
  }
  return { participantIds, stimulusIds, aois, by }
}
