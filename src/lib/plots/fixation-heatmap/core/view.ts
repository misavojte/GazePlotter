import { scaleKey } from '$lib/color/scale'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { definePlotView, plotView } from '$lib/plots/definePlot'
import { formatGaze, formatQuantity, sampleQualifier, withQualifiers } from '$lib/plots/shared/labels'
import { countText } from '$lib/shared/format'
import { hasEventBound, lockEventOf, noRangePlaceholder, rangeQualifierOf, takesEvery, timeRangeOf } from '$lib/plots/shared/timeRange'
import { resolveRanges, type Ranges } from '$lib/data/engine/timeRange'
import { getRecordedParticipantsIds, mediumOfCell, shownMedium } from '$lib/data/engine'
import { NONE } from '$lib/data/parts/table'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { trailLengthOf } from '$lib/plots/shared/playbackFields'
import { notDrawnText } from '$lib/plots/shared/stimulusBackground'
import { coveredPlay } from '$lib/plots/shared/stimulusSpace'
import { fixationHeatmapSceneKit } from './sceneKit'
import { getFixationHeatmapData } from './transformer'
import { FIXATION_HEATMAP_LAYOUT as L } from '../const'
import type {
  FixationHeatmapData,
  FixationHeatmapPlotSettings,
  FixationHeatmapTransformResult,
  FixationHeatmapUnavailableReason,
} from '../types'

const PLACEHOLDERS: Record<Exclude<FixationHeatmapUnavailableReason, 'no-window'>, PlotPlaceholderContent> = {
  'no-spatial-data': {
    message: 'Missing spatial coordinate data:',
    steps: ['Upload a dataset containing spatial information'],
  },
  'no-fixations': {
    message: 'No fixations for this participant selection on this stimulus.',
    steps: ['Pick another selection in Participants'],
  },
  'none-in-range': {
    message: 'No fixations in the selected time range.',
    steps: ['Widen or clear the Time range'],
  },
  'no-coordinates': {
    message: 'No fixation coordinates for this participant selection in the time range.',
    steps: ['Pick another selection in Participants'],
  },
  'none-on-media': {
    message: 'No fixations fall on the stimulus media.',
    steps: ['Check the media position in Edit stimuli & selections'],
  },
}

/** Why the map has nothing to draw; a missing time window names its reason. */
function placeholderOf(result: Extract<FixationHeatmapTransformResult, { kind: 'unavailable' }>): PlotPlaceholderContent {
  return result.reason === 'no-window'
    ? noRangePlaceholder(result.leftOut?.reason ?? 'no range')
    : PLACEHOLDERS[result.reason]
}

/**
 * Why a heatmap does not play over an event range whose windows start at
 * different moments: the playback clock is shared with the stimulus's other
 * plots in recording time, so no one playhead is right for every participant.
 * Shown among the map's notes; the play bar is not shown at all.
 */
export const EVENT_RANGE_PLAYBACK_OFF = 'No playback: the time ranges start at different moments'

/**
 * The span playback covers over an event range, on the stimulus's recording
 * time: from the first start to the latest end of the windows, when every
 * participant's spans agree (the same count, each bound within 1 ms but the
 * last end, which may differ: the events come from the stimulus's own
 * timeline, as with a video), else null. Over every occurrence the play
 * rail runs over the spans only (`coveredPlay`).
 */
export function sharedSpans(windows: Ranges, lastEnd: number): { start: number; end: number; spans: Float64Array } | null {
  const count = windows.participantIds.length
  if (count === 0) return null
  const { offsets, spans } = windows
  const pairs = offsets[1] - offsets[0]
  for (let p = 1; p < count; p++) {
    if (offsets[p + 1] - offsets[p] !== pairs) return null
    for (let k = 0; k < pairs * 2 - 1; k++) {
      const a = spans[offsets[0] * 2 + k]
      const b = spans[offsets[p] * 2 + k]
      // An open end agrees with another open end; a start before 0 is 0.
      if (a !== b && !(Math.abs(Math.max(0, a) - Math.max(0, b)) <= 1)) return null
    }
  }
  let end = 0
  for (let p = 0; p < count; p++) {
    const own = spans[offsets[p + 1] * 2 - 1]
    end = Math.max(end, own < Infinity ? own : lastEnd)
  }
  // The first participant's spans stand for all, closed at the latest end.
  const shared = spans.slice(offsets[0] * 2, offsets[1] * 2)
  shared[shared.length - 1] = end
  return { start: Math.max(0, spans[0]), end, spans: shared }
}


/** Map-value unit: % in share mode, else the accumulated unit (count is dimensionless). */
export function heatmapUnit(settings: Pick<FixationHeatmapPlotSettings, 'accumulate' | 'normalization'>): string {
  if (settings.normalization === 'share') return '%'
  return settings.accumulate === 'duration' ? 'ms' : ''
}

/** Auto scale top: the peak rounded up at the third significant digit, so the key reads cleanly. */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 0
  const step = 10 ** (Math.floor(Math.log10(v)) - 2)
  return Number((Math.ceil(v / step - 1e-9) * step).toPrecision(12))
}

/** "3.0°", or "2.8 to 3.3°" where the map's screens or viewing distances differ. */
function degreesText([least, most]: readonly [number, number]): string {
  const [a, b] = [least.toFixed(1), most.toFixed(1)]
  return a === b ? `${a}°` : `${a} to ${b}°`
}

/** Colorbar title parts without its time qualifier: the quantity, then R and N in math notation (N says whom the time range left out). */
export function heatmapLegendTitleParts(settings: FixationHeatmapPlotSettings, data: FixationHeatmapData): string[] {
  const quantity = settings.accumulate === 'duration' ? 'Fixation duration' : 'Fixation count'
  const share = settings.normalization === 'share'
  return [
    formatQuantity(share ? `${quantity} share` : quantity, heatmapUnit(settings)),
    data.radiusDegrees === null ? `R = ${formatGaze(data.radius)}` : `R = ${formatGaze(data.radius)} px (${degreesText(data.radiusDegrees)})`,
    sampleQualifier([{ used: data.participants.length, leftOut: data.leftOut?.count ?? 0 }]),
  ]
}

/**
 * Colorbar title in the labels.ts grammar, with the time range and who it left
 * out; a playback frame swaps the time qualifier for its window.
 */
export function heatmapLegendTitle(settings: FixationHeatmapPlotSettings, data: FixationHeatmapData): string {
  const [quantity, ...qualifiers] = heatmapLegendTitleParts(settings, data)
  return withQualifiers(quantity, ...qualifiers, rangeQualifierOf(settings))
}

/**
 * What the map leaves out, for the legend title's tooltip: the background it
 * draws only at a shown moment, the resolution limit, and the fixations it
 * could not place.
 */
export function heatmapNotes(data: FixationHeatmapData, isVideo: boolean, ownScreens = false, notDrawn: string | null = null): string[] {
  const s = data.summary
  const notes = [
    isVideo && 'Video frame drawn only under a map of its moment',
    ownScreens && 'Each participant saw their own video',
    notDrawn,
    data.coarse && 'R below grid resolution, peaks read low',
    s.outside > 0 && `${countText(s.outside, 'fixation')} outside the ${data.clip ? 'media' : 'view'}`,
    s.withoutCoordinates > 0 && `${countText(s.withoutCoordinates, 'fixation')} without coordinates`,
    s.participantsWithout > 0 &&
      `${s.participantsWithout} of ${s.selected} participants without located fixations`,
  ]
  return notes.filter((n): n is string => typeof n === 'string')
}

function dressFixationHeatmapInput(
  engine: DataEngine,
  result: FixationHeatmapTransformResult,
  settings: FixationHeatmapPlotSettings
) {
  const data = result.kind === 'ok' ? result.data : null
  // The one screen the selected participants saw; none when they saw different ones.
  const selected = getRecordedParticipantsIds(engine, settings, settings.stimulusId)
  const medium = shownMedium(engine, settings.stimulusId, selected)
  // Pooled over participants who each saw their own video: an empty screen, said in a note.
  const videos = new Set(selected.map(p => mediumOfCell(engine, settings.stimulusId, p)).filter(m => m?.timed).map(m => m?.medium))
  const ownScreens = !medium && videos.size > 1
  // An image lies under the parked map. A video's frame is drawn only under a
  // map of the moment it shows (the playhead, or the moment saved for export):
  // a whole-range map over one arbitrary frame of a moving scene would mislead.
  const drawn = medium && medium.file !== NONE && settings.background !== 'none' ? medium : null
  const autoTop = niceCeil((data?.max ?? 0) * (settings.view === 'opacity' ? L.maskAutoTopShare : 1))
  const eventSpan =
    data && hasEventBound(settings)
      ? sharedSpans(resolveRanges(engine, settings.stimulusId, selected, timeRangeOf(settings)), data.lastEnd)
      : null
  const playbackOff = data && hasEventBound(settings) && !eventSpan ? EVENT_RANGE_PLAYBACK_OFF : null
  return {
    settings,
    /** The parked map: every fixation of the time range. */
    data,
    dataEnd: data?.lastEnd ?? null,
    // Over an event range, playback spans the windows when they start together.
    span: eventSpan ? { start: eventSpan.start, end: eventSpan.end } : { start: settings.timelineStart ?? 0, end: settings.timelineEnd ?? 0 },
    playbackOff,
    covered: eventSpan ? coveredPlay(eventSpan.spans, takesEvery(settings), lockEventOf(settings), eventSpan.end) : null,
    unavailableMessage: result.kind === 'ok' ? null : placeholderOf(result),
    medium: drawn,
    trailLength: trailLengthOf(settings, engine),
    /** Value at the top colour: a set Scale max, else the rounded peak (the color sync may raise it). */
    scaleTop: settings.scaleMax > 0 ? settings.scaleMax : autoTop,
    legendTitle: data ? heatmapLegendTitle(settings, data) : '',
    /** The title's parts without its time qualifier; a playback frame adds its window's. */
    legendTitleParts: data ? heatmapLegendTitleParts(settings, data) : [],
    /** What the map leaves out; shown on hovering the legend title. */
    notes: data ? [...(playbackOff ? [playbackOff] : []), ...heatmapNotes(data, drawn?.kind === 'video', ownScreens, notDrawnText(engine, settings))] : [],
  }
}

/** What a fixation heatmap draws, screen and export. */
export function fixationHeatmapInput(engine: DataEngine, settings: FixationHeatmapPlotSettings) {
  return dressFixationHeatmapInput(engine, getFixationHeatmapData(engine, settings), settings)
}

/** The input the kit draws: the view's, with the host's note on a medium that failed to open. */
export type FixationHeatmapInput = ReturnType<typeof fixationHeatmapInput>

function dressFixationHeatmapView(
  engine: DataEngine,
  result: FixationHeatmapTransformResult,
  settings: FixationHeatmapPlotSettings
) {
  const input = dressFixationHeatmapInput(engine, result, settings)
  const { data } = input
  const meta =
    data && !(settings.scaleMax > 0)
      ? {
          /** Unsynced auto scale top. */
          ownScaleTop: input.scaleTop,
          /** Maps sharing it measure the same thing on the same colors. */
          syncGroupKey: [
            settings.accumulate,
            settings.normalization,
            data.radius,
            settings.view === 'opacity' ? `mask ${settings.maskColor}` : scaleKey(settings.colorScale),
          ].join(';'),
        }
      : undefined
  // The input is its own stimulus part: the host's player reads the medium, the span and the trail.
  return plotView(fixationHeatmapSceneKit, input, { meta, stimulus: input })
}

/** What a fixation heatmap draws; an auto-scaled map also offers its scale to the color sync. */
export function deriveFixationHeatmapView(engine: DataEngine, settings: FixationHeatmapPlotSettings) {
  return dressFixationHeatmapView(engine, getFixationHeatmapData(engine, settings), settings)
}

export type FixationHeatmapView = ReturnType<typeof deriveFixationHeatmapView>

export const fixationHeatmapViewConfig = definePlotView<
  FixationHeatmapPlotSettings,
  FixationHeatmapTransformResult,
  FixationHeatmapView
>({
  displayKeys: [
    'view',
    'colorScale',
    'scaleMax',
    'opacity',
    'maskColor',
    'maskOpacity',
    'showFixations',
    'background',
    'trailLength',
    'playbackSpeed',
  ],
  compute: (engine, settings) => getFixationHeatmapData(engine, settings),
  dress: (engine, result, settings) => dressFixationHeatmapView(engine, result, settings),
})
