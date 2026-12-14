/**
 * What a request ranges over, read from the options: the time ranges, and on
 * the loaded study the participants, stimuli, AOIs and design. One resolver,
 * so that a table and anything else drawn from the same options (a figure,
 * a summary) cover the same data, and the run record states it once.
 */
import { nearOrAll } from '$lib/data/analysis'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getEventChannels, getStimuli } from '$lib/data/engine/selectors'
import { getAois, getParticipantsIds } from '$lib/data/engine'
import { buildAoiSlots, partlyShownSlots } from '$lib/metrics/core/aoiSlots'
import { duringRange, eventRangeText, type TimeRange } from '$lib/data/engine/timeRange'
import { timeRangeQualifier } from '$lib/plots/shared/labels'
import { lastingEvents } from '$lib/data/engine/lastingEvents'
import { factorsFromNames } from './design'
import { aoiNames, entityGroups } from './entities'
import type { Io } from './io'
import { bound, duringBound, type Values } from './options'

/**
 * The time ranges asked for, checked by the option rules: one from `--start`
 * and `--end` (ms, or an event with a shift), or one per `--during`.
 */
export function cliRange(values: Values, io: Io) {
  if (values.during.length > 0) {
    const ranges = values.during.flatMap(text => {
      const during = duringBound(text)
      return during ? [duringRange(during.event, during.occurrence)] : []
    })
    return { ranges, option: 'during' as const }
  }
  const startBound = (values.start === undefined ? null : bound(values.start)) ?? { ms: 0 }
  const endBound = (values.end === undefined ? null : bound(values.end)) ?? { ms: 0 }
  // Seconds given for milliseconds compute over next to nothing, and the table would not show it.
  if (!endBound.event && endBound.ms > 0 && endBound.ms < 100)
    io.stderr(`warning: --end ${endBound.ms} is ${endBound.ms} ms (${endBound.ms} s = ${endBound.ms * 1000})\n`)
  const range: TimeRange = {
    start: startBound.ms,
    end: endBound.ms,
    startEvent: startBound.event,
    endEvent: endBound.event,
    startOccurrence: startBound.occurrence,
    endOccurrence: endBound.occurrence,
    startPoint: startBound.point,
    endPoint: endBound.point,
  }
  return { ranges: [range], option: 'bounds' as const }
}

export type CliRange = ReturnType<typeof cliRange>

/** A range in the run's record: its event notation, else its ms bounds; null for the whole recording. */
export const cliRangeText = (range: TimeRange): string | null =>
  eventRangeText(range) ?? timeRangeQualifier(range.start, range.end)

/**
 * The participants, stimuli and AOIs asked for, and the design read from the
 * stimuli, and the time ranges with their anchors resolved. An anchor names an
 * event, or as `Menu shown` (the name the codebook prints) an AOI hidden for
 * part of some participant's video; an event of that exact name wins. A name
 * that matches nothing, and an anchor that no stimulus has, go to `unmatched`;
 * an event for `--during` is matched against the lasting events of the study.
 */
export function resolveScope(engine: DataEngine, values: Values, asked: CliRange, unmatched: string[]) {
  const participantIds = [...new Set(entityGroups(engine, 'participants', values.participants, unmatched).flatMap(g => g.keys))]
  const stimulusIds = [...new Set(entityGroups(engine, 'stimuli', values.stimuli, unmatched).flatMap(g => g.keys))]
  const aois = aoiNames(engine, values.aois, unmatched)
  const pattern = engine.metadata?.design?.stimulus
  const by = pattern === undefined ? null : factorsFromNames(engine, stimulusIds, pattern, unmatched)
  const channels = [...new Set(getStimuli(engine).flatMap(st => getEventChannels(engine, st.id).map(c => c.name.trim())))]
  const lasting = [...new Set(getStimuli(engine).flatMap(st => lastingEvents(engine, st.id).map(e => e.name)))]
  const shown = new Set(
    getStimuli(engine).flatMap(st => {
      const layout = buildAoiSlots(engine, st.id)
      const names = getAois(engine, st.id)
      return layout ? partlyShownSlots(layout, getParticipantsIds(engine, {}, st.id)).map(a => names[a].name.trim()) : []
    })
  )
  const known = (asked.option === 'during' ? lasting : channels).concat([...shown].map(a => `${a} shown`))
  const reported = new Set<string>()
  const ranges = asked.ranges.map(asRange => {
    const range: TimeRange = { ...asRange }
    for (const side of ['start', 'end'] as const) {
      const event = range[`${side}Event`]
      if (!event || (asked.option === 'during' ? lasting : channels).includes(event)) continue
      const aoi = /^(.*\S)\s+shown$/i.exec(event)?.[1]
      if (aoi && shown.has(aoi)) {
        range[`${side}Event`] = aoi
        range[`${side}Shown`] = true
        continue
      }
      const option = asked.option === 'during' ? 'during' : side
      if (reported.has(`${option}|${event}`)) continue
      reported.add(`${option}|${event}`)
      unmatched.push(
        channels.length === 0 && shown.size === 0
          ? `--${option} ${event}: these files have no event data; add the event files to the same command (docs/upload-data/events)`
          : `--${option}: no ${option === 'during' ? 'lasting event' : 'event'} ${event}.${nearOrAll(event, known)}`
      )
    }
    return range
  })
  return { participantIds, stimulusIds, aois, by, ranges }
}
