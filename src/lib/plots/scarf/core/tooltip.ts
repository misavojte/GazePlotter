import { getAois, getParticipant, getSegment } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary'
import { msText, timeSpanRows } from '$lib/plots/shared/labels'
import type { TooltipRow } from '$lib/tooltip/tooltipState.svelte'

/**
 * Content builder for the scarf segment tooltip. The view closes it over the
 * engine (the input's `getTooltipContent`), the kit's `hit` embeds it into its
 * `FrameHit`, and the platform owns showing, positioning and hiding. The AOIs
 * named are those the plot shows (its AOI selection), as the bar draws them;
 * a fixation in none of them names the entry the bar draws (`drawnAs`: No
 * AOI or Outside the stimulus).
 */
export const buildScarfTooltipContent = (
  engine: DataEngine,
  stimulusId: number,
  aoiSelectionId: number | undefined,
  participantId: number,
  segmentId: number,
  drawnAs: string
): TooltipRow[] => {
  const segment = getSegment(engine, stimulusId, participantId, segmentId)
  const shown = new Set(getAois(engine, stimulusId, aoiSelectionId).map(aoi => aoi.id))
  const aois = segment.aoi.filter(aoi => shown.has(aoi.id))
  const content: TooltipRow[] = [
    {
      key: 'Participant',
      value: getParticipant(engine, participantId).name,
    },
    { key: 'Category', value: segment.category.name },
  ]
  if (segment.category.id === FIXATION_CATEGORY_ID) {
    content.push({
      key: 'AOI',
      value:
        aois.length > 0
          ? aois.map(aoi => aoi.name).join(', ')
          : drawnAs,
    })
  }
  content.push(
    { key: 'Order index', value: segmentId.toString() },
    ...timeSpanRows(segment.start, segment.end)
  )
  return content
}

/**
 * Content for an event-strip hover. Pure values: the kit's scene already holds
 * everything (a strip is a per-participant run of same-channel occurrences,
 * clipped to the visible range, exactly as drawn). An instant marker shows
 * its moment; an interval shows the span the strip covers.
 */
export const buildScarfEventTooltipContent = (
  participant: string,
  eventName: string,
  start: number,
  end: number,
  isPoint: boolean
): TooltipRow[] => {
  const content: TooltipRow[] = [
    { key: 'Participant', value: participant },
    { key: 'Event', value: eventName },
  ]
  if (isPoint) {
    content.push({ key: 'Time', value: msText(start) })
  } else {
    content.push(...timeSpanRows(start, end))
  }
  return content
}
